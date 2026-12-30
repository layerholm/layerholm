// Reset access in the gateway (gateway/lib/reset-links.js, reset-redeem.js) as a real process: app commands, redeem link, single use, expiry, withdrawal,
// replacement by a new link, switch off, locked and deleted account, emergency lock, failed attempts, two-factor, log without token.
// Control check: the same paths against the real gateway 0d88cf96 (without the feature) fail.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { codeNow, newSecret } from '../layerholm/gateway/lib/totp.js';
import { toWire, fromWire, WIRE } from './wire-names.mjs';

const data = tempDir('lh-gateway-reset-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8'))[WIRE.key], 'hex');
const s = fromWire(await start(data));
/** Now in seconds. */
const NOW = () => Math.floor(Date.now() / 1000);
const HOUR = 3600;
const OLD_PW = 'Lila-Pinguin-Tanzt-77!';
const NEW_PW = 'Gruener-Tiger-Laeuft-55?';
let counter = 0;

/** Request to the guest port. */
async function guest(method, route, body, cookie = '', base = s.G) {
  const h = { 'X-Guest-Dialect': 'en2', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) };
  const r = await fetch(`${base}${route}`, { method, headers: h, body: body ? JSON.stringify(toWire(body)) : undefined });
  const text = await r.text();
  const session = /gateway_session=([a-f0-9]{64})/.exec(r.headers.get('set-cookie') || '')?.[0] || '';
  return { status: r.status, text, data: fromWire(text.startsWith('{') ? JSON.parse(text) : {}), cookie: session };
}
/** Command from the app (signed) to the internal port (default: the gateway of this test). */
const command = (kind, fields = {}, base = s.I, key = KEY) => sendCommand(base, key, ++counter, kind, toWire(fields));
/** Hash of a token, as the app sends it to the gateway. */
const hashOf = (t) => crypto.createHash('sha256').update(t).digest('hex');
/** New random token. */
const newToken = () => crypto.randomBytes(32).toString('base64url');

