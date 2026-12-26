// Gateway M8, logic without network: photo of the finished print (rewrite image, ownership, cleanup), ready for pickup with a note, pickup appointment (propose, confirm, rules),
// question catalog of the workshop (set, evaluation, version in the wish, old wish stays editable) and schema 4 -> 5. Every claim has a counter-check in the same test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, jpeg, png } from '../gateway-images.mjs';
import { rooms } from '../../layerholm/gateway/lib/cleanup.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { PHOTO_MAX_BYTES, PhotoError, cleanPhoto } from '../../layerholm/gateway/lib/photo-check.js';
import { sendPhoto } from '../../layerholm/gateway/lib/photo-api.js';
import { createPhotoSync } from '../../layerholm/gateway/lib/photo-sync.js';
import { CATALOG_DEFAULT } from '../../layerholm/gateway/lib/material-choice.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { createAppointment } from '../../layerholm/gateway/lib/wish-appointment.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';
import { tagFrom } from '../../layerholm/gateway/lib/wish-states.js';

const T0 = 1_800_000_000;
const TAG = 86400;

/** Gateway in memory with a controllable clock. */
function layout() {
  const db = openDb(':memory:');
  const clock = { atSec: T0 };
  /** Clock of the check. */
  const nowSec = () => clock.atSec;
  const commands = createCommands({ db, nowSec });
  commands.runCommand({ command_id: 'features-start-abcdef', kind: 'features_set', pickup: true, catalog: true });
  return { db, clockFn: clock, nowSec, w: createWishes({ db, nowSec }), sync: createWishSync({ db, nowSec }), commands,
    photo: createPhotoSync({ db, nowSec }), appointment: createAppointment({ db, nowSec }) };
}

/** Create an account (the row only). */
function account(db, name, ext) {
  const kid = `k-${name}`;
  const sql = 'INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (:id, :ext, :name, :lower, :hash, :time)';
  db.prepare(sql).run({ id: kid, ext, name, lower: name.toLowerCase(), hash: 'x', time: T0 });
  return { kid, name };
}

/** Expect the error of a call with a status; returns the error. */
function error(f, status) {
  let caught = null;
  assert.throws(f, (e) => { caught = e; return e instanceof RequestError && e.status === status; }, `Abbruch mit ${status} erwartet`);
  return caught;
}

/** Expect the error of cleanPhoto with a matching sentence. */
const photoError = (b, pattern) => assert.throws(() => cleanPhoto(b), (e) => e instanceof PhotoError && pattern.test(e.message), String(pattern));

test('Foto JPEG: Metadaten, Kommentare, Vorschau und angehängtes Zweitbild fallen weg, Bilddaten bleiben; Gegenprobe: ohne Metadaten bleibt alles', () => {
  const raw = jpeg();
  const fresh = cleanPhoto(raw);
  assert.equal(fresh.mime_type, 'image/jpeg');
  assert.deepEqual([fresh.width, fresh.height], [8, 6]);
  const text = fresh.bytes.toString('latin1');
  assert.doesNotMatch(text, /Exif|GPS|JFIF|Kommentar|Photoshop|zweites/);
  assert.ok(fresh.bytes.includes(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78])), 'Scan unverändert samt Neustartmarker');
  assert.deepEqual([...fresh.bytes.subarray(-2)], [0xff, 0xd9]);
  assert.ok(fresh.bytes.length < raw.length);
  const sauber = jpeg({ withMetadata: false });
  assert.deepEqual(cleanPhoto(sauber).bytes, sauber, 'ein Bild ohne Metadaten kommt unverändert zurück');
  assert.equal(cleanPhoto(sauber).sha256, cleanPhoto(cleanPhoto(sauber).bytes).sha256, 'zweimal säubern ändert nichts');
});

