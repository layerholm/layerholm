// Database schema: base tables, extensions and one-time data back-fills (setupSchema, called at startup from server.js).
// Everything is written so that it can safely run again at every start (CREATE … IF NOT EXISTS, columns only
// if they are missing).
//
// These modules additionally create their own tables at startup (they belong only there):
//   auth.js (users, sessions) · receipt-archive.js (receipt_archive_files) · demo.js (demo_rows, demo_meta)
//   print-statistics.js (model_profiles) · purchase.js (price_history, shop_links, shop_shipping)
//   ai.js (ai_jobs, ai_alias) · stock-care.js (dry_log, empty_spools, empty_spool_log) · library.js (models, lib_sources)
//   log.js (app_log) · reminder.js (dunnings) · maintenance.js (maint_tasks, maint_log) · profiles.js (filament_profiles)
//   invoice.js (invoices, payments, invoice_logos) · repair.js (repairs, repair_log) · interface.js (api_keys, webhooks)
//   trash.js (trash) · stock-workshop-tables.js (wishes, calib, parts, parts_log, model_parts, planned_parts, loc_sensors,
//   humidity_log, sort_tags)
//   Purchase receipts (purchase_receipt_docs, purchase_receipt_devices) are created here in migrate().
import { repairBedTemps } from '../util/sort-temps.js';
import { varietiesWithoutLargeSmall } from '../inventory/varieties-merge.js';
import { letterAmsNames, relabelSlotPlaces, slotLabel } from './slot-place.js';
import { settingSet } from '../core/setting-save.js';
import { settleOutletOwners, forgetOutletQuestion } from '../power/outlet-owner.js';
import { IP_DAYS_DEFAULT, DELETE_DAYS_DEFAULT } from '../gateway/gateway-settings.js';
import { BETA_SCHEMA, PRE_BETA_TEXT } from '../core/legacy/pre-beta.js';
import { nameKeyRegister } from '../util/name-key.js';
import { partListConvert } from '../inventory/small-part-list.js';
import { COLUMN_BACKFILLS } from './backfills.js';
import { createCoreTables, addEarlySpoolColumns, addExpensePurchaseLink, createBaseTables, INCOMING_SQL } from './schema-tables.js';
import { createReprintTables } from '../printing/reprint-tables.js';
import { movingAs } from '../inventory/spool-moves.js';
import { addVatColumns } from './vat-columns.js';
import { detachMarketStrays } from '../inventory/product-tables.js';

/** Guide value of the wear share with abrasive filament */
const WEAR_COST_GUIDE = 1.5;
export const DEFAULT_SETTINGS = {
  power_price: 0.35,            // €/kWh
  consumables_default_per_h: 0.10, // € per print hour until enough prints are recorded
  consumables_min_hours: 50,    // from this many recorded hours on, real costs are used for the calculation
  failure_markup_pct: 0,        // markup for failed-print risk in %
  abrasive_wear_cost: WEAR_COST_GUIDE, // guide value: wear share of the print price with abrasive filament (feature abrasive_wear)
  abrasive_wear_maint: 2,       // guide value: how often such a print counts for the nozzle tasks
  default_margin_pct: 30,       // margin for prints marked as sale
  quote_hourly_rate: 20,        // calculation: hourly rate for own work (rework, design) in €
  quote_vat_pct: 0,             // calculation: VAT in % (0 = small business, no VAT)
  price_check_hours: 6,         // price check at most every x hours
  multicolor_name: 'auto',        // name of the multi-color unit: auto (by the printers) | ams | cfs | neutral (lib/core/terms.js)
  drying_weeks: 4,              // notice when opened and not dried for a long time
  hygroscopic: 'PETG, ASA, PVA, PEBA, TPU, PA, PC, Nylon',
  backup_keep_days: 14,
  price_check_enabled: 1,
  default_shipping: 4.95,       // estimated shipping costs as long as nothing is known for a shop
  price_ki: 1,                  // local AI reads prices where the shop has no machine-readable data
  // read printers in the home network (MQTT, read only); the user enters the access code in the app
  guest_privacy_contact: '', // contact for privacy questions in the notice for guests (empty = the notice tells them to ask the person who invited them)
  gateway_guest_address: '',      // address where guests reach the guest portal (for the invitation link; empty = only the path /e/…)
  gateway_delete_days: DELETE_DAYS_DEFAULT,       // guest portal: delete completed wishes and expired accounts there after this many days (lib/gateway/gateway-settings.js)
  gateway_ip_days: IP_DAYS_DEFAULT,            // guest portal: keep IP addresses in the login log for this many days
  gateway_delete_queue: 1, // deletion: portal first, then app; if the portal fails, it stays in the queue (lib/gateway/gateway-deletion-flow.js); 0 = as before M7
  gateway_rebuild_auto: 1,     // after a restore or a new portal, run "rebuild portal" automatically (lib/gateway/gateway-rebuild.js); 0 = only on button press
  guest_customers: 0,               // guests are also customers (business): then the portal shows the imprint and privacy policy (lib/billing/legal-texts.js)
  guest_imprint: '',           // text of the imprint for the portal (only with guest_customers = 1)
  guest_privacy_policy: '', // text of the privacy policy for the portal (only with guest_customers = 1)
  gateway_guest_delete: 1,      // a guest deletes their account in the portal: the app also cleans up its part (lib/gateway/gateway-guest-delete.js); 0 = only the portal
};

// Weight of the empty spool (weighed), assigned via the beginning of the manufacturer name
/** @type {Array<[string, string, number]>} Abbreviation, manufacturer name, empty weight in g */
export const TARE_DEFAULTS = [['bambu', 'Bambu Lab', 237], ['sunlu', 'Sunlu', 221], ['filamentunger', 'Filament Unger', 235]];

// Split a free-text address (`Hauptstr. 1\n12345 Ort`) into fields, only for the one-time takeover of old data
/**
 * Split a free-text address (`Hauptstr. 1\n12345 Ort`) into fields, only for the one-time takeover of old data.
 * @param {string|null|undefined} text
 * @returns {{ street: string|null, zip: string|null, city: string|null, country: string }}
 */
export function splitAddress(text) {
  const lines = String(text || '').split(/\r?\n|,/).map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => /^(D-|DE-?)?\d{4,5}\s+\S/.test(l));
  if (i < 0) return { street: lines[0] || null, zip: null, city: null, country: 'DE' };
  const m = lines[i].match(/^(?:D-|DE-?)?(\d{4,5})\s+(.+)$/);
  return { street: i > 0 ? lines[i - 1] : null, zip: m[1], city: m[2], country: 'DE' }; // please check the country in the customer (4-digit postal code: AT or CH)
}

