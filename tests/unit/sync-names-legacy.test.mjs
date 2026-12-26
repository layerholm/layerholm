// german-all: allow legacy names (protocols 9 and 10 carry the old names: the table legacy/wire9.tsv is tested with them)
// The old dialects of the sync wire (layerholm/shared/sync-names.js, table legacy/wire9.tsv): internal English names to the German names of protocol 9 and back,
// the German words of protocol 9 and the German levels of protection of protocol 10, paths, headers, query keys, event lines, command names. Every test has a
// counter-check (a mixed dialect, a name that is not in the table, an English name that must not change).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bodyToWire9 } from '../../layerholm/lib/gateway/gateway-client.js';
import { bodyToInternal } from '../../layerholm/gateway/lib/sync-dialect.js';
import { COMMAND_TABLE, EVENT_TABLE, HEADER_TABLE, KEY_TABLE, PATH_TABLE, VALUE_TABLES, commandFromWire9, commandToWire9, eventKindToWire9, eventsFromWire9,
  eventsToWire9, germanKeysIn, germanOnlyKeys, headerNames, headersToWire9, keysFromWire9, keysToWire9, pathDialect, pathToWire9, queryFromWire9, targetToWire9,
  valuesFromWire10, valuesFromWire9, valuesToWire10, valuesToWire9 } from '../../layerholm/shared/sync-names.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** Keys whose map value has free keys: they are opaque, so a probe with them needs an object as value. */
const OPAQUE = new Set(['points', 'catalog_answers', 'answers']);

test('table: every key translates there and back, one by one (an English name that no German name uses stays as it is)', () => {
  const pairs = KEY_TABLE.pairs.filter(([german, english]) => german !== english && !OPAQUE.has(english));
  assert.ok(pairs.length >= 100, `found ${pairs.length} pairs`);
  for (const [german, english] of pairs) {
    assert.deepEqual(keysToWire9({ [english]: 1 }), { [german]: 1 }, english);
    assert.deepEqual(keysFromWire9({ [german]: 1 }), { [english]: 1 }, german);
  }
  assert.deepEqual(keysFromWire9({ made_up_name: 1 }), { made_up_name: 1 }, 'Gegenprobe: a name that is not in the table is not guessed');
  const missing = new Set();
  keysFromWire9({ made_up_name: 1 }, missing);
  assert.deepEqual([...missing], ['made_up_name'], 'and it is reported when asked');
});

test('keys: translation is lossless in both directions, free keys of material maps stay', () => {
  const answer = { id: 'a', text: 'A', points: { PLA: 3, PETG: 1 }, exclusions: ['PLA'], follow_up: false, short: 'k' };
  const body = { wait: 'x', kind: 'account_block', ext_id: 3, catalog: { version: 1, questions: [{ id: 'place', text: 'Where?', answers: [answer] }] },
    catalog_answers: { place: 'inside' }, colors: [{ name: 'Rot', hex: '#f00' }] };
  const wire9 = /** @type {any} */ (keysToWire9(body));
  assert.deepEqual(Object.keys(wire9).slice(0, 3), ['warte', 'art', 'ext_id']);
  assert.deepEqual(wire9.katalog.fragen[0].antworten[0].punkte, { PLA: 3, PETG: 1 });
  assert.deepEqual(wire9.antworten_katalog, { place: 'inside' }, 'the free keys of the answers of a guest stay');
  assert.deepEqual(keysFromWire9(wire9), body, 'the way back is exact');
  assert.deepEqual(germanKeysIn(body), [], 'a clean English body has no German-only key');
});

test('keys: a mixed dialect is found (counter-check: German key in an English body)', () => {
  assert.deepEqual(germanKeysIn({ command_id: 'x', ersetzen: true }), ['ersetzen']);
  assert.deepEqual(germanKeysIn({ kind: 'x', nested: { points: { ersetzen: 1 } } }), [], 'free keys inside a material map are not names');
  assert.deepEqual(germanKeysIn({ wishes: [{ titel: 'x' }] }), ['titel']);
  assert.deepEqual(germanKeysIn({ wishes: [{ fehler: 'x' }] }), ['fehler']);
  assert.ok(germanOnlyKeys().has('titel') && !germanOnlyKeys().has('title') && !germanOnlyKeys().has('name'), 'the names that both dialects spell alike are no mix');
});