test('Foto JPEG: unbekannte Marker, abgeschnittene Dateien, riesige Maße und fremde Bilder werden abgelehnt', () => {
  photoError(jpeg({ marker: 0xc3 }), /Marker c3 nicht erlaubt/);
  photoError(jpeg({ marker: 0xc9 }), /nicht erlaubt/);
  photoError(jpeg().subarray(0, 60), /JPEG/);
  photoError(jpeg({ withMetadata: false }).subarray(0, jpeg({ withMetadata: false }).length - 2), /ohne Bilddaten|ohne Ende|JPEG/);
  photoError(jpeg({ width_px: 7000 }), /Bildmaße/);
  photoError(jpeg({ width_px: 5000, height_px: 5000 }), /Bildmaße/);
  photoError(jpeg({ width_px: 0 }), /Bildmaße/);
  photoError(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'), /nur als JPEG oder PNG/);
  photoError(Buffer.from('GIF89a'.padEnd(40, 'x')), /nur als JPEG oder PNG/);
  photoError(Buffer.alloc(PHOTO_MAX_BYTES + 1, 1), /zu groß/);
  photoError(Buffer.alloc(0), /leer/);
});

test('Foto PNG: Texte, EXIF und Zeit fallen weg, Farbangaben bleiben; Prüfsumme, Länge, Bombe, Interlace und Maße werden geprüft', () => {
  const extra = [chunk('tEXt', Buffer.from('Author\0Anna Muster')), chunk('eXIf', Buffer.from('GPS')), chunk('tIME', Buffer.alloc(7)),
    chunk('gAMA', Buffer.alloc(4, 1)), chunk('iCCP', Buffer.from('x\0\0'))];
  const fresh = cleanPhoto(png(4, 3, { extra, afterIend: Buffer.from('Anhang geheim') }));
  const text = fresh.bytes.toString('latin1');
  assert.doesNotMatch(text, /Anna|GPS|tEXt|eXIf|tIME|iCCP|Anhang/);
  assert.match(text, /gAMA/);
  assert.equal(fresh.mime_type, 'image/png');
  assert.deepEqual([fresh.width, fresh.height], [4, 3]);
  const broken = png();
  broken[broken.length - 20] ^= 0xff;
  photoError(broken, /beschädigt|Bilddaten/);
  photoError(png(4, 3, { roh: Buffer.alloc(5, 1) }), /falsche Länge/);
  photoError(png(4, 3, { roh: Buffer.alloc(100000, 1) }), /Bilddaten/);
  photoError(png(7000, 3), /Bildmaße/);
  photoError(png().subarray(0, 40), /PNG/);
  const interlaced = png();
  interlaced[8 + 8 + 12] = 1;
  photoError(interlaced, /PNG/);
});

/** Number of the app's next account. */
let nextExt = 100;
/** Wish with account, in the desired state (via /sync/state). */
function wishIm(s, name, state = 'finished') {
  const k = account(s.db, name, nextExt++);
  const { ref } = s.w.createWish(k, { title: 'Halter' });
  if (state !== 'received') s.sync.state({ ref, state });
  return { k, ref };
}
/** Response stub that remembers header and body. */
function answer() {
  const a = { status: 0, head: {}, payload: null };
  /** Remember status and head. */
  a.writeHead = (st, k) => { a.status = st; a.head = k; };
  /** Remember body. */
  a.end = (b) => { a.payload = b; };
  return a;
}
/** URL of the app's photo route. */
const photoUrl = (ref) => new URL(`http://x/sync/photo?ref=${ref}`);

test('Foto: ablegen, dasselbe noch einmal wirkungslos; nur der Besitzer sieht es, richtiger Typ und Kopf; Gegenprobe: ein fremder Gast bekommt 404', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna');
  const bert = account(s.db, 'Bert', 99);
  const image = png(4, 3, { extra: [chunk('tEXt', Buffer.from('a\0b'))] });
  assert.deepEqual(s.photo.put(photoUrl(ref), image).changed, true);
  assert.equal(s.photo.put(photoUrl(ref), image).changed, false, 'dasselbe Bild: nichts geschrieben');
  assert.equal(s.w.fetchOne(k, ref).photo, true);
  assert.equal(s.w.list(k).wishes[0].photo, true);
  const r = answer();
  sendPhoto({ res: r, db: s.db }, k, ref);
  assert.equal(r.status, 200);
  assert.equal(r.head['Content-Type'], 'image/png');
  assert.match(r.head['Cache-Control'], /no-store/);
  assert.match(r.head['Content-Security-Policy'], /sandbox/);
  assert.equal(r.head['X-Content-Type-Options'], 'nosniff');
  assert.doesNotMatch(Buffer.from(r.payload).toString('latin1'), /tEXt/, 'Metadaten sind weg');
  error(() => sendPhoto({ res: answer(), db: s.db }, bert, ref), 404);
  assert.equal(s.w.fetchOne(k, ref).photo_v.length, 10);
});

