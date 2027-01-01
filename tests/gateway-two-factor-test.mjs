// Two-factor sign-in under "Mein Konto" (gateway/lib/two-factor.js) as a real process: state, set up, move to another device, switch off, new backup
// codes, every refusal, protection levels, other sessions, one use per code, brake, log without secrets. Control check: with the gateway before
// this change none of the routes exists.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { guestRequest, run, sendCommand, start, startWithKey } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { codeNow } from '../layerholm/gateway/lib/totp.js';
import { toWire } from './wire-names.mjs';

const { data, GATEWAY_KEY: KEY, s } = await startWithKey('lh-two-factor-');
/** Now in seconds. */
const NOW = () => Math.floor(Date.now() / 1000);
const PW = 'Lila-Pinguin-Tanzt-77!';
const WEAK = 'nurkleinbuchstaben';
let counter = 0;
const secrets = [];

/** Request to the guest port. */
const guest = guestRequest(s.G);
/** Status of a write that comes with other headers (a foreign site, not JSON). */
const foreign = async (what, cookie, head) => (await fetch(`${s.G}/api/auth/two-factor/${what}`, { method: 'POST', body: JSON.stringify({ password: PW }),
  headers: { 'Content-Type': 'application/json', Cookie: cookie, ...head } })).status;
