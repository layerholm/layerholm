// Photo attachments for guests: cleaning, upload and app side

import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { rooms } from '../../layerholm/gateway/lib/cleanup.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { createClamd } from '../../layerholm/gateway/lib/clamd.js';
import { clamdTarget, loadConfig } from '../../layerholm/gateway/lib/config.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { setSetting } from '../../layerholm/gateway/lib/helpers.js';
import { createImages } from '../../layerholm/gateway/lib/images.js';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { accountRemove } from '../../layerholm/gateway/lib/account-remove.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { createMessages } from '../../layerholm/gateway/lib/wish-messages.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { EICAR, startClamdStub } from '../clamd-stub.mjs';
import { SECRET, phoneJpeg, metaPng, webp } from '../gateway-photo-builders.mjs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayImages } from '../../layerholm/lib/gateway/gateway-images.js';
import { checkWish } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { createFeaturesSend } from '../../layerholm/lib/gateway/gateway-features.js';
import { ensureImageTable, imageCheck, imageSend, imagesDelete, imagesForInfo, imagesOfWish } from '../../layerholm/lib/guests/wish-images.js';
import { historyDelete } from '../../layerholm/lib/guests/wish-history.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { png, jpeg } from '../gateway-images.mjs';
import { cleanImage, detectType, jpegOrientation } from '../../layerholm/gateway/lib/image-clean.js';
import { account } from './gateway-account.helpers.mjs';

// ---------- gateway photos ----------
// Photo attachments for guests, part 2 (gateway, without network): switch, upload with check and virus scan, limits, ownership (foreign photos), attaching to wish and message,
// cleanup, data export and delete. Every claim has a counter-check in the same test.

const T0 = 1_800_000_000;

/** Request double: a stream with a content-length header. */
function request(buf, { length = buf.length } = {}) {
  const req = Object.assign(Readable.from([buf]), { headers: length === null ? {} : { 'content-length': String(length) }, setTimeout: () => req });
  return req;
}

/** Scanner double with a fixed result; counts calls and keeps the bytes it saw. */
/** Mock scanner that remembers what it got. */
const scanner = (status, extra = {}) => {
  const s = { calls: 0, seen: /** @type {Buffer[]} */ ([]),
    /** Remember the bytes and report the fixed verdict. */
    scan: async (/** @type {Buffer} */ b) => { s.calls += 1; s.seen.push(b); return { status, ...extra }; } };
  return s;
};

/** Database, services and clock; the function is switched on unless on is false. */
function layout({ scan = scanner('clean'), env = {}, on = true } = {}) {
  const db = openDb(':memory:');
  const config = loadConfig({ GATEWAY_DATA_DIR: '/tmp/x', ...env });
  const log = /** @type {any[]} */ ([]);
  const images = createImages({ db, config, nowSec: () => T0, scanner: scan, log: (k, f) => log.push([k, f]) });
  const w = createWishes({ db, nowSec: () => T0, images });
  const m = createMessages({ db, nowSec: () => T0, images });
  db.prepare('INSERT INTO heartbeat (id, app_last, key_version) VALUES (1, ?, 1)').run(T0);
  if (on) setSetting(db, 'feature_images', '1');
  return { db, images, w, m, config, log, scan, sync: createWishSync({ db, nowSec: () => T0, images: images.forSync }) };
}

/** Expect a RequestError with the status from a sync or async call. */
async function status(f) { try { await f(); } catch (e) { assert.ok(e instanceof RequestError, String(e)); return e.status; } return 200; }

test('Schalter aus: kein Upload, options meldet on=false; Schalter an: Upload geht (Gegenprobe)', async () => {
  const off = layout({ on: false });
  const anna = account(off.db, 'Anna', 1);
  assert.equal(off.images.options().on, false);
  assert.equal(await status(() => off.images.upload(anna, request(phoneJpeg()))), 503);
  assert.equal(off.scan.calls, 0, 'nichts gescannt');
  assert.equal(off.w.options().images.on, false, 'das Formular zeigt das Feld nicht');
  const on = layout();
  const bert = account(on.db, 'Bert', 2);
  assert.equal(on.w.options().images.on, true);
  assert.equal((await on.images.upload(bert, request(phoneJpeg()))).image.type, 'image/jpeg');
});