test('Foto: ein neues Bild ersetzt das alte (neue Kennung, anderer Typ), Löschen entfernt es und ein zweites Löschen ist kein Fehler', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna');
  s.photo.put(photoUrl(ref), png());
  const v1 = s.w.fetchOne(k, ref).photo_v;
  s.photo.put(photoUrl(ref), jpeg());
  assert.notEqual(s.w.fetchOne(k, ref).photo_v, v1, 'neues Bild: neue Kennung gegen den Zwischenspeicher');
  const j = answer();
  sendPhoto({ res: j, db: s.db }, k, ref);
  assert.equal(j.head['Content-Type'], 'image/jpeg');
  assert.equal(s.photo.remove(photoUrl(ref)).deleted, 1);
  assert.equal(s.w.fetchOne(k, ref).photo, false);
  error(() => sendPhoto({ res: answer(), db: s.db }, k, ref), 404);
  assert.equal(s.photo.remove(photoUrl(ref)).deleted, 0, 'zweites Löschen: kein Fehler');
});

test('Foto: unbekannter Wunsch 404, falsche Nummer 400, ungültiges Bild 400 und nichts gespeichert; Gast sieht die Bytes nie in der Wunsch-Sicht', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna');
  error(() => s.photo.put(photoUrl('aaaaaaaaaaaa'), png()), 404);
  error(() => s.photo.put(new URL('http://x/sync/photo?ref=../x'), png()), 400);
  error(() => s.photo.put(new URL('http://x/sync/photo'), png()), 400);
  const e = error(() => s.photo.put(photoUrl(ref), Buffer.from('<svg/>'.padEnd(20))), 400);
  assert.match(e.message, /Foto abgelehnt/);
  assert.equal(Number(s.db.prepare('SELECT COUNT(*) AS n FROM wish_photos').get().n), 0);
  s.photo.put(photoUrl(ref), png());
  assert.doesNotMatch(JSON.stringify(s.w.fetchOne(k, ref)), /bytes|sha256|erzeugt_am/);
});

test('Foto: geht mit dem Wunsch weg (Fremdschlüssel), beim Aufräumen nach 30 Tagen und beim Löschen des Kontos; Gegenprobe: ein offener Wunsch behält es', () => {
  const s = layout();
  const a = wishIm(s, 'Anna');
  const b = wishIm(s, 'Bert', 'ready_for_pickup');
  s.photo.put(photoUrl(a.ref), png());
  s.photo.put(photoUrl(b.ref), png());
  /** Number of photos in the database. */
  const n = () => Number(s.db.prepare('SELECT COUNT(*) AS n FROM wish_photos').get().n);
  s.sync.state({ ref: a.ref, state: 'collected' });
  s.clockFn.atSec = T0 + 31 * TAG;
  rooms(s.db, s.clockFn.atSec);
  assert.equal(n(), 1, 'abgeholt und alt: Wunsch samt Foto weg; der offene Wunsch behält seins');
  assert.equal(s.db.prepare('SELECT 1 FROM wishes WHERE ref = ?').get(a.ref), undefined);
  s.commands.runCommand({ command_id: 'delete-account-1', kind: 'account_delete', ext_id: s.db.prepare('SELECT ext_id FROM accounts WHERE id = ?').get(b.k.kid).ext_id });
  assert.equal(n(), 0, 'Konto gelöscht: Foto weg');
  const c = wishIm(s, 'Cora');
  s.photo.put(photoUrl(c.ref), png());
  s.commands.runCommand({ command_id: 'delete-wish-1', kind: 'wish_delete', ref: c.ref });
  assert.equal(n(), 0, 'Wunsch gelöscht: Foto weg');
});