test('paths: both ways, with the free part, and the German path decides protocol 9 (counter-check: an unknown path)', () => {
  assert.equal(pathToWire9('/sync/events'), '/sync/ereignisse');
  assert.equal(pathToWire9('/sync/files/abc/result'), '/sync/dateien/abc/ergebnis');
  assert.equal(pathToWire9('/sync/info/ext-4'), '/sync/auskunft/ext-4');
  assert.equal(pathToWire9('/health'), '/health', 'a path that is not in the table stays');
  assert.deepEqual(pathDialect('/sync/ereignisse'), { dialect: 9, path: '/sync/events' });
  assert.deepEqual(pathDialect('/sync/dateien/abc/ergebnis'), { dialect: 9, path: '/sync/files/abc/result' });
  assert.equal(pathDialect('/sync/ereignisse/extra'), null);
  assert.equal(pathDialect('/sync/dateien/a/b/c'), null);
  for (const [german, english] of PATH_TABLE.pairs) assert.equal(pathToWire9(english.replace(':id', 'x1')), german.replace(':id', 'x1'));
});

test('query: keys are translated, values stay', () => {
  assert.equal(targetToWire9('/sync/events?since=5'), '/sync/ereignisse?seit=5');
  assert.equal(targetToWire9('/sync/reconcile?since_ref=ab&limit=3'), '/sync/abgleich?seit_ref=ab&limit=3');
  assert.equal(targetToWire9('/sync/info/ext-4'), '/sync/auskunft/ext-4');
  assert.equal(targetToWire9('/sync/events?since=4&x=%20y'), '/sync/ereignisse?seit=4&x=+y');
  assert.equal(queryFromWire9('?seit=5'), 'since=5');
  assert.equal(queryFromWire9('?account=x1&since=9'), 'account=x1&since=9', 'a key that is the same in both dialects stays');
});

test('events: the payload of every line, both directions (the kind is a value: see values below)', () => {
  const lines = { events: [{ seq: 1, kind: 'account_deleted', account_id: 'k', payload: JSON.stringify({ ext_id: 2, self: true, counters: { accounts: 1, wishes: 2 } }) }] };
  const wire9 = /** @type {any} */ (eventsToWire9(lines));
  assert.deepEqual(JSON.parse(wire9.events[0].payload), { ext_id: 2, selbst: true, zaehler: { konten: 1, wuensche: 2 } });
  assert.equal(wire9.events[0].kind, 'account_deleted', 'the kind is no key and no payload: it passes through');
  assert.deepEqual(eventsFromWire9(wire9), lines, 'the way back is exact');
  const plain = { events: [{ seq: 2, kind: 'wish_new', payload: '{"ref":"r"}' }] };
  assert.equal(/** @type {any} */ (eventsToWire9(plain)).events[0].payload, plain.events[0].payload, 'a payload without renamed keys stays byte for byte');
  assert.equal(/** @type {any} */ (eventsToWire9({ events: [{ payload: 'no json' }] })).events[0].payload, 'no json', 'text that is no JSON passes');
  assert.equal(eventKindToWire9('made_up'), undefined, 'an unknown kind is not guessed');
});

test('commands: an English name has a German one, and a German name is no English command', () => {
  for (const [german, english] of COMMAND_TABLE.pairs) {
    assert.equal(commandToWire9(english), german);
    assert.equal(commandFromWire9(german), english);
    if (german !== english) {
      assert.equal(commandFromWire9(english), undefined, `${english} is no German wire name: an English name in protocol 9 is a mixed dialect`);
      assert.equal(commandToWire9(german), undefined, `${german} is no inner name`);
    }
  }
  assert.equal(commandToWire9('made_up'), undefined);
  assert.equal(commandToWire9('account_block'), 'konto_sperren');
  assert.equal(commandFromWire9('konto_sperren'), 'account_block');
  assert.equal(eventKindToWire9('wish_new'), 'wunsch_neu');
  assert.ok(EVENT_TABLE.pairs.length >= 10);
});

