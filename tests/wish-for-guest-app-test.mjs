// Enter a wish for a guest with the real app and real gateway (lib/gateway/gateway-wish-for-guest.js, public/print-wishes.js, gateway/lib/wish-for-guest.js):
// selection of guests, rights (admin only), switch off, whole path (wish of the guest with note, messages back and forth, state up to "abgeholt", no duplicate after sync and
// gateway rebuild), empty field as before, photo, blocked and deleted guest, repetition with the same ID, log without content.
// The "entered by the workshop" note survives the gateway rebuild (the app remembers it in wishes.entered_by_workshop
// and resets it with the command wish_mark_workshop) and is added during the sync from the gateway (wishes from before the update).
// Counter-check against the real old gateway: tests/wish-for-guest-legacy-test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { start, startWithApp, setupConnected, guestRequest, syncRounds } from './gateway-helpers.mjs';
import { png } from './gateway-images.mjs';
import { fromWire, wrapCall, plainCall, wrapGuest } from './wire-names.mjs';

process.env.GATEWAY_IMAGE_SCAN = '0';
const PW = 'Lila-Pinguin-Tanzt-77!';
const raw = await startWithApp('lh-wf-app-');
const h = fromWire(raw);
const call = wrapCall(raw.call);
const wishCall = plainCall(raw.call);
const guest = wrapGuest(raw['guest']);
/** New ID of a form. @returns {string} */
const rid = () => crypto.randomBytes(8).toString('hex');
/** Photo as a data URL. @returns {string} */
const photo = () => `data:image/png;base64,${png(4, 3).toString('base64')}`;
/** Log of the app (guest gateway area) as one text. */
const appLog = () => lineRead(h.app.data, "SELECT group_concat(text, ' | ') AS t FROM app_log WHERE area = ?", 'Gast-Pforte')?.t || '';
/** Number of wishes with this title in the app. @param {string} title @returns {number} */
const rows = (title) => lineRead(h.app.data, 'SELECT COUNT(*) AS n FROM wishes WHERE title = ?', title).n;
/** Guest row of the list. */
const line = async (name) => ((await call('GET', 'gateway/guests')).body.guests || []).find((g) => g.name === name);
/** Invite and redeem a guest. */
async function member(name) {
  const e = await call('POST', 'gateway/guests', { name, permanent: true });
  const r = await guest('POST', `/api/public/invitation/${e.body.path.slice(3)}`, { password: PW });
  await h.waitUntil(async () => (await line(name))?.state === 'active');
  return { id: e.body.guest.user_id, cookie: r.cookie };
}
let gw = h.gateway;
const gdata = gw.p.spawnargs.find((a) => a.startsWith('--allow-fs-write=')).slice('--allow-fs-write='.length);
/** Row from the gateway database. */
const gatewayRow = (sql) => { const d = new DatabaseSync(`${gdata}/gateway.db`, { readOnly: true }); try { return d.prepare(sql).get(); } finally { d.close(); } };
const MORE = { title: 'Vase für Anna', material: 'PLA', color: 'Blau', qty: 2, note: 'Bitte glatt', purpose: 'outdoor', link: 'https://example.org/vase' };