// Indexes for the frequent queries (checked with EXPLAIN QUERY PLAN). Idempotent; tables that do not exist (yet)
// are skipped. Runs after all modules have created their tables.
const INDEXES = [
  'print_items_print ON print_items(print_id)', 'print_items_spool ON print_items(spool_id)',
  'usage_log_spool ON usage_log(spool_id, date)', 'usage_log_print ON usage_log(print_id)',
  'prints_project ON prints(project_id)', 'prints_printer ON prints(printer_id, date)', 'prints_date ON prints(date, id)',
  // the maintenance counters add up every print of a printer: from the index alone, without reading the rows
  'prints_printer_sums ON prints(printer_id, duration_s, grams)',
  // "taken back again?" is asked for every line of the consumption: only the few credits in the index
  "usage_log_undo ON usage_log(print_id, spool_id) WHERE source = 'print-undo'",
  'printer_jobs_printer ON printer_jobs(printer_id, id)', 'printer_jobs_print ON printer_jobs(print_id)',
  'spools_ams ON spools(ams_unit_id, ams_slot)', 'spools_rfid ON spools(rfid)', 'spools_cap ON spools(cap_no)', 'spools_purchase ON spools(purchase_id)',
  'hotends_purchase ON hotends(purchase_id)', 'expenses_purchase ON expenses(purchase_id)', 'accessory_stock_expense ON accessory_stock(expense_id)',
  'projects_customer ON projects(customer_id)', 'planned_prints_project ON planned_prints(project_id, done, id)',
  'humidity_log_loc_ts ON humidity_log(location, ts)', 'humidity_log_ts ON humidity_log(ts)',
  'empty_spool_log_spool ON empty_spool_log(spool_id)', 'dry_log_spool ON dry_log(spool_id, date)', 'sessions_user ON sessions(user_id)',
  'maint_log_printer ON maint_log(printer_id, done_at)', 'parts_log_part ON parts_log(part_id)', 'calib_spool ON calib(kind, spool_id)', 'calib_sort ON calib(kind, sort_key)',
  'models_src ON models(src_id)', 'wishes_user ON wishes(user_id)', 'trash_created ON trash(created_at)',
  'shop_links_shopping ON shop_links(shopping_id)', 'price_history_shopping ON price_history(shopping_id, date)',
  'payments_date ON payments(date)', 'invoices_date ON invoices(date)',
  // from the load test (5 years of data): payments per invoice, invoices per project/customer/reference, consumption by date
  'payments_invoice ON payments(invoice_id)', 'invoices_project ON invoices(project_id)', 'invoices_customer ON invoices(customer_id)',
  'invoices_ref ON invoices(ref_id)', 'usage_log_date ON usage_log(date)',
  // number "to rate" on the printer tab (every minute per tab): only the few open prints in the index
  'prints_review ON prints(review) WHERE review > 0',
  // long-running operation: print file list (booked? per file name), evaluations by job end, cleanup of photos/videos
  'printer_jobs_file ON printer_jobs(file_name) WHERE file_name IS NOT NULL', 'printer_jobs_ended ON printer_jobs(ended_at)',
  'prints_photo ON prints(photo) WHERE photo IS NOT NULL', 'prints_timelapse ON prints(timelapse) WHERE timelapse IS NOT NULL',
];
/** Create indexes (tables/columns that do not exist are skipped). @param {import('../core/types.js').Db} db @returns {void} */
export function ensureIndexes(db) {
  for (const ix of INDEXES) { try { db.exec(`CREATE INDEX IF NOT EXISTS ${ix}`); } catch { /* table/column does not exist here */ } }
  // public guest link: key unique
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS projects_token ON projects(public_token) WHERE public_token IS NOT NULL');
  } catch { /* does not matter: column still missing or old duplicates; the link also works without an index */ }
}

/**
 * Add a column if it does not exist yet.
 * @callback AddColumn
 * @param {string} table
 * @param {string} column
 * @param {string} definition SQL type with default, e.g. 'INTEGER NOT NULL DEFAULT 0'
 * @returns {boolean} true if the column was just newly created (then one-time data back-fills run)
 */
/** Builds addCol: adds a column only if it is missing. @param {import('../core/types.js').Db} db @returns {AddColumn} */
function makeAddCol(db) {
  const columnsOf = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  return (table, column, definition) => {
    if (columnsOf(table).includes(column)) return false;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  };
}

/**
 * A restored backup is as old as it is: run what an update runs on its rows. The repeatable steps of migrate(), then what
 * an update computes only once, when it adds the column. Runs in the transaction of the restore, with the backup attached as "bk".
 * @param {import('../core/types.js').Db} db
 * @param {Set<string>} lacking "table.column" the backup did not have
 * @returns {void}
 */
export function migrateRestored(db, lacking) {
  movingAs(null, () => migrate(db)); // names and places tidied up after a restore are no move of a roll
  for (const [column, backfill] of Object.entries(COLUMN_BACKFILLS)) if (lacking.has(column)) backfill(db);
  detachMarketStrays(db); // a backup made on v2026.12.29 can bring a sale that still hangs on its market
  settleOutletOwners(db, 'bk');
  forgetOutletQuestion(db); // the backup brings its own marks: a question that is open after the restore is asked again
}

/**
 * migrate() all or nothing: if the start breaks off in the middle of a change, it runs completely again at the next start.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function migrateInTransaction(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    migrate(db);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back; the actual error e counts */ }
    throw e;
  }
}

/**
 * Bring the database up to date at startup (safe to repeat at every start).
 * Order: base tables → early columns → migrate() in one transaction → incoming table.
 * Tables of individual modules are created by those modules at startup (list at the top of this file).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 * @throws {Error} data from before the beta (the start refuses it earlier, lib/core/legacy/pre-beta.js)
 */