test('Abholbereit: Stand, Hinweis und Tag kommen vom Stand der App; die Uhrzeit sieht der Gast nie; zurück auf fertig löscht den Zeitpunkt', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna');
  assert.equal(s.w.fetchOne(k, ref).ready_day, null);
  s.clockFn.atSec = T0 + 5000;
  s.sync.state({ ref, state: 'ready_for_pickup', pickup_hint: 'Bitte nach 17 Uhr klingeln' });
  const d = s.w.fetchOne(k, ref);
  assert.equal(d.state, 'ready_for_pickup');
  assert.equal(d.pickup_note, 'Bitte nach 17 Uhr klingeln');
  assert.equal(d.ready_day, tagFrom(T0 + 5000));
  assert.doesNotMatch(JSON.stringify(d), /abholbereit_am|1800005000/);
  s.clockFn.atSec = T0 + 3 * TAG;
  s.sync.state({ ref, pickup_hint: 'Neuer Hinweis' });
  assert.equal(s.w.fetchOne(k, ref).ready_day, tagFrom(T0 + 5000), 'der Zeitpunkt bleibt, solange es abholbereit ist');
  s.sync.state({ ref, state: 'finished', pickup_hint: null });
  const z = s.w.fetchOne(k, ref);
  assert.deepEqual([z.state, z.pickup_note, z.ready_day], ['finished', null, null]);
  s.sync.state({ ref, state: 'ready_for_pickup' });
  s.sync.state({ ref, state: 'collected' });
  assert.notEqual(s.w.fetchOne(k, ref).ready_day, null, 'nach der Abholung bleibt der Tag stehen');
});

test('Abholbereit: Wiederholung ändert rev nicht, ein Hinweis zu lang oder ein ungültiges Feld ist ein 400 (Gegenprobe: gültig geht)', () => {
  const s = layout();
  const { ref } = wishIm(s, 'Anna', 'accepted');
  const a = s.sync.state({ ref, state: 'ready_for_pickup', pickup_hint: 'Tür offen' });
  assert.deepEqual(s.sync.state({ ref, state: 'ready_for_pickup', pickup_hint: 'Tür offen' }), { ok: true, rev: a.rev });
  assert.equal(s.sync.state({ ref, pickup_hint: 'Tür offen!' }).rev, a.rev + 1);
  error(() => s.sync.state({ ref, pickup_hint: 'x'.repeat(201) }), 400);
  error(() => s.sync.state({ ref, pickup_hint: 5 }), 400);
  error(() => s.sync.state({ ref, appointment_day: '2026-02-30', appointment_by: 'workshop', appointment_state: 'proposed' }), 400);
  error(() => s.sync.state({ ref, appointment_time: '25:00', appointment_day: '2026-12-12', appointment_by: 'workshop', appointment_state: 'proposed' }), 400);
  error(() => s.sync.state({ ref, appointment_day: '2026-12-12' }), 400);
  error(() => s.sync.state({ ref, appointment_day: '2026-12-12', appointment_by: 'somebody', appointment_state: 'proposed' }), 400);
  error(() => s.sync.state({ ref, appointment_day: '2026-12-12', appointment_by: 'guest', appointment_state: 'open' }), 400);
  error(() => s.sync.state({ ref, unknown: 1 }), 400);
  assert.equal(s.sync.state({ ref, appointment_day: '2026-12-12', appointment_time: '16:30', appointment_by: 'workshop', appointment_state: 'proposed' }).ok, true);
  assert.equal(s.sync.state({ ref, appointment_day: null, appointment_time: null, appointment_by: null, appointment_state: null }).ok, true);
});