test('Upload speichert nur das gereinigte Bild (GPS weg) und liefert Typ und Maße; gescannt wird das Rohbild', async () => {
  const s = layout();
  const anna = account(s.db, 'Anna', 1);
  const raw = phoneJpeg({ orientation: 6 });
  const r = await s.images.upload(anna, request(raw));
  assert.deepEqual(Object.keys(r.image).sort(), ['height', 'id', 'size', 'type', 'width']);
  const row = s.db.prepare('SELECT bytes FROM guest_images WHERE id = ?').get(r.image.id);
  assert.equal(Buffer.from(row.bytes).includes(Buffer.from(SECRET.gps)), false, 'nichts davon in der Datenbank');
  assert.ok(raw.includes(Buffer.from(SECRET.gps)), 'Gegenprobe: das Rohbild hatte es');
  assert.ok(s.scan.seen[0].equals(raw), 'der Scanner sah das Rohbild');
});

test('Ohne erreichbaren Scanner wird nichts angenommen (503); nur wer den Scan ausdrücklich abschaltet, darf ohne', async () => {
  const none = layout({ scan: null });
  const anna = account(none.db, 'Anna', 1);
  assert.equal(none.images.options().on, false, 'Feld verschwindet');
  assert.equal(await status(() => none.images.upload(anna, request(phoneJpeg()))), 503);
  assert.equal(none.db.prepare('SELECT COUNT(*) n FROM guest_images').get().n, 0);
  const broken = layout({ scan: scanner('error', { reason: 'gone' }) });
  assert.equal(await status(() => broken.images.upload(account(broken.db, 'Bert', 2), request(phoneJpeg()))), 503, 'Scanner antwortet mit Fehler');
  assert.equal(broken.db.prepare('SELECT COUNT(*) n FROM guest_images').get().n, 0, 'nichts gespeichert');
  const off = layout({ scan: null, env: { GATEWAY_IMAGE_SCAN: '0' } });
  assert.equal(off.images.options().on, true);
  assert.equal((await off.images.upload(account(off.db, 'Cora', 3), request(phoneJpeg()))).image.type, 'image/jpeg', 'Gegenprobe: Scan ausdrücklich aus');
});

test('Fund des Scanners: 422, nichts gespeichert, Ereignis datei_virus', async () => {
  const s = layout({ scan: scanner('found', { signature: 'Test.Sig' }) });
  const anna = account(s.db, 'Anna', 1);
  assert.equal(await status(() => s.images.upload(anna, request(phoneJpeg()))), 422);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM guest_images').get().n, 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM events WHERE kind = 'file_virus'").get().n, 1);
});

test('Clamd-Weg mit Bytes: die Schein-clamd findet das Testmuster im Foto und lässt ein sauberes durch', async () => {
  const stub = await startClamdStub({ fileMode: 'real' });
  try {
    const scan = createClamd(clamdTarget(stub.target));
    const s = layout({ scan });
    const anna = account(s.db, 'Anna', 1);
    assert.equal((await s.images.upload(anna, request(phoneJpeg()))).image.type, 'image/jpeg');
    const dirty = Buffer.concat([phoneJpeg(), Buffer.from(EICAR)]);
    assert.equal(await status(() => s.images.upload(anna, request(dirty))), 422, 'Testmuster hinter dem Bildende wird trotzdem gesehen');
  } finally { await stub.stop(); }
});