/** Create an invitation and redeem it; returns the cookie (and the backup codes if a second factor was set). */
async function account(name, ext, factor = null) {
  const t = newToken();
  await command('account_create_invitation', { token_hash: hashOf(t), name, ext_id: ext, validUntil: NOW() + HOUR, accountEnds: null, permanent: 1 });
  const body = factor ? { password: OLD_PW, secret: factor, code: codeNow(factor) } : { password: OLD_PW };
  const r = await guest('POST', `/api/public/invitation/${t}`, body);
  return { cookie: r.cookie, recovery: r.data.recovery || [], status: r.status };
}
/** Create a reset link (app command); returns token and response. */
async function link(ext, extra = {}) {
  const t = newToken();
  const a = await command('access_reset_create', { ext_id: ext, token_hash: hashOf(t), until: NOW() + 24 * HOUR, created_by: 'chef', ...extra });
  return { t, a };
}
/** Log in at the gateway. */
const login = (name, pw = OLD_PW, code) => guest('POST', '/api/auth/login', { name, password: pw, ...(code ? { code } : {}) });
/** Is the session still valid? */
const alive = async (cookie) => (await guest('GET', '/api/auth/state', undefined, cookie)).data.signedIn === true;
/** A query against the gateway's database (the connection is closed again right away). */
function query(sql, ...params) {
  const d = new DatabaseSync(path.join(data, 'gateway.db'), { readOnly: true });
  try { return d.prepare(sql).all(...params); } finally { d.close(); }
}

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  // ---- Switch off: no page, no route, no command, no notice ----
  const sw = await account('Anna', 201);
  ok(sw.status === 200, 'Konto Anna angelegt');
  const off = await command('access_reset_create', { ext_id: 201, token_hash: hashOf('x'.repeat(40)), until: NOW() + HOUR, created_by: 'chef' });
  ok(off.status === 409, `Schalter aus: der Befehl wird abgelehnt (${off.status})`);
  ok((await guest('GET', '/api/auth/info')).data.reset !== true, 'Schalter aus: die Anmeldeseite bekommt keinen Hinweis (info.reset)');
  ok((await guest('GET', `/api/public/reset/${newToken()}`)).status === 404 && (await guest('GET', `/reset/${newToken()}`)).status === 404, 'Schalter aus: weder Seite noch Route');
  ok((await command('access_reset_set', { enabled: 'yes' })).status === 400, 'Schalter: nur true oder false');
  ok((await command('access_reset_set', { enabled: true })).status === 200, 'Schalter an');
  ok((await guest('GET', '/api/auth/info')).data.reset === true, 'Schalter an: info.reset ist true');

  // ---- inputs of the command ----
  const bad = [{ token_hash: 'short' }, { until: NOW() - 5 }, { until: NOW() + 3 * 24 * HOUR }, { ext_id: 'x' }, { created_by: 'a\nb' }, { ext_id: 999 }];
  for (const b of bad) ok([400, 409].includes((await link(201, b)).a.status), `Befehl lehnt ab: ${JSON.stringify(b).slice(0, 50)}`);

  // ---- the whole way ----
  const l1 = await link(201);
  ok(l1.a.status === 200, 'Reset-Link angelegt');
  const row = query('SELECT * FROM reset_links WHERE token_hash = ?', hashOf(l1.t))[0];
  ok(row && row.created_by === 'chef' && row.ext_id === 201, 'Tabelle: nur der Hash, mit Ersteller');
  ok(!JSON.stringify(query('SELECT * FROM reset_links')).includes(l1.t), 'Der Token selbst steht nirgends in der Tabelle');
  ok((await login('Anna')).status === 200 && await alive(sw.cookie), 'Vor dem Einlösen gilt der alte Zugang unverändert (Anmeldung und Sitzung)');
  const g1 = await guest('GET', `/api/public/reset/${l1.t}`);
  ok(g1.status === 200 && g1.data.name === 'Anna' && typeof g1.data.secret === 'string' && g1.data.secondFactorRequired === false,
    'GET zeigt Namen und Vorschlag für den zweiten Faktor');
  ok((await guest('GET', `/reset/${l1.t}`)).status === 200, 'Die Seite /reset/<token> gibt es');
  // two-factor demanded from outside: reset link and invitation tell the page, also at home (optional there)
  await command('settings_set', { from_outside: true, protection: 'two_factor' });
  const tokenInvite = newToken();
  await command('account_create_invitation', { token_hash: hashOf(tokenInvite), name: 'Zora', ext_id: 299, validUntil: NOW() + HOUR, accountEnds: null, permanent: 1 });
  for (const route of [`/api/public/reset/${l1.t}`, `/api/public/invitation/${tokenInvite}`]) {
    const d = (await guest('GET', route)).data;
    ok(d.secondFactorOutside === true && d.secondFactorRequired === false, `Zu Hause: ${route.split('/')[3]} meldet „für unterwegs nötig“ (${JSON.stringify(d).slice(0, 90)})`);
  }
  await command('settings_set', { from_outside: false, protection: 'two_factor' });
  ok((await guest('POST', `/api/public/reset/${l1.t}`, { password: 'short' })).status === 400, 'Zu kurzes Passwort: 400, der Link bleibt gültig');
  ok((await login('Anna')).status === 200, 'Nach einem Fehlversuch gilt der alte Zugang weiter');
  const redeem = await guest('POST', `/api/public/reset/${l1.t}`, { password: NEW_PW });
  ok(redeem.status === 200 && redeem.cookie, 'Einlösen: neues Passwort, Gast ist angemeldet');
  ok((await login('Anna', OLD_PW)).status === 401, 'Altes Passwort gilt nicht mehr');
  ok(!(await alive(sw.cookie)), 'Alte Sitzung ist beendet');
  ok((await login('Anna', NEW_PW)).status === 200, 'Neues Passwort gilt');
  ok((await guest('POST', `/api/public/reset/${l1.t}`, { password: NEW_PW })).status === 404, 'Einmalig: derselbe Link ein zweites Mal gilt nicht');
  const events = query("SELECT kind, payload FROM events WHERE kind IN ('account_reset', 'account_changed') ORDER BY seq");
  ok(events.some((e) => e.kind === 'account_reset' && JSON.parse(String(e.payload)).ext_id === 201) && events.some((e) => e.kind === 'account_changed'),
    'Ereignisse account_reset und account_changed für die App');

  // ---- Expiry (time runs via valid_until; here set into the past via the database) ----
  const lx = await link(201);
  const w = new DatabaseSync(path.join(data, 'gateway.db'));
  w.prepare('UPDATE reset_links SET valid_until = ? WHERE token_hash = ?').run(NOW() - 1, hashOf(lx.t));
  w.close();
  ok((await guest('GET', `/api/public/reset/${lx.t}`)).status === 404 && (await guest('POST', `/api/public/reset/${lx.t}`, { password: NEW_PW })).status === 404,
    'Abgelaufen: GET und Einlösen gelten nicht');

  // ---- A new link replaces the old one; withdrawal ----
  const a1 = await link(201), a2 = await link(201);
  ok((await guest('GET', `/api/public/reset/${a1.t}`)).status === 404, 'Ein neuer Link macht den älteren ungültig');
  ok((await guest('GET', `/api/public/reset/${a2.t}`)).status === 200, 'Der neue Link gilt');
  ok((await command('access_reset_revoke', { ext_id: 201 })).status === 200 && (await guest('GET', `/api/public/reset/${a2.t}`)).status === 404,
    'Zurückgezogen: der Link gilt nicht mehr');

  // ---- A link belongs to one guest; invitation and reset are different ----
  const bob = await account('Bob', 202);
  const lb = await link(202);
  await guest('POST', `/api/public/reset/${lb.t}`, { password: NEW_PW });
  ok((await login('Bob', NEW_PW)).status === 200 && (await login('Anna', NEW_PW)).status === 200, 'Der Link von Bob ändert nur Bob');
  ok(bob.status === 200, 'Bob angelegt');
  const inv = newToken();
  await command('account_create_invitation', { token_hash: hashOf(inv), name: 'Cara', ext_id: 203, validUntil: NOW() + HOUR, accountEnds: null, permanent: 1 });
  ok((await guest('GET', `/api/public/reset/${inv}`)).status === 404, 'Ein Einladungslink ist kein Reset-Link');
  const lr = await link(201);
  ok((await guest('GET', `/api/public/invitation/${lr.t}`)).status === 404, 'Ein Reset-Link ist keine Einladung');

  // ---- Second factor: old one invalid, new one set; required from outside ----
  const sec = newSecret();
  const dora = await account('Dora', 204, sec);
  ok(dora.status === 200 && dora.recovery.length === 8, 'Dora mit zweitem Faktor und Ersatzcodes angelegt');
  const ld = await link(204);
  const sec2 = newSecret();
  const rd = await guest('POST', `/api/public/reset/${ld.t}`, { password: NEW_PW, secret: sec2, code: codeNow(sec2) });
  ok(rd.status === 200 && rd.data.recovery.length === 8, 'Zurücksetzen mit neuem Authenticator: neue Ersatzcodes');
  ok((await login('Dora', NEW_PW, dora.recovery[0])).status === 401, 'Alter Ersatzcode gilt nicht mehr');
  ok((await login('Dora', NEW_PW, codeNow(sec))).status === 401, 'Alter Authenticator gilt nicht mehr');
  ok((await login('Dora', NEW_PW, rd.data.recovery[0])).status === 200, 'Neuer Ersatzcode gilt');
  const le = await link(204);
  const none = await guest('POST', `/api/public/reset/${le.t}`, { password: NEW_PW });
  ok(none.status === 200 && (await login('Dora', NEW_PW)).status === 200, 'Ohne neuen zweiten Faktor (nicht Pflicht im Heimnetz): kein Faktor mehr, Anmeldung ohne Code');

  // ---- Locked, deleted ----
  const lc = await link(202);
  await command('account_block', { ext_id: 202 });
  ok((await guest('GET', `/api/public/reset/${lc.t}`)).status === 404, 'Gast gesperrt: sein Link gilt nicht mehr');
  await command('account_release', { ext_id: 202 });
  ok((await guest('GET', `/api/public/reset/${lc.t}`)).status === 404, 'Nach dem Freigeben kommt der Link nicht zurück');
  const ldel = await link(202);
  await command('account_delete', { ext_id: 202 });
  ok((await guest('GET', `/api/public/reset/${ldel.t}`)).status === 404 && query('SELECT COUNT(*) AS n FROM reset_links WHERE ext_id = 202')[0].n === 0,
    'Gast gelöscht: Link ungültig, Zeile weg');
  ok((await link(202)).a.status === 409, 'Für ein gelöschtes Konto gibt es keinen neuen Link');

  // ---- Emergency lock and switch off end open links ----
  const ln = await link(201);
  await command('access_reset_set', { enabled: false });
  ok((await guest('GET', `/api/public/reset/${ln.t}`)).status === 404 && (await guest('GET', '/api/auth/info')).data.reset !== true,
    'Schalter aus: Link gilt nicht, kein Hinweis');
  await command('access_reset_set', { enabled: true });
  ok((await guest('GET', `/api/public/reset/${ln.t}`)).status === 404, 'Schalter wieder an: der alte Link bleibt beendet');
  const lk = await link(204);
  const emergency = await command('emergency_lock', { on: true });
  ok(emergency.status === 200, 'Notfall-Sperre gesetzt');
  await command('emergency_lock', { on: false });
  ok((await guest('GET', `/api/public/reset/${lk.t}`)).status === 404, 'Notfall-Sperre: offener Reset-Link ist beendet (auch nach dem Aufheben)');

  // ---- Failed attempts: the same throttle as for the invitation ----
  let blocked = 0;
  for (let i = 0; i < 30; i++) if ((await guest('GET', `/api/public/reset/${newToken()}`)).status === 429) blocked++;
  ok(blocked > 0, 'Viele falsche Links von einer Adresse: die Bremse greift (429)');

  // ---- log: no token ----
  const logText = s.log();
  ok(!logText.includes(l1.t) && !logText.includes(lb.t) && !logText.includes(inv) && !logText.includes(NEW_PW) && !logText.includes(OLD_PW),
    'Dienstprotokoll: kein Token, kein Passwort');
  ok(/access_reset address=/.test(logText) && /access_link_created ext_id=/.test(logText) && !/created_by|chef/.test(logText),
    'Dienstprotokoll: Link erzeugt und eingelöst, ohne Kontonamen');
  const ipLog = JSON.stringify(query('SELECT * FROM ip_log'));
  ok(!ipLog.includes(l1.t), 'Adress-Protokoll: kein Token');
}
await s.stop();

