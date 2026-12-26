// Set-up code (decision 15.12.2026, finding s12d3-3): before the first account every set-up route needs the code from the data folder.
// Covers: file and log line, rights of the file, all routes without / with wrong / with the right code, reuse over a restart, removal
// after the first account, a new code after the accounts are gone, the switch LAYERHOLM_SETUP_CODE=0 and the limit of wrong tries.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, waitUntil } from './helpers.mjs';
import { localHour } from './local-day.mjs';

const ON = { LAYERHOLM_SETUP_CODE: '1' };
const FORMAT = /^[2-9A-HJKMN-Z]{4}-[2-9A-HJKMN-Z]{4}-[2-9A-HJKMN-Z]{4}$/;
/** @param {string} dir @returns {string} the code in the file ('' = none) */
function codeIn(dir) {
  const file = path.join(dir, 'setup-code.txt');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
}

/**
 * One request in the shape the browser sends.
 * @param {{ H: string }} s server
 * @param {string} method
 * @param {string} route path below /api/
 * @param {{ code?: string, body?: unknown, raw?: Buffer }} [opt] code = value of X-Setup-Code
 * @returns {Promise<{ status: number, body: any }>}
 */
async function api(s, method, route, { code, body, raw } = {}) {
  const type = raw ? 'application/octet-stream' : 'application/json';
  const headers = { origin: s.H, 'content-type': type, ...(code ? { 'x-setup-code': code } : {}) };
  const r = await fetch(`${s.H}/api/${route}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}

/**
 * Call every set-up route.
 * @param {Awaited<ReturnType<typeof startServer>>} s
 * @param {string|undefined} code
 * @returns {Promise<Record<string, number>>} status of every set-up route
 */
async function setupRoutes(s, code) {
  const out = {};
  out['auth/setup'] = (await api(s, 'POST', 'auth/setup', { code, body: { name: '', password: 'x' } })).status; // invalid name: only reached with the code
  out['nas/list'] = (await api(s, 'POST', 'migration/nas/list', { code, body: { local: true } })).status;
  out['nas/restore'] = (await api(s, 'POST', 'migration/nas/restore', { code, body: { local: true, name: 'nope.tar', kind: 'night' } })).status;
  out['import'] = (await api(s, 'POST', 'migration/import', { code, raw: Buffer.from('not a package') })).status;
  out['ha-copy GET'] = (await api(s, 'GET', 'migration/ha-copy', { code })).status;
  out['ha-copy POST'] = (await api(s, 'POST', 'migration/ha-copy', { code, body: {} })).status;
  return out;
}

// ---- 1. duty on: file, format, log line, rights, state ----
const s = await startServer({ env: ON });
try {
  const code = codeIn(s.data);
  ok(FORMAT.test(code), `code file exists and has the form XXXX-XXXX-XXXX without look-alikes (${code ? 'ok' : 'missing'})`);
  ok(s.log().includes(code) && /Einrichtungscode/.test(s.log()), 'the start log names the code in one line');
  ok((await api(s, 'GET', 'auth/state')).body.setup_code === true, 'GET auth/state reports that a code is needed');
  if (process.platform === 'win32') {
    const file = path.join(s.data, 'setup-code.txt');
    const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
    const acl = execFileSync(icacls, [file], { timeout: 300000, encoding: 'utf8' }).split(file).join(''); // without the path (it may contain \Users\)
    ok(!/\(I\)/.test(acl) && !/Everyone|\\Users|\\Benutzer|Authenticated/i.test(acl), 'Windows: no inherited rights, no Users/Everyone entry on the code file');
    ok(/S-1-5-18|SYSTEM/i.test(acl) && /Administrators|Administratoren|S-1-5-32-544/i.test(acl), 'Windows: SYSTEM and administrators keep access');
  } else {
    ok((fs.statSync(path.join(s.data, 'setup-code.txt')).mode & 0o777) === 0o600, 'the code file has mode 0600');
  }

  // The server writes its first backup (.tmp, then rename) into backups/ right after the start, and the list routes below read that folder. On a slower
  // disk (Linux test container) the calls overlapped with it. Wait until it has settled; the listing itself also tolerates a vanishing entry (network-target.js).
  const backups = path.join(s.data, 'backups');
  // The server takes the start backup only from 03:00 in the display zone (TZ_DISPLAY, default Europe/Berlin; BACKUP_FROM_HOUR in
  // lib/backup/backups.js). Between 00:00 and 02:59 there is
  // none to wait for, and demanding one made this test fail every night in that window. The server and this process read the same clock
  // (the preload tests/fake-clock.mjs moves both) and the same zone (localHour), whatever TZ the process has (Docker: UTC).
  const startBackupDue = localHour() >= 3;
  /** @returns {boolean} the start backup exists (when one is due) and no work file is left */
  const settled = () => {
    const names = fs.readdirSync(backups);
    return (!startBackupDue || names.some((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n))) && !names.some((n) => n.startsWith('.') || n.endsWith('.tmp'));
  };
  ok(await waitUntil(settled, 20000), `the start backup is written (from 03:00) and no work file is left in backups/ (${fs.readdirSync(backups).join(', ')})`);
  // Before 03:00 in the display zone there must be NO start backup, also when the process itself runs on another zone (TZ=UTC in Docker:
  // at 23:30 UTC it is 00:30 in Berlin; the 03:00 rule once read the process hour, 23, and wrote the backup at midnight, Berlin time).
  if (!startBackupDue) {
    const early = await waitUntil(() => fs.readdirSync(backups).some((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n)), 3000);
    ok(!early, `no start backup before 03:00 in the display zone (${fs.readdirSync(backups).join(', ')})`);
  }

  // ---- 2. every route: without code and with a wrong code 403, with the code it goes on ----
  const without = await setupRoutes(s, undefined);
  ok(Object.values(without).every((st) => st === 403), `without code: 403 on every set-up route ${JSON.stringify(without)}`);
  // n12d3b-3: a GET on the POST-only list route is no set-up route; it falls through to the generic gate (401). It must not leak anything, and the real route (POST) says 403.
  const wrongMethod = await api(s, 'GET', 'migration/nas/list', {});
  ok(wrongMethod.status === 401 && !Array.isArray(wrongMethod.body), `GET on the POST-only list route stays closed (${wrongMethod.status})`);
  const wrong = await setupRoutes(s, 'AAAA-BBBB-CCCC');
  ok(Object.values(wrong).every((st) => st === 403), `wrong code: 403 on every set-up route ${JSON.stringify(wrong)}`);
  const msg = (await api(s, 'POST', 'auth/setup', { body: { name: 'chef', password: 'secret-secret' } })).body.error || '';
  ok(/Einrichtungscode/.test(msg), `the 403 says what is missing: ${msg}`);
  const typed = code.toLowerCase().replace(/-/g, ' ');
  const withCode = await setupRoutes(s, typed);
  ok(Object.values(withCode).every((st) => st !== 403 && st !== 429), `right code (typed lower case, spaces): no route answers 403 ${JSON.stringify(withCode)}`);
  const listed = await api(s, 'POST', 'migration/nas/list', { code, body: { local: true } });
  ok(listed.status === 200 && Array.isArray(listed.body), `with the code the local backups are listed (${listed.status} ${JSON.stringify(listed.body).slice(0, 100)})`);
  ok((await api(s, 'POST', 'auth/setup-code', { code })).body.ok === true, 'POST auth/setup-code confirms the right code');
  ok((await api(s, 'POST', 'auth/setup-code', { code: 'AAAA-BBBB-CCCC' })).status === 403, 'POST auth/setup-code refuses a wrong code');

  // ---- 3. reuse over a restart ----
  const again = await s.restartServer(ON);
  try {
    ok(codeIn(again.data) === code, 'the same code after a restart without an account');
    ok(again.log().includes(code), 'the log names it again');
    // ---- 4. first account: the code goes ----
    const made = await api(again, 'POST', 'auth/setup', { code, body: { name: 'chef', password: 'secret-secret' } });
    ok(made.status === 200, `first account with the code (${made.status})`);
    ok(codeIn(again.data) === '' && !fs.existsSync(path.join(again.data, 'setup-code.txt')), 'the code file is gone after the first account');
    ok((await api(again, 'GET', 'auth/state')).body.setup_code === undefined, 'auth/state no longer asks for a code');
    ok((await api(again, 'POST', 'migration/nas/list', { body: { local: true } })).status === 401, 'without a login the set-up routes are closed for good (401, no 403 hint)');
    // ---- 5. accounts gone (password reset): a NEW code at the next start ----
  } finally { await again.stop(); }
} finally { await s.stop(); }

// ---- 6. new code after the accounts are removed (data kept) ----
{
  const first = await startServer({ env: ON, keepData: true });
  const data = first.data;
  await api(first, 'POST', 'auth/setup', { code: codeIn(data), body: { name: 'chef', password: 'secret-secret' } });
  await first.stop();
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  db.exec('DELETE FROM sessions; DELETE FROM users;');
  db.close();
  const second = await startServer({ env: ON, data });
  try {
    ok(FORMAT.test(codeIn(data)), 'accounts removed: the next start writes a new code');
    ok((await api(second, 'POST', 'auth/setup', { body: { name: 'chef', password: 'secret-secret' } })).status === 403, 'and the set-up is locked again without it');
  } finally { await second.stop(); }
}

// ---- 7. switch off ----
{
  const off = await startServer({ env: { LAYERHOLM_SETUP_CODE: '0' }, keepData: true });
  try {
    ok(codeIn(off.data) === '' && !/Einrichtungscode/.test(off.log()), 'LAYERHOLM_SETUP_CODE=0: no file, no log line');
    ok((await api(off, 'GET', 'auth/state')).body.setup_code === false, 'auth/state says no code is needed');
    ok((await api(off, 'POST', 'migration/nas/list', { body: { local: true } })).status === 200, 'LAYERHOLM_SETUP_CODE=0: set-up routes work without a code');
    fs.writeFileSync(path.join(off.data, 'setup-code.txt'), 'ABCD-EFGH-JKMN\n');
    const made = await api(off, 'POST', 'auth/setup', { body: { name: 'chef', password: 'secret-secret' } });
    ok(made.status === 200, `LAYERHOLM_SETUP_CODE=0: first account without a code (${made.status})`);
    ok(codeIn(off.data) === '', 'a stale code file is removed');
  } finally { await off.stop(); }
}

// ---- 8. limit of wrong tries ----
{
  const lim = await startServer({ env: ON });
  try {
    const code = codeIn(lim.data);
    const results = [];
    for (let i = 0; i < 10; i++) results.push((await api(lim, 'POST', 'auth/setup-code', { code: `ZZZZ-ZZZZ-ZZ${i}Z` })).status);
    ok(results.slice(0, 8).every((x) => x === 403) && results.slice(8).every((x) => x === 429), `8 wrong codes are answered 403, then 429 ${JSON.stringify(results)}`);
    const wrong = await api(lim, 'POST', 'auth/setup', { code: 'ZZZZ-ZZZZ-ZZZZ', body: { name: 'chef', password: 'secret-secret' } });
    ok(wrong.status === 429 && /Minute/.test(wrong.body.error), `a wrong code waits while locked (${wrong.status}: ${wrong.body.error})`);
    const right = await api(lim, 'POST', 'auth/setup', { code, body: { name: 'chef', password: 'secret-secret' } });
    ok(right.status === 429, `the right code waits too while its own address is locked (${right.status})`);
  } finally { await lim.stop(); }
}
