// Database of the gateway before the English names (schema 1 to 5, German table and column names). Kept for two reasons: a gateway database that
// still carries these names is brought to schema 5 here before db-names.js converts it, and `--names-back` rebuilds exactly this schema so that the
// previous gateway (SCHEMA_VERSION 5) can open the file again.

/** Last schema number of the German names */
export const LEGACY_SCHEMA_VERSION = 5;
/** Number of the third schema step (wishes, messages) */
const SCHEMA_V3_NR = 3;
/** Number of the fourth schema step (files, quotas) */
const SCHEMA_V4_NR = 4;
/** Number of the fifth schema step (pickup, appointment, photo of the finished print) */
const SCHEMA_V5_NR = 5;

const SCHEMA_V1 = `
CREATE TABLE ereignisse (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  art TEXT NOT NULL,
  wunsch_ref TEXT,
  konto_id TEXT,
  nutzlast TEXT NOT NULL DEFAULT '{}',
  quittiert INTEGER NOT NULL DEFAULT 0,
  erzeugt_am INTEGER NOT NULL
);
CREATE INDEX ereignisse_offen ON ereignisse (quittiert, seq);
CREATE TABLE nonces (nonce TEXT PRIMARY KEY, bis INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX nonces_bis ON nonces (bis);
CREATE TABLE lebenszeichen (id INTEGER PRIMARY KEY CHECK (id = 1), app_zuletzt INTEGER, schluessel_version INTEGER);
CREATE TABLE einstellungen (schluessel TEXT PRIMARY KEY, wert TEXT NOT NULL) WITHOUT ROWID;
`;

const SCHEMA_V2 = `
CREATE TABLE konten (
  id TEXT PRIMARY KEY, ext_id INTEGER, name TEXT NOT NULL, name_klein TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
  kennwort_stark INTEGER NOT NULL DEFAULT 0, totp_secret TEXT, totp_last INTEGER, recovery_hashes TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'aktiv', laeuft_ab_am INTEGER, dauerhaft INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, last_login INTEGER
);
CREATE INDEX konten_ext ON konten (ext_id);
CREATE TABLE einladungen (
  token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, ext_id INTEGER, gueltig_bis INTEGER NOT NULL, konto_laeuft_ab_am INTEGER, aktiv INTEGER NOT NULL DEFAULT 1,
  dauerhaft INTEGER NOT NULL DEFAULT 0, benutzt_am INTEGER
) WITHOUT ROWID;
CREATE TABLE sitzungen (
  token_hash TEXT PRIMARY KEY, konto_id TEXT NOT NULL REFERENCES konten(id) ON DELETE CASCADE, created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL, gueltig_bis INTEGER NOT NULL, aussen INTEGER NOT NULL, mfa INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sitzungen_konto ON sitzungen (konto_id);
CREATE TABLE befehle_gesehen (befehl_id TEXT PRIMARY KEY, zeit INTEGER NOT NULL) WITHOUT ROWID;
`;

/** Wishes of the guests and the history of messages (M3); deleting an account deletes its wishes and their messages (CASCADE). */
const SCHEMA_V3 = `
CREATE TABLE wuensche (
  ref TEXT PRIMARY KEY, konto_id TEXT NOT NULL REFERENCES konten(id) ON DELETE CASCADE, titel TEXT NOT NULL, link TEXT,
  farben TEXT NOT NULL DEFAULT '[]', material TEXT, anzahl INTEGER NOT NULL DEFAULT 1, notiz TEXT, zweck TEXT, antworten_katalog TEXT, vorschlag TEXT,
  katalog_version INTEGER, wunsch_bis TEXT, stand TEXT NOT NULL DEFAULT 'eingegangen', rev INTEGER NOT NULL DEFAULT 1, app_rev INTEGER NOT NULL DEFAULT 0,
  teile_fertig INTEGER NOT NULL DEFAULT 0, teile_gesamt INTEGER NOT NULL DEFAULT 0, gast_gelesen_bis INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX wuensche_konto ON wuensche (konto_id, created_at);
CREATE INDEX wuensche_stand ON wuensche (stand, updated_at);
CREATE TABLE nachrichten (
  id INTEGER PRIMARY KEY AUTOINCREMENT, wunsch_ref TEXT NOT NULL REFERENCES wuensche(ref) ON DELETE CASCADE,
  von TEXT NOT NULL CHECK (von IN ('gast', 'werkstatt')), text TEXT NOT NULL, created_at INTEGER NOT NULL, app_msg_id INTEGER,
  UNIQUE (wunsch_ref, app_msg_id)
);
CREATE INDEX nachrichten_ref ON nachrichten (wunsch_ref, id);
`;

