// german-all: allow legacy names (old German wire words, stored JSON keys and the way back of the names step)
// namen2: the 28 ambiguous wire words are English inside both programs (INTERNAL_ENGLISH), and the stored JSON texts that carried them have English keys
// (app: setting pforte_katalog, NAMES_VERSION 13, from step 14 under the name gateway_catalog;
// gateway: settings catalog and offer, column wishes.proposal, VALUES_VERSION 2, 3 from package 2).
// Counter-checks sit next to
// every claim: the old German text is not read by the new code, the way back gives the old bytes.
// Run: node --test tests/unit/names2-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { keysFromWire9, keysToWire9 } from '../../layerholm/shared/sync-names.js';
import { NAMES_VERSION, namesMigrate, namesMigrationNeeded } from '../../layerholm/lib/db/names-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { DB_NAME } from '../../layerholm/lib/db/database-name.js';
import { CATALOG_SINCE, catalogChanged } from '../../layerholm/lib/db/values-json.js';
import { readCatalog } from '../../layerholm/lib/gateway/gateway-catalog.js';
import { VALUES_VERSION, jsonKeysMove, valuesBack, valuesForward, HINT_KEYS } from '../../layerholm/gateway/legacy/db-values.js';
import { hintKeysOld } from './hint-keys.helpers.mjs';
import { bodyToWire9 } from '../../layerholm/lib/gateway/gateway-client.js';
import { answerToDialect, bodyToInternal } from '../../layerholm/gateway/lib/sync-dialect.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Log sink of the tools under test.
 * @returns {void}
 */
function silent() {
  // the lines are not needed here
}

/** The stored key of the setting (a string: the key itself is no property name). */
/** The stored key of the catalog before and after the step of package 2 (step 14 renames the setting). */
const CATALOG_KEY_OLD = 'pforte_katalog';
const CATALOG_KEY = 'gateway_catalog';
const ROOT = path.join(import.meta.dirname, '..', '..', 'layerholm');
/** The German words that became English inside with namen2 (the ones listed after the block of the earlier packages). */
const WORDS = ['abgelehnt', 'alternativen', 'art', 'ausschluss', 'begruendung', 'ereignisse', 'farbe', 'fragen', 'gedruckt', 'grund', 'hinweis', 'katalog', 'katalog_version',
  'materialien', 'mehr', 'nachricht', 'nachrichten', 'nutzlast', 'offen', 'protokoll', 'punkte', 'rueckfrage', 'seit', 'von', 'vorschlag', 'wiederholt', 'wuensche', 'zeit'];

/** A catalog as the previous version stored it (compact JSON text with German keys; the free keys inside 'punkte' stay). */
const OLD_CATALOG = '{"version":3,"fragen":[{"id":"ort","text":"Wo?","antworten":['
  + '{"id":"draussen","text":"Draußen","punkte":{"PETG":3,"TPU":1},"ausschluss":["PLA"],"rueckfrage":false,"kurz":"Draußen"},'
  + '{"id":"ja","text":"Ja","punkte":{},"ausschluss":[],"rueckfrage":true,"kurz":""}]}]}';
const NEW_CATALOG = JSON.stringify({ version: 3, questions: [{ id: 'ort', text: 'Wo?', answers: [
  { id: 'draussen', text: 'Draußen', points: { PETG: 3, TPU: 1 }, exclusions: ['PLA'], follow_up: false, short: 'Draußen' },
  { id: 'ja', text: 'Ja', points: {}, exclusions: [], follow_up: true, short: '' }] }] });

/** The same catalog after step 14 of package 2: the ids of the default question and answers are English too. */
const NEW_CATALOG_14 = NEW_CATALOG.replace('"id":"ort"', '"id":"place"').replace('"id":"draussen"', '"id":"outdoor"').replace('"id":"ja"', '"id":"yes"');

