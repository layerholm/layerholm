// Guest accounts of the gateway in the app (part A, lib/gateway/gateway-guests.js): the app against a real gateway (process as in the service).
// Invite a guest (name, link validity, expiry or permanent), link, redeeming in the gateway, list, block, unblock, extend, make permanent,
// set an expiry, delete, ext_id = guest user of the app (self-deletion cleans up the app data), rights (admin only),
// switch off = inviting is 404, the list stays, gateway gone = nothing half-created.
import fs from 'node:fs';
import path from 'node:path';
import { client, setFeatures, ok, startServer, tempDir, waitUntil, lineRead } from './helpers.mjs';
import { start, run } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-guests-');
run(data, {}, '--create-key');
const KEY_FILE = path.join(data, 'sync-key.json'); // created during the run
const GATEWAY_PW = 'Lila-Pinguin-Tanzt-77!';
const ADMIN_PW = 'admin-password-1234';
const TAG_SEC = 86400;
/** Now in seconds. */
const NOW = () => Math.round(Date.now() / 1000);
const gateway = await start(data);
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: KEY_FILE, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);

/**
 * Request to the guest port of the gateway (with cookie, if given).
 * @param {string} path
 * @param {object} [body] without body: GET
 * @param {string} [cookie]
 * @returns {Promise<{ status: number, data: any, cookie: string }>}
 */
async function guest(route, body, cookie = '') {
  const head = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), 'X-Guest-Dialect': 'en2' };
  const answer = await fetch(`${gateway.G}${route}`, { method: body ? 'POST' : 'GET', headers: head, body: body && JSON.stringify(body) });
  const text = await answer.text();
  const fresh = (answer.headers.get('set-cookie') || '').split(';')[0];
  return { status: answer.status, data: text.startsWith('{') ? JSON.parse(text) : {}, cookie: fresh };
}

/** Log in at the gateway; returns the status. @param {string} name @returns {Promise<number>} */
const gatewayLogin = async (name) => (await guest('/api/auth/login', { name, password: GATEWAY_PW })).status;
/** Guest row of the app from the list. @param {string} name @returns {Promise<any>} */
const line = async (name) => ((await call('GET', 'gateway/guests')).body.guests || []).find((g) => g.name === name);
/** Wait until the app shows the guest in this state. @param {string} name @param {string} state @returns {Promise<boolean>} */
const waitState = (name, state) => waitUntil(async () => (await line(name))?.state === state, 8000, 150);