/**
 * Files of the guests and daily counters (M4). A file belongs to an account and, once the wish is submitted, to a wish ('wunsch_ref'); loose files
 * (without a wish yet) are cleared away by the cleanup after 24 hours. The bytes lie as 'dateien/<id>.bin' next to the database, here only data about the file.
 * scan_status: 'sauber' (clamd), 'uebersprungen' (instant scan off), 'fehler' (clamd not reachable); app_status: 'offen', 'geprueft', 'abgelehnt'.
 * 'kontingent': one counter per kind, key and day ('upload_wunsch': uploads per wish, 'bytes_konto': bytes per account), so that a restart resets nothing (Q11).
 */
const SCHEMA_V4 = `
CREATE TABLE dateien (
  id TEXT PRIMARY KEY, konto_id TEXT NOT NULL REFERENCES konten(id) ON DELETE CASCADE, wunsch_ref TEXT REFERENCES wuensche(ref) ON DELETE CASCADE,
  art TEXT NOT NULL DEFAULT 'modell', name_original TEXT NOT NULL, groesse INTEGER NOT NULL, sha256 TEXT NOT NULL,
  scan_status TEXT NOT NULL CHECK (scan_status IN ('sauber', 'uebersprungen', 'fehler')), pfad TEXT NOT NULL,
  app_status TEXT NOT NULL DEFAULT 'offen' CHECK (app_status IN ('offen', 'geprueft', 'abgelehnt')), app_grund TEXT,
  erzeugt_am INTEGER NOT NULL, abgeholt_am INTEGER
) WITHOUT ROWID;
CREATE INDEX dateien_wunsch ON dateien (wunsch_ref);
CREATE INDEX dateien_konto ON dateien (konto_id, erzeugt_am);
CREATE TABLE kontingent (
  art TEXT NOT NULL, schluessel TEXT NOT NULL, tag TEXT NOT NULL, wert INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (art, schluessel, tag)
) WITHOUT ROWID;
`;

/**
 * Pickup and photo (M8): note of the workshop, time "ready for pickup" (only the day reaches the guest), pickup appointment (day, time, who proposed, state
 * 'vorgeschlagen' or 'bestaetigt') and the photo of the finished print. The photo lies as BLOB in the database (JPEG or PNG, rewritten by the gateway):
 * it goes away with the wish through the foreign key (E9), without a new folder and without new file permissions.
 */
const SCHEMA_V5 = `
ALTER TABLE wuensche ADD COLUMN abhol_hinweis TEXT;
ALTER TABLE wuensche ADD COLUMN abholbereit_am INTEGER;
ALTER TABLE wuensche ADD COLUMN termin_tag TEXT;
ALTER TABLE wuensche ADD COLUMN termin_zeit TEXT;
ALTER TABLE wuensche ADD COLUMN termin_von TEXT CHECK (termin_von IS NULL OR termin_von IN ('gast', 'werkstatt'));
ALTER TABLE wuensche ADD COLUMN termin_stand TEXT CHECK (termin_stand IS NULL OR termin_stand IN ('vorgeschlagen', 'bestaetigt'));
CREATE TABLE wunsch_fotos (
  wunsch_ref TEXT PRIMARY KEY REFERENCES wuensche(ref) ON DELETE CASCADE, typ TEXT NOT NULL CHECK (typ IN ('image/jpeg', 'image/png')),
  bytes BLOB NOT NULL, sha256 TEXT NOT NULL, groesse INTEGER NOT NULL, erzeugt_am INTEGER NOT NULL
) WITHOUT ROWID;
`;

/**
 * Log of the logins with internet address (c2d2-03): own table instead of the service log, so that the addresses can be deleted after 'ip_tage' (default 7)
 * (lib/core/cleanup.js). Deliberately without a schema step (CREATE ... IF NOT EXISTS): an older gateway still opens the file.
 */
const LOG_IP = `
CREATE TABLE IF NOT EXISTS ip_protokoll (id INTEGER PRIMARY KEY AUTOINCREMENT, zeit INTEGER NOT NULL, art TEXT NOT NULL, adresse TEXT NOT NULL, ext_id INTEGER);
CREATE INDEX IF NOT EXISTS ip_protokoll_zeit ON ip_protokoll (zeit);
`;

/**
 * IDs of submitted wishes (a11b-5): if the interface sends a random ID with each form, a double send (double click, bad network) returns
 * the wish already created. Like 'ip_protokoll' without a schema step; goes away with the account.
 */
const WISH_REQUESTS = `
CREATE TABLE IF NOT EXISTS wunsch_anfragen (konto_id TEXT NOT NULL REFERENCES konten(id) ON DELETE CASCADE, anfrage_id TEXT NOT NULL, ref TEXT NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY (konto_id, anfrage_id)) WITHOUT ROWID;
`;