test('Termin: Werkstatt schlägt vor, Gast sagt zu; Gast schlägt vor, Werkstatt bestätigt; ein bestätigter Termin ändert nur die Werkstatt', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna', 'ready_for_pickup');
  const tomorrow = tagFrom(T0 + TAG);
  s.sync.state({ ref, appointment_day: tomorrow, appointment_time: '16:30', appointment_by: 'workshop', appointment_state: 'proposed' });
  let d = s.w.fetchOne(k, ref);
  assert.deepEqual([d.appointment.day, d.appointment.time, d.appointment.sender, d.appointment.state], [tomorrow, '16:30', 'workshop', 'proposed']);
  assert.equal(d.appointment_possible, true);
  s.appointment.accept(k, ref, { day: tomorrow, time: '16:30' });
  d = s.w.fetchOne(k, ref);
  assert.equal(d.appointment.state, 'confirmed');
  assert.equal(d.appointment_possible, false);
  error(() => s.appointment.propose(k, ref, { day: tagFrom(T0 + 2 * TAG) }), 409);
  error(() => s.appointment.accept(k, ref), 409);
  const ev = s.db.prepare("SELECT payload FROM events WHERE kind = 'appointment_guest'").all();
  assert.equal(ev.length, 1, 'die Zusage meldet sich der App');
  assert.equal(JSON.parse(String(ev[0].payload)).ref, ref);
  s.sync.state({ ref, appointment_day: null, appointment_time: null, appointment_by: null, appointment_state: null });
  s.appointment.propose(k, ref, { day: tagFrom(T0 + 2 * TAG), time: '09:15' });
  d = s.w.fetchOne(k, ref);
  assert.deepEqual([d.appointment.sender, d.appointment.state, d.appointment.time], ['guest', 'proposed', '09:15']);
  error(() => s.appointment.accept(k, ref), 409);
  s.appointment.propose(k, ref, { day: tagFrom(T0 + 3 * TAG) });
  assert.equal(s.w.fetchOne(k, ref).appointment.time, null, 'neuer Vorschlag ersetzt den alten');
});

test('Termin: nur im Stand fertig oder abholbereit, nur eigene Wünsche, Fenster von heute bis 60 Tage, Uhrzeit HH:MM, Bremse 10 je Tag', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna', 'accepted');
  const today = tagFrom(T0);
  error(() => s.appointment.propose(k, ref, { day: today }), 409);
  s.sync.state({ ref, state: 'finished' });
  const anna2 = account(s.db, 'Bert', 77);
  error(() => s.appointment.propose(anna2, ref, { day: today }), 404);
  error(() => s.appointment.accept(anna2, ref), 404);
  const bad = [{ day: tagFrom(T0 - TAG) }, { day: tagFrom(T0 + 61 * TAG) }, { day: '2026-13-01' }, { day: 'tomorrow' }, { day: today, time: '24:00' },
    { day: today, time: '9:00' }, {}, null, { day: 20261212 }, { day: today, time: 1630 }];
  for (const badValue of bad) error(() => s.appointment.propose(k, ref, badValue), 400);
  s.appointment.propose(k, ref, { day: tagFrom(T0 + 60 * TAG), time: '23:59' });
  s.appointment.propose(k, ref, { day: today, time: '00:00' });
  for (let i = 0; i < 8; i++) s.appointment.propose(k, ref, { day: today });
  error(() => s.appointment.propose(k, ref, { day: today }), 429);
  s.clockFn.atSec = T0 + TAG + 10;
  s.appointment.propose(k, ref, { day: tagFrom(T0 + TAG + 10) });
  s.sync.state({ ref, state: 'collected' });
  error(() => s.appointment.propose(k, ref, { day: tagFrom(T0 + TAG + 10) }), 409);
  assert.equal(s.w.fetchOne(k, ref).appointment_possible, false);
});