test('Grenzen: Größe je Foto, Zahl je Wunsch, Anzahl lose Fotos, fehlende Länge, falscher Typ', async () => {
  const s = layout({ env: { GATEWAY_IMAGE_MAX_MB: '1', GATEWAY_IMAGES_PER_WISH: '2' } });
  const anna = account(s.db, 'Anna', 1);
  assert.equal(await status(() => s.images.upload(anna, request(Buffer.alloc(1048576 + 1, 1)))), 413, 'größer als 1 MB');
  assert.equal(await status(() => s.images.upload(anna, request(phoneJpeg(), { length: null }))), 411);
  assert.equal(await status(() => s.images.upload(anna, request(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')))), 400, 'SVG');
  const a = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  const b = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  assert.equal(await status(() => s.images.upload(anna, request(phoneJpeg()))), 409, 'drittes loses Foto bei Grenze 2');
  const { ref } = s.w.createWish(anna, { title: 'Halter', images: [a, b] });
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM guest_images WHERE wish_ref = ?').get(ref).n, 2);
  const c = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  assert.equal(await status(() => s.m.post(anna, ref, { text: 'noch eins', images: [c] })), 409, 'mit denen in den Nachrichten höchstens 2 je Wunsch');
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM messages').get().n, 0, 'die Nachricht wurde nicht geschrieben (Transaktion)');
});

/** Mock response that remembers status, header and content. */
const res = () => {
  const r = { code: 0, head: {}, body: null,
    /** Remember status and head. */
    writeHead(c, h) { r.code = c; r.head = h; },
    /** Remember content. */
    end(b) { r.body = b; } };
  return r;
};

test('Besitz: ein fremdes Foto lässt sich weder ansehen, noch entfernen, noch anhängen; Pfad und Nummer werden geprüft', async () => {
  const s = layout();
  const anna = account(s.db, 'Anna', 1), bert = account(s.db, 'Bert', 2);
  const id = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  const own = res();
  s.images.send(own, anna, id);
  assert.equal(own.code, 200);
  assert.equal(own.head['Content-Type'], 'image/jpeg');
  assert.equal(own.head['X-Content-Type-Options'], 'nosniff');
  assert.match(own.head['Content-Disposition'], /^inline; filename="foto\.jpg"$/);
  assert.match(own.head['Content-Security-Policy'], /sandbox/);
  assert.equal(await status(() => s.images.send(res(), bert, id)), 404, 'fremdes Foto ansehen: 404');
  assert.equal(await status(() => s.images.remove(bert, id)), 404);
  assert.equal(await status(() => s.w.createWish(bert, { title: 'Klau', images: [id] })), 400, 'fremdes Foto anhängen');
  for (const bad of ['../../etc/passwd', '..%2f..', '', 'ZZZZZZZZZZZZZZZZ', '0123456789abcdef', `${id}/../x`]) {
    assert.equal(await status(() => s.images.send(res(), anna, bad)), 404, `Pfad ${bad}`);
  }
  assert.equal(await status(() => s.w.createWish(anna, { title: 'X', images: ['../../x'] })), 400);
  assert.equal(await status(() => s.w.createWish(anna, { title: 'X', images: 'abc' })), 400);
  assert.equal(s.images.remove(anna, id).ok, true, 'Gegenprobe: das eigene lose Foto lässt sich entfernen');
});

test('Anhängen an Wunsch und Nachricht: Gast sieht seine Fotos, die App bekommt die Liste, ein gesendetes Foto bleibt', async () => {
  const s = layout();
  const anna = account(s.db, 'Anna', 1), bert = account(s.db, 'Bert', 2);
  const a = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  const { ref } = s.w.createWish(anna, { title: 'Halter', images: [a] });
  assert.equal(await status(() => s.images.remove(anna, a)), 409, 'gesendet: nicht mehr entfernbar');
  const b = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  const { id: messageId } = s.m.post(anna, ref, { images: [b] });
  const view = s.w.fetchOne(anna, ref);
  assert.deepEqual(view.images.map((i) => i.id), [a]);
  assert.deepEqual(view.messages.at(-1).images.map((i) => i.id), [b]);
  assert.equal(view.messages.at(-1).text, '(Foto)', 'nur Foto: Platzhaltertext');
  assert.equal(await status(() => s.w.fetchOne(bert, ref)), 404, 'Gegenprobe: ein anderer Gast sieht den Wunsch nicht');
  const list = s.sync.read(new URL(`http://x/sync/wish?ref=${ref}`)).images;
  assert.deepEqual(list.map((i) => [i.id, i.message_id]), [[a, null], [b, messageId]]);
  assert.match(list[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(await status(() => s.m.post(anna, ref, { text: 'x', images: [a] })), 400, 'ein schon gesendetes Foto lässt sich nicht noch einmal anhängen');
});

test('Schalter aus beim Absenden: mit Fotos 503, ohne Fotos geht der Wunsch (Gegenprobe)', async () => {
  const s = layout();
  const anna = account(s.db, 'Anna', 1);
  const a = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  setSetting(s.db, 'feature_images', '0');
  assert.equal(await status(() => s.w.createWish(anna, { title: 'Mit', images: [a] })), 503);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM wishes').get().n, 0);
  assert.ok(s.w.createWish(anna, { title: 'Ohne' }).ref);
});

test('Der Befehl features_set schaltet bilder; ein falscher Typ ist 400', () => {
  const s = layout({ on: false });
  const commands = createCommands({ db: s.db, nowSec: () => T0 });
  assert.equal(s.images.on(), false);
  commands.runCommand({ command_id: 'features-images-aaaa', kind: 'features_set', pickup: false, catalog: false, guest_images: true });
  assert.equal(s.images.options().on, true);
  assert.throws(() => commands.runCommand({ command_id: 'features-images-bbbb', kind: 'features_set', pickup: false, catalog: false, guest_images: 'yes' }),
    (e) => e.status === 400);
});

test('Aufräumen: lose Fotos gehen nach 24 Stunden, angehängte bleiben; Löschen von Wunsch und Konto nimmt die Fotos mit', async () => {
  const s = layout();
  const anna = account(s.db, 'Anna', 1);
  const a = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  await s.images.upload(anna, request(phoneJpeg()));
  const { ref } = s.w.createWish(anna, { title: 'Halter', images: [a] });
  assert.equal(rooms(s.db, T0 + 23 * 3600).images, 0, 'vor 24 Stunden bleibt das lose Foto');
  assert.equal(rooms(s.db, T0 + 25 * 3600).images, 1, 'danach geht es');
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM guest_images').get().n, 1, 'das angehängte bleibt');
  s.db.prepare('DELETE FROM wishes WHERE ref = ?').run(ref);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM guest_images').get().n, 0, 'Wunsch weg: Foto weg (CASCADE)');
  const b = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  s.w.createWish(anna, { title: 'Zwei', images: [b] });
  const done = accountRemove(s.db, 1);
  assert.equal(done.counters.guest_images, 1);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM guest_images').get().n, 0, 'Konto weg: Fotos weg');
});

test('Auskunft der Pforte nennt die Fotos mit Art, Größe und Zeit, aber ohne Bytes und Prüfsumme', async () => {
  const s = layout();
  const anna = account(s.db, 'Anna', 1);
  const a = (await s.images.upload(anna, request(phoneJpeg()))).image.id;
  s.w.createWish(anna, { title: 'Halter', images: [a] });
  await s.images.upload(anna, request(phoneJpeg()));
  const info = createInfo({ db: s.db }).forAccount('ext-1');
  assert.equal(info.wishes[0].photos.length, 1);
  assert.deepEqual(Object.keys(info.wishes[0].photos[0]).sort(), ['generated_at', 'height_px', 'mime_type', 'on', 'size_bytes', 'width_px']);
  assert.equal(info.loose_photos.length, 1, 'auch das noch nicht gesendete Foto steht da');
  assert.equal(JSON.stringify(info).includes('sha256'), false);
});

// ---------- gateway photos app ----------
// Photo attachments for guests, app side without network (lib/gateway/gateway-images.js, lib/guests/wish-images.js): photos only arrive with the feature, are checked against
// checksum, size and type, network errors are retried, unusable ones are rejected; delivery with a fixed type; delete and data export. Counter-check per case.

/** SHA-256 as hex. */
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Database with the tables the photos need. */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT, gateway_id INTEGER)');
  ensureImageTable(db);
  return db;
}
/** Entry of the list from the gateway for bytes. */
const entry = (id, bytes, over = {}) => ({ id, messageId: null, type: 'image/jpeg', width: 8, height: 6, size: bytes.length, sha256: sha(bytes), ...over });
/** Module with a gateway double; files maps id → bytes (or an Error). */
function module(db, files, { on = true } = {}) {
  const calls = /** @type {string[]} */ ([]);
  /** Mock gateway client: returns the bytes or throws the error. */
  const image = async (id) => {
    calls.push(id);
    const f = files[id];
    if (f instanceof Error) throw f;
    return { buf: f, sha256: sha(f) };
  };
  const client = { image };
  const logs = /** @type {string[]} */ ([]);
  const m = createGatewayImages({ db, gateway: () => ({ connection: { client } }), imagesOn: () => on, log: (t) => logs.push(t) });
  return { m, calls, logs };
}
/** Status of all photos of the database. */
const states = (db) => db.prepare('SELECT gateway_id, status, reason FROM wish_images ORDER BY id').all().map((r) => `${r.gateway_id}:${r.status}`);

test('Mit der Funktion: das Foto wird geholt, geprüft und gespeichert; ohne Funktion bleibt es vorgemerkt und wird nicht geholt (Gegenprobe)', async () => {
  const bytes = phoneJpeg();
  const db = database();
  const off = module(db, { aaaaaaaaaaaaaaaa: bytes }, { on: false });
  assert.equal(off.m.register(1, [entry('aaaaaaaaaaaaaaaa', bytes)]), 1);
  assert.equal(await off.m.pull(), 0);
  assert.deepEqual([off.calls, states(db)], [[], ['aaaaaaaaaaaaaaaa:pending']], 'Funktion aus: nichts geholt');
  const on = module(db, { aaaaaaaaaaaaaaaa: bytes });
  assert.equal(on.m.register(1, [entry('aaaaaaaaaaaaaaaa', bytes)]), 0, 'zweimal vormerken ändert nichts');
  await on.m.pull();
  assert.deepEqual(states(db), ['aaaaaaaaaaaaaaaa:ok']);
  assert.equal(Buffer.from(db.prepare('SELECT bytes FROM wish_images').get().bytes).equals(bytes), true);
});

test('Falsche Prüfsumme, falscher Typ, falsche Größe, fremde Daten: abgelehnt mit Grund (Gegenprobe: das passende Foto geht)', async () => {
  const good = phoneJpeg(), other = phoneJpeg({ width: 9 });
  const db = database();
  const files = { '1111111111111111': good, '2222222222222222': other, '3333333333333333': png(), '4444444444444444': Buffer.from('<svg/>'), '5555555555555555': good };
  const { m } = module(db, files);
  m.register(1, [entry('1111111111111111', good), entry('2222222222222222', good), entry('3333333333333333', png(), { type: 'image/jpeg' }),
    entry('4444444444444444', Buffer.from('<svg/>'), { type: 'image/png' }), entry('5555555555555555', good, { size: good.length + 1 })]);
  await m.pull(); await m.pull();
  assert.deepEqual(states(db), ['1111111111111111:ok', '2222222222222222:rejected', '3333333333333333:rejected', '4444444444444444:rejected', '5555555555555555:rejected']);
  assert.match(db.prepare("SELECT reason FROM wish_images WHERE gateway_id = '2222222222222222'").get().reason, /Prüfsumme/);
  assert.match(db.prepare("SELECT reason FROM wish_images WHERE gateway_id = '3333333333333333'").get().reason, /kein JPEG/);
  assert.equal(db.prepare("SELECT bytes FROM wish_images WHERE status = 'rejected' AND bytes IS NOT NULL").all().length, 0, 'abgelehnte Fotos haben keine Bytes');
  assert.equal(imageCheck(good, entry('x', good), sha(good)), null, 'Gegenprobe direkt');
  assert.match(imageCheck(good, entry('x', good), 'a'.repeat(64)), /Prüfsumme/, 'Prüfsumme aus dem Kopf der Antwort zählt auch');
});

test('Netzfehler: das Foto bleibt vorgemerkt und kommt beim nächsten Durchgang; 404 von der Pforte lehnt endgültig ab', async () => {
  const bytes = phoneJpeg();
  const db = database();
  const files = {
    aaaaaaaaaaaaaaaa: new Error('Pforte http://x nicht erreichbar (ECONNREFUSED)'),
    bbbbbbbbbbbbbbbb: Object.assign(new Error('Pforte antwortet mit 404'), { status: 404 }),
  };
  const { m } = module(db, files);
  m.register(1, [entry('aaaaaaaaaaaaaaaa', bytes), entry('bbbbbbbbbbbbbbbb', bytes)]);
  await m.pull();
  assert.deepEqual(states(db), ['aaaaaaaaaaaaaaaa:pending', 'bbbbbbbbbbbbbbbb:rejected']);
  files.aaaaaaaaaaaaaaaa = bytes;
  await m.pull();
  assert.deepEqual(states(db), ['aaaaaaaaaaaaaaaa:ok', 'bbbbbbbbbbbbbbbb:rejected']);
});

/** Mock response that remembers status, header and content. */
const resApp = () => {
  const r = { code: 0, head: /** @type {any} */ ({}), body: null,
    /** Remember status and head. */
    writeHead(c, h) { r.code = c; r.head = h; },
    /** Remember content. */
    end(b) { r.body = b; } };
  return r;
};

/** Status code with which a call answers (200 or the error). */
const statusOf = (call) => {
  try { call(); } catch (e) { return e.status; } // the error carries the status
  return 200;
};

test('Auslieferung: Typ aus der Datenbank, nosniff, fester Name, sandbox; fremder Wunsch, Unbekanntes, abgelehnte und schlechte Nummern sind 404 bzw. 400', async () => {
  const bytes = phoneJpeg();
  const db = database();
  const { m } = module(db, { aaaaaaaaaaaaaaaa: bytes });
  m.register(1, [entry('aaaaaaaaaaaaaaaa', bytes), entry('bbbbbbbbbbbbbbbb', bytes)]);
  await m.pull();
  const id = imagesOfWish(db, 1)[0].id;
  const r = resApp();
  imageSend(r, db, 1, String(id), HttpError);
  assert.deepEqual([r.code, r.head['Content-Type'], r.head['X-Content-Type-Options'], r.head['Content-Disposition']],
    [200, 'image/jpeg', 'nosniff', 'inline; filename="foto.jpg"']);
  assert.match(r.head['Content-Security-Policy'], /sandbox/);
  /** Status for wish and photo number. */
  const code = (wish, n) => statusOf(() => imageSend(resApp(), db, wish, n, HttpError));
  assert.equal(code(2, String(id)), 404, 'ein Foto eines anderen Wunsches');
  assert.equal(code(1, String(imagesOfWish(db, 1)[1].id)), 404, 'noch nicht geholt');
  for (const bad of ['../x', '1;2', '', undefined, '1e3', '-1']) assert.equal(code(1, bad), 400, `Nummer ${bad}`);
  assert.equal(code(1, '99999'), 404);
});

test('Löschen: Verlauf und Fotos gehen zusammen; die Liste der Fotos kennt die Nachricht über die Nummer der Pforte', async () => {
  const bytes = phoneJpeg();
  const db = database();
  db.exec("INSERT INTO wish_messages (id, wish_id, sender, text, created_at, gateway_id) VALUES (7, 1, 'guest', 'Foto', 'x', 42)");
  const { m } = module(db, { aaaaaaaaaaaaaaaa: bytes, bbbbbbbbbbbbbbbb: bytes });
  m.register(1, [entry('aaaaaaaaaaaaaaaa', bytes), entry('bbbbbbbbbbbbbbbb', bytes, { messageId: 42 })]);
  await m.pull();
  assert.deepEqual(imagesOfWish(db, 1).map((i) => i.message_id), [null, 7]);
  assert.equal(imagesForInfo(db, 1).length, 2);
  assert.equal(imagesForInfo(db, 1).some((i) => 'bytes' in i), false, 'no raw bytes in the information');
  historyDelete(db, 2);
  assert.equal(imagesOfWish(db, 1).length, 2, 'Gegenprobe: ein anderer Wunsch bleibt unberührt');
  historyDelete(db, 1);
  assert.deepEqual([imagesOfWish(db, 1).length, db.prepare('SELECT COUNT(*) n FROM wish_messages').get().n], [0, 0]);
  assert.equal(imagesDelete(new DatabaseSync(':memory:'), 1), 0, 'Teil-Datenbank ohne Tabelle: nichts zu löschen, kein Fehler');
});

test('checkWish: die Fotoliste der Pforte wird geprüft, Kaputtes fällt weg; Funktionen: bilder geht nur mit, wenn die App es kennt', async () => {
  const wish = { ref: 'abcdefghijkl', ext_id: 7, name: 'A', title: 'V', state: 'received', quantity: 1, rev: 1, app_rev: 0, parts_done: 0, parts_total: 1, colors: [] };
  const base = { wish, messages: [] };
  const ok = { id: 'aaaaaaaaaaaaaaaa', message_id: 3, type: 'image/png', width: 4, height: 3, size: 100, sha256: 'a'.repeat(64) };
  const bad = [{ ...ok, id: '../../x' }, { ...ok, type: 'image/svg+xml' }, { ...ok, size: 10 ** 9 }, { ...ok, sha256: 'zz' }, 'x', null];
  const list = checkWish({ ...base, images: [ok, ...bad] }, 'abcdefghijkl').images;
  assert.deepEqual(list, [{ id: 'aaaaaaaaaaaaaaaa', messageId: 3, type: 'image/png', width: 4, height: 3, size: 100, sha256: 'a'.repeat(64) }]);
  assert.deepEqual(checkWish(base, 'abcdefghijkl').images, [], 'ältere Pforte ohne Feld');
  const calls = /** @type {any[]} */ ([]);
  /** Mock command to the gateway: remembers the fields. */
  const send = async (k, f) => { calls.push(f); };
  /** Sender for the feature switches with a mock client. */
  const mk = (extra) => createFeaturesSend({ db: new DatabaseSync(':memory:'), client: () => ({ runCommand: send }), pickupOn: () => false, catalogOn: () => false, ...extra });
  await mk({}).dispatch();
  await mk({ imagesOn: () => true }).dispatch();
  assert.deepEqual(calls.map((c) => 'guest_images' in c ? c.guest_images : 'missing'), ['missing', true]);
});

// ---------- gateway photos clean ----------
// Photo attachments for guests, part 1 (gateway, without network): cleanImage removes metadata, keeps only the camera orientation, rejects everything else.
// Every claim has a counter-check: the input image really contains the secret (otherwise the check would be worthless).

const MAX = 6 * 1048576;
/** Does the buffer contain the text? */
const has = (b, t) => b.includes(Buffer.from(t));
/** Error code of cleanImage for a buffer. */
/** Error code with which cleanImage rejects, or 'ok'. */
const codeOf = (b) => {
  try { cleanImage(b, { maxBytes: MAX }); } catch (e) { return e.code; } // the error carries the code
  return 'ok';
};

test('JPEG: GPS, Kamera, XMP, ICC, IPTC und Kommentar sind weg, Bild und Maße bleiben', () => {
  const raw = phoneJpeg();
  for (const s of Object.values(SECRET)) assert.ok(has(raw, s), `Gegenprobe: Eingang enthält ${s}`);
  const out = cleanImage(raw, { maxBytes: MAX });
  for (const s of Object.values(SECRET)) assert.equal(has(out.bytes, s), false, `${s} ist raus`);
  assert.equal(out.type, 'image/jpeg');
  assert.deepEqual([out.width, out.height], [8, 6]);
  assert.equal(detectType(out.bytes), 'image/jpeg');
  assert.match(out.sha256, /^[0-9a-f]{64}$/);
});

test('JPEG: die Ausrichtung der Kamera bleibt als einziger Eintrag, ohne GPS', () => {
  const out = cleanImage(phoneJpeg({ orientation: 6 }), { maxBytes: MAX });
  assert.equal(jpegOrientation(out.bytes), 6, 'Ausrichtung 6 bleibt');
  assert.equal(has(out.bytes, SECRET.gps) || has(out.bytes, SECRET.make), false);
  assert.equal(jpegOrientation(cleanImage(phoneJpeg({ orientation: 1 }), { maxBytes: MAX }).bytes), 1, 'Gegenprobe: aufrecht bleibt ohne Eintrag');
  assert.equal(has(cleanImage(phoneJpeg({ orientation: 1 }), { maxBytes: MAX }).bytes, 'Exif'), false, 'aufrecht: gar kein EXIF-Block');
  const twice = cleanImage(out.bytes, { maxBytes: MAX });
  assert.ok(twice.bytes.equals(out.bytes), 'ein zweites Reinigen ändert nichts');
});

test('JPEG mit angehängtem Zweitbild und Rest nach dem Bildende: alles danach fällt weg', () => {
  const raw = Buffer.concat([jpeg({ withMetadata: false }), Buffer.from('PK\u0003\u0004secret-archive')]);
  assert.ok(has(raw, 'secret-archive'));
  assert.equal(has(cleanImage(raw, { maxBytes: MAX }).bytes, 'secret-archive'), false, 'Polyglot (Bild + ZIP) wird abgeschnitten');
  assert.equal(has(cleanImage(jpeg(), { maxBytes: MAX }).bytes, 'zweites Bild'), false);
});

test('PNG: Text-, EXIF- und Zeitblöcke sind weg', () => {
  const raw = metaPng();
  assert.ok(has(raw, SECRET.comment) && has(raw, SECRET.gps));
  const out = cleanImage(raw, { maxBytes: MAX });
  assert.equal(has(out.bytes, SECRET.comment) || has(out.bytes, SECRET.gps) || has(out.bytes, 'tIME') || has(out.bytes, 'eXIf'), false);
  assert.deepEqual([out.type, out.width, out.height], ['image/png', 4, 3]);
});

test('WebP: EXIF, XMP und ICC sind weg, die Flags im Kopf auch', () => {
  const raw = webp();
  for (const s of [SECRET.gps, SECRET.xmp, SECRET.icc]) assert.ok(has(raw, s));
  const out = cleanImage(raw, { maxBytes: MAX });
  for (const s of [SECRET.gps, SECRET.xmp, SECRET.icc, 'EXIF', 'XMP ', 'ICCP']) assert.equal(has(out.bytes, s), false, `${s} ist raus`);
  assert.deepEqual([out.type, out.width, out.height], ['image/webp', 16, 12]);
  const x = out.bytes.indexOf('VP8X');
  assert.equal(out.bytes[x + 8] & (0x20 | 0x08 | 0x04), 0, 'Flags für ICC, EXIF, XMP gelöscht');
  assert.equal(cleanImage(webp({ meta: false }), { maxBytes: MAX }).type, 'image/webp', 'Gegenprobe: WebP ohne Metadaten geht durch');
});

test('Alles andere wird abgelehnt: SVG, GIF, HEIC, Text, Skript, leer, zu groß, animiert, kaputt, Pixelbombe', () => {
  assert.equal(codeOf(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), 'type');
  assert.equal(codeOf(Buffer.from('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;;;;')), 'type');
  assert.equal(codeOf(Buffer.from('<html><script>x</script></html>')), 'type');
  assert.equal(codeOf(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(20)])), 'heif');
  assert.equal(codeOf(Buffer.alloc(0)), 'empty');
  assert.equal(codeOf(Buffer.alloc(MAX + 1, 0xff)), 'too_big');
  assert.equal(codeOf(webp({ animated: true })), 'animated');
  assert.equal(codeOf(phoneJpeg().subarray(0, 40)), 'broken');
  assert.equal(codeOf(png(30000, 30000, { roh: Buffer.alloc(8) })), 'dimensions', 'Pixelbombe: kleine Datei, riesige Maße');
  assert.equal(codeOf(webp({ width: 16000, height: 16000, meta: false })), 'dimensions');
  assert.equal(codeOf(phoneJpeg({ width: 8, height: 6 })), 'ok', 'Gegenprobe: ein gutes Foto geht');
  assert.equal(codeOf(png()), 'ok');
});