/** The old text with the English ids of step 14: what the way back of this step alone gives (the ids go back with step 14). */
const OLD_CATALOG_14 = OLD_CATALOG.replace('"id":"ort"', '"id":"place"').replace('"id":"draussen"', '"id":"outdoor"').replace('"id":"ja"', '"id":"yes"');

test('wire words: every word of the block is English inside and German on wire 9, both directions (counter-check: an unlisted word stays)', () => {
  for (const word of WORDS) {
    const inner = Object.keys(keysFromWire9({ [word]: 1 }))[0];
    assert.notEqual(inner, word, `${word} has an English name inside`);
    assert.deepEqual(keysToWire9({ [inner]: 1 }), { [word]: 1 }, `${inner} goes out as ${word}`);
    assert.deepEqual(keysFromWire9({ [word]: 1 }), { [inner]: 1 }, `${word} comes in as ${inner}`);
  }
  assert.deepEqual(keysFromWire9({ unknown_word: 1 }), { unknown_word: 1 }, 'a word that is not listed is not guessed');
});

test('wire: the old peer reads the German names and the new peer reads them too (both directions, command and answer)', () => {
  const body = { command_id: 'x', kind: 'account_extend', ext_id: 4 };
  const toOld = /** @type {any} */ (bodyToWire9('/sync/command', { ...body }));
  assert.equal(JSON.stringify(toOld).includes('"art":"konto_verlaengern"'), true, 'the app sends the German names of protocol 9');
  assert.equal(toOld.kind, undefined, 'and no English one beside them');
  const fromOld = JSON.parse('{"befehl_id":"x","art":"konto_verlaengern","ext_id":4}');
  assert.deepEqual(bodyToInternal(9, '/sync/command', fromOld), body, 'the gateway reads what an old app sent');
  const answer = { events: [{ seq: 1, kind: 'wish_new', wish_ref: 'r', account_id: 'k', payload: '{"ref":"r"}' }], since: 1, protocol: 10, open: 0 };
  const old = JSON.stringify(answerToDialect(9, '/sync/events', answer));
  for (const part of ['"ereignisse":[{', '"art":"wunsch_neu"', '"nutzlast":"{\\"ref\\":\\"r\\"}"']) assert.ok(old.includes(part), `an old app reads ${part}`);
});

/**
 * A database with the settings table and the given rows.
 * @param {Record<string, string>} rows
 * @returns {DatabaseSync}
 */
function settingsDb(rows) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  for (const [k, v] of Object.entries(rows)) db.prepare('INSERT INTO settings VALUES (?, ?)').run(k, v);
  return db;
}
/**
 * All settings of a database.
 * @param {DatabaseSync} db
 * @returns {Record<string, string>}
 */
function settingsOf(db) {
  const rows = /** @type {{ key: string, value: string }[]} */ (db.prepare('SELECT key, value FROM settings').all());
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

test('app: the old catalog is read as no catalog before the step and as the stored catalog after it (counter-check)', () => {
  assert.ok(NAMES_VERSION >= 13 && CATALOG_SINCE === 13);
  const db = settingsDb({ [CATALOG_KEY_OLD]: OLD_CATALOG });
  assert.equal(readCatalog(/** @type {any} */ (db)).custom, false, 'without the step the German keys are refused and the default would go to the gateway');
  assert.equal(namesMigrationNeeded(db), true);
  namesMigrate(db);
  assert.equal(settingsOf(db)[CATALOG_KEY], NEW_CATALOG_14, 'English keys, the free keys inside points and every value stay');
  const read = readCatalog(/** @type {any} */ (db));
  assert.equal(read.custom, true);
  assert.equal(read.catalog.questions[0]?.answers[0]?.points.PETG, 3);
  namesMigrate(db);
  assert.equal(settingsOf(db)[CATALOG_KEY], NEW_CATALOG_14, 'a second run changes nothing');
  assert.equal(catalogChanged(/** @type {any} */ (db), true), OLD_CATALOG_14, 'the way back gives the old keys (the ids go back with step 14)');
  db.close();
});

test('app: --values-back to version 12 gives the German keys, to version 14 nothing', async () => {
  const folder = tempDir('lh-n2-');
  try {
    const data = path.join(folder, 'data');
    fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
    const file = path.join(data, DB_NAME);
    const disk = new DatabaseSync(file);
    disk.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    disk.prepare('INSERT INTO settings VALUES (?, ?)').run(CATALOG_KEY, NEW_CATALOG);
    disk.exec(`PRAGMA user_version = ${NAMES_VERSION}`);
    disk.close();
    assert.equal(valuesBackPlan({ dataDir: data, namesVersion: 14 }).needed, false, 'version 14 knows the English keys');
    assert.equal(valuesBackPlan({ dataDir: data, namesVersion: 12 }).needed, true);
    assert.equal((await valuesBackRun({ dataDir: data, namesVersion: 12, log: silent })).done, true);
    const back = new DatabaseSync(file, { readOnly: true });
    assert.equal(settingsOf(back)[CATALOG_KEY_OLD], OLD_CATALOG);
    back.close();
  } finally { try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* temp folder of the test: Windows may hold the file */ } }
});