try {
  await setupConnected(raw, setFeatures);
  const anna = await member('Anna');
  const bob = await member('Bob');
  await call('POST', 'gateway/guests', { name: 'Neu', permanent: true }); // invited, no account yet
  await raw.call('POST', 'users', { name: 'worker', password: 'worker-pw-12345', role: 'workshop' });
  await raw.call('POST', 'auth/login', { name: 'worker', password: 'worker-pw-12345' }, 'w');

  // ---- Switch off (default): no routes ----
  ok((await wishCall('GET', 'gateway/wish-guests')).status === 404, 'Schalter aus: die Auswahl der Gäste ist 404');
  ok((await wishCall('POST', `gateway/guests/${anna.id}/wish`, MORE)).status === 404 && rows(MORE.title) === 0, 'Schalter aus: der Weg zum Eintragen ist 404, nichts angelegt');

  // ---- Switching on: rights and selection ----
  await setFeatures(raw.call, { guest_gateway_wish_for: true });
  ok((await wishCall('GET', 'gateway/wish-guests', undefined, 'w')).status === 403, 'Werkstatt-Konto sieht die Auswahl nicht (Server)');
  ok((await wishCall('POST', `gateway/guests/${anna.id}/wish`, MORE, 'w')).status === 403, 'Werkstatt-Konto darf nicht für einen Gast eintragen');
  ok((await wishCall('GET', 'gateway/wish-guests', undefined, 'nobody')).status === 401 && (await wishCall('POST', `gateway/guests/${anna.id}/wish`, MORE,
    'nobody')).status === 401, 'Ohne Anmeldung: 401');
  ok(rows(MORE.title) === 0, 'Gegenprobe: die abgelehnten Versuche haben nichts angelegt');
  const names = (await wishCall('GET', 'gateway/wish-guests')).body.guests.map((g) => g.name);
  ok(names.includes('Anna') && names.includes('Bob') && !names.includes('Neu'), `Auswahl: aktive Gäste, kein Gast ohne Konto (${names})`);

  // ---- empty field as before ----
  const own = await wishCall('POST', 'wishes', { title: 'Eigener Wunsch', qty: 1 });
  ok(own.status === 201 || own.status === 200, 'Ohne Gast: der Wunsch des Admins wird wie bisher angelegt');
  ok(lineRead(h.app.data, 'SELECT gateway_ref AS r, user_id AS u FROM wishes WHERE title = ?', 'Eigener Wunsch').r === null, 'Ohne Gast: kein Bezug zur Pforte');

  // ---- the whole way ----
  const reqId = rid();
  const made = await wishCall('POST', `gateway/guests/${anna.id}/wish`, { ...MORE, request_id: reqId });
  ok(made.status === 201 && /^[a-z2-7]{12}$/.test(made.body.ref) && made.body.guest.name === 'Anna', `Eintragen für Anna (${made.status} ${JSON.stringify(made.body)})`);
  const wish = (await wishCall('GET', 'wishes')).body.items.find((w) => w.title === MORE.title);
  ok(wish && wish.user_id === anna.id && wish.gateway_ref === made.body.ref && wish.qty === 2 && wish.note === 'Bitte glatt' && wish.purpose === 'outdoor'
    && wish.link === MORE.link
    && wish.material === 'PLA' && wish.color === 'Blau', 'In der App ist es Annas Wunsch mit allen Angaben und der Nummer der Pforte');
  const mine = (await guest('GET', '/api/wishes', undefined, anna.cookie)).data.wishes.find((w) => w.ref === made.body.ref);
  ok(mine && mine.entered_by_workshop === true && mine.changeable !== false, 'Anna sieht den Wunsch mit dem Vermerk der Werkstatt');
  ok(!(await guest('GET', '/api/wishes', undefined, bob.cookie)).data.wishes.some((w) => w.ref === made.body.ref), 'Gegenprobe: Bob sieht den Wunsch nicht');
  ok((await guest('GET', `/api/wishes/${made.body.ref}`, undefined, bob.cookie)).status === 404, 'Gegenprobe: Bob kann ihn auch nicht öffnen');

  /** The mark of the wish with this title in the app (1 or 0). */
  const mark = (title) => lineRead(h.app.data, 'SELECT entered_by_workshop AS m FROM wishes WHERE title = ?', title)?.m;
  ok(mark(MORE.title) === 1 && mark('Eigener Wunsch') === 0, 'Die App merkt sich: Annas Wunsch ist von der Werkstatt eingetragen, der eigene Wunsch des Admins nicht');
  ok((await guest('POST', '/api/wishes', { title: 'Annas eigener', quantity: 1 }, anna.cookie)).status === 200
    && await h.waitUntil(async () => rows('Annas eigener') === 1), 'Anna trägt selbst einen Wunsch ein, er kommt in die App');
  ok(mark('Annas eigener') === 0, 'Gegenprobe: ein Wunsch, den der Gast selbst einträgt, hat in der App keinen Vermerk');

  // same ID: the same wish
  const twice = await wishCall('POST', `gateway/guests/${anna.id}/wish`, { ...MORE, request_id: reqId });
  ok(twice.status === 201 && twice.body.ref === made.body.ref && rows(MORE.title) === 1, 'Dieselbe Kennung noch einmal: derselbe Wunsch, kein Doppel');
  const thrice = await wishCall('POST', `gateway/guests/${anna.id}/wish`, { ...MORE, title: 'Zweite Vase', request_id: rid() });
  ok(thrice.status === 201 && thrice.body.ref !== made.body.ref, 'Gegenprobe: eine neue Kennung ist ein neuer Wunsch');

  // messages back and forth
  ok((await wishCall('POST', `wishes/${wish.id}/question`, { text: 'Passt Blau?' })).status === 200, 'Die Werkstatt fragt');
  ok(await h.waitUntil(async () => ((await guest('GET', `/api/wishes/${made.body.ref}`, undefined,
    anna.cookie)).data.messages || []).some((m) => m.text === 'Passt Blau?')), 'Anna liest die Frage');
  ok((await guest('POST', `/api/wishes/${made.body.ref}/message`, { text: 'Ja, passt' }, anna.cookie)).status === 200, 'Anna antwortet');
  ok(await h.waitUntil(async () => ((await wishCall('GET', 'wishes')).body.items.find((w) => w.id === wish.id).messages || []).some((m) => m.text === 'Ja, passt')),
    'Die App zeigt die Antwort');
  // state up to 'abgeholt' (picked up)
  ok((await wishCall('PUT', `wishes/${wish.id}`, { status: 'accepted' })).status === 200, 'Die Werkstatt nimmt an');
  ok(await h.waitUntil(async () => (await guest('GET', `/api/wishes/${made.body.ref}`, undefined, anna.cookie)).data.wishState === 'accepted'), 'Anna sieht: angenommen');
  ok((await wishCall('PUT', `wishes/${wish.id}`, { status: 'collected' })).status === 200, 'Die Werkstatt setzt auf abgeholt');
  ok(await h.waitUntil(async () => (await guest('GET', `/api/wishes/${made.body.ref}`, undefined, anna.cookie)).data.wishState === 'collected'), 'Anna sieht: abgeholt');

  // no duplicate after sync
  await syncRounds(raw.call);
  ok(rows(MORE.title) === 1 && rows('Zweite Vase') === 1, 'Nach mehreren Abgleichen kein Doppel');

  // ---- Photo ----
  await setFeatures(raw.call, { guest_gateway_photos: true });
  ok(await h.waitUntil(async () => gatewayRow("SELECT value AS v FROM settings WHERE key = 'feature_images'")?.v === '1'), 'Die Pforte weiß: Fotos der Gäste sind an');
  const withPhoto = await wishCall('POST', `gateway/guests/${bob.id}/wish`, { title: 'Mit Foto', qty: 1, photo: photo(), request_id: rid() });
  ok(withPhoto.status === 201, `Wunsch mit Foto (${withPhoto.status} ${JSON.stringify(withPhoto.body)})`);
  ok(await h.waitUntil(async () => lineRead(h.app.data, 'SELECT COUNT(*) AS n FROM wish_images wi JOIN wishes w ON w.id = wi.wish_id WHERE w.title = ?', 'Mit Foto').n === 1),
    'Das Foto kommt am Wunsch in der App an');
  const badPhoto = await wishCall('POST', `gateway/guests/${bob.id}/wish`, { title: 'Falsches Foto', photo: 'data:image/svg+xml;base64,PHN2Zy8+', request_id: rid() });
  ok(badPhoto.status === 400 && rows('Falsches Foto') === 0, 'Ein Foto, das kein JPEG oder PNG ist, wird abgelehnt, nichts angelegt');

  // ---- Checks ----
  ok((await wishCall('POST', `gateway/guests/${anna.id}/wish`, { qty: 1 })).status === 400, 'Ohne Titel: 400');
  ok((await wishCall('POST', `gateway/guests/${anna.id}/wish`, { ...MORE, title: 'X', request_id: 'zu kurz' })).status === 400, 'Ungültige Kennung: 400');
  ok((await wishCall('POST', 'gateway/guests/99999/wish', MORE)).status === 404, 'Unbekannter Gast: 404');
  const invited = (await call('GET', 'gateway/guests')).body.guests.find((g) => g.name === 'Neu');
  const inv = await wishCall('POST', `gateway/guests/${invited.user_id}/wish`, { ...MORE, title: 'Für Neu' });
  ok(inv.status === 409 && rows('Für Neu') === 0, 'Gast ohne Konto: 409, nichts angelegt');
  await call('PUT', `gateway/guests/${bob.id}`, { action: 'block' });
  const blocked = await wishCall('POST', `gateway/guests/${bob.id}/wish`, { ...MORE, title: 'Für Bob gesperrt' });
  ok(blocked.status === 409 && rows('Für Bob gesperrt') === 0, `Gesperrter Gast: 409, nichts angelegt (${blocked.status})`);
  ok(!(await wishCall('GET', 'gateway/wish-guests')).body.guests.some((g) => g.name === 'Bob'), 'Gesperrter Gast steht nicht in der Auswahl');
  await call('PUT', `gateway/guests/${bob.id}`, { action: 'release' });
  const freed = await wishCall('POST', `gateway/guests/${bob.id}/wish`, { ...MORE, title: 'Für Bob frei', request_id: rid() });
  ok(freed.status === 201, 'Gegenprobe: nach dem Freigeben geht es');
  const gone = await call('DELETE', `gateway/guests/${bob.id}`);
  const afterDelete = await wishCall('POST', `gateway/guests/${bob.id}/wish`, { ...MORE, title: 'Für Bob gelöscht' });
  ok(gone.status === 200 && afterDelete.status === 404 && rows('Für Bob gelöscht') === 0, `Gelöschter Gast: 404, nichts angelegt (${afterDelete.status})`);

  // ---- Emergency lock ----
  // ---- Log ----
  const log = appLog();
  ok(/Wunsch \w{12} für Gast \d+ eingetragen durch chef/.test(log) && !log.includes('Bitte glatt') && !log.includes('Vase für Anna') && !log.includes('(Anna)'),
    'Protokoll der App: wer für welche Gast-Nummer, ohne Namen und Inhalte');

  // ---- Gateway rebuild: no duplicate ----
  const fixed = { GATEWAY_PORT: new URL(gw.G).port, GATEWAY_SYNC_PORT: new URL(gw.I).port };
  await call('PUT', 'settings', { gateway_rebuild_auto: 0 });
  await gw.stop();
  for (const f of fs.readdirSync(gdata)) if (f.startsWith('gateway.db')) fs.rmSync(path.join(gdata, f));
  gw = await start(gdata, fixed);
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Die App sieht die neue, leere Pforte');
  const before = lineRead(h.app.data, 'SELECT COUNT(*) AS n FROM wishes').n;
  const rb = await call('POST', 'gateway/rebuild', { confirmed: true });
  ok(rb.status === 200, `Neuaufbau (${rb.status})`);
  await syncRounds(raw.call);
  ok(lineRead(h.app.data, 'SELECT COUNT(*) AS n FROM wishes').n === before && rows(MORE.title) === 1, 'Nach dem Neuaufbau kein Doppel in der App');
  const anew = wrapGuest(guestRequest(gw.G));
  const again = await anew('POST', '/api/auth/login', { name: 'Anna', password: PW });
  const wishesAgain = (await anew('GET', '/api/wishes', undefined, again.cookie)).data.wishes.filter((w) => w.ref === made.body.ref);
  ok(wishesAgain.length === 1, 'Nach dem Neuaufbau steht der Wunsch einmal bei Anna in der Pforte');
  ok(wishesAgain[0].entered_by_workshop === true, 'Nach dem Neuaufbau steht am Wunsch noch der Vermerk „Von der Werkstatt eingetragen“');
  const ownAgain = (await anew('GET', '/api/wishes', undefined, again.cookie)).data.wishes.find((w) => w.title === 'Annas eigener');
  ok(ownAgain && !ownAgain.entered_by_workshop, 'Gegenprobe: Annas eigener Wunsch bekommt beim Neuaufbau keinen Vermerk');
  ok(mark(MORE.title) === 1 && mark('Annas eigener') === 0, 'Die Vermerke in der App bleiben nach dem Neuaufbau, wie sie sind');

  // wish from before the update: the app does not know the note, the gateway does; the next sync adds it
  const dbw = new DatabaseSync(path.join(h.app.data, 'layerholm.db'));
  dbw.exec('PRAGMA busy_timeout = 5000');
  dbw.prepare('UPDATE wishes SET entered_by_workshop = 0').run();
  dbw.close();
  ok(mark(MORE.title) === 0, 'Vorbereitung: die App hat den Vermerk vergessen (Stand vor dem Update)');
  ok((await call('POST', 'gateway/rebuild', { confirmed: true })).status === 200, 'Zweiter Lauf (Abgleich mit der Pforte, die den Vermerk noch hat)');
  ok(await h.waitUntil(async () => mark(MORE.title) === 1) && mark('Annas eigener') === 0, 'Der Abgleich trägt den Vermerk in der App nach, nur am Wunsch der Werkstatt');
} finally {
  await gw.stop(); // the restarted gateway (after the rebuild), otherwise the process keeps running
  await h.stopAll();
}