test('headers: the German header names of protocol 9; the answer headers get their German names', () => {
  assert.deepEqual(headerNames(9), { time: 'x-zeit', nonce: 'x-nonce', signature: 'x-signatur', protocol: 'x-pforte-protokoll', fileSha: 'x-datei-sha256' });
  assert.deepEqual(headersToWire9({ 'Content-Type': 'x', 'X-File-Sha256': 'ab' }), { 'Content-Type': 'x', 'X-Datei-Sha256': 'ab' });
  assert.ok(HEADER_TABLE.pairs.every(([german, english]) => headerNames(9).time !== english || german === 'x-zeit'));
  assert.deepEqual(headersToWire9({ 'X-Made-Up': '1' }), { 'X-Made-Up': '1' }, 'Gegenprobe: another name stays');
});

test('values (protocol 9): German words, both directions, nothing else changes', () => {
  const english = { events: [{ seq: 1, kind: 'wish_new', payload: '{}' }],
    wish: { state: 'ready_for_pickup', appointment_by: 'guest', appointment_state: 'confirmed', title: 'finished',
      messages: [{ sender: 'workshop', kind: 'question', text: 'guest' }, { sender: 'guest', text: 'info' }] }, files: [{ scan_status: 'clean', app_status: 'checked' }],
    accounts: [{ status: 'blocked', name: 'active' }] };
  const german = /** @type {any} */ (valuesToWire9(english));
  assert.equal(german.events[0].kind, 'wunsch_neu');
  assert.deepEqual([german.wish.state, german.wish.appointment_by, german.wish.appointment_state], ['abholbereit', 'gast', 'bestaetigt'], 'the values follow the internal names');
  assert.deepEqual(german.wish.messages, [{ sender: 'werkstatt', kind: 'frage', text: 'guest' }, { sender: 'gast', text: 'info' }], 'free text and the word info stay');
  assert.equal(german.wish.title, 'finished', 'a title that looks like a value stays');
  assert.deepEqual([german.files[0].scan_status, german.files[0].app_status, german.accounts[0].status, german.accounts[0].name], ['sauber', 'geprueft', 'gesperrt', 'active']);
  assert.deepEqual(valuesFromWire9(german), english, 'the way back is exact');
  assert.deepEqual(valuesFromWire9(english), english, 'English values pass through');
  assert.equal(/** @type {any} */ (valuesFromWire9({ state: 'made_up' })).state, 'made_up', 'an unknown value is not guessed');
  for (const name of Object.keys(VALUE_TABLES)) assert.ok(VALUE_TABLES[/** @type {keyof typeof VALUE_TABLES} */ (name)].pairs.length > 0, name);
});

test('values (protocol 10): only the levels of protection (and the other words of the tables marked for 10) are German', () => {
  const english = { protection: 'two_factor', wish: { state: 'ready_for_pickup' }, guests: [{ protection: 'strong_password' }, { protection: 'none' }, { protection: 'off' }] };
  const wire10 = /** @type {any} */ (valuesToWire10(english));
  assert.deepEqual(wire10.guests.map((/** @type {any} */ g) => g.protection), ['starkes_kennwort', 'keine', 'off'], 'the word off is the same in both');
  assert.equal(wire10.protection, 'zwei_faktor');
  assert.equal(wire10.wish.state, 'ready_for_pickup', 'protocol 10 has English words for the states');
  assert.deepEqual(valuesFromWire10(wire10), english, 'the way back is exact');
  assert.equal(/** @type {any} */ (valuesFromWire10({ wish: { state: 'abholbereit' } })).wish.state, 'abholbereit', 'Gegenprobe: protocol 10 does not read a word of protocol 9');
  assert.equal(/** @type {any} */ (valuesFromWire9({ wish: { state: 'abholbereit' } })).wish.state, 'ready_for_pickup', 'protocol 9 does');
});

