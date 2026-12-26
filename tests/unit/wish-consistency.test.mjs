// A wish field, state or limit is the same everywhere

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATES, FINISHED } from '../../layerholm/gateway/lib/wish-states.js';
import { fieldAliasBegin, fieldAliasBody } from '../../layerholm/lib/http/field-aliases.js';
import { DatabaseSync } from 'node:sqlite';
import { wishFields, offerCheck, colorsField, LIMITS, OFFER_LIMITS, PURPOSES, messagesText } from '../../layerholm/gateway/lib/wish-input.js';
import { pickupInput as gatewayPickup } from '../../layerholm/gateway/lib/wish-pickup.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { checkWish, offerOutStock } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { pickupFromGateway, pickupInput as appPickup, HINT_MAX } from '../../layerholm/lib/gateway/gateway-pickup.js';
import { payload } from '../../layerholm/lib/gateway/gateway-settings.js';
import { infoCheck } from '../../layerholm/lib/gateway/gateway-info.js';
import { USE_PURPOSES } from '../../layerholm/lib/inventory/material-help.js';

// ---------- wish fields coupling ----------
// j11-3: A wish field lives in many places (checklist "New field on a wish of the guest gateway" in docs/checklists.md). This test checks that every field
// the guest enters appears in every file that has to carry it on. A new field that is missing somewhere turns it red.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Fields that the guest enters on the wish and that belong in every stage of the path (the names are the same in the table wishes, in the services and on the wire) */
const CORE = ['title', 'link', 'colors', 'material', 'quantity', 'note', 'purpose', 'wanted_by'];
/** Answers of the question catalog: stay in the gateway and in the data export (the app creates no wish columns from them) */
const CATALOG = ['catalog_answers', 'suggestion', 'catalog_version'];
/** Columns of the table wishes: the guest fields (wish_until is the column of wanted_by) and the catalog fields (proposal is the column of suggestion) */
const COLUMNS = ['title', 'link', 'colors', 'material', 'quantity', 'note', 'purpose', 'wish_until', 'catalog_answers', 'proposal', 'catalog_version'];
/** Files that must name every field: gateway (input, create, view, rebuild), app (check, import, rebuild) and, where the data export is concerned, catalog and data export */
const FILES = {
  'layerholm/gateway/lib/wish-input.js': CORE, 'layerholm/gateway/lib/wishes.js': [...CORE, ...CATALOG],
  'layerholm/gateway/lib/wish-data.js': CORE, 'layerholm/gateway/lib/wish-sync.js': [...CORE, ...CATALOG],
  'layerholm/gateway/lib/rebuild.js': CORE, 'layerholm/gateway/lib/info.js': [...CORE, 'catalog_answers', 'suggestion'],
  'layerholm/lib/gateway/gateway-wish-form.js': CORE,
  // the import names the app's column instead of the gateway's name
  'layerholm/lib/gateway/gateway-wish-import.js': CORE,
  'layerholm/lib/gateway/gateway-rebuild-data.js': CORE, 'layerholm/lib/gateway/gateway-info.js': ['catalog_answers', 'suggestion'],
};

/** Read file. @param {string} part @returns {string} */
function read(part) { return fs.readFileSync(path.join(ROOT, part), 'utf8'); }

// checklist contract. A new column of the gateway's wish table has to be entered in the list of this test (the schema steps count too, so read a database)
test('Spalten von wishes sind alle Gastfelder oder bekannte Verwaltungsfelder', () => {
  const db = openDb(':memory:');
  const columns = db.prepare('PRAGMA table_info(wishes)').all().map((c) => String(c.name));
  db.close();
  assert.ok(columns.includes('title'), 'the table was read');
  const administration = ['ref', 'account_id', 'state', 'rev', 'app_rev', 'parts_done', 'parts_total', 'guest_read_until', 'created_at', 'updated_at',
    'pickup_note', 'ready_at', 'appointment_day', 'appointment_time', 'appointment_by', 'appointment_state', 'reject_reason', 'parts'];
  const unknown = columns.filter((s) => !COLUMNS.includes(s) && !administration.includes(s));
  assert.deepEqual(unknown, [], 'neue Spalte: in COLUMNS (Test) und in die Checkliste aufnehmen');
});