test('Termin: Revision steigt bei jeder Änderung des Gasts, die App sieht sie über rev und app_rev (Gast-Änderung erkennbar), Wettlauf mit rev_erwartet gibt 409', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna', 'ready_for_pickup');
  const before = s.sync.read(new URL(`http://x/sync/wish?ref=${ref}`)).wish;
  s.appointment.propose(k, ref, { day: tagFrom(T0 + TAG) });
  const after = s.sync.read(new URL(`http://x/sync/wish?ref=${ref}`)).wish;
  assert.equal(after.rev, before.rev + 1);
  assert.equal(after.app_rev, before.app_rev, 'app_rev bleibt: die App erkennt die Änderung des Gasts');
  assert.deepEqual([after.appointment_by, after.appointment_state], ['guest', 'proposed']);
  error(() => s.sync.state({ ref, expected_rev: before.rev, appointment_day: tagFrom(T0 + 2 * TAG), appointment_by: 'workshop', appointment_state: 'proposed' }), 409);
  assert.equal(s.w.fetchOne(k, ref).appointment.sender, 'guest', 'die App hat nichts überschrieben');
});

/** Another catalog: one question, two answers. */
const catalogNew = (version = 2) => ({ version, questions: [{ id: 'purpose', text: 'Wofür?', answers: [
  { id: 'decor', text: 'Deko', points: { PLA: 5, PETG: 1 }, exclusions: [], follow_up: false, short: 'Deko' },
  { id: 'outside', text: 'Draußen', points: { ASA: 5, PETG: 2 }, exclusions: ['PLA'], follow_up: false, short: 'Draußen' }] }] });
/** Set the catalog by command. */
const setCatalog = (s, catalog, id = 'k1') => s.commands.runCommand({ command_id: `catalog-${id}-abcd`, kind: 'catalog_set', catalog });

test('Katalog: ohne Befehl gilt die Vorgabe; nach catalog_set sehen Gäste die neuen Fragen ohne Punkte, beraten rechnet damit, die Version steht im Wunsch', () => {
  const s = layout();
  const k = account(s.db, 'Anna', 1);
  assert.equal(s.w.options().catalog.version, CATALOG_DEFAULT.version);
  assert.equal(s.w.options().catalog.questions.length, 6);
  assert.equal(setCatalog(s, catalogNew()).ok, true);
  const o = s.w.options().catalog;
  assert.deepEqual([o.version, o.questions.length, o.questions[0].text], [2, 1, 'Wofür?']);
  assert.doesNotMatch(JSON.stringify(o), /punkte|ausschluss|rueckfrage|PLA/);
  const b = s.w.advise({ purpose: 'outside' });
  assert.deepEqual([b.suggestion, b.catalog_version], ['ASA', 2]);
  assert.equal(b.justification.startsWith('Draußen: ASA'), true);
  error(() => s.w.advise({ place: 'indoor' }), 400);
  const { ref } = s.w.createWish(k, { title: 'X', answers: { purpose: 'decor' } });
  assert.equal(s.sync.read(new URL(`http://x/sync/wish?ref=${ref}`)).wish.catalog_version, 2);
});

