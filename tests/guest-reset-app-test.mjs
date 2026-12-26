// Reset access with the real app and real gateway (lib/gateway/gateway-guest-reset.js, gateway/lib/reset-links.js): whole path (create link, old access works,
// redeem, old access and old recovery codes invalid, new one works, wishes stay), single use, withdrawal, replacement, rights (admin only), switch off, blocked/deleted,
// emergency lock, log in app and gateway without token. The real old gateway 0d88cf96 with the new app is checked in guest-reset-app-legacy-test.mjs.
import { client, setFeatures, ok, startServer, tempDir, waitUntil, lineRead } from './helpers.mjs';
import { start, run, startWithApp, setupConnected, guestRequest } from './gateway-helpers.mjs';
import { codeNow, newSecret } from '../layerholm/gateway/lib/totp.js';
import { fromWire, wrapCall, wrapGuest } from './wire-names.mjs';

const OLD_PW = 'Lila-Pinguin-Tanzt-77!';
const NEW_PW = 'Gruener-Tiger-Laeuft-55?';
const raw = await startWithApp('lh-reset-app-');
const h = fromWire(raw);
const call = wrapCall(raw.call);
const guest = wrapGuest(raw['guest']);
/** Log of the app (guest gateway area) as one text. */
const appLog = () => lineRead(h.app.data, "SELECT group_concat(text, ' | ') AS t FROM app_log WHERE area = ?", 'Gast-Pforte')?.t || '';
/** Guest row of the list. */
const line = async (name) => ((await call('GET', 'gateway/guests')).body.guests || []).find((g) => g.name === name);
/** Log in at the gateway. */
const login = (name, pw, code) => guest('POST', '/api/auth/login', { name, password: pw, ...(code ? { code } : {}) });
/** Invite and redeem a guest; with a factor if a secret comes. */
async function member(name, secret = null) {
  const e = await call('POST', 'gateway/guests', { name, permanent: true });
  const body = secret ? { password: OLD_PW, secret: secret, code: codeNow(secret) } : { password: OLD_PW };
  const r = await guest('POST', `/api/public/invitation/${e.body.path.slice(3)}`, body);
  const id = e.body.guest.user_id;
  await h.waitUntil(async () => (await line(name))?.state === 'active');
  return { id, cookie: r.cookie, recovery: r.data.recovery || [] };
}