/** Command of the app (signed). */
const command = (kind, fields = {}) => sendCommand(s.I, KEY, ++counter, kind, toWire(fields));
/** Query or change in the gateway database. */
function db(sql, ...params) {
  const d = new DatabaseSync(path.join(data, 'gateway.db'));
  try { return d.prepare(sql).all(...params); } finally { d.close(); }
}
/** Account row. */
const row = (name) => db('SELECT * FROM accounts WHERE name = ?', name)[0];
/** The next code of the authenticator counts again (instead of waiting 30 seconds). */
const fresh = (name) => db('UPDATE accounts SET totp_last = 0 WHERE name = ?', name);
/** Events for the app about this account. */
const events = (name) => db("SELECT COUNT(*) AS n FROM events WHERE kind = 'account_changed' AND account_id = ?", String(row(name).id))[0].n;
/** New guest; returns the session cookie. */
async function account(name, ext, password = PW) {
  const t = crypto.randomBytes(32).toString('base64url');
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(t).digest('hex'), name, ext_id: ext, validUntil: NOW() + 3600,
    accountEnds: null, permanent: 1 });
  return (await guest('POST', `/api/public/invitation/${t}`, { password })).cookie;
}
/** Sign in at the gateway. */
const login = (name, code, password = PW) => guest('POST', '/api/auth/login', { name, password, ...(code ? { code } : {}) });
/** Is the session still valid? */
const alive = async (cookie) => (await guest('GET', '/api/auth/state', undefined, cookie)).data.signed_in === true;
/** State of the second factor as the page reads it. */
const state = async (cookie) => (await guest('GET', '/api/auth/two-factor', undefined, cookie)).data;
/** One of the four writes. */
const act = (what, body, cookie) => guest('POST', `/api/auth/two-factor/${what}`, body, cookie);
/** Start and confirm a new key; returns both answers. */
async function setUp(cookie, extra = {}) {
  const a = await act('start', { password: PW, ...extra }, cookie);
  const b = a.status === 200 ? await act('confirm', { code: codeNow(a.data.secret) }, cookie) : null;
  if (a.data.secret) secrets.push(a.data.secret, ...(b?.data.recovery || []));
  return { a, b, secret: a.data.secret, recovery: b?.data.recovery || [] };
}

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  const own = await account('Anna', 301);
  const other = (await login('Anna')).cookie;

  // ---- protection of the routes ----
  ok((await guest('GET', '/api/auth/two-factor')).status === 401 && (await act('start', { password: PW })).status === 401
    && (await act('confirm', { code: '123456' })).status === 401 && (await act('off', { password: PW })).status === 401
    && (await act('recovery', { password: PW })).status === 401, 'Ohne Anmeldung: alle fünf Wege 401');
  for (const what of ['start', 'confirm', 'off', 'recovery']) {
    ok(await foreign(what, own, { Origin: 'https://fremd.example' }) === 403, `Fremde Herkunft: ${what} 403`);
    ok(await foreign(what, own, { 'Content-Type': 'text/plain' }) === 415, `Kein JSON: ${what} 415`);
  }
  const st = await state(own);
  ok(st.set_up === false && st.recovery_left === 0 && st.off_refused === '', `Stand: nicht eingerichtet (${JSON.stringify(st)})`);
  ok((await act('off', { password: PW }, own)).status === 409 && (await act('recovery', { password: PW }, own)).status === 409, 'Ohne Faktor: ausschalten und neue Codes 409');

  // ---- set up ----
  const before = JSON.stringify(row('Anna'));
  ok((await act('confirm', { code: '123456' }, own)).status === 409, 'Bestätigen ohne Anfang: 409');
  ok((await act('start', { password: 'wrong-wrong-1' }, own)).status === 401, 'Falsches Passwort: 401');
  const a = await act('start', { password: PW }, own);
  secrets.push(a.data.secret);
  ok(a.status === 200 && /^[A-Z2-7]{32}$/.test(a.data.secret) && a.data.uri.includes(a.data.secret) && a.data.qr.startsWith('<svg '), 'Anfang: Schlüssel, Link und QR-Code');
  ok(JSON.stringify(row('Anna')) === before && await alive(other), 'Vor der Bestätigung: Konto und Sitzungen unverändert');
  ok((await act('confirm', { code: codeNow(a.data.secret) }, other)).status === 409, 'Eine andere Sitzung kann den Anfang nicht bestätigen');
  ok((await act('confirm', { code: '000000x' }, own)).status === 400 && !row('Anna').totp_secret, 'Falscher Code: 400, nichts geändert');
  const n0 = events('Anna');
  const code1 = codeNow(a.data.secret);
  const b = await act('confirm', { code: code1 }, own);
  secrets.push(...b.data.recovery || []);
  ok(b.status === 200 && b.data.recovery.length === 8 && b.data.others_signed_out === 1, 'Bestätigt: 8 Ersatzcodes, eine andere Sitzung beendet');
  ok(row('Anna').totp_secret === a.data.secret && await alive(own) && !(await alive(other)), 'Schlüssel gilt, eigene Sitzung bleibt, andere endet');
  ok(db('SELECT mfa FROM sessions WHERE account_id = ?', row('Anna').id).every((x) => x.mfa === 1), 'Eigene Sitzung zählt als mit Zwei-Faktor');
  ok(events('Anna') === n0 + 1, 'Die App bekommt account_changed');
  ok((await act('confirm', { code: code1 }, own)).status === 409, 'Ein zweites Bestätigen gibt es nicht');
  ok((await login('Anna')).status === 401 && (await login('Anna', code1)).status === 401, 'Ohne Code nicht, und der Code der Einrichtung gilt nur einmal');
  const st1 = await state(own);
  ok(st1.set_up === true && st1.recovery_left === 8 && !JSON.stringify(st1).includes(a.data.secret), 'Stand: eingerichtet, 8 Codes, ohne Geheimnis');

  // ---- move to another device ----
  ok((await act('start', { password: PW }, own)).data.code_needed === true, 'Wechsel ohne aktuellen Code: abgelehnt');
  ok((await act('start', { password: PW, code: '000000' }, own)).status === 401, 'Wechsel mit falschem Code: 401');
  fresh('Anna');
  const cur = codeNow(a.data.secret);
  const m = await act('start', { password: PW, code: cur }, own);
  secrets.push(m.data.secret);
  ok(m.status === 200 && m.data.secret !== a.data.secret && row('Anna').totp_secret === a.data.secret, 'Wechsel begonnen, der alte Schlüssel gilt noch');
  ok((await act('start', { password: PW, code: cur }, own)).status === 401, 'Derselbe Code zählt nicht zweimal');
  const m2 = await act('start', { password: PW, code: b.data.recovery[0] }, own);
  secrets.push(m2.data.secret);
  ok(m2.status === 200 && (await state(own)).recovery_left === 7, 'Wechsel mit Ersatzcode, er ist verbraucht');
  ok((await act('start', { password: PW, code: b.data.recovery[0] }, own)).status === 401, 'Verbrauchter Ersatzcode: 401');
  const other2 = (await login('Anna', b.data.recovery[1])).cookie;
  const c = await act('confirm', { code: codeNow(m2.data.secret) }, own);
  secrets.push(...c.data.recovery || []);
  ok(c.status === 200 && c.data.others_signed_out === 1 && !(await alive(other2)) && await alive(own), 'Gewechselt: andere Sitzung endet');
  fresh('Anna');
  ok((await login('Anna', codeNow(a.data.secret))).status === 401 && (await login('Anna', b.data.recovery[2])).status === 401, 'Alter Schlüssel und alte Codes gelten nicht mehr');
  ok((await login('Anna', codeNow(m2.data.secret))).status === 200, 'Neuer Schlüssel gilt');

  // ---- new backup codes ----
  const other3 = (await login('Anna', c.data.recovery[0])).cookie;
  ok((await act('recovery', { password: PW }, own)).status === 401 && (await act('recovery', { password: 'wrong-wrong-1', code: c.data.recovery[1] }, own)).status === 401,
    'Neue Codes brauchen Passwort und Code');
  const r = await act('recovery', { password: PW, code: c.data.recovery[1] }, own);
  secrets.push(...r.data.recovery || []);
  ok(r.status === 200 && r.data.recovery.length === 8 && (await state(own)).recovery_left === 8, 'Neue Ersatzcodes');
  ok(await alive(other3), 'Neue Codes beenden keine Sitzung');
  ok((await login('Anna', c.data.recovery[2])).status === 401 && (await login('Anna', r.data.recovery[0])).status === 200, 'Alte Codes aus, neue an');

  // ---- switch off ----
  const n1 = events('Anna');
  ok((await act('off', { password: PW }, own)).status === 401 && (await act('off', { password: 'wrong-wrong-1', code: r.data.recovery[1] }, own)).status === 401
    && row('Anna').totp_secret, 'Ausschalten braucht Passwort und Code');
  const off = await act('off', { password: PW, code: r.data.recovery[1] }, own);
  ok(off.status === 200 && !row('Anna').totp_secret && row('Anna').recovery_hashes === '[]' && !(await alive(other3)) && await alive(own),
    'Ausgeschaltet: Schlüssel und Codes weg, andere Sitzung endet');
  // two messages: the backup code is used up, then the second factor is off
  ok(events('Anna') === n1 + 2 && db('SELECT mfa FROM sessions WHERE account_id = ?', row('Anna').id).every((x) => x.mfa === 0), 'App bekommt den Stand, Sitzung ohne Zwei-Faktor');
  ok((await login('Anna')).status === 200, 'Anmeldung ohne Code');

  // ---- protection level two_factor: no switching off, moving works ----
  const ben = await account('Ben', 302);
  const bs = await setUp(ben);
  await command('settings_set', { from_outside: true, protection: 'two_factor' });
  const sb = await state(ben);
  ok(/verlangt die Zwei-Faktor-Anmeldung/.test(sb.off_refused), 'two_factor: ein Satz, warum es kein Ausschalten gibt');
  const no = await act('off', { password: PW, code: bs.recovery[0] }, ben);
  ok(no.status === 403 && row('Ben').totp_secret === bs.secret && (await state(ben)).recovery_left === 8, 'two_factor: Server lehnt ab, Code bleibt unverbraucht');
  ok((await setUp(ben, { code: bs.recovery[1] })).b?.status === 200, 'two_factor: Wechsel geht');

  // ---- protection level strong_password ----
  await command('settings_set', { from_outside: true, protection: 'strong_password' });
  const cleo = await account('Cleo', 303, WEAK);
  const k = await act('start', { password: WEAK }, cleo);
  const kc = await act('confirm', { code: codeNow(k.data.secret) }, cleo);
  secrets.push(k.data.secret, ...kc.data.recovery);
  ok(/starkes Passwort/.test((await state(cleo)).off_refused), 'strong_password mit schwachem Passwort: vorher gesagt');
  ok((await act('off', { password: WEAK, code: kc.data.recovery[0] }, cleo)).status === 403 && row('Cleo').totp_secret, 'strong_password mit schwachem Passwort: abgelehnt');
  ok((await guest('POST', '/api/auth/password', { old_password: WEAK, new_password: PW }, cleo)).status === 200 && (await state(cleo)).off_refused === '',
    'Nach dem starken Passwort: erlaubt');
  ok((await act('off', { password: PW, code: kc.data.recovery[0] }, cleo)).status === 200, 'Ausgeschaltet');
  await command('settings_set', { from_outside: false, protection: 'strong_password' });

  // ---- brake: wrong codes, a right password does not reset it ----
  const dan = await account('Dan', 304);
  const ds = await setUp(dan);
  for (let i = 0; i < 5; i++) {
    await act('off', { password: PW, code: '000000' }, dan);
    await guest('POST', '/api/auth/password', { old_password: PW, new_password: 'short' }, dan); // right password: resets the password counter only
  }
  ok((await act('off', { password: PW, code: ds.recovery[0] }, dan)).status === 429 && row('Dan').totp_secret === ds.secret, 'Nach 5 falschen Codes: 429');
  const eva = await account('Eva', 305);
  for (let i = 0; i < 5; i++) await act('start', { password: 'wrong-wrong-1' }, eva);
  ok((await act('start', { password: PW }, eva)).status === 429, 'Nach 5 falschen Passwörtern: 429');
  const fia = await account('Fia', 306);
  await act('start', { password: PW }, fia);
  for (let i = 0; i < 5; i++) await act('confirm', { code: 'x' }, fia);
  ok((await act('confirm', { code: '000000' }, fia)).status === 429, 'Nach 5 falschen ersten Codes: 429');

  // ---- disclosure and log ----
  const info = await guest('GET', '/api/auth/data-access', undefined, ben);
  ok(info.data.gateway.account.two_factor_set_up === true && info.data.gateway.account.recovery_codes === 8, 'Auskunft: eingerichtet, Zahl der Codes');
  const log = s.log();
  ok(secrets.filter(Boolean).every((x) => !log.includes(x)) && !log.includes(PW), 'Dienstprotokoll: kein Schlüssel, kein Ersatzcode, kein Passwort');
  ok(/two_factor_set_up ext_id=301/.test(log) && /two_factor_moved/.test(log) && /two_factor_off/.test(log) && /recovery_codes_renewed/.test(log), 'Vorgänge stehen im Protokoll');
}
await s.stop();

// ---- control check: the gateway before this change has none of the routes ----
const oldDir = extractCommit('6b8d5311b', ['layerholm', 'gateway', 'server.js']);
if (!oldDir) ok(false, 'alte Pforte 6b8d5311b nicht zu holen');
else {
  const od = tempDir('lh-two-factor-old-');
  run(od, {}, '--create-key');
  const o = await start(od, {}, path.join(oldDir, 'layerholm', 'gateway'));
  /** Request to the old gateway. */
  const old = guestRequest(o.G);
  const route = (await old('GET', '/api/auth/two-factor')).status;
  ok(o.running && route === 404 && (await old('GET', '/guest-two-factor.js')).status === 404, 'Gegenprobe: die alte Pforte kennt weder Weg noch Skript');
  await o.stop();
  fs.rmSync(od, { recursive: true, force: true });
}
fs.rmSync(data, { recursive: true, force: true });