// source guard: checklist contract. Every place that passes a wish on has to name every guest field
for (const [file, fields] of Object.entries(FILES)) {
  test(`Wunschfelder: ${file} nennt jedes Gastfeld`, () => {
    const text = read(file);
    const missing = fields.filter((f) => !text.split(/[^a-z_]/).includes(f));
    assert.deepEqual(missing, [], `${file}: Feld fehlt (Checkliste in docs/checklists.md, "New field on a wish of the guest gateway")`);
  });
}

// ---------- wish states same ----------
// j11-12: The states of a wish appear in several lists (gateway: the state and text lists, app: the state maps from and to the gateway, guest page: the step
// and finished lists). This test keeps them the same: a new state that is missing somewhere turns it red.

/**
 * Read the value of a constant from the source text (`const NAME = ...;`, also across several lines).
 * @param {string} part Path from the project folder
 * @param {string} name
 * @returns {any}
 */
function constant(part, name) {
  const text = fs.readFileSync(path.join(ROOT, part), 'utf8');
  const start = text.indexOf(`const ${name} = `);
  // source guard: reader of a contract. The state lists of app and guest page are compared; a list that is gone must fail
  assert.ok(start >= 0, `${name} fehlt in ${part}`);
  const end = text.indexOf(';\n', start);
  return new Function(`return ${text.slice(start + `const ${name} = `.length, end)}`)();
}

const APP = 'layerholm/lib/gateway/gateway-wish-form.js';
const GUEST = 'layerholm/gateway/public/guest-wishes.js';
const GATEWAY_STATES = constant(APP, 'GATEWAY_STATES');

test('Stände: App und Pforte kennen dieselben Stände (die App kennt zusätzlich „teilweise“, eine Anzeige der Pforte)', () => {
  assert.deepEqual([...GATEWAY_STATES].filter((s) => s !== 'partial').sort(), [...STATES].sort());
  assert.ok(GATEWAY_STATES.includes('partial'));
});

test('Stände: jeder Stand der App hat eine Entsprechung in der Pforte', () => {
  const toGateway = constant(APP, 'TO_GATEWAY');
  for (const [appState, state] of Object.entries(toGateway)) {
    assert.ok(STATES.includes(/** @type {string} */ (state)), `ZUR_PFORTE: ${appState} → ${state} ist kein Stand der Pforte`);
  }
  // "abholbereit" arises from "gedruckt" with the flag "abholbereit" (stateWithPickup), not from a state of its own in the app
  for (const s of STATES.filter((x) => x !== 'ready_for_pickup')) assert.ok(Object.values(toGateway).includes(s), `kein Stand der App führt zu „${s}“ in der Pforte (ZUR_PFORTE)`);
});

test('Stände: die Gast-Seite kennt jeden Stand (Schritt der Zeitleiste oder abgeschlossen) und die Pforte nennt dieselben abgeschlossenen', () => {
  const step = constant(GUEST, 'GUEST_STATE_STEP'), finished = constant(GUEST, 'GUEST_FINISHED');
  for (const s of GATEWAY_STATES) assert.ok(s in step || finished.includes(s), `guest-wishes.js kennt ${s} nicht`);
  assert.deepEqual([...finished].sort(), [...FINISHED].sort());
});

test('Stände: jeder Stand hat einen Text für den Gast', () => {
  const texts = constant('layerholm/gateway/lib/wish-states.js', 'TEXTS');
  assert.deepEqual(Object.keys(texts).sort(), [...STATES].sort());
});

// ---------- wishfields ----------
// Unit test (wish fields): the wish answers carry English names only; the one request field with an old spelling is aliased.

const ROOT_WISHFIELDS = new URL('../../layerholm/', import.meta.url);
const { oldField: OLD_FIELD, old: OLD } = JSON.parse(fs.readFileSync(new URL('../legacy/wish-field-names.json', import.meta.url), 'utf8'));

/** @param {string} dir @returns {string[]} */
const files = (dir) => fs.readdirSync(new URL(dir, ROOT_WISHFIELDS), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(`${dir}${e.name}/`) : /\.js$/.test(e.name) ? [`${dir}${e.name}`] : []);