if (!gateway.running || !app.isReady) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
else {
  await call('POST', 'auth/setup', { name: 'chef', password: ADMIN_PW });
  await call('POST', 'users', { name: 'worker', password: 'worker-pw-12345', role: 'workshop' });

  // ---- Switch off: only the stored guests can be listed and deleted ----
  const listOff = await call('GET', 'gateway/guests');
  ok(listOff.status === 200 && listOff.body.guests.length === 0, 'Funktion „gastpforte“ aus: Die Liste gespeicherter Gäste antwortet weiter (Auskunft, Löschen)');
  ok((await call('POST', 'gateway/guests', { name: 'Anna' })).status === 404, 'Funktion aus: Einladen ist 404, es entsteht nichts');
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM users WHERE role = ?', 'guest').n === 0, 'Funktion aus: kein Gast-Benutzer angelegt');
  ok((await call('GET', 'gateway/status')).body.enabled === false, 'Status meldet „aus“');

  // ---- switch on, wait for connection ----
  await setFeatures(call, { guest_gateway: true });
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 10000, 150), 'Pforte ist verbunden (Abholer lief)');
  ok((await call('PUT', 'settings', { gateway_guest_address: 'ftp://x' })).status === 400, 'Adresse für Gäste: nur http(s) (ftp abgelehnt)');
  ok((await call('PUT', 'settings', { gateway_guest_address: 'https://gateway.example.test/pfad' })).status === 400, 'Adresse für Gäste: kein Pfad erlaubt');
  ok((await call('PUT', 'settings', { gateway_guest_address: 'https://gateway.example.test/' })).status === 200,
    'Adresse für Gäste speichern (Schrägstrich am Ende fällt weg)');
  ok((await call('GET', 'gateway/status')).body.guest_page === '/guest', 'the gateway of today gets the English sign-in page');

  // ---- Rights: admin only ----
  await call('POST', 'auth/login', { name: 'worker', password: 'worker-pw-12345' }, 'w');
  ok((await call('GET', 'gateway/guests', undefined, 'w')).status === 403, 'Werkstatt-Konto darf die Pforten-Gäste nicht sehen');
  ok((await call('POST', 'gateway/guests', { name: 'Eindringling' }, 'w')).status === 403, 'Werkstatt-Konto darf nicht einladen');

  // ---- Inviting ----
  const e1 = await call('POST', 'gateway/guests', { name: 'Anna', link_days: 3, account_days: 10 });
  ok(e1.status === 201 && /^https:\/\/gateway\.example\.test\/e\/[\w-]{20,}$/.test(e1.body.url), 'Einladen liefert den Link mit der Adresse für Gäste');
  ok(e1.body.path === new URL(e1.body.url).pathname && e1.body.link_days === 3, 'Antwort nennt Pfad und Tage');
  const u = lineRead(app.data, 'SELECT id, role, permanent FROM users WHERE name = ?', 'Anna');
  ok(u && u.role === 'guest' && u.permanent === 1, 'Gast-Benutzer der App angelegt (Rolle Gast, ohne App-Frist: die Fristen gelten in der Pforte)');
  const g1 = await line('Anna');
  ok(g1.state === 'invited' && g1.user_id === u.id && !g1.permanent, 'Liste: eingeladen, noch kein Konto');
  ok(Math.abs(g1.invitation_until - (NOW() + 3 * TAG_SEC)) < 60 && Math.abs(g1.expires_at - (NOW() + 10 * TAG_SEC)) < 60, 'Link 3 Tage, Konto 10 Tage');
  ok((await call('GET', 'gateway/guests')).body.guests.every((g) => !('account_id' in g)), 'Die Liste enthält keine Konto-ID der Pforte');
  const beforeRedeem = await call('PUT', `gateway/guests/${u.id}`, { action: 'block' });
  ok(beforeRedeem.status === 409, 'Vor dem Einlösen gibt es kein Konto: Sperren geht nicht');
  const errorText = String(beforeRedeem.body.error);
  ok(/gleich noch einmal/.test(errorText) && /übernommen/.test(errorText), `np/f3: der Text sagt, dass es gleich noch einmal klappen kann (${errorText})`);

  // ---- inputs ----
  ok((await call('POST', 'gateway/guests', { name: 'anna' })).status === 409, 'Name schon vergeben (Groß/Klein egal): 409');
  ok((await call('POST', 'gateway/guests', { name: 'x' })).status === 400, 'Name zu kurz: 400');
  ok((await call('POST', 'gateway/guests', { name: 'Bob', link_days: 0 })).status === 400, 'Link 0 Tage: 400 statt stiller Vorgabe');
  ok((await call('POST', 'gateway/guests', { name: 'Bob', link_days: 31 })).status === 400, 'Link 31 Tage: 400');
  ok((await call('POST', 'gateway/guests', { name: 'Bob', account_days: 'abc' })).status === 400, 'Konto-Tage Text: 400');
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM users WHERE name = ?', 'Bob').n === 0, 'Fehlerhafte Einladung hinterlässt keinen Benutzer');

  // ---- Redeeming in the gateway ----
  const token = e1.body.path.slice(3);
  const redeemed = await guest(`/api/public/invitation/${token}`, { password: GATEWAY_PW });
  ok(redeemed.status === 200, 'Gast löst den Link in der Pforte ein');
  ok(await waitState('Anna', 'active'), 'Nach dem Abholen steht der Gast als aktiv in der Liste');
  const linked = lineRead(app.data, 'SELECT account_id FROM gateway_guests WHERE user_id = ?', u.id);
  ok(linked && /^[0-9a-f]{16}$/.test(linked.account_id), 'Konto der Pforte ist mit dem App-Gast verknüpft (ext_id)');

  // ---- Block and unblock ----
  ok((await call('PUT', `gateway/guests/${u.id}`, { action: 'block' })).body.state === 'blocked', 'Sperren: Zustand gesperrt');
  ok(await gatewayLogin('Anna') === 401, 'Gesperrt: Anmeldung in der Pforte scheitert');
  ok((await call('PUT', `gateway/guests/${u.id}`, { action: 'release' })).body.state === 'active', 'Freigeben: Zustand aktiv');
  ok(await gatewayLogin('Anna') === 200, 'Freigegeben: Anmeldung geht wieder');

  // ---- Extend, make permanent, set an expiry ----
  const before = (await line('Anna')).expires_at;
  const long = await call('PUT', `gateway/guests/${u.id}`, { action: 'extend', days: 5 });
  ok(long.body.expires_at === before + 5 * TAG_SEC, 'Verlängern zählt ab dem bisherigen Ablauf (+5 Tage)');
  ok((await call('PUT', `gateway/guests/${u.id}`, { action: 'extend', days: 0 })).status === 400, 'Verlängern um 0 Tage: 400');
  ok((await call('PUT', `gateway/guests/${u.id}`, { action: 'permanent' })).body.permanent === true, 'Dauerhaft schalten');
  const long409 = await call('PUT', `gateway/guests/${u.id}`, { action: 'extend', days: 5 });
  ok(long409.status === 409 && /dauerhaft/.test(long409.body.error || ''), `m9p-6: Verlängern bei einem dauerhaften Gast: 409 mit Text (${long409.status} ${long409.body.error})`);
  ok((await line('Anna')).permanent === true, 'm9p-6: der Gast bleibt dauerhaft');
  const limited = await call('PUT', `gateway/guests/${u.id}`, { action: 'limit', days: 20 });
  ok(limited.body.permanent === false && Math.abs(limited.body.expires_at - (NOW() + 20 * TAG_SEC)) < 60, 'Befristen nimmt „dauerhaft“ zurück und zählt ab jetzt');
  ok((await call('PUT', `gateway/guests/${u.id}`, { action: 'deletePlease' })).status === 400, 'Unbekannte Aktion: 400');

  // ---- permanently invited ----
  const e2 = await call('POST', 'gateway/guests', { name: 'Chris', permanent: true });
  ok(e2.status === 201 && (await line('Chris')).permanent === true && (await line('Chris')).expires_at === null, 'Dauerhaft eingeladen: kein Ablauf');

  // ---- Delete ----
  ok((await call('DELETE', `gateway/guests/${u.id}`)).status === 200, 'Löschen');
  ok(await gatewayLogin('Anna') === 401, 'Gelöscht: das Konto ist auch in der Pforte weg');
  ok(!(await line('Anna')) && lineRead(app.data, 'SELECT COUNT(*) AS n FROM users WHERE name = ?', 'Anna').n === 0, 'Gelöscht: Benutzer und Zeile in der App weg');
  ok((await call('DELETE', `gateway/guests/${u.id}`)).status === 404, 'Zweites Löschen: 404');

  // ---- Delete the link of a guest who has not redeemed it yet: the link no longer applies ----
  const token2 = e2.body.path.slice(3);
  ok((await guest(`/api/public/invitation/${token2}`)).status === 200, 'Link von Chris gilt vor dem Löschen');
  const chrisId = (await line('Chris')).user_id;
  ok((await call('DELETE', `gateway/guests/${chrisId}`)).status === 200, 'Nicht eingelösten Gast löschen');
  ok((await guest(`/api/public/invitation/${token2}`)).status === 404, 'Der Link gilt danach nicht mehr');

  // ---- ext_id linked: self-deletion in the gateway cleans up the app guest too (08.12.: error that no guest account matches) ----
  const e3 = await call('POST', 'gateway/guests', { name: 'Dora', permanent: true });
  await guest(`/api/public/invitation/${e3.body.path.slice(3)}`, { password: GATEWAY_PW });
  ok(await waitState('Dora', 'active'), 'Dora ist aktiv');
  const doraLogin = await guest('/api/auth/login', { name: 'Dora', password: GATEWAY_PW });
  const way = await guest('/api/auth/delete-account', { password: GATEWAY_PW }, doraLogin.cookie);
  ok(way.status === 200, 'Dora löscht ihr Konto selbst in der Pforte');
  ok(await waitUntil(() => !lineRead(app.data, 'SELECT id FROM users WHERE name = ?', 'Dora'), 8000, 150), 'Der App-Gast zu Dora ist mit weg (ext_id passt zum App-Benutzer)');
  ok(!(await line('Dora')), 'Und die Zeile der Pforten-Gäste ebenfalls');
  ok(!/passt kein Gast-Konto dazu/.test(app.log()), 'Keine Meldung „in der App passt kein Gast-Konto dazu“');

  // ---- Gateway not reachable: nothing is half-created ----
  await gateway.stop();
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === false, 10000, 150), 'App merkt, dass die Pforte weg ist');
  const out = await call('POST', 'gateway/guests', { name: 'Erna' });
  ok(out.status === 409 && /nicht erreichbar/.test(out.body.error), 'Pforte weg: Einladen sagt es klar (409)');
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM users WHERE name = ?', 'Erna').n === 0, 'Pforte weg: kein Benutzer angelegt');
  ok(!fs.existsSync(path.join(data, 'not-there')), 'Prüfung beendet');
}
await app.stop();