export function setupSchema(db) {
  nameKeyRegister(db); // queries that compare names use namekey()
  betaRefuse(db); // before createCoreTables: tables under new names must not appear empty next to old ones
  createCoreTables(db);
  addEarlySpoolColumns(db);
  addExpensePurchaseLink(db);
  migrateInTransaction(db);
  db.exec(INCOMING_SQL);
  // per issued document number: stays even if the document is deleted; never issued twice (lib/billing/invoice-blocks.js nextNo)
  db.exec('CREATE TABLE IF NOT EXISTS invoice_numbers_issued (no TEXT PRIMARY KEY, issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  db.exec(`PRAGMA user_version = ${BETA_SCHEMA}`); // v2026.12.29 reads this and leaves the names alone
}

/** A database with tables but from before the beta is left alone. @param {import('../core/types.js').Db} db @returns {void} */
function betaRefuse(db) {
  const tables = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").get();
  if (tables && Number(db.prepare('PRAGMA user_version').get()?.user_version) < BETA_SCHEMA) throw new Error(PRE_BETA_TEXT);
}

/**
 * All extensions in a fixed order (the steps build on each other, do not change the order).
 * Runs at startup in a transaction (setupSchema).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function migrate(db) {
  const addCol = makeAddCol(db);
  createBaseTables(db);
  migratePlatesJobsAndPower(db, addCol);
  migrateSpoolTare(db, addCol);
  addSpoolSortAndQuoteColumns(addCol);
  migrateCustomers(db, addCol);
  addPrintAndLocationColumns(db, addCol);
  addExpenseAndPlateColumns(db, addCol);
  addInventoryAndShoppingColumns(db, addCol);
  insertDefaults(db);
  migrateAmsLocations(db);
  addQueueEventAndScaleTables(db, addCol); addTariffStorage(db, addCol);
  migrateMultiPrinter(db, addCol);
  addProjectPaidDate(db, addCol);
  createPrintfileArchivedTable(db); createSpoolPhotoTable(db); createQuotePhotoTable(db); createOfferTables(db);
  createPowerLogRevision(db); createReprintTables(db); repairBedTemps(db);
  addCustomerVatColumn(addCol);
  addAccessoriesStock(db, addCol);
  addHotendPlace(addCol);
  addFriendsColumns(db, addCol); addBinsAndMoves(db, addCol);
  addCustomerKind(db, addCol);
  addLateSteps(db, addCol); addVatColumns(db);
}

/**
 * Later steps in a fixed order (keeps migrate() short): serial number on the hotend, purchase receipts for several devices, ticket on repairs,
 * booking reason on the job, varieties without case sensitivity.
 * Add new steps at the end.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addLateSteps(db, addCol) {
  addHotendSerialNumber(db, addCol);
  addPurchaseReceiptAssignment(db);
  addRepairTicket(db, addCol);
  partListConvert(db);
  // Why not booked automatically: [{ code, text }] from autoBook (lib/printing/print-auto-booking.js); for the card under Printer › Record
  addCol('printer_jobs', 'book_reason', 'TEXT');
  addCol('printer_jobs', 'booking', 'TEXT'); // booked by itself: {auto: [[spool, filament]], guess, done}, lib/core/fallback-role.js
  addJobResumeColumns(addCol);
  // copies of a queue entry ticked off as printed: qty counts down, the total of the parts list stays (lib/printing/scheduled-prints.js)
  addCol('planned_prints', 'ticked_qty', 'INTEGER NOT NULL DEFAULT 0');
  // parts of the print the printer was told to leave out, and how many there were (lib/printers/skip-objects.js): proposal "partly good"
  addCol('printer_jobs', 'parts_count', 'INTEGER');
  addCol('printer_jobs', 'parts_skipped', 'INTEGER');
  addCol('planned_prints', 'pinned_printer_id', 'INTEGER'); // fixed to this printer by a person (lib/printing/queue-pin.js), null = free
  // Varieties without case sensitivity, duplicates merged (lib/inventory/varieties-merge.js; backup beforehand in server.js)
  varietiesWithoutLargeSmall(db);
  relabelSlotPlaces(db);
  letterAmsNames(db);
  addOwnKinds(db, addCol);
  addPaidChannel(db, addCol);
}

/**
 * Own kinds under „Nur für“ (lib/inventory/own-kinds.js). Only added columns and a new table: an earlier version runs on and leaves them alone.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addOwnKinds(db, addCol) {
  db.exec('CREATE TABLE IF NOT EXISTS own_kinds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  addCol('locations', 'custom_kinds', 'TEXT');
  addCol('spools', 'custom_kind', 'INTEGER');
  addCol('shopping', 'custom_kind', 'INTEGER');
}

/** Jobs across a restart (lib/printing/job-resume.js): last seen running, end not seen, maybe the same print as another. @param {AddColumn} addCol */
function addJobResumeColumns(addCol) {
  addCol('printer_jobs', 'seen_at', 'TEXT');
  addCol('printer_jobs', 'end_unseen', 'INTEGER NOT NULL DEFAULT 0');
  addCol('printer_jobs', 'doubt', 'INTEGER NOT NULL DEFAULT 0');
}

/**
 * Ticket at the manufacturer on repairs (repairs.ticket_no, repairs.ticket_url; lib/core/repair.js). The table is created by lib/core/repair.js
 * (there with both columns); existing tables get them here.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addRepairTicket(db, addCol) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'repairs'").get()) return;
  addCol('repairs', 'ticket_no', 'TEXT');
  addCol('repairs', 'ticket_url', 'TEXT');
}

/** Purchase receipts as separate documents (purchase_receipt_docs) with assignment to devices (purchase_receipt_devices, at most one receipt per device). */
const PURCHASE_RECEIPT_SQL = `
CREATE TABLE IF NOT EXISTS purchase_receipt_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shop TEXT, receipt_no TEXT, purchase_date TEXT, warranty_months INTEGER, total REAL,
  positions TEXT NOT NULL DEFAULT '[]', file TEXT, file_name TEXT, file_type TEXT, file_size INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS purchase_receipt_devices (
  receipt_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, amount REAL, position INTEGER, included INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, ref_id));
CREATE INDEX IF NOT EXISTS purchase_receipt_devices_receipt ON purchase_receipt_devices (receipt_id);`;

/**
 * Purchase receipts for several devices (lib/billing/purchase-receipt-data.js): one receipt (dealer, date, number, total amount, items, file)
 * belongs to one or more devices, each with its own amount.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function addPurchaseReceiptAssignment(db) {
  db.exec(PURCHASE_RECEIPT_SQL);
}

/**
 * Serial number on the hotend (hotends.serial): when a Bambu printer (H2C) reports the same number, the hotend detection
 * (lib/printers/hotend-detection.js, feature `hotend_detect`) sets printer, position, changer and compartment automatically.
 * hotends.missing: 'open' = the printer reports another hotend at its position/compartment, the app asks where to put it;
 * 'later' = answered with "later" (only in the hotend list now); empty = no question.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addHotendSerialNumber(db, addCol) {
  addCol('hotends', 'serial', 'TEXT');
  addCol('hotends', 'missing', 'TEXT');
  // "N/A" is what the printer sends for a nozzle without a chip; taken over as a serial number, every such nozzle had the name of this one
  db.exec("UPDATE hotends SET serial = NULL, missing = CASE WHEN missing = 'reported' THEN NULL ELSE missing END "
    + "WHERE UPPER(serial) IN ('N/A', 'NA') OR (serial GLOB '0*' AND serial NOT GLOB '*[^0]*')"); // the same as isNoSerial (lib/printers/bambu-nozzles.js)
}

/**
 * Customer type on the customer (customers.customer_type; private | company | club | authority; controls the reminder fees, lib/billing/dunning-fees.js). When the
 * column is created, it is preset once (customerKindDetect: when in doubt private); after that only what is in the customer dialog counts.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addCustomerKind(db, addCol) {
  addCol('customers', 'customer_type', "TEXT NOT NULL DEFAULT 'private'");
}

/**
 * Tool slot of a hotend in the printer (lib/printers/hotend-slot.js): tool_slot = tool index from 0 (H2D/H2C: 0 = left, 1 = right;
 * toolchanger: tool 1 … n), changer = sits in the nozzle changer of this slot (H2C right), slot_compartment = compartment there (optional).
 * Stock without a slot stays empty; the suggestion when booking then goes by diameter and flow only, as before.
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addHotendPlace(addCol) {
  addCol('hotends', 'tool_slot', 'INTEGER');
  addCol('hotends', 'changer', 'INTEGER NOT NULL DEFAULT 0');
  addCol('hotends', 'slot_compartment', 'INTEGER');
}

/**
 * "For friends and acquaintances": person and handover on the project (progress open → printed → handed over: picked up or
 * shipped), expense shares as a note (no receipts, no numbers, no taxes; feature `expense_share`).
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addFriendsColumns(db, addCol) {
  addCol('projects', 'person', 'TEXT');            // for whom (friend, family), without a customer
  addCol('projects', 'handover', 'TEXT');          // picked up | shipped (with stage = delivered)
  db.exec(`CREATE TABLE IF NOT EXISTS overhead_contributions (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, person TEXT,
    project_id INTEGER, note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
}

/**
 * Default tax rate per customer (VAT in %, empty = setting): the invoice takes the rate of the order
 * (projects.quote_vat), otherwise that of the customer, otherwise the setting quote_vat_pct (lib/billing/invoice-basics.js mwstWithSource).
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addCustomerVatColumn(addCol) {
  addCol('customers', 'vat_pct', 'REAL');
}

/**
 * Accessories stock (lib/inventory/accessories.js): pack content and "merged into" per cost item, plus the stock per item as
 * separate rows (one part in storage, one part in use at printer X …). The price stays only on the cost item, so costs
 * and evaluation count every expense exactly once, no matter how the stock is split up. Existing items get their
 * first row (`im Lager` (in storage), quantity = pack content = 1) on the first call of the accessories stock.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addAccessoriesStock(db, addCol) {
  addCol('expenses', 'pack_qty', 'INTEGER NOT NULL DEFAULT 1'); // pieces in the pack (unit price = price ÷ pieces)
  addCol('expenses', 'stock_into', 'INTEGER');                   // merged into cost item (expenses.id)
  db.exec(`CREATE TABLE IF NOT EXISTS accessory_stock (id INTEGER PRIMARY KEY AUTOINCREMENT, expense_id INTEGER NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'stock', location TEXT, printer_id INTEGER, note TEXT, updated_at TEXT)`);
}

/**
 * Change counter for old power hours: the power evaluation (lib/power/power-evaluation.js sumPowerLog) remembers the sums
 * of completed days. Every change to an hour older than a day increments rev, and then it
 * sums anew. The normal logging only touches the running hour and triggers nothing.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createPowerLogRevision(db) {
  /**
   * Returns SQL: hour older than one day.
   * @param {string} row NEW or OLD
   * @returns {string} SQL: hour older than one day
   */
  const old = (row) => `${row}.hour < strftime('%Y-%m-%dT%H', 'now', '-1 day')`;
  const bump = 'BEGIN UPDATE power_log_rev SET rev = rev + 1 WHERE id = 1; END';
  db.exec(`CREATE TABLE IF NOT EXISTS power_log_rev (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL);
    INSERT OR IGNORE INTO power_log_rev (id, rev) VALUES (1, 0);
    CREATE TRIGGER IF NOT EXISTS power_log_rev_insert AFTER INSERT ON power_log WHEN ${old('NEW')} ${bump};
    CREATE TRIGGER IF NOT EXISTS power_log_rev_update AFTER UPDATE ON power_log WHEN ${old('OLD')} OR ${old('NEW')} ${bump};
    CREATE TRIGGER IF NOT EXISTS power_log_rev_delete AFTER DELETE ON power_log WHEN ${old('OLD')} ${bump};`);
}

