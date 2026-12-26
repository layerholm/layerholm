// The base tables of the database: SQL texts and the steps before migrate() (createCoreTables, addEarlySpoolColumns, addExpensePurchaseLink,
// INCOMING_SQL) and the first step of migrate() (createBaseTables). Called only by schema.js, which fixes the order.

// ---------- Start: base tables, early columns, migration, incoming ----------
// The oldest tables of the app (goods receipt, rolls, hotends, costs, storage locations, shopping list). They are created before
// the migration because migrate() builds on them.
const CORE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  shop TEXT,
  shipping REAL NOT NULL DEFAULT 0,
  shipping_distributed INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS spools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  manufacturer TEXT NOT NULL,
  material TEXT NOT NULL,
  color TEXT,
  weight_g INTEGER NOT NULL DEFAULT 1000,
  price REAL NOT NULL DEFAULT 0,
  purchase_date TEXT,
  shop TEXT,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  opened_at TEXT,
  emptied_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS hotends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  manufacturer TEXT,
  name TEXT NOT NULL,
  nozzle_type TEXT,
  flow TEXT,
  size REAL,
  price REAL NOT NULL DEFAULT 0,
  purchase_date TEXT,
  shop TEXT,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'stock',
  retired_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  shop TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`;
// Storage locations as a fixed list
const LOCATIONS_SQL = `CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;
// A new installation no longer has any storage locations (audit run 6, Lb6-4 / decision 9: eight preset example locations confused first-time users:
// "where do these come from?"). You create your own locations directly in the storage location selection (`+ Neuer Lagerort …`) or under Settings › Storage.
// Shopping list / wish list
const SHOPPING_SQL = `CREATE TABLE IF NOT EXISTS shopping (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'spool',
  manufacturer TEXT,
  material TEXT,
  color TEXT,
  description TEXT,
  qty INTEGER NOT NULL DEFAULT 1,
  url TEXT,
  price REAL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;
// Incoming: ordered but not yet there. The draft of the goods receipt is stored; it is booked only on arrival.
export const INCOMING_SQL = `CREATE TABLE IF NOT EXISTS incoming (
  id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  date TEXT, shop TEXT, order_no TEXT, total REAL, draft TEXT NOT NULL, note TEXT, expected TEXT)`;
/** Columns of the rolls that are older than migrate(): [column, definition] */
const EARLY_SPOOL_COLUMNS = [
  ['remaining_g', 'INTEGER'],
  ['color_hex', 'TEXT'],
  // Sealed: new roll still shrink-wrapped (1) or unpacked since unpacked_at; 0 = unknown/unpacked
  ['sealed', 'INTEGER NOT NULL DEFAULT 0'],
  ['unpacked_at', 'TEXT'],
  // Airtight packed (vacuum bag/box): since when, and days already spent packed since the cutoff date (lib/inventory/airtight.js)
  ['airtight_since', 'TEXT'],
  ['airtight_days', 'INTEGER NOT NULL DEFAULT 0'],
  ['airtight_base', 'TEXT'],
];

/** Create base tables; an empty storage location list gets the example storage locations. @param {import('../core/types.js').Db} db @returns {void} */
export function createCoreTables(db) {
  db.exec(CORE_TABLES_SQL);
  db.exec(LOCATIONS_SQL);
  db.exec(SHOPPING_SQL);
}

/**
 * Separate step for the early roll columns (remaining weight, color code, sealed, airtight), only what is missing.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function addEarlySpoolColumns(db) {
  const cols = db.prepare('PRAGMA table_info(spools)').all().map((c) => c.name);
  for (const [column, definition] of EARLY_SPOOL_COLUMNS) {
    if (!cols.includes(column)) db.exec(`ALTER TABLE spools ADD COLUMN ${column} ${definition}`);
  }
}

/** Costs can belong to a goods receipt (column expenses.purchase_id). @param {import('../core/types.js').Db} db @returns {void} */
export function addExpensePurchaseLink(db) {
  if (db.prepare('PRAGMA table_info(expenses)').all().some((c) => c.name === 'purchase_id')) return;
  db.exec('ALTER TABLE expenses ADD COLUMN purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL');
}

/** Create base tables. @param {import('../core/types.js').Db} db @returns {void} */
export function createBaseTables(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS printers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL DEFAULT 0,
    purchase_date TEXT, lifetime_hours REAL NOT NULL DEFAULT 5000, power_w REAL NOT NULL DEFAULT 150,
    active INTEGER NOT NULL DEFAULT 1, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS plates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT, price REAL NOT NULL DEFAULT 0,
    purchase_date TEXT, shop TEXT, is_default INTEGER NOT NULL DEFAULT 0, retired INTEGER NOT NULL DEFAULT 0,
    notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, margin_pct REAL, notes TEXT,
    closed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS prints (
    id INTEGER PRIMARY KEY AUTOINCREMENT, printer_id INTEGER, name TEXT NOT NULL, date TEXT NOT NULL,
    duration_s INTEGER NOT NULL DEFAULT 0, success INTEGER NOT NULL DEFAULT 1, plate_id INTEGER,
    hotend_ids TEXT, project_id INTEGER, notes TEXT, grams REAL NOT NULL DEFAULT 0,
    cost_material REAL NOT NULL DEFAULT 0, cost_depreciation REAL NOT NULL DEFAULT 0,
    cost_consumables REAL NOT NULL DEFAULT 0, cost_power REAL NOT NULL DEFAULT 0,
    cost_markup REAL NOT NULL DEFAULT 0, cost_total REAL NOT NULL DEFAULT 0, file_name TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS print_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, print_id INTEGER NOT NULL REFERENCES prints(id) ON DELETE CASCADE,
    spool_id INTEGER, label TEXT, grams REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS usage_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, date TEXT NOT NULL,
    delta_g REAL NOT NULL, remaining_after REAL, source TEXT, print_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS sorts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL COLLATE NOCASE, material TEXT NOT NULL COLLATE NOCASE,
    color TEXT NOT NULL COLLATE NOCASE DEFAULT '',
    min_stock INTEGER, nozzle_temp TEXT, bed_temp TEXT, plate TEXT, flow_ratio TEXT, k_value TEXT,
    studio_profile TEXT, notes TEXT, UNIQUE (manufacturer, material, color));
  CREATE TABLE IF NOT EXISTS ams_units (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'AMS 2 Pro',
    slots INTEGER NOT NULL DEFAULT 4, sort INTEGER NOT NULL DEFAULT 0, printer_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS alert_state (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS inventories (
    id INTEGER PRIMARY KEY AUTOINCREMENT, location TEXT NOT NULL, date TEXT NOT NULL,
    expected INTEGER NOT NULL DEFAULT 0, found INTEGER NOT NULL DEFAULT 0, missing INTEGER NOT NULL DEFAULT 0,
    extra INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS spool_tare (manufacturer TEXT PRIMARY KEY COLLATE NOCASE, grams INTEGER NOT NULL);
  -- erzeugte Fach-Etiketten (zum Nachdrucken)
  CREATE TABLE IF NOT EXISTS label_prints (mount TEXT NOT NULL, code TEXT NOT NULL, printed_at TEXT NOT NULL, PRIMARY KEY (mount, code));
  -- Strichcode (EAN) vom Karton → Sorte (wird beim ersten Scan gelernt)
  CREATE TABLE IF NOT EXISTS sort_codes (code TEXT PRIMARY KEY, manufacturer TEXT NOT NULL, material TEXT NOT NULL, color TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  -- welches Fach-Etikett gehört zu welchem Lagerort (Scan öffnet diesen Ort)
  CREATE TABLE IF NOT EXISTS label_map (code TEXT PRIMARY KEY COLLATE NOCASE, location TEXT NOT NULL);
  -- Aufträge, die der Drucker gemeldet hat (zum Erfassen als Druck)
  CREATE TABLE IF NOT EXISTS printer_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, plate INTEGER,
    state TEXT NOT NULL, percent REAL, started_at TEXT NOT NULL, ended_at TEXT,
    file_name TEXT, file_error TEXT, print_id INTEGER, dismissed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  `);
}
