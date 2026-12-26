// Schema 6 of the gateway database: English table, column and value names. A new file gets exactly this schema; an older file is converted by
// db-names.js (German names, schema 5) into the same tables. The values (states, kinds) are English; see `VALUES` in db-names.js for the old ones.

/** Schema that SCHEMA below creates (English names). The gateway before knows only up to 5 and refuses such a file (SchemaTooNew), so it never runs half on it. */
export const BASE_SCHEMA = 6;

/** Newest schema number: BASE_SCHEMA plus the steps in db-steps.js. Written as a plain number: the rollback reads it from the previous gateway as text. */
export const SCHEMA_VERSION = 6;

/**
 * Version of the stored words after schema 6 (db-values.js): 1 = English keys of the hint counters (package logarten), 2 = English keys of the stored JSON texts
 * (namen2), 3 = English keys in the payload of the stored events and English words for the level of protection (names-p2).
 * The previous gateway has no such constant (0).
 */
export const VALUES_VERSION = 3;

/**
 * Tables and indexes of schema 6, frozen: a change goes into db-steps.js, otherwise existing files never get it (tests/unit/gateway-schema-steps).
 * `IF NOT EXISTS` is avoided on purpose: the conversion needs clean names.
 */
export const SCHEMA = `
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, wish_ref TEXT, account_id TEXT, payload TEXT NOT NULL DEFAULT '{}',
  acked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX events_open ON events (acked, seq);
CREATE TABLE nonces (nonce TEXT PRIMARY KEY, until INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX nonces_until ON nonces (until);
CREATE TABLE heartbeat (id INTEGER PRIMARY KEY CHECK (id = 1), app_last INTEGER, key_version INTEGER);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, ext_id INTEGER, name TEXT NOT NULL, name_lower TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
  strong_password INTEGER NOT NULL DEFAULT 0, totp_secret TEXT, totp_last INTEGER, recovery_hashes TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active', expires_at INTEGER, permanent INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, last_login INTEGER
);
CREATE INDEX accounts_ext ON accounts (ext_id);
CREATE TABLE invitations (
  token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, ext_id INTEGER, valid_until INTEGER NOT NULL, account_expires_at INTEGER, active INTEGER NOT NULL DEFAULT 1,
  permanent INTEGER NOT NULL DEFAULT 0, used_at INTEGER
) WITHOUT ROWID;
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL, valid_until INTEGER NOT NULL, outside INTEGER NOT NULL, mfa INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_account ON sessions (account_id);
CREATE TABLE seen_commands (command_id TEXT PRIMARY KEY, time INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE wishes (
  ref TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, title TEXT NOT NULL, link TEXT,
  colors TEXT NOT NULL DEFAULT '[]', material TEXT, quantity INTEGER NOT NULL DEFAULT 1, note TEXT, purpose TEXT, catalog_answers TEXT, proposal TEXT,
  catalog_version INTEGER, wish_until TEXT, state TEXT NOT NULL DEFAULT 'received', rev INTEGER NOT NULL DEFAULT 1, app_rev INTEGER NOT NULL DEFAULT 0,
  parts_done INTEGER NOT NULL DEFAULT 0, parts_total INTEGER NOT NULL DEFAULT 0, guest_read_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, pickup_note TEXT, ready_at INTEGER, appointment_day TEXT, appointment_time TEXT,
  appointment_by TEXT CHECK (appointment_by IS NULL OR appointment_by IN ('guest', 'workshop')),
  appointment_state TEXT CHECK (appointment_state IS NULL OR appointment_state IN ('proposed', 'confirmed')), reject_reason TEXT, parts TEXT
) WITHOUT ROWID;
CREATE INDEX wishes_account ON wishes (account_id, created_at);
CREATE INDEX wishes_state ON wishes (state, updated_at);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, wish_ref TEXT NOT NULL REFERENCES wishes(ref) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('guest', 'workshop')), text TEXT NOT NULL, created_at INTEGER NOT NULL, app_msg_id INTEGER, kind TEXT,
  UNIQUE (wish_ref, app_msg_id)
);
CREATE INDEX messages_ref ON messages (wish_ref, id);
CREATE TABLE files (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, wish_ref TEXT REFERENCES wishes(ref) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'model', original_name TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  scan_status TEXT NOT NULL CHECK (scan_status IN ('clean', 'skipped', 'error')), path TEXT NOT NULL,
  app_status TEXT NOT NULL DEFAULT 'open' CHECK (app_status IN ('open', 'checked', 'rejected')), app_reason TEXT,
  created_at INTEGER NOT NULL, collected_at INTEGER
) WITHOUT ROWID;
CREATE INDEX files_wish ON files (wish_ref);
CREATE INDEX files_account ON files (account_id, created_at);
CREATE TABLE quota (
  kind TEXT NOT NULL, key TEXT NOT NULL, day TEXT NOT NULL, value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, key, day)
) WITHOUT ROWID;
CREATE TABLE wish_photos (
  wish_ref TEXT PRIMARY KEY REFERENCES wishes(ref) ON DELETE CASCADE, type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png')),
  bytes BLOB NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE ip_log (id INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER NOT NULL, kind TEXT NOT NULL, address TEXT NOT NULL, ext_id INTEGER);
CREATE INDEX ip_log_time ON ip_log (time);
CREATE TABLE wish_requests (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, request_id TEXT NOT NULL, ref TEXT NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY (account_id, request_id)) WITHOUT ROWID;
CREATE TABLE invitation_duration (token_hash TEXT PRIMARY KEY, days INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE guest_images (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, wish_ref TEXT REFERENCES wishes(ref) ON DELETE CASCADE,
  message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE, type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes BLOB NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX guest_images_wish ON guest_images (wish_ref);
CREATE INDEX guest_images_account ON guest_images (account_id, created_at);
`;
