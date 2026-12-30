// Own kinds under „Nur für“: the place suggestion per combination of fixed and own ticks (public/locations.js), the ticks of the window
// (public/own-kinds.js), the additive columns for data of an earlier version and the restore of a backup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createInvoice } from '../../layerholm/lib/billing/invoice.js';
import { auditArea } from '../../layerholm/lib/http/audit-words.js';
import { fieldLabel } from '../../layerholm/lib/util/field-labels.js';
import { tempDir } from '../../tools/temp-run.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const SCRAPS = 1, CUSTOMERS = 2;
const PLACES = [
  { id: 1, name: 'Alles', only_status: '', materials: '' },
  { id: 2, name: 'Nur neu', only_status: 'new', materials: '' },
  { id: 3, name: 'Nur Reste', only_status: '', custom_kinds: '1', materials: '' },
  { id: 4, name: 'Neu oder Kunden', only_status: 'new', custom_kinds: '2,99', materials: '' },
];
const state = { locations: PLACES, spools: [], ownKinds: [{ id: SCRAPS, name: 'Reste' }, { id: CUSTOMERS, name: 'Für <Kunden>' }] };
const ctx = vm.createContext({
  state, feat: () => true, esc: (s) => String(s).replace(/</g, '&lt;').replace(/>/g, '&gt;'), sortAZ: (a, b) => a.localeCompare(b),
  $$: () => [], document: { addEventListener: Boolean }, HTMLSelectElement: class {}, PAGES_NO_BREAK_SPACE: ' ',
  locTree: () => PLACES.map((l) => ({ l, depth: 0 })), locUsage: () => ({ free: null }),
  Object, String, Set, Array, Number,
});
for (const file of ['locations.js', 'own-kinds.js']) vm.runInContext(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), ctx, { filename: file });
/** A function or value of the loaded scripts. @param {string} n */
const g = (n) => vm.runInContext(n, ctx);
/** The value as plain data of this realm. @param {unknown} x */
const plain = (x) => JSON.parse(JSON.stringify(x));
/** Names of all places the suggestion offers. @param {string} status @param {number} kind @returns {string[]} */
const offered = (status, kind) => plain(g('locationsSuggestions')('PLA', status, false, { all: true, kind })).map((v) => v.name);

test('Vorschlag je Kombination: ohne Haken alle, nur fest, nur eigen, fest und eigen als „oder“', () => {
  assert.deepEqual(offered('new', 0), ['Nur neu', 'Neu oder Kunden', 'Alles'], 'Rolle ohne Art: der Ort „nur Reste“ fällt weg');
  assert.deepEqual(offered('opened', 0), ['Alles']);
  assert.deepEqual(offered('opened', SCRAPS), ['Nur Reste', 'Alles'], 'gleiche Art steht vorn');
  assert.deepEqual(offered('opened', CUSTOMERS), ['Neu oder Kunden', 'Alles'], 'angebrochen passt über die Art');
  assert.deepEqual(offered('new', CUSTOMERS), ['Neu oder Kunden', 'Nur neu', 'Alles']);
  assert.equal(offered('new', SCRAPS)[0], 'Nur Reste', 'die Art geht vor dem festen Haken');
});

test('eigene Art: Materialregel gilt weiter, eine gelöschte Art zählt nicht, Probenfach', () => {
  const allowed = g('locationsAllowed');
  assert.equal(allowed({ custom_kinds: '1', materials: 'TPU' }, 'PLA', 'opened', false, false, SCRAPS), false, 'Material passt nicht');
  assert.equal(allowed({ custom_kinds: '99', materials: '' }, 'PLA', 'opened'), true, 'nur eine gelöschte Art angehakt = nichts angehakt');
  assert.equal(allowed({ only_status: 'sample', custom_kinds: '1' }, 'PLA', 'opened', false, false, SCRAPS), true);
  assert.equal(allowed({ only_status: 'sample', custom_kinds: '1' }, 'PLA', 'opened', false, true, 0), true, 'Probe über den festen Haken');
  assert.equal(allowed({ custom_kinds: '1' }, 'PLA', 'opened', false, true, 0), false, 'Probe ohne die Art nicht in „nur Reste“');
  assert.equal(g('locationsRuleText')(PLACES[3]), 'nur neue Rollen und Für <Kunden>');
});