/**
 * Mark "print file was archived" (lib/db/storage.js): 30 days later the file may leave the share, even if the
 * archive has already deleted its copy because of the maximum size. A small table of its own instead of a column, because the files in the
 * share have no record.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createPrintfileArchivedTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS printfile_archived (name TEXT PRIMARY KEY, size INTEGER NOT NULL, archived_at TEXT NOT NULL)');
}

/**
 * Photo per spool (feature spool_photo, lib/inventory/spool-photo.js): one cleaned JPEG per spool, removed together with the spool.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createSpoolPhotoTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS spool_photos (
    spool_id INTEGER PRIMARY KEY REFERENCES spools(id) ON DELETE CASCADE, image BLOB NOT NULL, bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
}

/**
 * Product photos in the quote (feature quote_photos, lib/billing/quote-photos.js): cleaned JPEGs with a caption, removed together with the project.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createQuotePhotoTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS quote_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, caption TEXT NOT NULL DEFAULT '',
    image BLOB NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS quote_photos_project ON quote_photos(project_id)`);
}

/**
 * Released offers (feature offer_accept, lib/billing/offer-release.js) and working steps (feature work_steps, lib/billing/work-steps.js) of a
 * project, removed together with it.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createOfferTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, version INTEGER NOT NULL,
    released_at TEXT NOT NULL, valid_until TEXT NOT NULL, total REAL NOT NULL, doc TEXT NOT NULL, state TEXT NOT NULL, answered_at TEXT,
    answer_name TEXT, answer_message TEXT, seen_at TEXT);
    CREATE INDEX IF NOT EXISTS project_offers_project ON project_offers(project_id);
    CREATE TABLE IF NOT EXISTS project_work_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, position INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL, minutes REAL NOT NULL, qty INTEGER NOT NULL DEFAULT 1, shown INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS project_work_steps_project ON project_work_steps(project_id)`);
}

/** Date "today" in the time zone of the app for the triggers: the value the app holds in the setting time_zone_offset, otherwise the system's zone (lib/core/time-zone.js) */
const PAID_TODAY = "date('now', COALESCE((SELECT value FROM settings WHERE key = 'time_zone_offset'), 'localtime'))";
/** The three triggers for "paid on" (names); the first two compute the date */
const PAID_TRIGGERS = ['projects_paid_at_update', 'projects_paid_at_insert'];

/**
 * "Paid on" for orders without an invoice: the annual list counts income by payment receipt. A trigger sets
 * the date (time zone of the app) as soon as "paid" is switched on, no matter by which path (form, invoice book, import).
 * SQLite computes the date with the value from the setting time_zone_offset and not with 'localtime' (that follows the zone of the
 * system, on Windows never the setting). The triggers must not call a function of the app: an older version does not know it
 * and might no longer be able to set "paid" afterwards. Triggers with the old text (from an older version) are replaced.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addProjectPaidDate(db, addCol) {
  addCol('projects', 'paid_at', 'TEXT');
  for (const name of PAID_TRIGGERS) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name);
    if (row && !String(row.sql).includes('time_zone_offset')) db.exec(`DROP TRIGGER ${name}`);
  }
  db.exec(`CREATE TRIGGER IF NOT EXISTS projects_paid_at_update AFTER UPDATE OF paid ON projects
      WHEN NEW.paid = 1 AND COALESCE(OLD.paid, 0) = 0 AND NEW.paid_at IS NULL
      BEGIN UPDATE projects SET paid_at = ${PAID_TODAY} WHERE id = NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS projects_paid_at_insert AFTER INSERT ON projects WHEN NEW.paid = 1 AND NEW.paid_at IS NULL
      BEGIN UPDATE projects SET paid_at = ${PAID_TODAY} WHERE id = NEW.id; END;
    -- „bezahlt“ zurückgenommen: Datum vergessen, sonst zählte eine spätere echte Zahlung im Jahr der alten
    CREATE TRIGGER IF NOT EXISTS projects_paid_at_reset AFTER UPDATE OF paid ON projects
      WHEN COALESCE(NEW.paid, 0) = 0 AND NEW.paid_at IS NOT NULL
      BEGIN UPDATE projects SET paid_at = NULL WHERE id = NEW.id; END;`);
}

/** The channel of the order as the settings name it now, '{}' without one. Plain SQL only (see addProjectPaidDate), lower() on both sides. */
const PAID_CHANNEL_NOW = `COALESCE((SELECT c.value FROM settings s, json_each(CASE WHEN json_valid(s.value) THEN s.value ELSE '[]' END) c
    WHERE s.key = 'sales_channels' AND c.type = 'object' AND lower(json_extract(c.value, '$.name')) = lower(trim(NEW.quote_channel))), '{}')`;

/**
 * Keeps the fee rates of the sales channel when an order is marked as paid, so that the profit of an order without an invoice does not follow
 * later changes of the settings (lib/printing/printer-profit.js). Choosing another channel on a paid order takes its rates of now. An order
 * that arrives with its payment date (restored) is old data and keeps what it has.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addPaidChannel(db, addCol) {
  addCol('projects', 'paid_channel', 'TEXT'); // JSON { name, pct, fixed } as it was at payment; NULL = paid before this was kept
  const keep = `BEGIN UPDATE projects SET paid_channel = ${PAID_CHANNEL_NOW} WHERE id = NEW.id; END`;
  db.exec(`CREATE TRIGGER IF NOT EXISTS projects_paid_channel_update AFTER UPDATE OF paid, quote_channel ON projects
      WHEN NEW.paid = 1 AND (COALESCE(OLD.paid, 0) = 0 OR NEW.quote_channel IS NOT OLD.quote_channel) ${keep};
    CREATE TRIGGER IF NOT EXISTS projects_paid_channel_insert AFTER INSERT ON projects
      WHEN NEW.paid = 1 AND NEW.paid_channel IS NULL AND NEW.paid_at IS NULL ${keep};
    CREATE TRIGGER IF NOT EXISTS projects_paid_channel_reset AFTER UPDATE OF paid ON projects
      WHEN COALESCE(NEW.paid, 0) = 0 AND NEW.paid_channel IS NOT NULL
      BEGIN UPDATE projects SET paid_channel = NULL WHERE id = NEW.id; END;`);
}

/** Plate color, job power and power history. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function migratePlatesJobsAndPower(db, addCol) {
  // Color of the print plate (for the printer view); estimates by type, changeable under print plates
  addCol('plates', 'color', 'TEXT');
  // 0 = job only noticed in the middle of the print (start time estimated → take print time from the file)
  addCol('printer_jobs', 'start_exact', 'INTEGER NOT NULL DEFAULT 1');
  // Power per print (meter reading of the power strip at start, consumption in Wh at the end)
  addCol('printer_jobs', 'energy_start_wh', 'REAL');
  addCol('printer_jobs', 'energy_wh', 'REAL');
  addCol('prints', 'energy_wh', 'REAL');
  // Power history: consumption per hour (UTC, "YYYY-MM-DDTHH") and outlet; printing_wh = part of it during a print
  db.exec(`CREATE TABLE IF NOT EXISTS power_log (hour TEXT NOT NULL, key TEXT NOT NULL, role TEXT NOT NULL DEFAULT '',
    wh REAL NOT NULL DEFAULT 0, printing_wh REAL NOT NULL DEFAULT 0, PRIMARY KEY (hour, key));
  CREATE TABLE IF NOT EXISTS power_meter (key TEXT PRIMARY KEY, wh REAL NOT NULL, ts INTEGER NOT NULL);`);
}

// Set empty spool weights per manufacturer once (for all spellings that occur in the warehouse)
/** Set empty spool weights per manufacturer once. @param {import('../core/types.js').Db} db @returns {void} */
function seedSpoolTare(db) {
  const insert = db.prepare('INSERT OR IGNORE INTO spool_tare (manufacturer, grams) VALUES (?, ?)');
  const nameKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const manufacturers = db.prepare("SELECT DISTINCT manufacturer FROM spools WHERE manufacturer <> ''").all().map((x) => x.manufacturer);
  for (const [prefix, canonicalName, grams] of TARE_DEFAULTS) {
    const found = manufacturers.filter((n) => nameKey(n).startsWith(prefix));
    for (const name of found.length ? found : [canonicalName]) insert.run(name, grams);
  }
  db.prepare("INSERT INTO settings (key, value) VALUES ('migr_tare_v1', '1')").run();
}