try {
  await setupConnected(raw, setFeatures);
  await call('PUT', 'settings', { gateway_guest_address: 'https://pforte.example.test' });
  const anna = await member('Anna');
  const sec = newSecret();
  const dora = await member('Dora', sec);
  await guest('POST', '/api/wishes', { title: 'Vase von Anna', note: 'stays' }, anna.cookie);
  await raw.call('POST', 'users', { name: 'worker', password: 'worker-pw-12345', role: 'workshop' });
  await raw.call('POST', 'auth/login', { name: 'worker', password: 'worker-pw-12345' }, 'w');

  // ---- Switch off (default): no route, no note, no entry in the list ----
  const none = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
  ok(none.status === 404, `Schalter aus: der Weg zum Link ist 404 (${none.status})`);
  ok((await call('DELETE', `gateway/guests/${anna.id}/reset-link`)).status === 404, 'Schalter aus: auch das Zurückziehen ist 404');
  ok((await guest('GET', '/api/auth/info')).data.reset !== true, 'Schalter aus: die Anmeldeseite der Pforte zeigt keinen Hinweis');
  ok(lineRead(h.app.data, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'gateway_reset%'").n === 0, 'Schalter aus: die Datenbank hat keine Tabelle dafür');

  // ---- switch on: permissions ----
  await setFeatures(raw.call, { guest_gateway_reset: true });
  ok(await h.waitUntil(async () => (await guest('GET', '/api/auth/info')).data.reset === true), 'Schalter an: die App meldet es der Pforte, die Anmeldeseite hat den Hinweis');
  ok((await call('POST', `gateway/guests/${anna.id}/reset-link`, {}, 'w')).status === 403, 'Werkstatt-Konto darf keinen Reset-Link erzeugen (Server)');
  ok((await call('DELETE', `gateway/guests/${anna.id}/reset-link`, undefined, 'w')).status === 403, 'Werkstatt-Konto darf keinen Reset-Link zurückziehen');
  ok((await call('POST', `gateway/guests/${anna.id}/reset-link`, {}, 'nobody')).status === 401, 'Ohne Anmeldung: 401');

  // ---- States ----
  const inv = await call('POST', 'gateway/guests', { name: 'Neu', permanent: true });
  const invited = await call('POST', `gateway/guests/${inv.body.guest.user_id}/reset-link`, {});
  ok(invited.status === 409 && /kein Konto/.test(invited.body.error), 'Eingeladener Gast ohne Konto: 409 mit Hinweis');
  ok((await call('POST', 'gateway/guests/99999/reset-link', {})).status === 404, 'Unbekannter Gast: 404');

  // ---- the whole way ----
  const r1 = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
  ok(r1.status === 201 && /^https:\/\/pforte\.example\.test\/reset\/[\w-]{40,}$/.test(r1.body.url), 'Link erzeugt, mit Adresse der Pforte');
  const token = r1.body.token;
  ok(Math.abs(r1.body.validUntil - (Math.floor(Date.now() / 1000) + 86400)) < 60, 'Link gilt 24 Stunden');
  ok((await line('Anna')).reset_until > 0 && (await line('Anna')).reset_by === 'chef', 'Liste: offener Link mit Ersteller');
  ok((await login('Anna', OLD_PW)).status === 200 && (await guest('GET', '/api/auth/state', undefined, anna.cookie)).data.signedIn === true,
    'Vor dem Einlösen gilt der alte Zugang unverändert');
  ok(lineRead(h.app.data, 'SELECT COUNT(*) AS n FROM gateway_reset_links WHERE token_hash = ?', 'x').n === 0 &&
    !JSON.stringify(lineRead(h.app.data, "SELECT group_concat(token_hash) AS t FROM gateway_reset_links")).includes(token), 'App speichert nur den Hash');
  const done = await guest('POST', `/api/public/reset/${token}`, { password: NEW_PW });
  ok(done.status === 200, 'Gast löst den Link ein');
  ok((await login('Anna', OLD_PW)).status === 401 && (await login('Anna', NEW_PW)).status === 200, 'Altes Passwort ungültig, neues gilt');
  ok((await guest('GET', '/api/auth/state', undefined, anna.cookie)).data.signedIn === false, 'Alte Sitzung ist beendet');
  const wishes = (await guest('GET', '/api/wishes', undefined, done.cookie)).data;
  ok(JSON.stringify(wishes).includes('Vase von Anna'), 'Der Wunsch des Gasts ist noch da');
  ok(await h.waitUntil(async () => !(await line('Anna')).reset_until), 'Die App weiß: der Link ist benutzt (nicht mehr offen)');
  ok((await guest('POST', `/api/public/reset/${token}`, { password: NEW_PW })).status === 404, 'Einmalig: der Link gilt kein zweites Mal');
  ok((await guest('GET', `/api/public/invitation/${token}`)).status === 404, 'Ein Reset-Link ist keine Einladung');
  ok((await guest('GET', `/api/public/reset/${(await call('POST', 'gateway/guests', { name: 'Egon', permanent: true })).body.path.slice(3)}`)).status === 404,
    'Ein Einladungslink ist kein Reset-Link');

  // ---- App log and gateway log without token ----
  ok(await h.waitUntil(async () => /Zugang von Gast \d+ zurückgesetzt \(Link erzeugt von chef am \d\d\.\d\d\.\d{4}, \d\d:\d\d, eingelöst am \d\d\./.test(appLog())),
    'App-Protokoll: wer den Link erzeugt hat, wann, und wann eingelöst');
  const text = appLog();
  ok(/Reset-Link für Gast \d+ erzeugt durch chef/.test(text), 'App-Protokoll: Erzeugen mit Nummer des Gasts und Name des Admins, ohne Namen des Gasts');
  ok(!text.includes(token) && !text.includes(NEW_PW), 'App-Protokoll ohne Token und Passwort');
  const gwLog = h.gateway.log();
  ok(/access_reset/.test(gwLog) && /access_link_created/.test(gwLog) && !gwLog.includes(token), 'Pforte-Protokoll: erzeugt und eingelöst, ohne Token');
  ok(!JSON.stringify((await call('GET', 'gateway/status')).body).includes(token) && !h.app.log().includes(token), 'Weder Status noch Konsole der App enthalten den Token');

  // ---- Second factor: set up anew, old one gone ----
  const d1 = await call('POST', `gateway/guests/${dora.id}/reset-link`, {});
  const sec2 = newSecret();
  const dr = await guest('POST', `/api/public/reset/${d1.body.token}`, { password: NEW_PW, secret: sec2, code: codeNow(sec2) });
  ok(dr.status === 200 && dr.data.recovery.length === 8, 'Dora richtet den Authenticator neu ein und bekommt neue Ersatzcodes');
  ok((await login('Dora', NEW_PW, dora.recovery[0])).status === 401 && (await login('Dora', NEW_PW, codeNow(sec))).status === 401,
    'Alte Ersatzcodes und alter Authenticator gelten nicht mehr');
  ok((await login('Dora', NEW_PW, codeNow(sec2, Date.now() + 30000))).status === 200, 'Der neue Authenticator gilt');

  // ---- A new link replaces the old one; withdrawal ----
  const a1 = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
  const a2 = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
  ok((await guest('GET', `/api/public/reset/${a1.body.token}`)).status === 404 && (await guest('GET', `/api/public/reset/${a2.body.token}`)).status === 200,
    'Neuer Link ersetzt den alten');
  ok((await call('DELETE', `gateway/guests/${anna.id}/reset-link`)).status === 200, 'Zurückziehen');
  ok((await guest('GET', `/api/public/reset/${a2.body.token}`)).status === 404 && !(await line('Anna')).reset_until, 'Zurückgezogen: Pforte und Liste stimmen');
  ok((await call('DELETE', `gateway/guests/${anna.id}/reset-link`)).status === 404, 'Noch einmal zurückziehen: 404 (kein offener Link)');
  const a3 = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
  ok(a3.status === 429, 'Mehr als drei Links je Gast und Stunde: 429 (Deckel wie bei der Einladung)');

  // ---- Blocked and deleted ----
  const d2 = await call('POST', `gateway/guests/${dora.id}/reset-link`, {});
  await call('PUT', `gateway/guests/${dora.id}`, { action: 'block' });
  ok((await guest('GET', `/api/public/reset/${d2.body.token}`)).status === 404 && !(await line('Dora')).reset_until, 'Gast gesperrt: sein Link ist ungültig');
  ok((await call('POST', `gateway/guests/${dora.id}/reset-link`, {})).status === 409, 'Gesperrter Gast: kein neuer Link (409)');
  await call('PUT', `gateway/guests/${dora.id}`, { action: 'release' });
  const bob = await member('Bob');
  const b1 = await call('POST', `gateway/guests/${bob.id}/reset-link`, {});
  const removed = await call('DELETE', `gateway/guests/${bob.id}`);
  ok(removed.status === 200, `Bob gelöscht (${removed.status} ${JSON.stringify(removed.body).slice(0, 80)})`);
  const rows = lineRead(h.app.data, 'SELECT COUNT(*) AS n FROM gateway_reset_links WHERE user_id = ?', bob.id).n;
  ok((await guest('GET', `/api/public/reset/${b1.body.token}`)).status === 404 && rows === 0,
    'Gast gelöscht: Link ungültig, Zeile weg');

  // ---- Emergency lock ----
  const cara = await member('Cara');
  const c1 = await call('POST', `gateway/guests/${cara.id}/reset-link`, {});
  await call('POST', 'gateway/emergency', { locked: true, confirmed: true });
  const locked = await call('POST', `gateway/guests/${cara.id}/reset-link`, {});
  ok(locked.status === 409, 'Während der Notfall-Sperre: kein neuer Link');
  await call('POST', 'gateway/emergency', { locked: false, confirmed: true });
  ok((await guest('GET', `/api/public/reset/${c1.body.token}`)).status === 404 && !(await line('Cara')).reset_until,
    'Notfall-Sperre beendet den offenen Reset-Link (auch nach dem Aufheben)');

  // ---- Switch off again: link invalid, note gone ----
  await setFeatures(raw.call, { guest_gateway_reset: false });
  ok(await h.waitUntil(async () => (await guest('GET', '/api/auth/info')).data.reset !== true), 'Schalter aus: der Hinweis auf der Anmeldeseite verschwindet');
  ok((await call('POST', `gateway/guests/${cara.id}/reset-link`, {})).status === 404 
    && !('reset_until' in ((await line('Cara')) || {})), 'Schalter aus: Route weg, Liste ohne Link');
} finally {
  await h.stopAll();
}