test('server and browser code no longer use the old wish answer names', () => {
  const hits = [];
  for (const f of [...files('lib/'), ...files('public/'), ...files('gateway/')]) {
    const text = fs.readFileSync(new URL(f, ROOT_WISHFIELDS), 'utf8');
    for (const name of OLD) if (new RegExp(`\\b${name}\\b`).test(text)) hits.push(`${f}: ${name}`);
  }
  assert.deepEqual(hits, []);
});

test('old request field of the appointment (done_by) is renamed to done_by, the new one wins', () => {
  /** @param {any} body @returns {any} */
  const run = (body) => {
    const req = {};
    fieldAliasBegin(req, 'POST', ['wishes', '5', 'appointment'], new URL('http://x/'));
    return fieldAliasBody(req, body);
  };
  assert.deepEqual(run({ [OLD_FIELD]: '2027-01-05' }), { done_by: '2027-01-05' });
  assert.deepEqual(run({ [OLD_FIELD]: null }), { done_by: null });
  assert.deepEqual(run({ [OLD_FIELD]: '2027-01-05', done_by: '2027-02-01' }), { done_by: '2027-02-01' });
  assert.deepEqual(run({ done_by: '2027-02-01' }), { done_by: '2027-02-01' });
});

// ---------- limits same ----------
// m11-2, m11-5: app and gateway each check the wish, pickup and settings input themselves, because both check at their own trust boundary.
// This test runs both sides with the same input: what one side lets through (or cuts to) the other one has to accept. Otherwise the app would
// silently shorten guest texts, or the gateway would reject what the app sends.

const NOW = 1_800_000_000;

/** A wish as the gateway answers GET /sync/wish. @param {Record<string, any>} [wish] @param {any[]} [messages] @returns {any} */
const appWish = (wish = {}, messages = []) => checkWish({ wish: { ref: 'abcdefghijkl', ext_id: 1, title: 'Halter',
  state: 'received', colors: [], quantity: 1, rev: 1, app_rev: 0, parts_done: 0, parts_total: 0, ...wish }, messages }, 'abcdefghijkl');
/** The guest form as the gateway checks it. @param {Record<string, any>} [body] @returns {any} */
const gatewayWish = (body = {}) => wishFields({ title: 'Halter', ...body }, NOW);
/** Text of n characters. @param {number} n @returns {string} */
const long = (n) => 'x'.repeat(n);

test('Wunsch-Grenzen: die App kürzt genau dort, wo die Pforte ablehnt', () => {
  for (const [field, max] of [['title', LIMITS.title], ['note', LIMITS.note], ['material', LIMITS.material]]) {
    assert.equal(appWish({ [field]: long(max + 5) })[field].length, max, `app cuts ${field}`);
    assert.equal(gatewayWish({ [field]: long(max) })[field].length, max, `gateway takes ${field}`);
    assert.throws(() => gatewayWish({ [field]: long(max + 1) }), /höchstens/, `gateway rejects ${field}`);
  }
  const link = `https://x.de/${long(LIMITS.link)}`;
  assert.equal(appWish({ link }).link.length, LIMITS.link);
  assert.equal(gatewayWish({ link: link.slice(0, LIMITS.link) }).link.length, LIMITS.link);
  assert.throws(() => gatewayWish({ link: link.slice(0, LIMITS.link + 1) }), /höchstens/);
  const color = { name: long(LIMITS.color_name + 5), hex: '#000000' };
  assert.equal(appWish({ colors: [color] }).colors[0].name.length, LIMITS.color_name);
  assert.throws(() => colorsField([color]), /höchstens/);
  assert.equal(appWish({}, [{ id: 1, sender: 'guest', text: long(LIMITS.message + 5) }]).messages[0].text.length, LIMITS.message);
  assert.throws(() => messagesText(long(LIMITS.message + 1)), /höchstens/);
});

test('Wunsch-Grenzen: Anzahl und Farben gehen auf beiden Seiten bis zur selben Zahl', () => {
  /** n colours as the app sends them. */
  const colors = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ name: `c${i}`, hex: null }));
  assert.equal(appWish({ quantity: LIMITS.quantity, colors: colors(LIMITS.colors) }).quantity, LIMITS.quantity);
  assert.equal(gatewayWish({ quantity: LIMITS.quantity, colors: colors(LIMITS.colors) }).colors.length, LIMITS.colors);
  for (const bad of [{ quantity: LIMITS.quantity + 1 }, { colors: colors(LIMITS.colors + 1) }]) {
    assert.throws(() => appWish(bad), /ungültig/);
    assert.throws(() => gatewayWish(bad));
  }
});

