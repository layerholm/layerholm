// Operation: A foreign lock on the database stalls the server only briefly and gives 503 instead of 500 (busy_timeout
// 1 s, touchSession in lib/auth/auth.js); move upload: only one at a time (two at once would otherwise fill the disk).
import crypto from 'node:crypto';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, APP_URL, tempDir, waitUntil } from './helpers.mjs';
import path from 'node:path';
import fs from 'node:fs';

const s = await startServer({ noPrinter: true });
const call = client(s.H);
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });

  // ---- foreign process holds a write lock ----
  // The wait time is inside SQLite (busy_timeout 1 s per write attempt) and stretches a lot under load (measured: 1.2 s quiet, 8 s with
  // 40 processes on 24 cores), so every one-second limit is a load measurement and no proof. So the cause is checked without a clock:
  // the busy_timeout of the app connection (old state 5 s) and the number of wait steps: the first request in the lock needs two
  // (refresh session + write), the second only one, because the session is not retried on every request.
  const foreign = new DatabaseSync(`${s.data}/layerholm.db`);
  foreign.exec('BEGIN IMMEDIATE');
  const r = await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot' });
  const second = await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot' });
  foreign.exec('COMMIT');
  foreign.close();
  ok(r.status === 503 && /gesperrt/.test(r.body.error || '') && second.status === 503, `Schreiben bei fremder Sperre → 503 „gesperrt“ (${r.status}, ${second.status})`);
  // This line checks the cause of a long wait without a clock: this is how long the app connection waits at most per write attempt
  const { databaseSet } = await import(`${APP_URL}/lib/db/database-start.js`);
  const probeDb = new DatabaseSync(path.join(tempDir('lh-bg-'), 'x.db'));
  databaseSet(probeDb);
  const bt = Number(probeDb.prepare('PRAGMA busy_timeout').get().timeout);
  probeDb.close();
  ok(bt === 1000, `busy_timeout der App-Verbindung 1 s (${bt} ms), nicht 5 s`);
  const notSaved = s.log().split('\n').filter((x) => /zuletzt gesehen nicht gespeichert/.test(x)).length;
  ok(notSaved === 1, `Sitzung nur einmal in der Sperre versucht, nicht bei jeder Anfrage (${notSaved}×)`);
  ok((await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot' })).status === 201, 'nach dem Lösen der Sperre geht Schreiben wieder');

  // ---- Move: second upload while the first is still running ----
  const login = await fetch(`${s.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H },
    body: JSON.stringify({ name: 'chef', password: pw }) });
  const cookie = String(login.headers.get('set-cookie') || '').split(';')[0];
  const first = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/api/migration/import',
    headers: { cookie, origin: s.H, 'content-type': 'application/octet-stream', 'transfer-encoding': 'chunked' } });
  first.on('error', () => { /* is aborted on purpose below */ });
  first.write(Buffer.alloc(64 * 1024));
  /** One more upload of the same kind. @returns {Promise<Response>} */
  const upload = () => fetch(`${s.H}/api/migration/import`, { method: 'POST', headers: { cookie, origin: s.H, 'content-type': 'application/octet-stream' },
    body: Buffer.alloc(1024) });
  /** Is the server writing an upload into its temporary file? @returns {boolean} */
  const writing = () => fs.existsSync(path.join(s.data, 'backups')) && fs.readdirSync(path.join(s.data, 'backups')).some((f) => f.startsWith('.restore-'));
  // until the server has taken the first upload (probing with the second one could get ahead of it)
  await waitUntil(writing, 20000);
  const secondUpload = await upload();
  const text = await secondUpload.text();
  ok(secondUpload.status === 409 && /Ein anderes Paket lädt gerade hoch/.test(text), `zweiter Umzug-Upload gleichzeitig → 409 (${secondUpload.status})`);
  first.destroy();
  await waitUntil(() => !writing(), 20000);
  const after = await upload();
  ok(after.status !== 409, `nach Abbruch des ersten ist der Weg wieder frei (${after.status})`);

  // ---- after restoring, right away a night package with the restored data (a fresh installation had an empty one) ----
  const pkg = Buffer.from(await (await fetch(`${s.H}/api/migration/export?only=db`, { headers: { cookie } })).arrayBuffer());
  const before = Date.now();
  const imp = await fetch(`${s.H}/api/migration/import`, { method: 'POST', headers: { cookie, origin: s.H, 'content-type': 'application/octet-stream' }, body: pkg });
  ok(imp.status === 200, `Umzugspaket eingespielt (${imp.status})`);
  const login2 = await fetch(`${s.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H },
    body: JSON.stringify({ name: 'chef', password: pw }) });
  const cookie2 = String(login2.headers.get('set-cookie') || '').split(';')[0];
  let fresh = null;
  await waitUntil(async () => {
    const list = await (await fetch(`${s.H}/api/backups`, { headers: { cookie: cookie2 } })).json();
    fresh = Array.isArray(list) ? list.find((b) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(b.name) && Date.parse(b.mtime) >= before - 1000) : null;
    return fresh;
  }, 50000, 250);
  ok(!!fresh, `nach dem Einspielen neues Nachtpaket ${fresh ? fresh.name : '(keins)'}`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
