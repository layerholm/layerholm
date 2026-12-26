// Guest gateway (M1) as a real process, started as in the service: with --permission, its own data folder and two ports.
// Checks: off by default, key requirement, health, separation of the ports (/sync internal only), signature (wrong, expired,
// repeated, also after restart), empty event list, sign of life, limits. 127.0.0.1 only, no app needed.
import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir, fixedPort } from './helpers.mjs';

import { GATEWAY, run, nodeArgs, start, sync } from './gateway-helpers.mjs';
import { PROTOCOL_LATEST } from '../layerholm/gateway/lib/protocol.js';

const data = tempDir('lh-gateway-');
const NOT_ALLOWED = '{"error":"nicht erlaubt"}';

// ---- Switch and key ----
const out = run(data);
ok(out.code === 0 && /ist aus/.test(out.text), 'Standard: ohne GATEWAY_ENABLED startet die Pforte nicht und meldet „aus“');
ok(!fs.existsSync(path.join(data, 'gateway.db')), 'Standard aus: keine Datenbank angelegt');
const without = run(data, { GATEWAY_ENABLED: '1' });
ok(without.code === 1 && /Schlüsseldatei fehlt/.test(without.text), 'An ohne Schlüssel: Abbruch mit klarer Meldung');
const create = run(data, {}, '--create-key');
const keyFile = path.join(data, 'sync-key.json');
ok(create.code === 0 && fs.existsSync(keyFile), 'Schlüssel lässt sich unter --permission anlegen');
ok(run(data, {}, '--create-key').code === 1, 'Schlüssel wird nie überschrieben');
const loaded = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
const KEY = Buffer.from(loaded.key, 'hex');

