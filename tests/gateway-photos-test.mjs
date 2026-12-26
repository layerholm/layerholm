// Photo attachments for guests, app against a real gateway with a mock clamd (NOT tested against a real clamd):
// switch off = upload rejected and field invisible; on = photo with GPS is stored without GPS and arrives without GPS in the app (wish and message);
// other guests see nothing; mock virus, SVG and scanner not reachable are rejected; "Nur ansehen" sees no photos; data export lists them; deleting a guest cleans up.
// Usage: node tests/gateway-photos-test.mjs
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { client, setFeatures, ok, startServer, tempDir, waitUntil } from './helpers.mjs';
import { EICAR, startClamdStub } from './clamd-stub.mjs';
import { run, start } from './gateway-helpers.mjs';
import { SECRET, phoneJpeg } from './gateway-photo-builders.mjs';

/**
 * Read rows from a database (read only).
 * @param {string} file
 * @param {string} sql
 * @param {any[]} params
 * @returns {any[]}
 */
function rowsOf(file, sql, params) {
  const d = new DatabaseSync(file, { readOnly: true });
  try { return d.prepare(sql).all(...params); } finally { d.close(); }
}

const data = tempDir('lh-gateway-photos-');
run(data, {}, '--create-key');
const PW = 'Lila-Pinguin-Tanzt-77!';
const clamd = await startClamdStub({ fileMode: 'real' });
const gateway = await start(data, { GATEWAY_CLAMD: clamd.target });
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: `${data}/sync-key.json`, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);
/** Wait for a condition. */
const until = (f) => waitUntil(f, 12000, 150);
/** Does the buffer contain the text? */
const has = (b, t) => Buffer.from(b).includes(Buffer.from(t));