test('Angebot: was die App aus dem Lager anbietet, nimmt die Pforte an', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE spools (status TEXT, is_sample INTEGER, material TEXT, color TEXT, color_hex TEXT, lent_to TEXT)');
  const add = db.prepare("INSERT INTO spools VALUES ('open', 0, ?, ?, '#101010', NULL)");
  for (let i = 0; i < OFFER_LIMITS.colors + 10; i++) {
    add.run(`M${String(i).padStart(3, '0')} ${long(LIMITS.material)}`, `F${String(i).padStart(3, '0')} ${long(LIMITS.color_name)}`);
  }
  const offer = offerOutStock(db);
  assert.equal(offer.materials.length, OFFER_LIMITS.materials);
  assert.equal(offer.colors.length, OFFER_LIMITS.colors);
  assert.equal(offerCheck(offer).colors.length, OFFER_LIMITS.colors);
});

test('Zwecke: die Zweckliste der Pforte entspricht den Einsatzzwecken der App', () => {
  assert.deepEqual([...PURPOSES].sort(), USE_PURPOSES.map((z) => z.key).sort());
});

test('Abholung: Hinweislänge, Tages- und Zeitform sind in App und Pforte gleich', () => {
  const sent = appPickup({ pickup_hint: long(HINT_MAX + 5) }, Error, '2026-12-23');
  assert.equal(gatewayPickup({ pickup_hint: sent.pickup_hint }).pickup_hint.length, HINT_MAX);
  assert.throws(() => gatewayPickup({ pickup_hint: long(HINT_MAX + 1) }), /höchstens/);
  assert.equal(pickupFromGateway({ pickup_hint: long(HINT_MAX + 5) }).notice.length, HINT_MAX);
  /** Does the gateway take this value? @param {Record<string, string>} o @returns {boolean} */
  const taken = (o) => {
    try { gatewayPickup(o); return true; } catch { return false; } // refused = false
  };
  const appointment = { appointment_by: 'guest', appointment_state: 'proposed' };
  for (const day of ['2026-02-28', '2026-02-29', '2026-13-01', '2026-1-01', '01.02.2026', '2026-12-24x']) {
    assert.equal(pickupFromGateway({ ...appointment, appointment_day: day }).day !== null, taken({ appointment_day: day }), day);
  }
  for (const time of ['00:00', '23:59', '24:00', '9:30', '16:60', '16:30:00']) {
    const read = pickupFromGateway({ ...appointment, appointment_day: '2026-12-24', appointment_time: time });
    assert.equal(read.time !== null, taken({ appointment_time: time }), time);
  }
});

test('Einstellungen: auch mit langem Werkstattnamen und Steuerzeichen nimmt die Pforte, was die App meldet', () => {
  const gateway = createCommands({ db: openDb(':memory:'), nowSec: () => NOW });
  const fields = payload({ biz_name: `Werkstatt\u0085${long(150)}`, guest_privacy_contact: `a\u009fb${long(400)}`, gateway_delete_days: 30, backup_months: 6 });
  assert.doesNotThrow(() => gateway.runCommand({ command_id: 'limits-00000001', kind: 'settings_set', ...fields }));
});

test('lange Texte mit Zeilenumbrüchen kommen ganz an: Wunsch, Nachrichten und Datenschutz-Auskunft', () => {
  const note = `${long(400)}\n${long(LIMITS.note - 401)}`;
  assert.equal(gatewayWish({ note }).note, note);
  const read = appWish({ note }, [{ id: 1, sender: 'guest', text: note }]);
  assert.equal(read.note, note);
  assert.equal(read.messages[0].text, note);
  const info = /** @type {any} */ (infoCheck({ wishes: [{ note, messages: [{ sender: 'guest', text: note }] }] }));
  assert.equal(info.wishes[0].note, note);
  assert.equal(info.wishes[0].messages[0].text, note);
});
