// german-all: allow legacy names (old database with the old setting keys and the old words inside the JSON of the backup settings, and the way back)
// Step 16: the settings complete_plan and receipt_archive and the words inside the JSON of the backup settings are English
// (names-p4.json: settings, settingJson). An old database (real old schema from tests/legacy/d3-columns.mjs) moves forward, the second start changes
// nothing, and the way back to version 13 writes the old keys and words again. Counter-check: a text that is already new or unreadable is left alone.
// Run: node --test tests/unit/backup-words-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import { NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { stepsBack } from '../../layerholm/lib/db/names-steps.js';
import { settingJsonMoved } from '../../layerholm/lib/db/values-json.js';
import { valuesRename } from '../../layerholm/lib/db/values-migration.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { oldDb } from '../legacy/d3-columns.mjs';

const OLD = {
  komplett: { enabled: true, mode: 'monatlich', time: '02:00', day: 0, mday: 3 },
  belegarchiv: { ziel: 'eigen', target: '//nas/x', belege: { mode: 'beleg', time: '02:30', day: 0 }, kunden: { mode: 'woechentlich', time: '03:30', day: 2, keep: 8 } },
  backup_levels: { lokal: { daily: 7 }, nas: { daily: 14 }, komplett: { daily: 3 } },
  backup_receipts_full: { at: '2026-01-02', art: 'complete', file: 'x.tar' },
  ha_wiederhergestellt: '2026-01-02',
  receipt_archive_status: { belege: { ok: true }, kunden: { ok: false }, purge: { ok: true } },
  backup_nas_space: { bytes: 6, nacht: 1, medien: 2, komplett: 3, at: '2026-01-02' },
};
const NEW = {
  complete_plan: { enabled: true, mode: 'monthly', time: '02:00', day: 0, mday: 3 },
  receipt_archive: {
    destination: 'own', target: '//nas/x', receipts: { mode: 'per_receipt', time: '02:30', day: 0 }, customers: { mode: 'weekly', time: '03:30', day: 2, keep: 8 },
  },
  backup_levels: { local: { daily: 7 }, nas: { daily: 14 }, complete: { daily: 3 } },
  backup_receipts_full: { at: '2026-01-02', kind: 'complete', file: 'x.tar' },
  ha_restored: '2026-01-02',
  receipt_archive_status: { receipts: { ok: true }, customers: { ok: false }, purge: { ok: true } },
  backup_nas_space: { bytes: 6, night: 1, media: 2, complete: 3, at: '2026-01-02' },
};

/** @param {import('node:sqlite').DatabaseSync} db @param {string} key @returns {any} parsed stored value or undefined */
const read = (db, key) => { const row = /** @type {any} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key)); return row ? JSON.parse(row.value) : undefined; };

/** @returns {import('node:sqlite').DatabaseSync} an old database with the old backup settings */
function seeded() {
  const db = oldDb();
  for (const [key, value] of Object.entries(OLD)) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  return db;
}

scenario('an old database gets the new keys and words, the second start changes nothing (Gegenprobe: the old keys are gone)', () => {
  const db = seeded();
  setupSchema(db);
  for (const [key, value] of Object.entries(NEW)) check.deepEqual(read(db, key), value, key);
  check.equal(read(db, 'komplett'), undefined);
  check.equal(read(db, 'belegarchiv'), undefined);
  check.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  setupSchema(db);
  for (const [key, value] of Object.entries(NEW)) check.deepEqual(read(db, key), value, `${key} after the second start`);
  db.close();
});

scenario('the way back to version 13 writes the old keys and words again', () => {
  const db = seeded();
  setupSchema(db);
  valuesRename(db, () => {}, true, 13);
  stepsBack(db, 13);
  for (const [key, value] of Object.entries(OLD)) check.deepEqual(read(db, key), value, `${key} old again`);
  check.equal(read(db, 'complete_plan'), undefined);
  check.equal(read(db, 'receipt_archive'), undefined);
  db.close();
});

scenario('words that are new already or unreadable text stay as they are; a key under both names keeps the target value', () => {
  const spec = { keys: { '': { ziel: 'destination' } }, values: { 'receipts.mode': { beleg: 'per_receipt' } } };
  check.equal(settingJsonMoved('{"destination":"nas","receipts":{"mode":"per_receipt"}}', spec, false), null);
  check.equal(settingJsonMoved('not json', spec, false), null);
  check.equal(settingJsonMoved('[1]', spec, false), null);
  check.deepEqual(JSON.parse(String(settingJsonMoved('{"ziel":"a","destination":"b"}', spec, false))), { destination: 'b' });
});