test('Katalog: ungültige Kataloge lehnt die Pforte ab (400) und behält den alten; kaputte Zeile in der Datenbank gibt die Vorgabe', () => {
  const s = layout();
  setCatalog(s, catalogNew(3), 'a');
  const bad = [null, [], { version: 0, questions: catalogNew().questions }, { version: 4, questions: [] }, { version: 4, questions: catalogNew().questions, extra: 1 },
    { version: 4, questions: [{ ...catalogNew().questions[0], answers: [catalogNew().questions[0].answers[0]] }] },
    { version: 4, questions: [{ ...catalogNew().questions[0], answers: [catalogNew().questions[0].answers[0], catalogNew().questions[0].answers[0]] }] },
    { version: 4, questions: [{ ...catalogNew().questions[0], text: '' }] }, { version: 4, questions: [{ ...catalogNew().questions[0], id: 'Zweck!' }] },
    { version: 4, questions: [{ id: 'f', text: 't', answers: [{ id: 'a', text: 'A', points: { PLA: 10 } }, { id: 'b', text: 'B' }] }] },
    { version: 4, questions: [{ id: 'f', text: 't', answers: [{ id: 'a', text: 'A', points: { XYZ: 1 } }, { id: 'b', text: 'B' }] }] },
    { version: 4, questions: [{ id: 'f', text: 't', answers: [{ id: 'a', text: 'A', exclusions: ['XYZ'] }, { id: 'b', text: 'B' }] }] }];
  bad.forEach((k, i) => error(() => setCatalog(s, k, `s${i}`), 400));
  assert.equal(s.w.options().catalog.version, 3, 'der alte Katalog gilt weiter');
  s.db.prepare("UPDATE settings SET value = '{broken' WHERE key = 'catalog'").run();
  assert.equal(s.w.options().catalog.version, CATALOG_DEFAULT.version, 'kaputte Zeile: Vorgabe statt Absturz');
});

test('Katalog: ändert die Werkstatt ihn, bleibt ein alter Wunsch mit denselben Antworten änderbar (Vorschlag und Version bleiben); neue Antworten zählen nach dem neuen', () => {
  const s = layout();
  const k = account(s.db, 'Anna', 1);
  const { ref } = s.w.createWish(k, { title: 'X', answers: { place: 'outdoor', heat: 'sun' } });
  const old = s.w.fetchOne(k, ref);
  assert.equal(old.advice.suggestion, 'ASA');
  setCatalog(s, catalogNew(5));
  s.w.update(k, ref, { title: 'X geändert', answers: old.answers });
  const after = s.w.fetchOne(k, ref);
  assert.equal(after.title, 'X geändert');
  assert.equal(after.advice.suggestion, 'ASA');
  assert.equal(s.sync.read(new URL(`http://x/sync/wish?ref=${ref}`)).wish.catalog_version, 1, 'Version des Katalogs, nach dem beraten wurde');
  error(() => s.w.update(k, ref, { title: 'X', answers: { place: 'indoor' } }), 400);
  s.w.update(k, ref, { title: 'X', answers: { purpose: 'decor' } });
  assert.equal(s.sync.read(new URL(`http://x/sync/wish?ref=${ref}`)).wish.catalog_version, 5);
});


/** Report the app's features to the gateway (command features_set). */
const toggle = (s, pickup, catalog, id = 'f') => s.commands.runCommand({ command_id: `features-${id}-abcdef`, kind: 'features_set', pickup, catalog });

