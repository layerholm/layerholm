// Data breach, emergency lock of the gateway as a real process (only 127.0.0.1): emergency-lock command (signed, exactly once,
// invalid fields 400), sessions gone, open invitations
// invalid, login blocked (guest port and right after the restart), pages and API "temporarily closed", lifting, response with check value and lock state.
// Counter-check: without the emergency-locked check in lib/guest-api.js the login stays open → several checks red.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start, sync } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-emergency-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
let s = await start(data);
const STRONG = 'Lila-Pinguin-Tanzt-77!';
let counter = 0;
/** Now in seconds. */
const NOW = () => Math.floor(Date.now() / 1000);

/** Request to the guest port. */
async function guest(method, route, body, session = '') {
  const h = { 'X-Guest-Dialect': 'en2', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Cookie: session } : {}) };
  const r = await fetch(`${s.G}${route}`, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  const cookie = /gateway_session=[a-f0-9]{64}/.exec(r.headers.get('set-cookie') || '')?.[0] || '';
  return { status: r.status, text, head: r.headers, data: text.startsWith('{') ? JSON.parse(text) : {}, cookie };
}
/** Signed command. */
const command = (kind, fields = {}) => sendCommand(s.I, KEY, ++counter, kind, fields);
/** Create an invitation, return the token. */
async function invitation(name, ext) {
  const token = crypto.randomBytes(18).toString('base64url');
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: ext, valid_until: NOW() + 3600,
    account_expires_at: null, permanent: 0 });
  return token;
}
/** Response to /sync/events. */
const answer = async () => JSON.parse((await sync(s.I, KEY)).text);

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  const t1 = await invitation('Anna', 101);
  const anna = await guest('POST', `/api/public/invitation/${t1}`, { password: STRONG });
  const openInvite = await invitation('Offen', 102);
  ok(anna.cookie !== '' && (await guest('GET', '/api/auth/state', null, anna.cookie)).data.signed_in === true, 'Vorher: Anna ist angemeldet');
  const a0 = await answer();
  ok(a0.emergency === false && /^[0-9a-f]{64}$/.test(a0.integrity), 'Antwort nennt Sperrzustand (aus) und den Prüfwert der Programmdateien');
  ok(a0.hints.virus === 0 && a0.hints.heavy_fetch === 0, 'Zähler virus und viel_abruf stehen in der Antwort');
  await command('settings_set', { protection: 'none', from_outside: true });
  for (let i = 0; i < 601; i++) await guest('GET', '/api/wishes', null, anna.cookie);
  ok((await answer()).hints.heavy_fetch === 1, 'Viel-Abruf: 601 Lesezugriffe eines Kontos in einer Stunde zählen einmal');

  // ---- Check the command ----
  ok((await command('emergency_lock', { on: 'yes' })).status === 400, 'an als Text: 400, nichts passiert');
  ok((await command('emergency_lock', {})).status === 400, 'an fehlt: 400');
  ok((await answer()).emergency === false, 'Nach 400 keine Sperre');
  const raw = await sync(s.I, Buffer.alloc(32, 3), '/sync/command', { httpMethod: 'POST', payload: JSON.stringify({ command_id: 'x1', kind: 'emergency_lock', on: true }) });
  ok(raw.status === 401 && (await answer()).emergency === false, 'Falsch signierter Befehl: 401, keine Sperre');

  // ---- locking ----
  const lock = await command('emergency_lock', { on: true });
  ok(lock.status === 200 && lock.data.ok, 'Sperren angenommen');
  ok((await answer()).emergency === true, 'Antwort meldet die Sperre');
  const after = await guest('GET', '/api/wishes', null, anna.cookie);
  ok(after.status === 503 && !after.data.items, 'Sitzung von Anna beendet, nichts mehr abrufbar');
  const login = await guest('POST', '/api/auth/login', { name: 'Anna', password: STRONG });
  ok(login.status === 503 && login.data.closed === true && login.cookie === '', 'Anmeldung gesperrt (Zugriff aus 127.0.0.1, also dem Heimnetz): 503, kein Cookie');
  ok((await guest('POST', `/api/public/invitation/${openInvite}`, { password: STRONG })).status !== 200, 'Offene Einladung ist ungültig');
  ok((await guest('GET', `/api/public/invitation/${openInvite}`)).status !== 200, 'Offene Einladung lässt sich auch nicht mehr ansehen');
  for (const p of ['/', '/guest', `/e/${openInvite}`]) {
    const r = await guest('GET', p);
    const name = p.replace(openInvite, '…');
    ok(r.status === 503 && /Vorübergehend geschlossen/.test(r.text) && r.head.get('retry-after'), `Seite ${name}: 503 „Vorübergehend geschlossen“ mit Wartezeit`);
    ok(!/Anna|Offen/.test(r.text), `Seite ${name}: keine Namen`);
  }
  ok(!/\/guest\/api|scrypt/.test((await guest('GET', '/')).text), 'Geschlossene Seite zeigt nichts Inneres');
  const fresh = await invitation('Spaet', 103);
  ok((await guest('POST', `/api/public/invitation/${fresh}`, { password: STRONG })).status === 503, 'Auch eine Einladung, die während der Sperre angelegt wird, löst niemand ein');
  ok((await guest('GET', '/api/auth/info')).status === 200, 'Info-Weg bleibt offen (Gäste-Seite kann „geschlossen“ erkennen)');

  // ---- restart: the lock stays ----
  await s.stop();
  s = await start(data);
  ok(s.running && (await answer()).emergency === true, 'Nach Neustart der Pforte steht die Sperre noch');
  ok((await guest('POST', '/api/auth/login', { name: 'Anna', password: STRONG })).status === 503, 'Nach Neustart: Anmeldung weiter gesperrt');

  // ---- lifting ----
  const on = await command('emergency_lock', { on: false });
  ok(on.status === 200, 'Aufheben angenommen');
  ok((await answer()).emergency === false, 'Antwort meldet: nicht mehr gesperrt');
  ok((await guest('POST', '/api/auth/login', { name: 'Anna', password: STRONG })).status === 200, 'Nach dem Aufheben melden sich Gäste wieder an (Konto blieb)');
  ok((await guest('GET', `/api/public/invitation/${openInvite}`)).status !== 200, 'Aufheben macht die ungültigen Einladungen nicht wieder gültig');
  ok((await guest('GET', '/')).status === 200, 'Startseite wieder offen');
  const a2 = await answer();
  ok(a2.integrity === a0.integrity, 'Prüfwert bleibt über den Neustart gleich (gleiche Dateien)');
  ok(!/Anna|Offen|Spaet|scrypt/.test(JSON.stringify(a2.hints)), 'Zähler enthalten keine Namen');
}
await s.stop();
