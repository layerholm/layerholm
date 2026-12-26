// The 24 columns of package D3 (NAMES_VERSION 7) as the tests pin them, independent of the rename tables in lib/db/names-migration.js:
// one entry per column, `table.old=new`. Shared by tests/unit/names-d3-legacy.test.mjs, tests/rollback-d3-real-old-test.mjs and tests/field-aliases-columns-test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APP, TESTS, tempDir } from '../helpers.mjs';
import { put } from './old-commit.mjs';

const FIXTURE = path.join(TESTS, 'fixtures', 'old-state', 'names-old.db');


export const D3_LIST = [
  'wishes.gast_antwort=guest_reply', 'wishes.gast_hinweis=guest_hint', 'wishes.gesehen=seen', 'wishes.farben_mehr=more_colors', 'wishes.zweck=purpose',
  'wishes.wunsch_bis=wanted_by', 'wishes.gast_gelesen_bis=guest_read_until',
  'wishes.abhol_hinweis=pickup_hint', 'wishes.abholbereit=ready_for_pickup', 'wishes.foto_fertig=finished_photo', 'wishes.foto_fertig_gesendet=finished_photo_sent',
  'wishes.termin_tag=appointment_day', 'wishes.termin_zeit=appointment_time', 'wishes.termin_von=appointment_by', 'wishes.termin_stand=appointment_state',
  'wishes.pforte_gesendet=gateway_sent', 'wishes.pforte_msg_bis=gateway_msg_until', 'wishes.pforte_nachr_bis=gateway_guest_msg_until',
  'wishes.pforte_ref=gateway_ref', 'wishes.pforte_rev=gateway_rev',
  'wish_messages.von=sender', 'wish_messages.pforte_id=gateway_id',
  'wish_images.pforte_id=gateway_id', 'wish_images.message_pforte_id=message_gateway_id',
];
/** The columns that only exist once the gateway modules have run (lib/gateway/gateway-wishes.js creates them) */
export const D3_GATEWAY_ONLY = D3_LIST.filter((e) => /^wishes\.(abhol|foto_fertig|termin_|pforte_)/.test(e));

/**
 * The list as a map: table → old name → new name.
 * @returns {Record<string, Record<string, string>>}
 */
export function d3Names() {
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  for (const entry of D3_LIST) {
    const [path, now] = entry.split('=');
    const [table, old] = path.split('.');
    (out[table] ||= {})[old] = now;
  }
  return out;
}

/**
 * Put the names of D3 back on a database file (the real step back of lib/db/names-steps.js to version 6), so that a version from before D3 can run on it.
 * Used by the older real-old tests, whose own package is not D3: their R11 case starts the previous app on names that it knows apart from their own.
 * @param {string} file database file
 * @returns {Promise<void>}
 */
export async function undoD3(file) {
  const { stepsBack } = await import(new URL(`file://${APP.replace(/\\/g, '/')}/lib/db/names-steps.js`).href);
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN');
    stepsBack(db, 6);
    db.exec('PRAGMA user_version = 6');
    db.exec('COMMIT');
  } finally { db.close(); }
}

/** Column types the gateway modules give their columns (lib/gateway/gateway-wishes.js, gateway-pickup.js), by old name */
const GATEWAY_TYPES = { 'pforte_ref': 'TEXT', 'pforte_rev': 'INTEGER NOT NULL DEFAULT 0', 'pforte_gesendet': 'TEXT', 'pforte_msg_bis': 'INTEGER NOT NULL DEFAULT 0',
  'pforte_nachr_bis': 'INTEGER NOT NULL DEFAULT 0', 'abholbereit': 'INTEGER NOT NULL DEFAULT 0', 'abhol_hinweis': 'TEXT', 'termin_tag': 'TEXT', 'termin_zeit': 'TEXT',
  'termin_von': 'TEXT', 'termin_stand': 'TEXT', 'foto_fertig': 'TEXT', 'foto_fertig_gesendet': 'TEXT' };

/**
 * Copy of the old fixture (user_version 0, old names) with every one of the 24 columns filled, as an old database looks once the gateway ran: the gateway
 * columns, the table wish_images and the link column of the messages exist under their old names, the stored words are the German ones.
 * @returns {DatabaseSync}
 */
export function oldDb() {
  const file = path.join(tempDir('lh-d3-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  for (const [name, type] of Object.entries(GATEWAY_TYPES)) db.exec(`ALTER TABLE wishes ADD COLUMN ${name} ${type}`);
  db.exec('CREATE UNIQUE INDEX wishes_pforte_ref ON wishes(pforte_ref)');
  db.exec('ALTER TABLE wish_messages ADD COLUMN art TEXT; ALTER TABLE wish_messages ADD COLUMN pforte_id INTEGER');
  db.exec(`CREATE TABLE wish_images (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, pforte_id TEXT NOT NULL UNIQUE, message_pforte_id INTEGER,
    type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL)`);
  db.exec(`UPDATE wishes SET zweck = 'deko', gast_antwort = 'Ja, bitte', gast_hinweis = 'antwort', gesehen = 1, farben_mehr = '[{"color":"Blau","hex":null}]',
    wunsch_bis = '2027-01-10', gast_gelesen_bis = 5, pforte_ref = 'abcdefghijkl', pforte_rev = 3, pforte_gesendet = '{"titel":"Vase"}', pforte_msg_bis = 4,
    pforte_nachr_bis = 6, abholbereit = 1, abhol_hinweis = 'Klingeln', termin_tag = '2027-01-15', termin_zeit = '14:00', termin_von = 'gast',
    termin_stand = 'vorgeschlagen', foto_fertig = 'x.jpg', foto_fertig_gesendet = '2026-12-01'`);
  const wish = Number(db.prepare('SELECT id FROM wishes').get()?.id);
  put(db, 'wish_messages', { wish_id: wish, 'von': 'werkstatt', text: 'Passt Blau?', created_at: 't', 'art': 'frage', 'pforte_id': 42 });
  put(db, 'wish_messages', { wish_id: wish, 'von': 'gast', text: 'Ja', created_at: 't2', 'pforte_id': 43 });
  put(db, 'wish_images', { wish_id: wish, 'pforte_id': 'img0000000000001', 'message_pforte_id': 43, type: 'image/jpeg', size: 10, sha256: 'ab' });
  return db;
}

/** Words that later steps moved into English, as [now, old]: a database is compared in the old words (sender and kind of messages, one stored JSON key). */
export const OLD_WORDS = [['title', 'titel'], ['workshop', 'werkstatt'], ['guest', 'gast'], ['question', 'frage']];

/** Package 2 renamed wish_messages.art to kind; the previous app creates the old column again next to the new one. */
export const KIND_PAIR = ['art', 'kind'];

/** The eight old columns the previous app makes again next to the new ones when it runs on the new names. */
export const MADE_AGAIN = ['wishes.zweck', 'wishes.gast_antwort', 'wishes.gast_hinweis', 'wishes.gesehen', 'wishes.farben_mehr', 'wishes.wunsch_bis',
  'wish_messages.pforte_id', 'wish_messages.art'];