test('Funktion Abholung aus: Gast sieht weder Hinweis noch Termin noch Foto, Routen sind 404; beim Ausschalten räumt die Pforte auf, rev bleibt', () => {
  const s = layout();
  const { k, ref } = wishIm(s, 'Anna', 'ready_for_pickup');
  s.sync.state({ ref, pickup_hint: 'Tür links', appointment_day: tagFrom(T0 + TAG), appointment_by: 'workshop', appointment_state: 'proposed' });
  s.photo.put(photoUrl(ref), png());
  assert.equal(s.w.fetchOne(k, ref).photo, true);
  const rev = s.db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(ref).rev;
  assert.equal(toggle(s, false, true, 'off').ok, true);
  const d = s.w.fetchOne(k, ref);
  assert.deepEqual([d.pickup_note, d.appointment, d.appointment_possible, d.photo, d.ready_day], [null, null, false, false, null]);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM wish_photos').get().n, 0, 'Fotos sind weg');
  const z = s.db.prepare('SELECT rev, pickup_note, appointment_day FROM wishes WHERE ref = ?').get(ref);
  assert.deepEqual([z.rev, z.pickup_note, z.appointment_day], [rev, null, null]);
  error(() => s.appointment.propose(k, ref, { day: tagFrom(T0 + TAG) }), 404);
  error(() => s.appointment.accept(k, ref), 404);
  error(() => sendPhoto({ res: answer(), db: s.db }, k, ref), 404);
  assert.equal(s.w.list(k).wishes[0].appointment_possible, false, 'auch in der Liste');
  toggle(s, true, true, 'on');
  assert.equal(s.w.fetchOne(k, ref).appointment_possible, true, 'Gegenprobe: wieder an, wieder möglich');
  s.appointment.propose(k, ref, { day: tagFrom(T0 + TAG) });
});

test('Funktion Katalog aus: es gilt die Vorgabe, der gesendete Katalog bleibt gespeichert und gilt wieder, sobald die Funktion an ist; falsche Angaben sind 400', () => {
  const s = layout();
  setCatalog(s, catalogNew());
  assert.equal(s.w.options().catalog.version, 2);
  toggle(s, true, false, 'off');
  assert.equal(s.w.options().catalog.version, CATALOG_DEFAULT.version);
  assert.equal(s.w.advise({ place: 'indoor' }).catalog_version, CATALOG_DEFAULT.version, 'auch die Beratung nimmt die Vorgabe');
  toggle(s, true, true, 'on');
  assert.equal(s.w.options().catalog.version, 2);
  for (const bad of [{ pickup: 1, catalog: true }, { pickup: true }, { pickup: true, catalog: 'yes' }]) {
    error(() => s.commands.runCommand({ command_id: 'features-x-abcdefg', kind: 'features_set', ...bad }), 400);
  }
});

test('Ohne Meldung der App gelten beide Funktionen als aus (neue Pforte)', () => {
  const db = openDb(':memory:');
  const w = createWishes({ db, nowSec: () => T0 });
  assert.equal(w.options().catalog.version, CATALOG_DEFAULT.version);
  const k = account(db, 'Bert', 1);
  const { ref } = w.createWish(k, { title: 'X' });
  createWishSync({ db, nowSec: () => T0 }).state({ ref, state: 'finished' });
  assert.equal(w.fetchOne(k, ref).appointment_possible, false);
});

test('Foto: kurze oder beschädigte Segmente und Blöcke sind ein PhotoError (nie ein Zugriff außerhalb der Datei); riesige PNG entpackt werden abgelehnt', () => {
  const sofShort = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x03, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);
  photoError(sofShort, /JPEG beschädigt/);
  photoError(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(12)]), /PNG ohne Kopf/);
  photoError(png(6000, 4000, { roh: Buffer.alloc(1) }), /entpackt zu groß/);
  assert.ok(cleanPhoto(png(4000, 3000, { roh: Buffer.alloc(3000 * (1 + 4000 * 3)) })).bytes.length > 0, 'Gegenprobe: ein 12-Megapixel-PNG (36 MB entpackt) geht');
  for (const gut of [jpeg(), png()]) {
    for (let n = 12; n < gut.length; n++) onlyPhotoError(gut.subarray(0, n), `Länge ${n}`);
    for (let i = 0; i < gut.length; i++) onlyPhotoError(Buffer.from(gut).fill(gut[i] ^ 0xff, i, i + 1), `Byte ${i}`);
  }
});

/** Check an image: good or PhotoError, never another error. */
function onlyPhotoError(image, wo) {
  try { cleanPhoto(image); } catch (e) { assert.ok(e instanceof PhotoError, `${wo}: ${e}`); }
}