/** Sale flag, empty spool and lid number per roll. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function migrateSpoolTare(db, addCol) {
  // Print private (costs only) or sale (with margin)
  addCol('prints', 'sale', 'INTEGER NOT NULL DEFAULT 0');
  // Empty spool per roll (empty = value of the manufacturer)
  addCol('spools', 'tare_g', 'INTEGER');
  // Number of the (reusable) QR lid currently on the roll
  addCol('spools', 'cap_no', 'INTEGER');
  if (!db.prepare("SELECT 1 FROM settings WHERE key = 'migr_tare_v1'").get()) seedSpoolTare(db);
}

/** Columns for sales channel and packaging in the project (feature sales_channels). @param {AddColumn} addCol @returns {void} */
function addQuoteExtrasColumns(addCol) {
  addCol('projects', 'quote_channel', 'TEXT');     // sales channel (name from the settings sales_channels), fees appear as a separate line in the document
  addCol('projects', 'quote_packaging', 'REAL');   // packaging (€), appears as a separate line in the document
}

/** New columns are one line here: table, column, SQL type. @type {ReadonlyArray<[string, string, string]>} */
const SPOOL_AND_SORT_COLUMNS = [
  ['spools', 'list_price', 'REAL'],
  ['spools', 'dried_at', 'TEXT'],
  ['sorts', 'td', 'REAL'],                   // TD value (transmission distance, HueForge) per variety, empty = color table of the manufacturer
  ['sorts', 'lead_days', 'INTEGER'],          // own delivery time of the variety in days (empty = dealer or default)
  ['sorts', 'density', 'REAL'],              // g/cm³, for the remaining length in meters
  ['spools', 'extra', 'TEXT'],               // custom extra fields (JSON, lib/core/extra-fields.js)
  ['sorts', 'extra', 'TEXT'],                // same for profiles
  ['spools', 'lot', 'TEXT'],                 // batch / lot from the label
  ['spools', 'more_colors', 'TEXT'],         // up to two further color codes, comma-separated; NULL = one color
  ['spools', 'lent_to', 'TEXT'],             // lent to …
  ['spools', 'lent_at', 'TEXT'],
  ['spools', 'lent_until', 'TEXT'],          // back by (reminder)
];
/** Calculation / quote per project (feature `quotation`). @type {ReadonlyArray<[string, string, string]>} */
const PROJECT_QUOTE_COLUMNS = [
  ['projects', 'quote_qty', 'INTEGER'],      // quantity
  ['projects', 'quote_labor_h', 'REAL'],     // own working time in total (h)
  ['projects', 'quote_rate', 'REAL'],        // hourly rate (empty = setting)
  ['projects', 'quote_extra', 'REAL'],       // packaging, shipping, other (€)
  ['projects', 'quote_vat', 'REAL'],         // VAT % (empty = setting)
  ['projects', 'quote_round', 'REAL'],       // round up to (€), e.g. 0.5 or 1
  ['projects', 'quote_basis', 'TEXT'],       // 'auto' | 'printed' | 'planned'
  ['projects', 'quote_for', 'TEXT'],         // for whom (customer), only for the quote text
];

/** Columns on rolls, varieties and projects (calculation). @param {AddColumn} addCol @returns {void} */
function addSpoolSortAndQuoteColumns(addCol) {
  for (const [table, column, type] of SPOOL_AND_SORT_COLUMNS) addCol(table, column, type);
  for (const [table, column, type] of PROJECT_QUOTE_COLUMNS) addCol(table, column, type);
  addQuoteExtrasColumns(addCol);
  addCol('projects', 'due_date', 'TEXT');          // delivery date (feature `delivery_date`)
}

// Split the old free-text address into fields once, take the email from "contact"
/** Split old free-text addresses of customers into fields. @param {import('../core/types.js').Db} db @returns {void} */
function splitOldCustomerAddresses(db) {
  for (const c of db.prepare("SELECT id, address, contact FROM customers WHERE street IS NULL AND city IS NULL AND COALESCE(address, '') <> ''").all()) {
    const address = splitAddress(c.address);
    const mail = String(c.contact || '').match(/(?<![^\s@,;])[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}/i);
    db.prepare('UPDATE customers SET street = ?, zip = ?, city = ?, country = ?, email = COALESCE(email, ?) WHERE id = ?')
      .run(address.street, address.zip, address.city, address.country, mail ? mail[0] : null, c.id);
  }
}

// Customer number: unique, consecutive (K0001 …), never reissued; counter customer_seq in settings
/** Assign missing customer numbers (counter customer_seq). @param {import('../core/types.js').Db} db @returns {void} */
function assignCustomerNumbers(db) {
  const seqRow = db.prepare("SELECT value FROM settings WHERE key = 'customer_seq'").get();
  let seq = seqRow ? Number(JSON.parse(seqRow.value)) || 0 : 0;
  for (const r of db.prepare("SELECT customer_no FROM customers WHERE customer_no NOT LIKE 'TEST-%'").all()) {
      seq = Math.max(seq, Number(String(r.customer_no).replace(/\D/g, '')) || 0);
  }
  const missing = db.prepare('SELECT id FROM customers WHERE customer_no IS NULL ORDER BY id').all();
  for (const c of missing) db.prepare('UPDATE customers SET customer_no = ? WHERE id = ?').run(`K${String(++seq).padStart(4, '0')}`, c.id);
  if (missing.length) settingSet(db, 'customer_seq', seq);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS customers_no ON customers(customer_no)');
}