test('Fenster: Haken je Art mit maskiertem Namen, gespeichert werden Nummern', () => {
  const html = g('ownKindsChecksHtml')('2');
  assert.equal((html.match(/ checked/g) || []).length, 1);
  assert.match(html, /name="ownkind_2" value="2" checked> Für &lt;Kunden&gt;</);
  assert.doesNotMatch(html, /<Kunden>/);
  assert.equal(g('locationsRuleFromForm')({ ownkind_2: '2', ownkind_1: '1', name: 'x' }).custom_kinds, '1,2');
  assert.equal(g('locationsRuleFromForm')({ only_status_new: 'new' }).custom_kinds, '');
  assert.deepEqual(plain(g('locationsCopyOf')({ id: 3, name: 'Kiste', custom_kinds: '1' })).custom_kinds, '1', 'die Vorlage nimmt die Haken mit');
});

test('Protokoll und Fehlermeldungen nennen die eigene Art auf Deutsch', () => {
  assert.equal(auditArea('own_kinds'), 'Eigene Arten');
  assert.deepEqual(['custom_kind', 'custom_kinds'].map(fieldLabel), ['Eigene Art', 'Eigene Arten']);
});

test('Probenfach mit eigener Art zählt als gewöhnlicher Unterort', () => {
  const source = fs.readFileSync(path.join(PUBLIC, 'stock-basics.js'), 'utf8');
  const own = vm.createContext({ state });
  vm.runInContext(`${source.match(/const locSampleDrawer = [\s\S]*?;\n/)[0]}globalThis.drawer = locSampleDrawer;`, own);
  assert.equal(own.drawer({ only_status: 'sample' }), true);
  assert.equal(own.drawer({ only_status: 'sample', custom_kinds: '1' }), false);
  assert.equal(own.drawer({ only_status: 'sample', custom_kinds: '99' }), true, 'gelöschte Art zählt nicht');
});

/** A database of its own with one place and one spool. @returns {{ db: DatabaseSync, file: string }} */
function database() {
  const file = path.join(tempDir('lh-kinds-'), 'layerholm.db');
  const db = new DatabaseSync(file);
  setupSchema(db);
  createStockWorkshopTables(db);
  createInvoice({ db, HttpError, send: () => true, readBody: async () => ({}), getSettings: () => ({}), today: () => '2026-12-27', transaction: transactionOf(db) });
  db.exec('CREATE TABLE IF NOT EXISTS sessions (token TEXT, user_id INTEGER)');
  db.exec("INSERT INTO locations (name) VALUES ('Box'); INSERT INTO spools (manufacturer, material, created_at) VALUES ('A', 'PLA', 't')");
  return { db, file };
}
const COLUMNS = [['locations', 'custom_kinds'], ['spools', 'custom_kind']];
/** One transaction around fn. @param {DatabaseSync} db */
const transactionOf = (db) => (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

test('Datenbank vom alten Stand: nur Zusätze, die eine ältere Version nicht stören', () => {
  const { db } = database();
  for (const [table, column] of COLUMNS) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  db.exec('DROP TABLE own_kinds');
  setupSchema(db);
  for (const [table, column] of COLUMNS) {
    const info = db.prepare(`SELECT "notnull" AS required, dflt_value AS preset FROM pragma_table_info('${table}') WHERE name = ?`).get(column);
    assert.deepEqual({ ...info }, { required: 0, preset: null }, `${table}.${column}: ohne Zwang, ältere Schreibwege bleiben gültig`);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM spools').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM own_kinds').get().n, 0);
  db.close();
});

test('Sicherung zurückspielen bringt Arten und Zuordnungen mit', () => {
  const { db } = database();
  db.exec("INSERT INTO own_kinds (id, name) VALUES (7, 'Spare');UPDATE locations SET custom_kinds = '7'; UPDATE spools SET custom_kind = 7");
  const backup = path.join(tempDir('lh-kinds-'), 'backup.db');
  db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
  db.exec('DELETE FROM own_kinds; UPDATE locations SET custom_kinds = NULL; UPDATE spools SET custom_kind = NULL');
  const trash = createTrash({ db, HttpError, transaction: transactionOf(db) });
  trash.restoreBackup(backup);
  const row = db.prepare('SELECT k.name AS name, l.custom_kinds AS list FROM spools s JOIN own_kinds k ON k.id = s.custom_kind, locations l').get();
  assert.deepEqual({ ...row }, { name: 'Spare', list: '7' });
  db.close();
});
