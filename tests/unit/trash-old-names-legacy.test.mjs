// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// k12-5: A trash entry from the time before the names switch carries old table and column names (sorte_tags.sorte_key,
// kaufbeleg_docs …). On restore they are mapped to the new names, nothing silently drops out. Control check: with the state
// before the change the rows do not come back. Run: node --test tests/unit/trash-old-names-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate } from '../../layerholm/lib/db/names-migration.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');

/**
 * Stored data of a trash entry from before the English names (old table and column keys).
 * @returns {object}
 */
function oldEntry() {
  return { rows: {
    sorte_tags: [{ id: 901, sorte_key: 'alt|pla|blau', manufacturer: 'alt', material: 'PLA', color: 'blau', created_at: '2026-12-01' }],
    users: [{ id: 902, name: 'Papierkorb-Gast', pass: 'x', role: 'gast', created_at: '2026-12-01', gesperrt_at: '2026-12-02', 'dauerhaft': 1, 'kennwort_stark': 1 }],
    'unkosten': [{ id: 903, date: '2026-12-03', amount: 4.5, person: 'Anna', project_id: null, note: 'Halter', created_at: '2026-12-03' }], // D1
    // D2: the twelve stock columns under their old names (and the old words that hang on two of them)
    customers: [{ id: 904, name: 'Altverein', kundenart: 'verein', created_at: '2026-12-01' }],
    hotends: [{ id: 905, name: 'Altes Hotend', status: 'verbaut', platz: 1, wechsler: 1, platz_fach: 4, vermisst: 'offen' }],
    locations: [{ id: 906, name: 'Alte Box', materialien: 'PLA', nur_status: 'angebrochen', nur_zubehoer: 0 }],
    // D3: a wish with its wish columns under the old names (stock and gateway), and a message with the old sender column and word
    wishes: [{ id: 907, user_id: 902, user_name: 'Papierkorb-Gast', title: 'Alte Vase', status: 'new', qty: 1, created_at: '2026-12-01', updated_at: '2026-12-01',
      'zweck': 'deko', 'gast_antwort': 'Ja, bitte', 'gast_hinweis': 'antwort', 'gesehen': 1, 'farben_mehr': '[]', 'wunsch_bis': '2027-01-10', 'gast_gelesen_bis': 3,
      'abholbereit': 1, 'abhol_hinweis': 'Klingeln', 'termin_tag': '2027-01-15', 'termin_von': 'gast', 'termin_stand': 'vorgeschlagen',
      'pforte_ref': 'abcdefghijkl', 'pforte_rev': 2 }],
    wish_messages: [{ id: 908, wish_id: 907, 'von': 'werkstatt', text: 'Passt?', created_at: '2026-12-01' }],
  }, relink: [{ table: 'calib', col: 'sorte_key', value: 'alt|pla|blau', id: 1 }] };
}

/**
 * D3: the wish and its message of the old entry under the new column names and words.
 * @param {DatabaseSync} db database after the restore
 * @returns {void}
 */
function wishRowsBack(db) {
  assert.deepEqual({ ...db.prepare('SELECT purpose, guest_reply, guest_hint, seen, more_colors, wanted_by, guest_read_until FROM wishes WHERE id = 907').get() },
    { purpose: 'decor', guest_reply: 'Ja, bitte', guest_hint: 'answer', seen: 1, more_colors: '[]', wanted_by: '2027-01-10', guest_read_until: 3 },
    'D3: die Spalten des Wunschs unter den neuen Namen, Wert antwort → answer');
  const pickup = db.prepare('SELECT ready_for_pickup, pickup_hint, appointment_day, appointment_by, appointment_state, gateway_ref, gateway_rev FROM wishes WHERE id = 907');
  assert.deepEqual({ ...pickup.get() },
    { ready_for_pickup: 1, pickup_hint: 'Klingeln', appointment_day: '2027-01-15', appointment_by: 'guest', appointment_state: 'proposed',
      gateway_ref: 'abcdefghijkl', gateway_rev: 2 },
    'D3: die Spalten der Pforte unter den neuen Namen, Werte gast → guest, vorgeschlagen → proposed');
  assert.deepEqual({ ...db.prepare('SELECT sender FROM wish_messages WHERE id = 908').get() }, { sender: 'workshop' }, 'D3: von → sender, Wert werkstatt → workshop');
}

/**
 * D1 and D2: the rows of the old entry under the new table and column names and words.
 * @param {DatabaseSync} db database after the restore
 * @returns {void}
 */
function stockRowsBack(db) {
  const guest = db.prepare('SELECT permanent, password_strong FROM users WHERE id = 902').get();
  assert.deepEqual([guest?.permanent, guest?.password_strong], [1, 1], 'D1: Spalten dauerhaft → permanent, kennwort_stark → password_strong');
  assert.equal(db.prepare('SELECT note FROM overhead_contributions WHERE id = 903').get()?.note, 'Halter', 'D1: Tabelle unkosten → overhead_contributions');
  assert.deepEqual({ ...db.prepare('SELECT customer_type AS t FROM customers WHERE id = 904').get() }, { t: 'club' }, 'D2: kundenart → customer_type, Wert verein → club');
  assert.deepEqual({ ...db.prepare('SELECT tool_slot, changer, slot_compartment, missing, status FROM hotends WHERE id = 905').get() },
    { tool_slot: 1, changer: 1, slot_compartment: 4, missing: 'open', status: 'installed' },
    'D2: platz, wechsler, platz_fach, vermisst, dazu Werte verbaut → installed und offen → open');
  assert.deepEqual({ ...db.prepare('SELECT materials, only_status, only_accessories FROM locations WHERE id = 906').get() },
    { materials: 'PLA', only_status: 'opened', only_accessories: 0 }, 'D2: materialien, nur_status (Wert angebrochen → opened), nur_zubehoer');
}

test('Papierkorb-Eintrag mit alten Tabellen- und Spaltennamen wird beim Zurückholen übersetzt', () => {
  const dir = tempDir('lh-tr-');
  const file = path.join(dir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  namesMigrate(db);
  createGatewayWishes({ db, gateway: () => null, notify: () => undefined, log: () => undefined }).onDeleted('zzzzzzzzzzzz'); // the gateway columns of a running installation
  const data = oldEntry();
  db.prepare('INSERT INTO trash (id, created_at, kind, label, data) VALUES (?, ?, ?, ?, ?)').run(77, '2026-12-01', 'probe', 'alt', JSON.stringify(data));
  /**
   * A transaction around fn.
   * @param {() => void} fn
   * @returns {void}
   */
  function transaction(fn) { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  const trash = createTrash({ db, HttpError, transaction });
  const r = trash.restore(77);
  assert.equal(r.restored, 8, 'alle Zeilen zurück, keine fällt still weg');
  assert.equal(db.prepare('SELECT sort_key FROM sort_tags WHERE id = 901').get()?.sort_key, 'alt|pla|blau', 'Spalte sorte_key → sort_key');
  assert.equal(db.prepare('SELECT blocked_at FROM users WHERE id = 902').get()?.blocked_at, '2026-12-02', 'Spalte gesperrt_at → blocked_at');
  assert.equal(db.prepare('SELECT role FROM users WHERE id = 902').get()?.role, 'guest', 'Wert gast → guest (E1b3)');
  stockRowsBack(db);
  wishRowsBack(db);
  db.close();
});