/** Customers and sales columns on projects. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function migrateCustomers(db, addCol) {
  // Sales: customer, state on the order board, agreed price, guest link, invoice
  db.exec(`CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact TEXT, address TEXT, notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  addCol('projects', 'customer_id', 'INTEGER');
  addCol('projects', 'stage', 'TEXT');             // 'anfrage' | 'angebot' | 'druck' | 'fertig' | 'geliefert' (request | quote | printing | finished | delivered)
  addCol('projects', 'price_agreed', 'REAL');      // agreed total price (€)
  addCol('projects', 'stage_before_finish', 'TEXT'); // stage before a printed wish moved the project to "finished" (lib/guests/wish-state.js); empty after any hand change
  addCol('projects', 'paid', 'INTEGER NOT NULL DEFAULT 0');
  addCol('projects', 'public_token', 'TEXT');      // guest link /a/<token>
  addCol('projects', 'invoice_no', 'TEXT');
  addCol('projects', 'invoice_date', 'TEXT');
  addCol('projects', 'invoice_data', 'TEXT');      // frozen invoice (JSON): sender, recipient, items, amounts
  // Customers: address in fields (for mandatory details and XRechnung); the old free-text address is split once
  for (const c of ['contact_person', 'street', 'zip', 'city', 'country', 'email', 'phone', 'vat_id', 'buyer_ref']) addCol('customers', c, 'TEXT');
  splitOldCustomerAddresses(db);
  addCol('customers', 'customer_no', 'TEXT');
  addCol('customers', 'is_test', 'INTEGER');       // created in the test mode for selling (lib/billing/test-data.js)
  // what a test document changed on an existing project, to put it back when the test data is deleted (values as JSON)
  db.exec('CREATE TABLE IF NOT EXISTS test_project_state (project_id INTEGER NOT NULL, col TEXT NOT NULL, old_value TEXT, new_value TEXT, PRIMARY KEY (project_id, col))');
  assignCustomerNumbers(db);
}

/** Failed-print details, AMS place of the roll, drying cabinet. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function addPrintAndLocationColumns(db, addCol) {
  addCol('prints', 'person', 'TEXT');              // printed for whom (consumption per person)
  addCol('spools', 'prev_location', 'TEXT');
  addCol('spools', 'ams_unit_id', 'INTEGER');
  addCol('spools', 'ams_slot', 'INTEGER');
  // Failed-print details: share of waste (0–100), parts good/total, reason
  addCol('prints', 'waste_pct', 'REAL');
  addCol('prints', 'parts_ok', 'INTEGER');
  addCol('prints', 'parts_total', 'INTEGER');
  addCol('prints', 'fail_reason', 'TEXT');
  addCol('prints', 'rating', 'INTEGER'); // stars 1 to 5, empty = not rated
  addCol('prints', 'flawed', 'INTEGER NOT NULL DEFAULT 0'); // usable, but with flaws
  db.exec('UPDATE prints SET waste_pct = 100 WHERE success = 0 AND waste_pct IS NULL');
  addCol('locations', 'is_dry', 'INTEGER NOT NULL DEFAULT 0');
}

/**
 * Cost, hotend and plate columns.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addExpenseAndPlateColumns(db, addCol) {
  addCol('expenses', 'counts_for_print', 'INTEGER NOT NULL DEFAULT 0');
  addCol('expenses', 'warranty_until', 'TEXT');
  addCol('expenses', 'order_no', 'TEXT');
  // Assign accessories, spare parts and hotends to a printer (costs per printer)
  addCol('expenses', 'printer_id', 'INTEGER');
  addCol('hotends', 'printer_id', 'INTEGER');
  addCol('plates', 'printer_id', 'INTEGER');
  addCol('plates', 'other_printers', 'TEXT');     // further printers the plate fits (lib/printing/plate-printers.js)
  addCol('plates', 'size', 'TEXT');                // plate size, e.g. `257 × 257 mm` (from the template or by hand)
  // quantity actually deducted from the roll (smaller than grams if the roll had run empty according to the app beforehand and was capped at 0)
  addCol('print_items', 'deducted_g', 'REAL');
  addWasteColumns(db, addCol);
  // Empty spool for roll sizes other than 1 kg (e.g. 3 kg, 5 kg) per manufacturer; 1 kg values stay in spool_tare
  db.exec(`CREATE TABLE IF NOT EXISTS spool_tare_size (manufacturer TEXT NOT NULL COLLATE NOCASE, weight_g INTEGER NOT NULL,
    grams INTEGER NOT NULL, PRIMARY KEY (manufacturer, weight_g))`);
  addCol('purchases', 'order_no', 'TEXT');
  // Samples (do not count toward stock) and storage location capacity / "is located in"
  addCol('spools', 'is_sample', 'INTEGER NOT NULL DEFAULT 0');
}

/**
 * Flush and prime tower grams of a print position (parts of grams, NULL = not known; lib/printing/waste-items.js). Whoever changes the
 * grams of a position (editing, another spool, a replacement spool) keeps the same parts: the trigger scales them, so every path does.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addWasteColumns(db, addCol) {
  addCol('print_items', 'flush_g', 'REAL');
  addCol('print_items', 'tower_g', 'REAL');
  addCol('print_items', 'waste_source', 'TEXT');
  db.exec(`CREATE TRIGGER IF NOT EXISTS print_items_waste_scale AFTER UPDATE OF grams ON print_items
    WHEN OLD.flush_g IS NOT NULL AND NEW.grams <> OLD.grams BEGIN
      UPDATE print_items SET flush_g = CASE WHEN OLD.grams > 0 THEN ROUND(OLD.flush_g * NEW.grams / OLD.grams, 2) ELSE 0 END,
        tower_g = CASE WHEN OLD.grams > 0 THEN ROUND(OLD.tower_g * NEW.grams / OLD.grams, 2) ELSE 0 END,
        waste_source = CASE WHEN OLD.waste_source = 'file' THEN 'estimate' ELSE OLD.waste_source END WHERE id = NEW.id;
    END`);
}

/**
 * Safety net for the storage location kind "accessories and spare parts" (locations.only_accessories): if a path bypasses the API (import, scanner) and writes
 * such a location onto a roll, the roll's location stays empty. The API itself rejects it with a message (lib/inventory/storage-location-kind.js).
 * The column itself: 1 = location only for accessories and spare parts (does not take filament, e.g. drawer of the Panda station), 0 = filament storage as before.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function accessoriesPlaceTrigger(db, addCol) {
  addCol('locations', 'only_accessories', 'INTEGER NOT NULL DEFAULT 0');
  for (const [name, event] of [['spools_location_accessory_new', 'INSERT'], ['spools_location_accessory_update', 'UPDATE OF location']]) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${name} AFTER ${event} ON spools
      WHEN NEW.location IS NOT NULL AND EXISTS (SELECT 1 FROM locations WHERE name = NEW.location COLLATE NOCASE AND only_accessories = 1)
      BEGIN UPDATE spools SET location = NULL WHERE id = NEW.id; END`);
  }
}
/**
 * Kind „Produktlager“ for finished products (locations.product_store: 0 = none, 1 = only finished products, 2 = filament and finished products). A roll
 * written past the API into a place for finished products only stays empty; rolls that lie there already keep their place.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function productStoreTrigger(db, addCol) {
  addCol('locations', 'product_store', 'INTEGER DEFAULT 0'); // nullable: the table API writes NULL for a field not sent
  const only = 'SELECT 1 FROM locations WHERE name = NEW.location COLLATE NOCASE AND product_store = 1';
  db.exec(`CREATE TRIGGER IF NOT EXISTS spools_location_products_new AFTER INSERT ON spools
    WHEN NEW.location IS NOT NULL AND EXISTS (${only}) BEGIN UPDATE spools SET location = NULL WHERE id = NEW.id; END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS spools_location_products_update AFTER UPDATE OF location ON spools
    WHEN NEW.location IS NOT NULL AND NEW.location IS NOT OLD.location AND EXISTS (${only}) BEGIN UPDATE spools SET location = NULL WHERE id = NEW.id; END`);
}
/** Columns and safety nets of the kinds of a storage location. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function placeKindTriggers(db, addCol) {
  accessoriesPlaceTrigger(db, addCol);
  productStoreTrigger(db, addCol);
}
/**
 * Inventory, storage location capacity, shopping list (second shop, prices, groups, refill).
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addInventoryAndShoppingColumns(db, addCol) {
  // Shopping list: second shop link (price comparison) and wish list
  for (const [c, d] of [['url2', 'TEXT'], ['shop2_price', 'REAL'], ['shop2_list_price', 'REAL'], ['shop2_available', 'INTEGER'],
    ['shop2_error', 'TEXT'], ['shop2_title', 'TEXT'], ['wish', 'INTEGER NOT NULL DEFAULT 0'],
    ['shop2_prev_available', 'INTEGER']]) addCol('shopping', c, d);
  // Inventory shortfall: when written off, state before ('erledigt' = gone for good)
  addCol('spools', 'missing_at', 'TEXT');
  addCol('spools', 'missing_prev', 'TEXT');
  addCol('locations', 'capacity', 'INTEGER');
  addCol('locations', 'parent_id', 'INTEGER');
  addCol('locations', 'parent_slots', 'INTEGER NOT NULL DEFAULT 1');
  // Storage location rules (roll states, materials: comma lists); position: own order, empty = by name. Not „sort“: set on every place since its creation
  for (const c of ['only_status', 'materials']) addCol('locations', c, 'TEXT');
  addCol('locations', 'position', 'INTEGER');
  placeKindTriggers(db, addCol);
  for (const [c, d] of [['shop_price', 'REAL'], ['shop_list_price', 'REAL'], ['shop_available', 'INTEGER'], ['prev_available', 'INTEGER'],
    ['shop_checked_at', 'TEXT'], ['shop_error', 'TEXT'], ['shop_tiers', 'TEXT'], ['shop_title', 'TEXT'],
    ['target_price', 'REAL'], ['snooze_until', 'TEXT'], ['dismissed_price', 'REAL']]) addCol('shopping', c, d);
  // Shopping/wish list: project folder and importance (1 = sometime … 5 = immediately)
  db.exec(`CREATE TABLE IF NOT EXISTS shop_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, prio INTEGER NOT NULL DEFAULT 3, notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  addCol('shopping', 'prio', 'INTEGER NOT NULL DEFAULT 3');
  addRefillColumns(db, addCol);
}

/**
 * Fixed compartments of a storage location (lib/inventory/bins.js) and the way of a roll (lib/inventory/spool-moves.js).
 * The trigger removes the compartment of a roll that is booked elsewhere, used up or put into a slot; a renamed place keeps it,
 * because the rolls get the new name before the place does.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addBinsAndMoves(db, addCol) {
  addCol('locations', 'bins', 'INTEGER DEFAULT 0'); // nullable: the table API writes NULL for a field not sent
  addCol('locations', 'bin_columns', 'INTEGER DEFAULT 0');
  addCol('spools', 'bin', 'INTEGER');
  addCol('spools', 'bin_place', 'INTEGER');
  for (const table of ['locations', 'ams_units']) {
    for (const column of ['desiccant TEXT', 'desiccant_g INTEGER', 'desiccant_at TEXT', 'desiccant_days INTEGER']) {
      addCol(table, ...(/** @type {[string, string]} */ (column.split(' '))));
    }
  }
  addCol('locations', 'desiccant_rh', 'INTEGER');
  addCol('prints', 'wear_cost', 'REAL'); // factor of abrasive filament at the time of booking; NULL = counted as always
  addCol('prints', 'wear_maint', 'REAL');
  db.exec(`CREATE TRIGGER IF NOT EXISTS spools_bin_left AFTER UPDATE OF location, ams_unit_id, status ON spools
    WHEN NEW.bin IS NOT NULL AND (NEW.status = 'empty' OR NEW.ams_unit_id IS NOT NULL OR (NEW.location IS NOT OLD.location AND
      (NEW.location IS NULL OR EXISTS (SELECT 1 FROM locations WHERE name = NEW.location COLLATE NOCASE AND id IS NOT NEW.bin_place))))
    BEGIN UPDATE spools SET bin = NULL, bin_place = NULL WHERE id = NEW.id; END`);
  db.exec(`CREATE TABLE IF NOT EXISTS spool_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL REFERENCES spools(id) ON DELETE CASCADE, at TEXT NOT NULL,
    way TEXT NOT NULL, location TEXT, bin INTEGER, in_unit INTEGER NOT NULL DEFAULT 0, older INTEGER NOT NULL DEFAULT 0)`);
  db.exec('CREATE INDEX IF NOT EXISTS spool_moves_spool ON spool_moves (spool_id, id)');
}

