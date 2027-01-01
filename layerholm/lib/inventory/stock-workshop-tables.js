// Create the tables of the workbench (print wishes, calibration values, small parts, humidity, variety numbers) and
// add new columns to older databases. Runs once at start; the order is that of introduction.

import { addVatColumns } from '../db/vat-columns.js';
import { boardColumnCreate } from '../core/project-board.js';
import { ensureImageTable } from '../guests/wish-images.js';
import { createProductTables } from './product-tables.js';
import { createSlipTables } from '../billing/job-slip-tables.js';

/**
 * Does the table have this column? false also if the table does not exist.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {string} column
 * @returns {boolean}
 */
const hasColumn = (db, table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);

/**
 * Add the column if it is missing. If the whole table is missing (tests with a partial database), nothing happens.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {string} column
 * @param {string} type SQL-Typ
 * @returns {void}
 */
function addColumnIfMissing(db, table, column, type) {
  try {
    if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } catch { /* table missing (tests) */ }
}

/** Print wishes, calibration values and small parts including bills of materials. @param {import('../core/types.js').Db} db @returns {void} */
function createWishCalibPartTables(db) {
  // color_hex: color code of the wished color (guest picks a stock color or their own with the color picker) – Nov 30
  db.exec(`CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, user_name TEXT, model_id INTEGER, link TEXT,
    title TEXT NOT NULL, color TEXT, material TEXT, qty INTEGER NOT NULL DEFAULT 1, note TEXT, status TEXT NOT NULL DEFAULT 'new', answer TEXT,
    planned_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  // photo (lib/guests/wish-photo.js), "accepted as project"; link_id/public_token come from the former wish link without an account (only read now)
  // purpose: intended use for laypeople (lib/inventory/material-help.js, e.g. "outdoors")
  // guest_reply/guest_reply_at: guest's answer to the follow-up question (answer); guest_hint: 'antwort', 'geaendert' or 'beides', until the admin processes the wish
  // seen: 1 = the admin has seen a "changed" wish (no longer counts in the red number until the guest changes again)
  for (const [column, type] of [['link_id', 'INTEGER'], ['public_token', 'TEXT'], ['photo', 'TEXT'], ['project_id', 'INTEGER'], ['purpose', 'TEXT'],
    ['guest_reply', 'TEXT'], ['guest_reply_at', 'TEXT'], ['guest_hint', 'TEXT'], ['seen', 'INTEGER'], ['color_hex', 'TEXT'],
    // more_colors: further colors for a multicolor print, JSON [{ color, hex }] (lib/guests/wish-guest.js furtherColors) – Dec 2
    ['more_colors', 'TEXT'],
    // wanted_by: the guest's desired date (YYYY-MM-DD, "by when would I like it"), confirmed only on acceptance – lib/guests/wish-appointment.js, Dec 7
    ['wanted_by', 'TEXT'],
    // model_from_wish: 1 = the model (model_id) is the copy of the guest file in the library; it goes away with the guest (lib/guests/guest-workshop.js)
    ['model_from_wish', 'INTEGER'],
    // reject_reason: optional reason for the guest, set together with status 'abgelehnt' and sent to the gateway with the state
    ['reject_reason', 'TEXT']]) {
    addColumnIfMissing(db, 'wishes', column, type);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS calib (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, sort_key TEXT, spool_id INTEGER, label TEXT,
    nozzle TEXT, k REAL, flow REAL, temp REAL, bed REAL, speed REAL, note TEXT, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS parts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT, unit TEXT NOT NULL DEFAULT 'Stk',
    stock REAL NOT NULL DEFAULT 0, min REAL, location TEXT, url TEXT, price REAL, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  // costs with the category "small parts" can be assigned to a small part (book in stock)
  addColumnIfMissing(db, 'expenses', 'part_id', 'INTEGER');
  db.exec('CREATE TABLE IF NOT EXISTS parts_log (id INTEGER PRIMARY KEY AUTOINCREMENT, part_id INTEGER NOT NULL, delta REAL NOT NULL, reason TEXT, ts TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS model_parts (model_id INTEGER NOT NULL, part_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (model_id, part_id))');
}

/**
 * Older accepted wishes knew their entry only via wishes.planned_id: add it once as wish_id on the entry. Only entries
 * created after the wish (SQLite reuses numbers of deleted entries – a foreign entry with an old number stays out).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function wishEntriesAddLater(db) {
  try {
    db.exec(`UPDATE planned_prints SET wish_id = (SELECT w.id FROM wishes w WHERE w.planned_id = planned_prints.id AND w.status = 'accepted'
      AND w.created_at <= planned_prints.created_at LIMIT 1) WHERE wish_id IS NULL
      AND id IN (SELECT planned_id FROM wishes WHERE planned_id IS NOT NULL AND status = 'accepted')`);
  } catch { /* table missing (tests with a partial database) */ }
}

/**
 * Material per queue entry: inherits the bill of materials of the library model (planned_prints.model_id), plus own parts.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createPlannedPartTables(db) {
  db.exec('CREATE TABLE IF NOT EXISTS planned_parts (planned_id INTEGER NOT NULL, part_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (planned_id, part_id))');
  addColumnIfMissing(db, 'planned_prints', 'model_id', 'INTEGER');
  // queue order (lib/printing/queue-order.js): priority 0 normal, 1 high, 2 urgent; position inside the list (NULL = sorts by id)
  addColumnIfMissing(db, 'planned_prints', 'priority', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'planned_prints', 'position', 'INTEGER');
  addColumnIfMissing(db, 'planned_prints', 'parts_used_at', 'TEXT');
  // wish_id: entry belongs to an accepted print wish (lib/guests/wish-state.js) – when all are done, the wish counts as printed
  addColumnIfMissing(db, 'planned_prints', 'wish_id', 'INTEGER');
  wishEntriesAddLater(db);
  // clean up orphaned material rows of deleted entries: SQLite reuses numbers of deleted entries,
  // otherwise a new entry would inherit the material of an old one
  try { db.exec('DELETE FROM planned_parts WHERE planned_id NOT IN (SELECT id FROM planned_prints)'); } catch { /* table missing (tests) */ }
}

/** Sensors per storage location, humidity history, file columns of the print wishes, fixed numbers per variety. @param {import('../core/types.js').Db} db @returns {void} */
function createHumidityFileVarietyTables(db) {
  db.exec('CREATE TABLE IF NOT EXISTS loc_sensors (location TEXT PRIMARY KEY, entity TEXT NOT NULL, max_rh REAL)');
  db.exec('CREATE TABLE IF NOT EXISTS humidity_log (location TEXT NOT NULL, ts TEXT NOT NULL, rh REAL, temp REAL)');
  const wishColumns = db.prepare('PRAGMA table_info(wishes)').all().map((c) => c.name);
  for (const column of ['file_name', 'file_size', 'file_state', 'file_note', 'file_kind']) {
    if (!wishColumns.includes(column)) db.exec(`ALTER TABLE wishes ADD COLUMN ${column} ${column === 'file_size' ? 'INTEGER' : 'TEXT'}`);
  }
  // fixed number per variety (manufacturer/material/color) – for color swatch chips: /T/<nr> shows the variety even if no spool is left
  db.exec(`CREATE TABLE IF NOT EXISTS sort_tags (id INTEGER PRIMARY KEY AUTOINCREMENT, sort_key TEXT NOT NULL UNIQUE, manufacturer TEXT, material TEXT,
    color TEXT, color_hex TEXT, created_at TEXT NOT NULL)`);
}

/** Create or extend all tables of the workbench. @param {import('../core/types.js').Db} db @returns {void} */
export function createStockWorkshopTables(db) {
  createWishCalibPartTables(db);
  createPlannedPartTables(db);
  createHumidityFileVarietyTables(db);
  createWishHistory(db);
  createWishParts(db);
  addWishReadState(db);
  addWishEnteredColumn(db);
  boardColumnCreate(db);
  createProductTables(db);
  createSlipTables(db);
  addVatColumns(db); // parts gets its price columns here, it did not exist yet in migrate()
}

/**
 * Mark "entered by the workshop" (command wish_for_guest, lib/gateway/gateway-wish-for-guest.js): 1 for a wish the workshop made for a guest. The gateway keeps the
 * mark for the guest; the app keeps it too, so that a rebuild of the gateway can put it back (lib/gateway/gateway-rebuild-wishes.js). Existing wishes get 0:
 * the gateway tells the app about the marks it has at the next reconcile. A version before this column ignores it (DEFAULT 0 lets its inserts work).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function addWishEnteredColumn(db) {
  addColumnIfMissing(db, 'wishes', 'entered_by_workshop', 'INTEGER NOT NULL DEFAULT 0');
}

/**
 * Read position per page on the wishes (lib/guests/wish-history.js): highest read message number of the guest or the workshop. When creating
 * the columns, the existing history counts as read – otherwise every old message would suddenly show as "new".
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function addWishReadState(db) {
  const fresh = !hasColumn(db, 'wishes', 'guest_read_until');
  addColumnIfMissing(db, 'wishes', 'guest_read_until', 'INTEGER');
  addColumnIfMissing(db, 'wishes', 'workshop_read_until', 'INTEGER');
  if (!fresh) return;
  db.exec(`UPDATE wishes SET guest_read_until = (SELECT MAX(m.id) FROM wish_messages m WHERE m.wish_id = wishes.id),
    workshop_read_until = (SELECT MAX(m.id) FROM wish_messages m WHERE m.wish_id = wishes.id)`);
}

/**
 * Create the message history per print wish (lib/guests/wish-history.js) and take over the previous single fields once: follow-up question or answer
 * of the workshop (answer) and answer of the guest (guest_reply) – only for wishes that have no history yet (so it runs only once per wish).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createWishHistory(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS wish_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, sender TEXT NOT NULL,
    text TEXT NOT NULL, created_at TEXT NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS wish_messages_wish ON wish_messages(wish_id, created_at)');
  // kind: 'change' = the workshop changed material/colour of the wish (shown to the guest as a change, lib/guests/wish-material.js); empty = plain message
  addColumnIfMissing(db, 'wish_messages', 'kind', 'TEXT');
  // gateway_id: id of the message in the gateway (links the photos a guest attached to it, lib/guests/wish-images.js)
  addColumnIfMissing(db, 'wish_messages', 'gateway_id', 'INTEGER');
  ensureImageTable(db);
  const old = db.prepare(`SELECT id, answer, guest_reply, guest_reply_at, updated_at FROM wishes WHERE (answer IS NOT NULL OR guest_reply IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM wish_messages m WHERE m.wish_id = wishes.id)`).all();
  const insert = db.prepare('INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (?, ?, ?, ?)');
  for (const w of old) {
    // the follow-up question came before the answer; equal time is harmless, the history then sorts by number
    const time = w.guest_reply_at || w.updated_at;
    if (w.answer) insert.run(w.id, 'workshop', w.answer, time);
    if (w.guest_reply) insert.run(w.id, 'guest', w.guest_reply, time);
  }
}

/**
 * Parts list of a print wish (lib/guests/wish-parts.js): one row per kind of part with quantity, material, colour, colour code and how many are printed.
 * A reminder entry in the queue can belong to a row (planned_prints.wish_part_id). Existing wishes get one row from their quantity, material and colour
 * (only where they have none yet, so it runs once per wish); a wish that is printed or handed over has it printed. The trigger removes the rows with the
 * wish (every delete path: workshop, guest deletion, restore of the delete list).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createWishParts(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS wish_parts (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 1, material TEXT,
    color TEXT, color_hex TEXT, done_qty INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, reprint INTEGER NOT NULL DEFAULT 0)`);
  db.exec('CREATE INDEX IF NOT EXISTS wish_parts_wish ON wish_parts(wish_id, position)');
  db.exec('CREATE TRIGGER IF NOT EXISTS wish_parts_cleanup AFTER DELETE ON wishes BEGIN DELETE FROM wish_parts WHERE wish_id = OLD.id; END');
  addColumnIfMissing(db, 'planned_prints', 'wish_part_id', 'INTEGER');
  // lost pieces nobody prints again ("Nicht nachdrucken"): they never count as printed
  addColumnIfMissing(db, 'wish_parts', 'given_up', 'INTEGER NOT NULL DEFAULT 0');
  // an older version does not know "given up" and counted those pieces as printed (way back and forward again)
  db.exec('UPDATE wish_parts SET done_qty = qty - given_up WHERE done_qty > qty - given_up');
  db.exec(`INSERT INTO wish_parts (wish_id, qty, material, color, color_hex, done_qty, position)
    SELECT w.id, MAX(1, COALESCE(w.qty, 1)), w.material, w.color, w.color_hex,
      CASE WHEN w.status IN ('printed', 'collected') THEN MAX(1, COALESCE(w.qty, 1)) ELSE 0 END, 0
    FROM wishes w WHERE NOT EXISTS (SELECT 1 FROM wish_parts p WHERE p.wish_id = w.id)`);
  // the reminder of an accepted wish (no file) belongs to its first row; plates of a sliced file stay loose and count for the first row
  try {
    db.exec(`UPDATE planned_prints SET wish_part_id = (SELECT p.id FROM wish_parts p WHERE p.wish_id = planned_prints.wish_id AND p.position = 0)
      WHERE wish_part_id IS NULL AND wish_id IS NOT NULL AND file IS NULL
      AND id = (SELECT MIN(q.id) FROM planned_prints q WHERE q.wish_id = planned_prints.wish_id AND q.file IS NULL)
      AND NOT EXISTS (SELECT 1 FROM planned_prints q WHERE q.wish_id = planned_prints.wish_id AND q.wish_part_id IS NOT NULL)`);
  } catch { /* planned_prints without the columns (partial database of a test) */ }
}
