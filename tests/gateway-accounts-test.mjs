// Guest gateway M2 as a real process: redeem invitation, log in, sessions, throttle, two-factor, backup codes, app commands
// (lock, unlock, extend, delete), access from outside, protection against foreign sites, account capsule. Only 127.0.0.1.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start, sync } from './gateway-helpers.mjs';
import { codeNow, newSecret } from '../layerholm/gateway/lib/totp.js';

const data = tempDir('lh-gateway-accounts-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
const s = await start(data);
// second gateway on the same database: with a registered proxy (the test itself is the proxy on 127.0.0.1) and one with an exception for HTTP from outside
const shared = { NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${new URL('shared-folder-preload.mjs', import.meta.url).href}` };
const px = await start(data, { ...shared, GATEWAY_PROXY: '1' });
const hx = await start(data, { ...shared, GATEWAY_PROXY: '1', GATEWAY_ALLOW_HTTP_FROM_OUTSIDE: '1' });
/** Now in seconds. */
const NOW = () => Math.floor(Date.now() / 1000);
const STRONG = 'Lila-Pinguin-Tanzt-77!';
let counter = 0;

/** Request to the guest port; cookie and extra headers optional. */
async function guest(method, route, body, cookie = '', head = {}, base = s.G) {
  const h = { 'X-Guest-Dialect': 'en2', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...head };
  const r = await fetch(`${base}${route}`, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  const set = r.headers.get('set-cookie') || '';
  return { status: r.status, text, data: text.startsWith('{') ? JSON.parse(text) : {}, cookie: /gateway_session=([a-f0-9]{64})/.exec(set)?.[0] || '', set };
}

/** Command from the app (signed) to the internal port. */
function command(kind, fields = {}) {
  return sendCommand(s.I, KEY, ++counter, kind, fields);
}

/** Create an invitation; returns the plaintext key of the link. */
async function invitation(name, ext, extra = {}) {
  const token = crypto.randomBytes(18).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await command('account_create_invitation', { token_hash: hash, name, ext_id: ext, valid_until: NOW() + 3600, account_expires_at: null, permanent: 0, ...extra });
  return token;
}

/** Create an account (redeem invitation) and return the cookie. */
async function account(name, ext, body = { password: STRONG }) {
  const t = await invitation(name, ext);
  return guest('POST', `/api/public/invitation/${t}`, body);
}

if (!s.running || !px.running || !hx.running) ok(false, `Pforte startet nicht: ${s.log()}${px.log()}${hx.log()}`);
else {
  // ---- invitation ----
  const t1 = await invitation('Anna', 101);
  const g = await guest('GET', `/api/public/invitation/${t1}`);
  ok(g.status === 200 && g.data.name === 'Anna' && typeof g.data.secret === 'string', 'Einladung: GET zeigt den Namen und einen Vorschlag für den zweiten Faktor');
  const wrong = await guest('GET', '/api/public/invitation/nosuchthing0123456789');
  ok(wrong.status === 404 && /gilt nicht mehr/.test(wrong.text), 'Falsche Einladung: 404 mit neutralem Text');
  const short = await guest('POST', `/api/public/invitation/${t1}`, { password: 'short' });
  ok(short.status === 400 && (await guest('GET', `/api/public/invitation/${t1}`)).status === 200, 'Zu kurzes Passwort: 400, Einladung bleibt gültig');
  const an = await guest('POST', `/api/public/invitation/${t1}`, { password: STRONG });
  ok(an.status === 200 && an.cookie !== '', 'Einlösen: Konto angelegt und angemeldet');
  ok(/HttpOnly/.test(an.set) && /SameSite=Strict/.test(an.set), 'Cookie: HttpOnly und SameSite=Strict');
  const shut = await guest('GET', '/api/auth/state', null, an.cookie);
  ok(shut.data.signed_in === true && shut.data.name === 'Anna', 'Zustand: angemeldet als Anna');
  const repeated = await guest('POST', `/api/public/invitation/${t1}`, { password: STRONG });
  ok(repeated.status === 404 && repeated.text === wrong.text, 'Benutzte Einladung: gleiche neutrale Antwort wie bei einer falschen (Wiederholung)');
  const ev = JSON.parse((await sync(s.I, KEY)).text);
  const created = ev.events.find((e) => e.kind === 'account_created');
  ok(created && JSON.parse(created.payload).ext_id === 101 && !/scrypt|secret|pass/i.test(created.payload), 'Ereignis konto_angelegt ohne Geheimnisse');
  const again = await command('account_create_invitation', { token_hash: '0'.repeat(64), name: 'Doppelt', ext_id: 5, valid_until: NOW() + 60,
    account_expires_at: null, permanent: 0 });
  ok(again.status === 200 && again.data.ok, 'Befehl mit neuer ID wird ausgeführt');

  // ---- login and throttle ----
  await guest('POST', '/api/auth/logout', {}, an.cookie);
  ok((await guest('GET', '/api/auth/state', null, an.cookie)).data.signed_in === false, 'Abmelden beendet die Sitzung auch in der Datenbank');
  const l1 = await guest('POST', '/api/auth/login', { name: 'anna', password: STRONG });
  ok(l1.status === 200, 'Anmelden: Name ohne Beachtung der Groß-/Kleinschreibung');
  const f1 = await guest('POST', '/api/auth/login', { name: 'Anna', password: 'wrong-wrong' });
  const f2 = await guest('POST', '/api/auth/login', { name: 'Niemand', password: 'wrong-wrong' });
  ok(f1.status === 401 && f1.text === f2.text, 'Falsches Passwort und unbekannter Name: gleiche Antwort');
  for (let i = 0; i < 4; i++) await guest('POST', '/api/auth/login', { name: 'Anna', password: 'wrong-wrong' });
  const locked = await guest('POST', '/api/auth/login', { name: 'Anna', password: STRONG });
  ok(locked.status === 429, 'Bremse: nach fünf Fehlversuchen auch mit richtigem Passwort 429');
  for (let i = 0; i < 5; i++) await guest('POST', '/api/auth/login', { name: 'Gibtsnicht', password: 'x'.repeat(10) });
  ok((await guest('POST', '/api/auth/login', { name: 'Gibtsnicht', password: 'x'.repeat(10) })).status === 429, 'Bremse gilt auch für Namen, die es nicht gibt');

  // ---- two-factor and backup codes ----
  const secret = newSecret();
  const t2 = await invitation('Bert', 102);
  const wrongCode = await guest('POST', `/api/public/invitation/${t2}`, { password: STRONG, secret: secret, code: '000000' });
  ok(wrongCode.status === 400, 'Einladung mit falschem Code: 400, kein Konto');
  for (const broken of ['ab', 'abcdefghijklmnop', 'A'.repeat(65), 'ABC!ABC!ABC!ABC!', 123]) {
    const r = await guest('POST', `/api/public/invitation/${t2}`, { password: STRONG, secret: broken, code: '000000' });
    ok(r.status === 400 && /keine gültige Form/.test(r.text), `Einladung mit Geheimnis „${String(broken).slice(0, 12)}“ in falscher Form: 400 mit klarem Text (f2d2-1)`);
  }
  // A single code for redeeming and repeating: the real clock must not cross a 30-second boundary in between (f10-05)
  const code1 = codeNow(secret);
  const withValue = await guest('POST', `/api/public/invitation/${t2}`, { password: STRONG, secret: secret, code: code1 });
  ok(withValue.status === 200 && withValue.data.recovery.length === 8, 'Einladung mit richtigem Code: Konto und acht Ersatzcodes');
  const withoutCode = await guest('POST', '/api/auth/login', { name: 'Bert', password: STRONG });
  ok(withoutCode.status === 401 && withoutCode.data.code_needed === true, 'Anmelden ohne Code: der Code wird verlangt');
  const sameCode = await guest('POST', '/api/auth/login', { name: 'Bert', password: STRONG, code: code1 });
  ok(sameCode.status === 401, 'Derselbe Zeitschritt zählt nur einmal (Wiederholung abgelehnt)');
  const replacement = await guest('POST', '/api/auth/login', { name: 'Bert', password: STRONG, code: withValue.data.recovery[0] });
  ok(replacement.status === 200, 'Ersatzcode meldet an');
  ok((await guest('POST', '/api/auth/login', { name: 'Bert', password: STRONG, code: withValue.data.recovery[0] })).status === 401, 'Ersatzcode gilt nur einmal');

  // ---- commands of the app ----
  const c = await account('Clara', 103);
  ok((await guest('GET', '/api/auth/state', null, c.cookie)).data.signed_in === true, 'Clara angemeldet');
  const sp = await command('account_block', { ext_id: 103 });
  ok(sp.data.result.blocked === 1 && sp.data.result.sessions === 1, 'Sperren: Konto gesperrt, Sitzung beendet');
  ok((await guest('GET', '/api/auth/state', null, c.cookie)).data.signed_in === false, 'Gesperrtes Konto: bisherige Sitzung gilt nicht mehr');
  ok((await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG })).status === 401, 'Gesperrtes Konto: Anmelden scheitert mit der Standardmeldung');
  await command('account_release', { ext_id: 103 });
  ok((await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG })).status === 200, 'Freigeben: Anmelden geht wieder');
  await command('account_extend', { ext_id: 103, expires_at: NOW() - 10 });
  ok((await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG })).status === 401, 'Abgelaufenes Konto: Anmelden scheitert');
  await command('account_permanent', { ext_id: 103, permanent: true });
  ok((await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG })).status === 200, 'Dauerhaft: abgelaufene Frist zählt nicht');
  await command('account_permanent', { ext_id: 103, permanent: false });
  await command('account_extend', { ext_id: 103, expires_at: NOW() + 3600 });
  const d = await account('Dora', 104);
  const lo = await command('account_delete', { ext_id: 104 });
  ok(lo.data.result.accounts === 1 && lo.data.result.sessions === 1, 'Löschen: Konto und Sitzung entfernt, Zähler stimmen');
  ok((await guest('GET', '/api/auth/state', null, d.cookie)).data.signed_in === false, 'Gelöschtes Konto: Sitzung ungültig');
  const eid = `fest-${crypto.randomBytes(6).toString('hex')}`;
  const b1 = await sync(s.I, KEY, '/sync/command', { httpMethod: 'POST', payload: JSON.stringify({ command_id: eid, kind: 'account_block', ext_id: 103 }) });
  const b2 = await sync(s.I, KEY, '/sync/command', { httpMethod: 'POST', payload: JSON.stringify({ command_id: eid, kind: 'account_block', ext_id: 103 }) });
  ok(JSON.parse(b1.text).repeated === false && JSON.parse(b2.text).repeated === true, 'Befehl mit gleicher ID wirkt nur einmal');
  await command('account_release', { ext_id: 103 });
  const invalid = [await command('no-such', {}), await command('account_block', { ext_id: 'x' }),
    await command('account_create_invitation', { token_hash: 'short', name: 'X', ext_id: 1, valid_until: 1 }),
    await command('settings_set', { protection: 'any', from_outside: true })];
  ok(invalid.every((u) => u.status === 400), 'Unbekannte Befehle und ungültige Felder: 400');
  const withoutId = await sync(s.I, KEY, '/sync/command', { httpMethod: 'POST', payload: JSON.stringify({ kind: 'account_block', ext_id: 103 }) });
  ok(withoutId.status === 400, 'Befehl ohne befehl_id: 400');

  // ---- Access from outside ----
  const outside = { 'X-Forwarded-For': '8.8.8.8', 'X-Forwarded-Proto': 'https' };
  const a0 = await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG }, '', outside, px.G);
  ok(a0.status === 403, 'Von außen (Standard aus): Anmelden abgelehnt');
  await command('settings_set', { protection: 'two_factor', from_outside: true });
  ok((await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG }, '', outside, px.G)).status === 403, 'Von außen ohne Zwei-Faktor im Konto: abgelehnt');
  const ba = await guest('POST', '/api/auth/login', { name: 'Bert', password: STRONG, code: withValue.data.recovery[1] }, '', outside, px.G);
  ok(ba.status === 200 && /Secure/.test(ba.set), 'Von außen mit Zwei-Faktor über https: Anmelden geht, Cookie mit Secure');
  const insideSeat = (await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG })).cookie;
  ok((await guest('GET', '/api/auth/state', null, insideSeat, outside, px.G)).data.signed_in === false, 'Eine Heimnetz-Sitzung gilt von außen nicht');
  await command('settings_set', { protection: 'none', from_outside: false });

  // ---- protection against foreign pages ----
  const raw = await fetch(`${s.G}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
  ok(raw.status === 415, 'Schreibzugriff ohne JSON: 415');
  const foreign = await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG }, '', { Origin: 'https://boese.example' });
  ok(foreign.status === 403, 'Schreibzugriff mit fremdem Origin: 403');
  // f10-06: Origin "null" (sandbox, file) and unreadable values caused a 500 through the address parser
  for (const o of ['null', 'kein url', '']) {
    const r = await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG }, '', { Origin: o });
    ok(r.status === 403, `Origin "${o}": 403 statt 500 (${r.status})`);
  }
  ok((await guest('GET', '/api/auth/state')).status < 500, 'Pforte läuft nach den Probeanfragen weiter');

  // ---- Change password, delete account, capsule ----
  const e = await account('Emil', 105);
  const pf = await guest('POST', '/api/auth/password', { old_password: 'wrong', new_password: 'Neues-Passwort-88#' }, e.cookie);
  ok(pf.status === 401, 'Passwort ändern mit falschem bisherigem Passwort: 401');
  const pw = await guest('POST', '/api/auth/password', { old_password: STRONG, new_password: 'Neues-Passwort-88#' }, e.cookie);
  ok(pw.status === 200 && (await guest('POST', '/api/auth/login', { name: 'Emil', password: STRONG })).status === 401, 'Passwort geändert: altes Passwort gilt nicht mehr');
  const em = await guest('POST', '/api/auth/login', { name: 'Emil', password: 'Neues-Passwort-88#' });
  const kap = JSON.parse((await sync(s.I, KEY, '/sync/accounts-capsule')).text);
  ok(kap.accounts.some((k) => k.ext_id === 105 && /^scrypt\$/.test(k.pass_hash)), 'Kapsel (nur intern, signiert) enthält den Passwort-Hash für die App');
  ok((await guest('GET', '/sync/accounts-capsule')).status === 404, 'Kapsel am Gäste-Port: 404');
  const ev2 = JSON.parse((await sync(s.I, KEY)).text).events;
  ok(ev2.some((x) => x.kind === 'account_changed' && JSON.parse(x.payload).ext_id === 105), 'Passwortwechsel meldet konto_geaendert an die App');
  ok((await guest('POST', '/api/auth/delete-account', { password: 'wrong' }, em.cookie)).status === 401, 'Konto löschen mit falschem Passwort: 401');
  ok((await guest('POST', '/api/auth/delete-account', { password: 'Neues-Passwort-88#' }, em.cookie)).status === 200, 'Konto selbst löschen geht mit Passwort');
  const ev3 = JSON.parse((await sync(s.I, KEY)).text).events;
  ok(ev3.some((x) => x.kind === 'account_deleted' && JSON.parse(x.payload).ext_id === 105), 'Selbstlöschung meldet konto_geloescht an die App');
  const q = await sync(s.I, KEY, '/sync/ack', { httpMethod: 'POST', payload: JSON.stringify({ until_seq: ev3[ev3.length - 1].seq }) });
  ok(JSON.parse(q.text).acknowledged > 0 && JSON.parse((await sync(s.I, KEY)).text).events.length === 0, 'Quittung nimmt die Ereignisse aus der Liste');

  // ---- From outside only encrypted (c10-01), proxy header only from registered proxies (a1a-2) ----
  await command('settings_set', { protection: 'two_factor', from_outside: true, workshop: 'Werkstatt Test', contact: 'werkstatt@example.test', delete_days: 30 });
  const bertCode = { name: 'Bert', password: STRONG, code: withValue.data.recovery[2] };
  const withoutHttps = await guest('POST', '/api/auth/login', bertCode, '', { 'X-Forwarded-For': '8.8.8.8' }, px.G);
  ok(withoutHttps.status === 403 && /https/i.test(withoutHttps.text), 'Von außen ohne https (Proxy meldet kein https): Anmeldung abgelehnt, mit Hinweis');
  const directOutside = await guest('POST', '/api/auth/login', bertCode, '', { 'X-Forwarded-For': '192.168.1.5', 'X-Forwarded-Proto': 'https' }, s.G);
  ok(directOutside.status === 403, 'Gefälschter Proxy-Kopf an einer Pforte ohne Proxy-Eintrag: weder „innen“ noch „https“ (a1a-2)');
  const tH = await invitation('Heinz', 109);
  ok((await guest('GET', `/api/public/invitation/${tH}`, null, '', { 'X-Forwarded-For': '8.8.8.8' }, px.G)).status === 403, 'Einladung von außen ohne https: abgelehnt');
  ok((await guest('GET', '/api/auth/state', null, '', { 'X-Forwarded-For': '8.8.8.8' }, px.G)).status === 200,
    'Zustand und Abmelden gehen auch ohne https (nehmen nichts Geheimes an)');
  const exception = await guest('POST', '/api/auth/login', { ...bertCode, code: withValue.data.recovery[3] }, '', { 'X-Forwarded-For': '8.8.8.8' }, hx.G);
  ok(exception.status === 200 && !/Secure/.test(exception.set), 'Ausdrückliche Ausnahme GATEWAY_ALLOW_HTTP_FROM_OUTSIDE: geht über http, Cookie dann ohne Secure');
  ok(/unencrypted_rejected address=8\.8\.8\.0/.test(px.log()) && !/8\.8\.8\.8/.test(px.log()), 'Ablehnung steht mit gekürzter Adresse im Protokoll (c2d2-03)');
  const insideHttp = await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG });
  ok(insideHttp.status === 200 && !/Secure/.test(insideHttp.set), 'Heimnetz bleibt über http erlaubt (Gegenprobe)');

  // ---- Throttle for invitations: too many wrong requests per address are throttled (a1a-1) ----
  const tb = await invitation('Gudrun', 106);
  /** Headers of a sender behind the proxy (each value i is a different sender). */
  const ang = (i) => ({ 'X-Forwarded-For': `203.0.113.${i}`, 'X-Forwarded-Proto': 'https' });
  const wrong5 = [];
  for (let i = 0; i < 5; i++) wrong5.push((await guest('GET', '/api/public/invitation/wrong-wrong-wrong-0123', null, '', ang(50), px.G)).status);
  ok(wrong5.every((x) => x === 404), 'Fünf falsche Aufrufe: je 404');
  ok((await guest('GET', '/api/public/invitation/wrong-wrong-wrong-0123', null, '', ang(50), px.G)).status === 429,
    'Danach sperrt die Bremse diesen Absender für diese Einladung');
  ok((await guest('GET', `/api/public/invitation/${tb}`, null, '', ang(51), px.G)).status === 200,
    'Eine gültige Einladung bleibt für andere Absender frei (alter Stand: für alle 429)');
  ok((await guest('GET', `/api/public/invitation/${tb}`, null, '', ang(50), px.G)).status === 200,
    'Auch für den Angreifer selbst, solange er nicht dieselbe falsche Einladung weiter probiert');
  ok((await guest('GET', `/api/public/invitation/${tb}`)).status === 200, 'Und für den Gast im Heimnetz');
  ok(/throttle_hit kind=invitation address=203\.0\.113\.0/.test(px.log()) && /invitation_failed address=203\.0\.113\.0/.test(px.log()),
    'Fehlversuche und Sperre stehen im Protokoll (j10-3)');
  const rotation = [];
  for (let i = 0; i < 21; i++) rotation.push((await guest('GET', `/api/public/invitation/raten-nr-${i}-0123456789`, null, '', ang(60), px.G)).status);
  ok(rotation[20] === 429, 'Wer ständig neue falsche Links probiert, wird als Adresse gesperrt');
  ok(!/falsch-falsch-falsch|raten-nr/.test(px.log()), 'Probierte Einladungslinks stehen nie im Protokoll');

  // ---- Log of logins: line with time, address and reason, without password and names (j10-3) ----
  await guest('POST', '/api/auth/login', { name: 'Niemand-Bekannt', password: 'very-secret-xyz' });
  ok(/login_failed address=\S+ account=unknown/.test(s.log()), 'Fehlanmeldung: Zeile mit Zeit, Adresse und Grund');
  ok(/^\d{4}-\d\d-\d\dT[\d:.]+Z gateway /m.test(s.log()), 'Protokollzeilen tragen eine Zeit');
  ok(/throttle_hit kind=account/.test(s.log()) && /login_blocked/.test(s.log()), 'Sperre eines Kontos steht im Protokoll');
  ok(!s.log().includes('very-secret-xyz') && !s.log().includes('Niemand-Bekannt'), 'Weder Passwort noch eingetippter Name im Protokoll');
  ok(/login_ok/.test(s.log()) && /account_created address/.test(s.log()) && /command kind=account_block/.test(s.log()),
    'Erfolgreiche Anmeldung, neues Konto und Befehle der App stehen im Protokoll');

  // ---- Password rules uniform: length 12 characters, message and check say the same (l10-01) ----
  const th = await invitation('Hans', 107);
  const short11 = await guest('POST', `/api/public/invitation/${th}`, { password: 'Kurz-Pw-9!x' });
  ok(short11.status === 400 && /12/.test(short11.data.error), 'Passwort mit 11 Zeichen: abgelehnt, Meldung nennt 12 (Feld, Meldung und Prüfung sagen dasselbe)');
  const nine = await guest('POST', `/api/public/invitation/${th}`, { password: 'abcdefgh9' });
  ok(nine.status === 400, 'Passwort mit 9 Zeichen: abgelehnt (alter Stand: angenommen)');
  ok((await guest('POST', `/api/public/invitation/${th}`, { password: 'Kurz-Pw-9!xy' })).status === 200, 'Genau 12 Zeichen: angenommen');
  const reg0 = await guest('POST', '/api/public/password-rules', { password: 'abc', name: 'Hans' });
  ok(reg0.status === 200 && reg0.data.rules.length === 8 && reg0.data.rules.find((x) => x.required).ok === false,
    'Regelanzeige: acht Regeln, Länge ist Pflicht und noch nicht erfüllt');
  const reg1 = await guest('POST', '/api/public/password-rules', { password: STRONG, name: 'Hans' });
  ok(reg1.data.rules.every((x) => x.ok), 'Regelanzeige: starkes Passwort erfüllt alle');

  // ---- password change: own session stays, throttle floods (f10-07, a1b-3) ----
  const fl = await account('Flora', 108);
  const fl2 = (await guest('POST', '/api/auth/login', { name: 'Flora', password: STRONG })).cookie;
  const w1 = await guest('POST', '/api/auth/password', { old_password: STRONG, new_password: 'Wechsel-Nr-1-Pw-!' }, fl.cookie);
  ok(w1.status === 200 && w1.data.others_signed_out === 1, 'Passwortwechsel: meldet, dass andere Geräte abgemeldet wurden');
  ok((await guest('GET', '/api/auth/state', null, fl.cookie)).data.signed_in === true, 'Die eigene Sitzung bleibt bestehen');
  ok((await guest('GET', '/api/auth/state', null, fl2)).data.signed_in === false, 'Andere Sitzungen des Kontos enden');
  let pwOld = 'Wechsel-Nr-1-Pw-!';
  const stati = [];
  for (let i = 2; i <= 7; i++) {
    const fresh = `Wechsel-Nr-${i}-Pw-!`;
    stati.push((await guest('POST', '/api/auth/password', { old_password: pwOld, new_password: fresh }, fl.cookie)).status);
    if (stati.at(-1) === 200) pwOld = fresh;
  }
  ok(JSON.stringify(stati) === JSON.stringify([200, 200, 200, 200, 429, 429]), `Mehr als fünf Wechsel in zehn Minuten: 429 (${stati})`);
  const evFl = JSON.parse((await sync(s.I, KEY)).text).events.filter((x) => x.kind === 'account_changed' && JSON.parse(x.payload).ext_id === 108);
  ok(evFl.length === 5, `Die Flut bleibt begrenzt: fünf Ereignisse statt unbegrenzt (${evFl.length})`);

  // ---- foreign pages, info, commands ----
  ok((await guest('POST', '/api/auth/login', { name: 'Clara', password: STRONG }, '', { Origin: 'null' })).status === 403, 'Origin „null“: 403 statt 500 (f10-06)');
  const info = await guest('GET', '/api/auth/info');
  ok(info.status === 200 && info.data.workshop === 'Werkstatt Test' && info.data.contact === 'werkstatt@example.test' && info.data.delete_days === 30,
    'Info für den Datenschutzhinweis: Werkstatt, Kontakt, Löschfrist');
  const one = await command('settings_set', { protection: 'none', from_outside: '1' });
  ok(one.status === 400, 'von_aussen als „1“ statt true: 400 (kein stilles Abschalten)');
  ok((await command('settings_set', { protection: 'none', from_outside: false, workshop: 'x'.repeat(61) })).status === 400, 'Zu langer Werkstattname: 400');
  const tS = await invitation('Sven', 110);
  const hashS = crypto.createHash('sha256').update(tS).digest('hex');
  const saved = await command('invitation_block', { token_hash: hashS });
  ok(saved.data.result.blocked === 1 && (await guest('GET', `/api/public/invitation/${tS}`)).status === 404, 'Befehl einladung_sperren: Link gilt nicht mehr');
  ok((await command('invitation_block', { token_hash: 'short' })).data.result.blocked === 0, 'einladung_sperren mit unbrauchbarem Hash: nichts gesperrt');
  const sv = await account('Svea', 111);
  const sb = await command('sessions_end', { ext_id: 111 });
  ok(sb.data.result.sessions === 1 && (await guest('GET', '/api/auth/state', null, sv.cookie)).data.signed_in === false,
    'Befehl sitzungen_beenden: Sitzung endet, Konto bleibt');
  ok((await guest('POST', '/api/auth/login', { name: 'Svea', password: STRONG })).status === 200, 'Das Konto selbst bleibt benutzbar');
  await command('settings_set', { protection: 'none', from_outside: false });

  // ---- pages and log ----
  const page = await fetch(`${s.G}/guest`);
  ok(page.status === 200 && /script-src 'self'/.test(page.headers.get('content-security-policy') || ''), 'Seite /guest mit strenger Inhaltsrichtlinie');
  ok((await fetch(`${s.G}/e/${t1}`)).status === 200 && (await fetch(`${s.G}/guest.js`)).status === 200, 'Einladungsseite und Skripte werden ausgeliefert');
  ok(![s.log(), px.log(), hx.log()].some((l) => l.includes(STRONG) || l.includes(secret)), 'Kein Passwort und kein Geheimnis im Protokoll');
}
await s.stop();
await px.stop();
await hx.stop();
fs.rmSync(data, { recursive: true, force: true });