/** Refill flag on rolls and shopping list; group on the shopping list. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function addRefillColumns(db, addCol) {
  // Refill (filament without its own spool, goes onto a reusable spool). on_reel = currently sits on a reusable spool
  // from the empty-spool stock (was deducted there; is credited again when used up; lib/inventory/stock-care.js).
  addCol('spools', 'refill', 'INTEGER NOT NULL DEFAULT 0');
  addCol('spools', 'on_reel', 'INTEGER NOT NULL DEFAULT 0');
  // Sample without its own spool: which empty spool the user wound it on (empty_spools.id), 0 = none, NULL = not asked yet
  addCol('spools', 'reel_id', 'INTEGER');
  // weigh_g: grams that a print could no longer deduct because the roll was already empty according to the app, but the printer kept drawing
  // (30.11.: roll had more than the assumed 1000 g). Notice "please weigh"; a higher remainder (weighed) or "empty" clears it.
  addCol('spools', 'weigh_g', 'REAL');
  // remainder before a booking of the scale that made the spool clearly heavier; the app shows it with „undo“ until the remainder changes again
  addCol('spools', 'heavier_from', 'REAL');
  db.exec(`CREATE TRIGGER IF NOT EXISTS spools_heavier_done AFTER UPDATE OF remaining_g, status ON spools
    WHEN OLD.heavier_from IS NOT NULL AND NEW.heavier_from IS OLD.heavier_from AND (NEW.remaining_g IS NOT OLD.remaining_g OR NEW.status = 'empty')
    BEGIN UPDATE spools SET heavier_from = NULL WHERE id = NEW.id; END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS spools_weigh_done AFTER UPDATE OF remaining_g, status ON spools
    WHEN NEW.weigh_g IS NOT NULL AND (COALESCE(NEW.remaining_g, 0) > COALESCE(OLD.remaining_g, 0) OR NEW.status = 'empty')
    BEGIN UPDATE spools SET weigh_g = NULL WHERE id = NEW.id; END`);
  addCol('shopping', 'refill', 'INTEGER NOT NULL DEFAULT 0');
  addCol('shopping', 'group_id', 'INTEGER');
  addCol('shopping', 'pack_qty', 'INTEGER NOT NULL DEFAULT 1'); // rolls per pack for link 1 and 2 (set versus single rolls)
  addCol('shopping', 'pack_qty2', 'INTEGER NOT NULL DEFAULT 1');
}

// Default settings and first print plate (only where nothing exists yet). A printer is not preset: the setup or its owner enters the first one.
/** Default settings and first print plate. @param {import('../core/types.js').Db} db @returns {void} */
function insertDefaults(db) {
  // Default style of the installation: new installation → layerholm, existing (also a restored backup) → standard.
  // "New" means: apart from the marker of the empty-spool preset nothing is in the settings yet. OR IGNORE → once per database.
  const fresh = /** @type {{ n: number }} */ (db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key <> 'migr_tare_v1'").get()).n === 0;
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('style_default', JSON.stringify(fresh ? 'layerholm' : 'standard'));
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(key, JSON.stringify(value));

  // Create print plate (the one that came with the printer; the user enters price/purchase themselves)
  if (db.prepare('SELECT COUNT(*) AS n FROM plates').get().n === 0) {
    db.prepare('INSERT INTO plates (name, type, price, is_default, notes) VALUES (?, ?, ?, ?, ?)')
      .run('Druckplatte', 'Textured PEI', 0, 1, 'beim Drucker dabei');
  }
}

const AMS_SORT_STEP = 10;
/**
 * Returns the AMS type of the new unit.
 * @param {string} name Storage location name
 * @returns {string} AMS type of the new unit
 */
const amsTypeForName = (name) => {
  if (/extern/i.test(name)) return 'Extern';
  if (/HT/i.test(name)) return 'AMS HT';
  return 'AMS 2 Pro';
};

// Put rolls that so far had the storage location `AMS …` onto the slots of the new unit (surplus ones stay as they are)
/**
 * Put rolls with the storage location `AMS …` onto the slots of the new unit.
 * @param {import('../core/types.js').Db} db
 * @param {number} unitId
 * @param {string} name Name of the previous storage location = name of the unit
 * @param {number} slots
 * @returns {void}
 */
function moveSpoolsIntoAmsUnit(db, unitId, name, slots) {
  const spools = db.prepare("SELECT id FROM spools WHERE location = ? AND status <> 'empty' ORDER BY id").all(name);
  spools.slice(0, slots).forEach((spool, index) => {
    db.prepare('UPDATE spools SET ams_unit_id = ?, ams_slot = ?, location = ? WHERE id = ?')
      .run(unitId, index + 1, slotLabel(name, slots, index + 1), spool.id);
  });
}

// AMS units: take over from previous storage locations `AMS …`, distribute rolls onto slots.
// New installation (no such locations): preset no units; the app creates them as soon as the printer
// reports its AMS (feature `AMS automatisch erkennen`), or you create them under Settings › AMS.
/** Convert AMS storage locations into AMS units (once). @param {import('../core/types.js').Db} db @returns {void} */
function migrateAmsLocations(db) {
  const amsLocations = db.prepare("SELECT name FROM locations WHERE name LIKE 'AMS%' ORDER BY name COLLATE NOCASE").all().map((r) => r.name);
  if (!amsLocations.length || db.prepare('SELECT COUNT(*) AS n FROM ams_units').get().n !== 0) return;
  const insertUnit = db.prepare('INSERT INTO ams_units (name, type, slots, sort, printer_id) VALUES (?, ?, ?, ?, (SELECT MIN(id) FROM printers))');
  [...amsLocations, 'Externe Spule'].forEach((name, i) => {
    const type = amsTypeForName(name);
    const slots = type === 'AMS 2 Pro' ? 4 : 1;
    const unitId = Number(insertUnit.run(name, type, slots, (i + 1) * AMS_SORT_STEP).lastInsertRowid);
    moveSpoolsIntoAmsUnit(db, unitId, name, slots);
  });
  // Remove AMS locations from the normal storage location list (AMS now has its own view)
  db.exec("DELETE FROM locations WHERE name LIKE 'AMS%'");
}

/** What the Spoolman interface deducted during a print not booked yet (lib/inventory/job-use.js). */
const JOB_USE_TABLE = `CREATE TABLE IF NOT EXISTS spoolman_job_use (id INTEGER PRIMARY KEY, spool_id INTEGER NOT NULL, usage_id INTEGER NOT NULL,
  grams REAL NOT NULL, jobs TEXT NOT NULL)`;

/**
 * Quiet-time queue, planned prints, print/job columns, then NFC/events/scale.
 * @param {import('../core/types.js').Db} db
 * @param {AddColumn} addCol
 * @returns {void}
 */
function addQueueEventAndScaleTables(db, addCol) {
  // Collect notices during quiet time; planned prints per project; print-time experience
  db.exec(`CREATE TABLE IF NOT EXISTS notify_queue (id INTEGER PRIMARY KEY, ts TEXT NOT NULL, type TEXT, msg TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS planned_prints (
    id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT NOT NULL, plate INTEGER, duration_s INTEGER,
    filaments TEXT NOT NULL DEFAULT '[]', qty INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)`);
  addCol('prints', 'planned_s', 'INTEGER');
  // booked automatically at start: 2 = running, 1 = finished, please rate, 0 = rated; photo of the result
  addCol('prints', 'review', 'INTEGER NOT NULL DEFAULT 0'); addCol('prints', 'open_outcome', 'INTEGER NOT NULL DEFAULT 0'); // 1 = imported as not rated yet
  addCol('prints', 'cost_parts', 'REAL'); addCol('prints', 'mark', 'TEXT'); // small parts (also in cost_total); 'test'/'aborted' = in no rate
  addCol('prints', 'no_grams_ok', 'INTEGER NOT NULL DEFAULT 0'); addCol('prints', 'photo', 'TEXT'); // no_grams_ok 1 = without filament on purpose
  addCol('prints', 'file_plate', 'INTEGER'); // plate of the sliced file (null = unknown)
  addCol('spools', 'rfid', 'TEXT'); addCol('prints', 'thumb', 'TEXT');
  // PV: share from the grid (Wh); the rest came from the own system. NULL = unknown (all grid)
  addCol('power_log', 'grid_wh', 'REAL');
  addCol('printer_jobs', 'grid_wh', 'REAL');
  addCol('prints', 'grid_wh', 'REAL'); addCol('prints', 'wish_part_id', 'INTEGER'); addCol('prints', 'wish_counted', 'INTEGER'); // row of a wish, parts counted
  // Sum of the measured meter steps during a job (survives a meter reset of the outlet)
  addCol('printer_jobs', 'metered_wh', 'REAL');
  // Color changes during a print (for the print animation): [[percent, "#rrggbb"], …]
  addCol('printer_jobs', 'color_log', 'TEXT');
  addCol('printer_jobs', 'tray_log', 'TEXT'); // [[percent, "nozzle:AMS:compartment", roll ID]]; which compartment is currently printed from
  createTagEventAndScaleTables(db);
  db.exec(JOB_USE_TABLE);
}

/** Electricity tariff (lib/power/tariff.js): price of a job as it flowed, sensor prices with time. @param {import('../core/types.js').Db} db @param {AddColumn} addCol */
function addTariffStorage(db, addCol) {
  addCol('printer_jobs', 'price_wh', 'REAL');
  addCol('printer_jobs', 'priced_wh', 'REAL');
  db.exec('CREATE TABLE IF NOT EXISTS power_price_log (from_ms INTEGER PRIMARY KEY, until_ms INTEGER NOT NULL, price REAL NOT NULL)');
}

/** Tables for NFC chips, job events and scale. @param {import('../core/types.js').Db} db @returns {void} */
function createTagEventAndScaleTables(db) {
  // NFC chips (sticker on lid/compartment, Bambu chip on the roll): chip number → roll, lid or compartment
  db.exec(`CREATE TABLE IF NOT EXISTS nfc_tags (
    uid TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen TEXT)`);
  // Events per print job (start, pause, error, finished …) with timestamp; key prevents duplicates
  db.exec(`CREATE TABLE IF NOT EXISTS job_events (
    id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, text TEXT, key TEXT UNIQUE)`);
  db.exec('CREATE INDEX IF NOT EXISTS job_events_job ON job_events (job_id, ts)');
  // Scale: last measurements (for display and traceability)
  db.exec(`CREATE TABLE IF NOT EXISTS scale_log (
    id INTEGER PRIMARY KEY, ts TEXT NOT NULL, grams REAL NOT NULL, uid TEXT, url TEXT, spool_id INTEGER, booked INTEGER NOT NULL DEFAULT 0, note TEXT)`);
  // a2cd2-01: without an index every selection and every measurement read the whole table
  db.exec('CREATE INDEX IF NOT EXISTS scale_log_spool ON scale_log (spool_id, id)');
}

/** Printer lock (feature printer_lock, lib/printers/printer-lock.js, lock_reason empty = free) and queue hints (planned_prints.hints). @param {AddColumn} addCol @returns {void} */
function addPrinterLockColumns(addCol) {
  addCol('planned_prints', 'piece_texts', 'TEXT'); // feature piece_texts, lib/printing/piece-texts.js
  addCol('planned_prints', 'hints', 'TEXT'); // hints at x % progress (feature print_hints, lib/printing/print-hints.js): JSON [{pct, text}]
  addCol('printers', 'added_by_user', 'INTEGER'); // 1 = created or saved by a person, never the empty record (lib/printers/empty-record.js)
  addCol('printers', 'lock_reason', 'TEXT');
  addCol('printers', 'locked_by', 'TEXT');
  addCol('printers', 'locked_at', 'TEXT');
  addCol('printers', 'notes_at', 'TEXT'); // note slip (feature printer_memo, lib/printers/printer-memo.js): when and by whom the text was written,
  addCol('printers', 'notes_by', 'TEXT');
  addCol('printers', 'notes_done', 'TEXT'); // and when it was ticked off (NULL = open)
  // a Bambu printer under a new address (feature printer_relocate, lib/printers/printer-relocate.js): old address, when moved, found but unproven
  for (const column of ['ip_before', 'ip_moved_at', 'ip_found', 'ip_found_why']) addCol('printers', column, 'TEXT');
  addCol('printers', 'ha_sensors', 'TEXT'); // sensors from Home Assistant on this printer (lib/power/printer-sensors.js): JSON [{entity, label}]
}

// ---------- Several printers: connection and model per printer ----------
/** Connection and model per printer. @param {import('../core/types.js').Db} db @param {AddColumn} addCol @returns {void} */
function migrateMultiPrinter(db, addCol) {
  addCol('printers', 'model', 'TEXT');
  addCol('printers', 'ip', 'TEXT');
  addCol('printers', 'serial', 'TEXT');
  addCol('printers', 'code', 'TEXT');
  addCol('printers', 'live', 'INTEGER NOT NULL DEFAULT 1');
  addCol('printers', 'fetch', 'INTEGER NOT NULL DEFAULT 1');
  addCol('printer_jobs', 'printer_id', 'INTEGER');
  // Type / interface per printer: bambu (default), moonraker (Klipper), octoprint, prusalink, creality (test phase); login = user (PrusaLink digest)
  addCol('printers', 'iface', 'TEXT');
  addCol('printers', 'login', 'TEXT');
  addCol('printers', 'track_switch', 'TEXT'); // filament switch (Bambu, two nozzles): NULL = automatic, 'yes' (yes), 'no' (no)
  addPrinterLockColumns(addCol);
  addCol('printers', 'camera_url', 'TEXT'); // extra camera beside the printer (feature `extra_camera`, lib/camera/extra-camera.js)
  addCol('ams_units', 'serial', 'TEXT'); // serial number of the AMS unit (by hand or from the Bambu live data)
  addCol('scale_log', 'net', 'INTEGER'); // scale level 2: remainder (net) of this measurement, for `Verbrauch seit der letzten Messung` (consumption since the last measurement)
  // Jobs and AMS without a printer belong to the first printer
  // the connected one first (as the main printer): a unit must not move to another printer on the next start
  const first = db.prepare("SELECT id FROM printers ORDER BY active = 0 OR COALESCE(ip, '') = '', id LIMIT 1").get();
  if (first) {
    db.prepare('UPDATE printer_jobs SET printer_id = ? WHERE printer_id IS NULL').run(first.id);
    db.prepare('UPDATE ams_units SET printer_id = ? WHERE printer_id IS NULL').run(first.id);
  }
}