/**
 * Lifetime of the account in days per invitation (f11-1, D13): the account runs that long from the redemption on. Like 'ip_protokoll' without a schema step;
 * an invitation without a row here keeps the fixed deadline 'konto_laeuft_ab_am' (older app, imported invitation).
 */
const INVITATION_DURATION = `
CREATE TABLE IF NOT EXISTS einladung_dauer (token_hash TEXT PRIMARY KEY, tage INTEGER NOT NULL) WITHOUT ROWID;
`;

/**
 * Guest images: photos that a guest attached to a wish or to one of his messages. The cleaned bytes live as BLOB in this table (like the photo of the finished print):
 * they go with the wish or the account through the foreign keys, no folder and no file rights. wish_ref is empty until the wish or message is sent (a loose upload,
 * removed after 24 hours); message_id is empty for an image on the wish itself. Like ip_protokoll it has no schema step, so an older gateway can still open the file.
 */
const GUEST_IMAGES = `
CREATE TABLE IF NOT EXISTS guest_images (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES konten(id) ON DELETE CASCADE, wish_ref TEXT REFERENCES wuensche(ref) ON DELETE CASCADE,
  message_id INTEGER REFERENCES nachrichten(id) ON DELETE CASCADE, type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes BLOB NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS guest_images_wish ON guest_images (wish_ref);
CREATE INDEX IF NOT EXISTS guest_images_account ON guest_images (account_id, created_at);
`;


/**
 * Column reject_reason: the workshop's reason when it declines a wish (shown to the guest, goes with the wish). Like ip_protokoll it has no schema step,
 * so an older gateway can still open the file; the column is added once when it is missing.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {void}
 */
function rejectReasonColumn(db) {
  if (!db.prepare('PRAGMA table_info(wuensche)').all().some((c) => c.name === 'reject_reason')) db.exec('ALTER TABLE wuensche ADD COLUMN reject_reason TEXT');
}

/**
 * Column wuensche.parts: the parts list of the workshop for the wish (JSON: quantity, material, colour, colour code, printed per row), empty = none. Like reject_reason
 * it has no schema step, so an older gateway can still open the file; the column is added once when it is missing.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {void}
 */
function partsColumn(db) {
  if (!db.prepare('PRAGMA table_info(wuensche)').all().some((c) => c.name === 'parts')) db.exec('ALTER TABLE wuensche ADD COLUMN parts TEXT');
}

/**
 * Column nachrichten.art: "aenderung" marks a message of the workshop that tells the guest it changed material/colour of his wish (empty = plain message).
 * Like reject_reason it has no schema step, so an older gateway can still open the file; the column is added once when it is missing.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {void}
 */
function messageKindColumn(db) {
  if (!db.prepare('PRAGMA table_info(nachrichten)').all().some((c) => c.name === 'art')) db.exec('ALTER TABLE nachrichten ADD COLUMN art TEXT');
}

/**
 * Create every table of schema 5 (no transaction of its own: the caller has one). Used by `--names-back` on an empty target.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {void}
 */
export function legacyCreate(db) {
  db.exec(SCHEMA_V1);
  db.exec(SCHEMA_V2);
  db.exec(SCHEMA_V3);
  db.exec(SCHEMA_V4);
  db.exec(SCHEMA_V5);
  db.exec(LOG_IP);
  db.exec(WISH_REQUESTS);
  db.exec(INVITATION_DURATION);
  db.exec(GUEST_IMAGES);
  rejectReasonColumn(db);
  messageKindColumn(db);
  partsColumn(db);
}

/**
 * Bring a database with German names up to schema 5 (every step is the one the previous gateway ran, each in its own transaction).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} state current PRAGMA user_version
 * @returns {void}
 */
export function legacyUpgrade(db, state) {
  if (state < 1) db.exec(`BEGIN; ${SCHEMA_V1} PRAGMA user_version=1; COMMIT;`);
  if (state < 2) db.exec(`BEGIN; ${SCHEMA_V2} PRAGMA user_version=2; COMMIT;`);
  if (state < SCHEMA_V3_NR) db.exec(`BEGIN; ${SCHEMA_V3} PRAGMA user_version=${SCHEMA_V3_NR}; COMMIT;`);
  if (state < SCHEMA_V4_NR) db.exec(`BEGIN; ${SCHEMA_V4} PRAGMA user_version=${SCHEMA_V4_NR}; COMMIT;`);
  if (state < SCHEMA_V5_NR) db.exec(`BEGIN; ${SCHEMA_V5} PRAGMA user_version=${SCHEMA_V5_NR}; COMMIT;`);
  db.exec(LOG_IP);
  db.exec(WISH_REQUESTS);
  db.exec(INVITATION_DURATION);
  db.exec(GUEST_IMAGES);
  rejectReasonColumn(db);
  messageKindColumn(db);
  partsColumn(db);
}