test('keys of the wishes (package S1): the names of a wish on the wire of protocol 9', () => {
  const inner = { wish: { title: 'Vase', colors: [{ name: 'Rot', hex: '#f00' }], quantity: 2, wanted_by: '2027-01-01', parts_done: 1, parts_total: 2,
    pickup: { pickup_hint: 'klingeln', appointment: { appointment_day: '2027-01-02', appointment_time: '10:00', appointment_by: 'guest' } } } };
  const wire9 = keysToWire9(inner);
  assert.deepEqual(wire9, { wunsch: { titel: 'Vase', farben: [{ name: 'Rot', hex: '#f00' }], anzahl: 2, wunsch_bis: '2027-01-01', teile_fertig: 1, teile_gesamt: 2,
    abholung: { abhol_hinweis: 'klingeln', termin: { termin_tag: '2027-01-02', termin_zeit: '10:00', termin_von: 'guest' } } } });
  assert.deepEqual(keysFromWire9(wire9), inner, 'and back');
  assert.equal(/** @type {any} */ (keysFromWire9({ wish: { title: 'x' } })).wish.title, 'x', 'English names stay as they are');
  assert.notEqual(/** @type {any} */ (keysFromWire9({ wunsch: { titel: 'x' } })).wunsch?.titel, 'x', 'Gegenprobe: German names are translated, not passed on unchanged');
});

test('keys of accounts and guests (package S2): the names on the wire of protocol 9', () => {
  const inner = { accounts: [{ account_id: 'k1', ext_id: 3, password_strong: 1, expires_at: 5, permanent: 0 }],
    invitations: [{ valid_until: 9, account_expires_at: null, active: 1 }],
    sessions: [{ outside: 0 }], login_log: [{ address: 'x' }], counters: { accounts: 1, invitations: 0, sessions: 2, login_log: 3 }, self: true, expired: false };
  const wire9 = keysToWire9(inner);
  assert.deepEqual(wire9, { konten: [{ konto_id: 'k1', ext_id: 3, kennwort_stark: 1, laeuft_ab_am: 5, dauerhaft: 0 }], einladungen: [{ gueltig_bis: 9,
    konto_laeuft_ab_am: null, aktiv: 1 }],
    sitzungen: [{ aussen: 0 }], anmeldeprotokoll: [{ adresse: 'x' }], zaehler: { konten: 1, einladungen: 0, sitzungen: 2, anmeldeprotokoll: 3 }, selbst: true,
      abgelaufen: false });
  assert.deepEqual(keysFromWire9(wire9), inner, 'and back');
  assert.equal(/** @type {any} */ (keysFromWire9({ konten: [] })).accounts?.length, 0, 'Gegenprobe: German names are translated, not passed on unchanged');
  assert.equal(/** @type {any} */ (keysFromWire9({ konten: [] })).konten, undefined);
});

test('keys of files, hints and settings (package S3): the names on the wire of protocol 9', () => {
  const inner = { files: [{ file_id: 'a', size_bytes: 3, mime_type: 'x', width_px: 1, height_px: 2, picked_up_at: 5, changed_at: 6, checked_at: 7 }],
    self_test: { permission_system: true, separation: 'ok', checked_at: 1 }, hints: { throttle: 1, scan_error: 0, throttle_account: 2, heavy_fetch: 3 }, integrity: 'h',
    files_on: true, error: 'x', state: 'received', result: { changed: 1, deleted: 0 }, photos: [], guest_images: true, loose_files: [], loose_photos: [],
    failed_attempts_counted: 2, open_events: 0, signature: 's', day: '2026-12-01' };
  const wire9 = /** @type {any} */ (keysToWire9(inner));
  assert.deepEqual(wire9, { dateien: [{ datei_id: 'a', groesse: 3, typ: 'x', breite: 1, hoehe: 2, abgeholt_am: 5, geaendert_am: 6, geprueft_am: 7 }],
    selbsttest: { rechtesystem: true, trennung: 'ok', geprueft_am: 1 }, hinweise: { bremse: 1, scan_fehler: 0, bremse_konto: 2, viel_abruf: 3 }, integritaet: 'h',
    dateien_an: true, fehler: 'x', stand: 'received', ergebnis: { geaendert: 1, geloescht: 0 }, fotos: [], bilder: true, lose_dateien: [], lose_fotos: [],
    fehlversuche_gezaehlt: 2, offene_ereignisse: 0, signatur: 's', tag: '2026-12-01' });
  assert.deepEqual(keysFromWire9(wire9), inner, 'and back');
  assert.equal(/** @type {any} */ (keysFromWire9({ files: [] })).files.length, 0, 'English names stay as they are');
  assert.equal(/** @type {any} */ (keysFromWire9({ dateien: [] })).files.length, 0, 'Gegenprobe: German names are translated, not passed on unchanged');
  const settings = { delete_days: 30, ip_days: 7, app_delete: true, timezone: 'Europe/Berlin', workshop: 'W', contact: 'c', backup_months: 12, guests_are_customers: true,
    imprint: 'i', privacy_policy: 'p', from_outside: true, protection: 'two_factor' };
  assert.deepEqual(keysToWire9(settings), { loesch_tage: 30, ip_tage: 7, app_loeschen: true, zeitzone: 'Europe/Berlin', werkstatt: 'W', kontakt: 'c', sicherung_monate: 12,
    gast_kunden: true, impressum: 'i', datenschutzerklaerung: 'p', von_aussen: true, absicherung: 'two_factor' });
});