test('app: unreadable text and foreign shapes of the catalog stay', () => {
  {
    const odd = settingsDb({ [CATALOG_KEY]: '{kaputt' });
    assert.equal(catalogChanged(/** @type {any} */ (odd), false), null);
    odd.exec("UPDATE settings SET value = '[1,2]'");
    assert.equal(catalogChanged(/** @type {any} */ (odd), false), null);
    odd.exec('UPDATE settings SET value = \'{"version":1,"fragen":"kein Feld"}\'');
    assert.equal(JSON.parse(String(catalogChanged(/** @type {any} */ (odd), false))).questions, 'kein Feld', 'a list that is none is moved as it is');
    odd.close();
  }
});

/** The three tables of the gateway database that the step looks at. */
const SCHEMA = 'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID; CREATE TABLE wishes (ref TEXT PRIMARY KEY, proposal TEXT); '
  + 'CREATE TABLE quota (kind TEXT, key TEXT, day TEXT, value INTEGER)';
/** The suggestion of a wish as the previous gateway stored it. */
const OLD_PROPOSAL = '{"rueckfrage":false,"vorschlag":"PETG","alternativen":["PLA"],"begruendung":"weil"}';
/**
 * The suggestion of the first wish.
 * @param {DatabaseSync} db
 * @returns {unknown}
 */
function proposalOf(db) {
  return db.prepare("SELECT proposal FROM wishes WHERE ref = 'aaaaaaaaaaaa'").get()?.proposal;
}

/**
 * A gateway database as the previous version left it (German keys inside the JSON texts).
 * @returns {DatabaseSync}
 */
function gatewayDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.prepare('INSERT INTO settings VALUES (?, ?)').run('catalog', OLD_CATALOG);
  db.prepare('INSERT INTO settings VALUES (?, ?)').run('offer', '{"materialien":["PLA","PETG"],"farben":[]}');
  db.prepare('INSERT INTO wishes VALUES (?, ?)').run('aaaaaaaaaaaa', OLD_PROPOSAL);
  db.prepare('INSERT INTO wishes VALUES (?, ?)').run('bbbbbbbbbbbb', null);
  db.prepare('INSERT INTO quota VALUES (?, ?, ?, ?)').run('hint', 'bremse', '2026-12-01', 2);
  return db;
}

test('gateway: the step moves catalog, offer and suggestions, a second start changes nothing, the way back gives the old bytes', () => {
  assert.equal(VALUES_VERSION, 3);
  const db = gatewayDb();
  assert.ok(valuesForward(db) > 0);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'catalog'").get()?.value, NEW_CATALOG_14);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'offer'").get()?.value, '{"materials":["PLA","PETG"],"farben":[]}');
  assert.equal(proposalOf(db), '{"follow_up":false,"suggestion":"PETG","alternatives":["PLA"],"justification":"weil"}');
  assert.equal(db.prepare("SELECT proposal FROM wishes WHERE ref = 'bbbbbbbbbbbb'").get()?.proposal, null, 'a wish without a suggestion stays without');
  assert.equal(valuesForward(db), 0, 'a second start changes nothing');
  assert.equal(jsonKeysMove(db, false), 3, 'the way back touches the three texts');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'catalog'").get()?.value, OLD_CATALOG_14);
  assert.equal(proposalOf(db), OLD_PROPOSAL);
  db.close();
});