/** Request to the guest port: JSON or raw bytes. */
async function guest(method, url, body, cookie = '') {
  const raw = Buffer.isBuffer(body);
  const kind = raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {};
  const head = { 'X-Guest-Dialect': 'en2', ...kind, ...(cookie ? { cookie } : {}) };
  const r = await fetch(`${gateway.G}${url}`, { method, headers: head, body: raw ? body : body && JSON.stringify(body) });
  const bytes = Buffer.from(await r.arrayBuffer());
  let parsed = {};
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { parsed = {}; }
  return { status: r.status, data: parsed, bytes, head: r.headers, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
/** Invite and sign in a guest. */
async function account(name) {
  const e = await call('POST', 'gateway/guests', { name, permanent: true });
  const r = await guest('POST', `/api/public/invitation/${e.body.path.slice(3)}`, { password: PW });
  return { id: e.body.guest.user_id, cookie: r.cookie };
}
/** Read rows from the gateway database. */
const gatewayRows = (sql, ...p) => rowsOf(path.join(data, 'gateway.db'), sql, p);
/** Read rows from the app database. */
const appRows = (sql, ...p) => rowsOf(path.join(app.data, 'layerholm.db'), sql, p);
/** Find a wish in the app by title. */
const appWish = async (title) => ((await call('GET', 'wishes')).body.items || []).find((w) => w.title === title);

const startFailed = !gateway.running || !app.isReady;
if (startFailed) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { wishes: true, guest_gateway: true });
  /** Gateway and app connected? */
  const connected = async () => (await call('GET', 'gateway/status')).body.connected === true;
  ok(await until(connected), 'Pforte verbunden');
  const anna = await account('Anna'), bert = await account('Bert');
  const jpg = phoneJpeg({ orientation: 6 });
  ok(has(jpg, SECRET.gps), 'Gegenprobe: das Testfoto enthält GPS-Daten');

  // ---- switch off (default) ----
  /** Options of the gateway from Anna's point of view. */
  const options = async () => (await guest('GET', '/api/wishes/options', undefined, anna.cookie)).data;
  ok((await options()).images?.on === false, 'Schalter aus: das Formular zeigt kein Fotofeld (images.on = false)');
  ok((await guest('POST', '/api/images', jpg, anna.cookie)).status === 503, 'Schalter aus: Upload abgelehnt (503)');
  ok(gatewayRows('SELECT COUNT(*) n FROM guest_images')[0].n === 0, 'Schalter aus: nichts gespeichert');

  // ---- switch on ----
  await setFeatures(call, { guest_gateway_photos: true });
  ok(await until(async () => (await options()).images?.on === true), 'Schalter an (die App meldet ihn): Fotofeld sichtbar');
  const up = await guest('POST', '/api/images', jpg, anna.cookie);
  ok(up.status === 200 && up.data.image?.type === 'image/jpeg', 'Upload mit GPS-Foto: angenommen');
  ok(!/sha256|bytes/.test(JSON.stringify(up.data)), 'Gast bekommt keine Prüfsumme');
  const id1 = up.data.image.id;
  const thumb = await guest('GET', `/api/images/${id1}`, undefined, anna.cookie);
  ok(thumb.status === 200 && thumb.head.get('content-type') === 'image/jpeg' && thumb.head.get('x-content-type-options') === 'nosniff'
    && /^inline; filename="foto\.jpg"$/.test(thumb.head.get('content-disposition'))
    && /sandbox/.test(thumb.head.get('content-security-policy')), 'Vorschau: Typ, nosniff, Dateiname, sandbox');
  ok(!has(thumb.bytes, SECRET.gps) && !has(thumb.bytes, SECRET.make) && !has(thumb.bytes, SECRET.xmp), 'Vorschau ohne GPS, Kamera und XMP');
  const stored = gatewayRows('SELECT bytes FROM guest_images WHERE id = ?', id1)[0].bytes;
  ok(has(stored, 'Exif') && !has(stored, SECRET.gps),
    'In der Pforte liegt nur die Ausrichtung (kleiner EXIF-Block), kein GPS');

  // ---- other guests, mock virus, SVG ----
  ok((await guest('GET', `/api/images/${id1}`, undefined, bert.cookie)).status === 404, 'Bert sieht Annas Foto nicht (404)');
  ok((await guest('GET', `/api/images/${id1}`)).status === 401, 'Ohne Anmeldung kein Foto (401)');
  ok((await guest('DELETE', `/api/images/${id1}`, undefined, bert.cookie)).status === 404, 'Bert kann Annas Foto nicht entfernen');
  ok((await guest('POST', '/api/wishes', { title: 'Klau', images: [id1] }, bert.cookie)).status === 400, 'Bert kann Annas Foto nicht an einen Wunsch hängen');
  const dirty = await guest('POST', '/api/images', Buffer.concat([jpg, Buffer.from(EICAR)]), anna.cookie);
  ok(dirty.status === 422, 'Schein-Virus: abgelehnt (422)');
  const svg = await guest('POST', '/api/images', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), anna.cookie);
  ok(svg.status === 400 && /JPEG, PNG oder WebP/.test(svg.data.error), 'SVG: abgelehnt mit Satz');
  ok(gatewayRows('SELECT COUNT(*) n FROM guest_images')[0].n === 1, 'Es liegt nur das eine gute Foto in der Pforte');

  // ---- Wish with photo, message with photo ----
  const made = await guest('POST', '/api/wishes', { title: 'Holder', images: [id1] }, anna.cookie);
  ok(made.status === 200 || made.status === 201, 'Wunsch mit Foto abgeschickt');
  const ref = made.data.ref;
  const up2 = await guest('POST', '/api/images', phoneJpeg({ width: 10, height: 10 }), anna.cookie);
  ok((await guest('POST', `/api/wishes/${ref}/message`, { text: 'So sieht es aus', images: [up2.data.image.id] }, anna.cookie)).status === 200, 'Nachricht mit Foto gesendet');
  const view = (await guest('GET', `/api/wishes/${ref}`, undefined, anna.cookie)).data;
  ok(view.images?.length === 1 && view.messages.at(-1).images?.length === 1, 'Gast sieht das Foto am Wunsch und an der Nachricht');
  ok((await guest('GET', `/api/wishes/${ref}`, undefined, bert.cookie)).status === 404, 'Bert sieht den Wunsch nicht');

  // ---- in the app ----
  ok(await until(async () => ((await appWish('Holder'))?.images || []).filter((b) => b.status === 'ok').length === 2), 'Die App holt beide Fotos');
  const w = await appWish('Holder');
  const wishImage = w.images.find((b) => b.message_id === null), msgImage = w.images.find((b) => b.message_id !== null);
  ok(wishImage && msgImage && w.messages.some((m) => m.id === msgImage.message_id && m.text === 'So sieht es aus'),
    'Ein Foto gehört zum Wunsch, eines zur Nachricht (mit Nummer der Nachricht)');
  const got = await call('GET', `wishes/${w.id}/image?n=${wishImage.id}`, undefined, 'a', true);
  ok(got.status === 200 && got.headers.get('content-type') === 'image/jpeg' && got.headers.get('x-content-type-options') === 'nosniff'
    && /^inline; filename="foto\.jpg"$/.test(got.headers.get('content-disposition'))
    && /sandbox/.test(got.headers.get('content-security-policy')), 'App liefert mit Typ, nosniff, festem Namen, sandbox');
  ok(!has(got.buf, SECRET.gps) && !has(got.buf, SECRET.icc), 'In der App liegt das Foto ohne GPS und ICC');
  ok((await call('GET', `wishes/${w.id}/image?n=99999`, undefined, 'a', true)).status === 404, 'Unbekanntes Foto: 404');
  ok((await call('GET', `wishes/${w.id}/image?n=../x`, undefined, 'a', true)).status === 400, 'Ungültige Nummer: 400');
  await call('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  ok((await call('GET', `wishes/${w.id}/image?n=${wishImage.id}`, undefined, 'v', true)).status === 403, '„Nur ansehen“ sieht kein Foto (403), Gegenprobe: der Admin schon');
  const info = await call('GET', `wishes/data-info/${anna.id}`);
  const infoText = JSON.stringify(info.body);
  ok(info.status === 200 && /guest_images/.test(infoText) && !/"bytes"|sha256/.test(infoText), 'Auskunft der App nennt die Fotos (nur Angaben)');
  const own = await guest('GET', '/api/auth/data-access', undefined, anna.cookie);
  ok(own.status === 200 && /Nachricht/.test(JSON.stringify(own.data)) && /"photos"/.test(JSON.stringify(own.data)), 'Auskunft des Gasts in der Pforte nennt die Fotos');

  // ---- Scanner not reachable ----
  await clamd.stop();
  const noScan = await guest('POST', '/api/images', phoneJpeg({ width: 12, height: 9 }), anna.cookie);
  ok(noScan.status === 503 && /Virenpr/.test(noScan.data.error), 'Scanner nicht erreichbar: nichts angenommen, klare Meldung');
  ok(gatewayRows('SELECT COUNT(*) n FROM guest_images WHERE wish_ref IS NULL')[0].n === 0, 'und nichts gespeichert');

  // ---- Switch off again ----
  await setFeatures(call, { guest_gateway_photos: false });
  ok(await until(async () => (await options()).images?.on === false), 'Schalter aus: das Feld verschwindet wieder');
  const off = await call('GET', `wishes/${w.id}/image?n=${wishImage.id}`, undefined, 'a', true);
  ok(off.status === 404 && !(await appWish('Holder')).images, 'Schalter aus: App liefert und zeigt keine Fotos');

  // ---- Delete guest ----
  ok(appRows('SELECT COUNT(*) n FROM wish_images')[0].n === 2, 'vor dem Löschen: zwei Fotos in der App');
  ok((await call('DELETE', `gateway/guests/${anna.id}`)).status === 200, 'Anna gelöscht');
  ok(appRows('SELECT COUNT(*) n FROM wish_images')[0].n === 0, 'App: keine Fotos mehr');
  ok(await until(async () => gatewayRows('SELECT COUNT(*) n FROM guest_images')[0].n === 0), 'Pforte: keine Fotos mehr');
  ok(!/Trace|node:internal/.test(app.log() + gateway.log()), 'Kein Absturz in den Protokollen');
}
await app.stop?.();
await gateway.stop();