/** German-only names of the table that are English words as well (the authentication tag of the capsule cipher): they say nothing about the dialect. */
const ALSO_ENGLISH = new Set(['tag']);

/**
 * German names of the table that stand as an object key or a property access in a source text (comments and text in quotes do not count).
 * @param {string} text
 * @returns {string[]}
 */
function germanKeysUsed(text) {
  const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/`(?:[^`\\]|\\.)*`/g, '``');
  return [...germanOnlyKeys()].filter((german) => !ALSO_ENGLISH.has(german)
    && new RegExp(`(?:[{,]\\s*|\\.)${german}\\s*[:)\\],;.]|\\.${german}\\b`).test(code));
}

/** Files that handle the sync objects: no German name of the table stands there as a key (the German names live only in the table). */
const SYNC_FILES = ['gateway/lib/sync.js', 'gateway/lib/photo-sync.js', 'gateway/lib/file-sync.js', 'gateway/lib/wish-sync.js', 'gateway/lib/wish-pickup.js',
  'gateway/lib/commands.js', 'gateway/lib/emergency.js', 'gateway/lib/rebuild.js', 'gateway/lib/info.js', 'gateway/lib/hints.js', 'gateway/lib/self-test.js',
  'gateway/lib/account-remove.js', 'gateway/lib/helpers.js', 'lib/gateway/gateway-client.js', 'lib/gateway/gateway-link.js', 'lib/gateway/gateway-files.js',
  'lib/gateway/gateway-settings.js', 'lib/gateway/gateway-access.js', 'lib/gateway/gateway-security.js', 'lib/gateway/gateway-features.js', 'lib/gateway/gateway-wish-form.js',
  'lib/gateway/gateway-wish-send.js', 'lib/gateway/gateway-rebuild-data.js', 'lib/gateway/gateway-rebuild-wishes.js', 'lib/gateway/gateway-lock.js'];

// source guard: forbidden names. No sync file of app or gateway may use a German key; the check proves itself on a changed copy
test('code: the sync files of both sides use the English names (counter-test: a German name in one file is found)', () => {
  for (const file of SYNC_FILES) assert.deepEqual(germanKeysUsed(fs.readFileSync(path.join(ROOT, file), 'utf8')), [], file);
  const gateway = fs.readFileSync(path.join(ROOT, 'gateway/lib/photo-sync.js'), 'utf8').replace(/\bchanged: true\b/, 'geaendert: true');
  assert.deepEqual(germanKeysUsed(gateway), ['geaendert'], 'one German name in a gateway file is found');
  const app = fs.readFileSync(path.join(ROOT, 'lib/gateway/gateway-settings.js'), 'utf8').replace('delete_days: days(', 'loesch_tage: days(');
  assert.deepEqual(germanKeysUsed(app), ['loesch_tage'], 'one German name in an app file is found');
  assert.deepEqual(germanKeysUsed('const o = { file_id: 1, k.datei_id };'), ['datei_id'], 'the check sees property names and access');
});