/**
 * What a gateway that knows the version `known` finds after the way back.
 * @param {string} folder
 * @param {number} known
 * @returns {{ hints: number, catalog: string }}
 */
function backFor(folder, known) {
  const file = path.join(folder, `gateway${known}.db`);
  const disk = new DatabaseSync(file);
  disk.exec(SCHEMA);
  disk.prepare('INSERT INTO settings VALUES (?, ?)').run('catalog', NEW_CATALOG);
  disk.prepare('INSERT INTO quota VALUES (?, ?, ?, ?)').run('hint', 'throttle', '2026-12-01', 2);
  disk.close();
  valuesBack(file, silent, known);
  const after = new DatabaseSync(file, { readOnly: true });
  const result = { hints: hintKeysOld(after), catalog: String(after.prepare("SELECT value FROM settings WHERE key = 'catalog'").get()?.value) };
  after.close();
  return result;
}

test('gateway: valuesBack follows what the previous gateway knows (0: everything German, 1: the hint keys stay English, 2: nothing)', () => {
  const folder = tempDir('lh-n2g-');
  try {
    assert.deepEqual(backFor(folder, 0), { hints: 1, catalog: OLD_CATALOG });
    assert.deepEqual(backFor(folder, 1), { hints: 0, catalog: OLD_CATALOG }, 'a gateway that knows version 1 keeps its English hint keys');
    assert.deepEqual(backFor(folder, 2), { hints: 0, catalog: NEW_CATALOG }, 'a gateway that knows version 2 gets nothing changed');
  } finally { try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* temp folder of the test */ } }
});

/**
 * All .js files below a folder.
 * @param {string} dir
 * @returns {string[]}
 */
function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? jsFiles(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}
/**
 * Property use of one of the 28 words: `.word` or `word:` as a key (text in quotes is left out).
 * @param {string} text
 * @returns {string[]}
 */
function germanUse(text) {
  const names = WORDS.join('|');
  return [...text.replace(/'[^'\n]*'/g, "''").matchAll(new RegExp(`(?:\\.(${names})\\b(?!\\()|[{,]\\s*(${names})\\s*:)`, 'g'))].map((m) => m[1] || m[2] || '');
}

test('code: the gateway link names the 28 words in English (Art. 15 documents, stored forms and tables keep their German names)', () => {
  // db-values.js, json-keys.js: stored forms; gateway-wish-send.js: the column art of wish_messages; the others: tables, Art. 15, the guest dialect
  const allowed = new Set(['sync-names.js', 'db-values.js', 'json-keys.js', 'gateway-wish-send.js', 'db-names.js', 'db-legacy.js', 'guest-names.js',
    'gateway-names.js', 'gateway-info.js', 'info-guest.js', 'data-names.js']);
  const files = [path.join(ROOT, 'gateway', 'lib'), path.join(ROOT, 'lib', 'gateway')].flatMap(jsFiles).filter((file) => !allowed.has(path.basename(file)));
  const used = files.map((file) => [path.relative(ROOT, file), [...new Set(germanUse(fs.readFileSync(file, 'utf8')))]]);
  const found = used.filter(([, uses]) => uses.length).map(([file, uses]) => `${file}: ${uses.join(', ')}`);
  assert.deepEqual(found, [], 'a German name of the block is used as a property');
  assert.deepEqual(germanUse('const x = e.art; const y = { von: 1 };'), ['art', 'von'], 'counter-check: the scan finds one');
});