// ---- Control check: the real gateway 0d88cf96 does not know the feature ----
const oldDir = extractCommit('0d88cf96', ['layerholm', 'gateway', 'server.js']);
if (!oldDir) ok(false, 'alte Pforte 0d88cf96 nicht zu holen');
else {
  const od = tempDir('lh-gateway-reset-old-');
  run(od, {}, '--create-key');
  const oldKey = Buffer.from(JSON.parse(fs.readFileSync(path.join(od, 'sync-key.json'), 'utf8'))[WIRE.key], 'hex');
  const o = fromWire(await start(od, {}, path.join(oldDir, 'layerholm', 'gateway')));
  if (!o.running) ok(false, `alte Pforte startet nicht: ${o.log()}`);
  else {
    const r = await sendCommand(o.I, oldKey, ++counter, 'access_reset_create', { ext_id: 1, token_hash: hashOf('y') }, 9); // the old gateway speaks protocol 9 only
    ok(r.status === 400 && /Unbekannter Befehl/.test(JSON.stringify(r)), `Gegenprobe: die alte Pforte antwortet 400 „Unbekannter Befehl“ (${r.status})`);
    const page = await guest('GET', `/reset/${newToken()}`, undefined, '', o.G);
    ok(page.status === 404 && (await guest('GET', `/api/public/reset/${newToken()}`, undefined, '', o.G)).status === 404,
      'Gegenprobe: die alte Pforte hat weder Seite noch Route');
    await o.stop();
  }
  fs.rmSync(od, { recursive: true, force: true });
}
fs.rmSync(data, { recursive: true, force: true });