// ---- operation ----
let s = await start(data);
ok(s.running, `Pforte läuft mit --permission (${s.log().trim().split('\n').pop()})`);
if (s.running) {
  const h = await fetch(`${s.G}/health`);
  ok(h.status === 200 && (await h.text()) === '{"status":"ok"}', 'Gäste-Port: /health liefert nur {"status":"ok"}');
  ok(h.headers.get('x-content-type-options') === 'nosniff' && /default-src 'none'/.test(h.headers.get('content-security-policy') || '')
    && h.headers.get('cache-control') === 'no-store', 'Sicherheitskopfzeilen gesetzt');
  ok((await fetch(`${s.G}/health`, { method: 'HEAD' })).status === 200, 'HEAD /health geht');
  ok((await fetch(`${s.G}/health`, { method: 'POST', body: 'x' })).status === 404, 'POST auf /health: 404');
  const root = await fetch(`${s.G}/`, { redirect: 'manual' });
  ok(root.status === 302 && root.headers.get('location') === '/guest', 'Gäste-Port /: leitet auf die Anmeldeseite /gast');
  for (const filePath of ['/api/auth/no-such', '/..%2f..%2fetc/passwd', '/sync', '/sync/']) {
    ok((await fetch(`${s.G}${filePath}`)).status === 404, `Gäste-Port ${filePath}: 404`);
  }
  // E4: /sync does not exist on the guest port, not even with a valid signature
  const onlyInternal = await sync(s.G, KEY);
  ok(onlyInternal.status === 404, 'Gäste-Port: /sync/events gibt es nicht, auch nicht mit gültiger Signatur');
  ok((await fetch(`${s.I}/health`)).status === 200, 'Interner Port: /health geht');
  ok((await fetch(`${s.I}/`)).status === 404 && (await fetch(`${s.I}/guest`)).status === 404, 'Interner Port: nur /health und /sync');

  const empty = await sync(s.I, KEY);
  const j = JSON.parse(empty.text || '{}');
  ok(empty.status === 200 && j.protocol === PROTOCOL_LATEST && Array.isArray(j.events) && j.events.length === 0 && j.until_seq === 0 && j.open === 0,
    'Signiertes GET /sync/events: 200, Protokoll der Konstanten, Liste leer');
  ok(Math.abs(j.time - Date.now() / 1000) < 5 && typeof j.gateway_version === 'string', 'Antwort trägt Zeit und Version der Pforte');

  // ---- Signature against the real process ----
  const unsigned = await fetch(`${s.I}/sync/events`);
  ok(unsigned.status === 401 && (await unsigned.text()) === NOT_ALLOWED, 'Ohne Signatur: 401');
  const wrong = await sync(s.I, Buffer.alloc(32, 3));
  const old = await sync(s.I, KEY, '/sync/events', { atSec: Math.floor(Date.now() / 1000) - 3600 });
  const future = await sync(s.I, KEY, '/sync/events', { atSec: Math.floor(Date.now() / 1000) + 3600 });
  ok(wrong.status === 401 && old.status === 401 && future.status === 401, 'Falscher Schlüssel, abgelaufen und aus der Zukunft: je 401');
  ok(wrong.text === NOT_ALLOWED && old.text === NOT_ALLOWED && future.text === NOT_ALLOWED, 'Alle Ablehnungen sehen gleich aus (kein Hinweis auf den Grund)');
  const nonce = 'repeat0123456789';
  const erst = await sync(s.I, KEY, '/sync/events', { nonce, atSec: Math.floor(Date.now() / 1000) });
  const another = await sync(s.I, KEY, '/sync/events', { nonce, atSec: Math.floor(Date.now() / 1000) });
  ok(erst.status === 200 && another.status === 401, 'Wiederholte Anfrage (gleiche Nonce): erst 200, dann 401');
  const manip = await sync(s.I, KEY, '/sync/events?since=0', { head: { 'X-Signature': '0'.repeat(64) } });
  ok(manip.status === 401, 'Geratene Signatur: 401');
  ok(!/Pforte|Schlüssel|Error|at /.test(wrong.text), 'Ablehnung verrät nichts über Aufbau oder Fehler');

  // ---- Content and limits ----
  const db = new DatabaseSync(path.join(data, 'gateway.db'));
  db.exec('PRAGMA busy_timeout=5000');
  db.prepare("INSERT INTO events (kind, wish_ref, payload, created_at) VALUES ('test', 'abc', '{}', 1), ('test2', NULL, '{}', 2)").run();
  const withValue = JSON.parse((await sync(s.I, KEY)).text);
  ok(withValue.events.length === 2 && withValue.until_seq === 2 && withValue.open === 2 && withValue.oldest_open === 1,
    'Ereignisse aus der Datenbank erscheinen mit Zählern');
  const ab = JSON.parse((await sync(s.I, KEY, '/sync/events?since=1')).text);
  ok(ab.events.length === 1 && ab.events[0].kind === 'test2', '„seit“ blendet Gesehenes aus');
  ok((await sync(s.I, KEY, '/sync/events?since=abc')).status === 400, 'Ungültiges „seit“: 400');
  ok((await sync(s.I, KEY, '/sync/events?wait=25')).status === 200, '„warte“ wird ignoriert (kein Long-Poll, E1)');
  ok((await sync(s.I, KEY, '/sync/events', { httpMethod: 'POST', payload: '{}' })).status === 405, 'POST: 405 (nur nach gültiger Signatur)');
  const largerBody = 'x'.repeat(100000);
  const large = await sync(s.I, KEY, '/sync/events', { httpMethod: 'POST', payload: largerBody })
    .catch((e) => ({ status: `Fehler ${e.cause?.code || e.message}` }));
  ok(large.status === 413 || /ECONNRESET|UND_ERR/.test(String(large.status)), `Zu großer Körper wird abgewiesen (${large.status})`);
  const leb = db.prepare('SELECT app_last, key_version FROM heartbeat WHERE id = 1').get();
  ok(leb && Math.abs(Number(leb.app_last) - Date.now() / 1000) < 10 && Number(leb.key_version) === 1, 'Lebenszeichen der App wird festgehalten');
  db.close();

  // ---- Replay protection survives the restart ----
  const remember = 'afterrestart0123456789';
  const now = Math.floor(Date.now() / 1000);
  ok((await sync(s.I, KEY, '/sync/events', { nonce: remember, atSec: now })).status === 200, 'Anfrage vor dem Neustart: 200');
  // The restart must not fall in the same second: requests with a timestamp before the start count as a replay (bt2d2-06)
  await new Promise((done) => { setTimeout(done, 1100); }); // the clock has to move to the next second, nothing else shows it
  await s.stop();
  s = await start(data);
  ok(s.running && (await sync(s.I, KEY, '/sync/events', { nonce: remember, atSec: now })).status === 401,
    'Gleiche Anfrage nach dem Neustart: 401 (Zeitstempel liegt vor dem Start; Nonces liegen im Speicher)');
}
await s.stop();

// ---- port in use: clean abort ----
const g1 = await start(data);
// a folder of its own with the same key: on the same folder the second gateway already ends at the data lock
const other = tempDir('lh-gw-port-');
fs.cpSync(data, other, { recursive: true, filter: (from) => !/\.db(-wal|-shm)?$/.test(from) });
const used = run(other, { GATEWAY_ENABLED: '1', GATEWAY_PORT: new URL(g1.G).port, GATEWAY_HOST: '127.0.0.1', GATEWAY_SYNC_PORT: String(await fixedPort()) });
ok(used.code === 1 && /Start fehlgeschlagen/.test(used.text), 'Port belegt: Abbruch mit Meldung, kein Absturz mit Ablaufprotokoll');
await g1.stop();
fs.rmSync(data, { recursive: true, force: true });
