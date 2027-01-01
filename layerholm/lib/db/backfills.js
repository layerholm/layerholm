// What has to be computed from existing rows: once when an update adds a column or a table (lib/db/schema.js) and again when a backup from
// before that is restored (migrateRestored in schema.js).

/**
 * What an update computes once, when it adds the column; a restored backup without the column needs it too (migrateRestored).
 * Empty for now: every column that needed it is older than the oldest data this version takes (v2026.12.26).
 * @type {Record<string, (db: import('../core/types.js').Db) => void>}
 */
export const COLUMN_BACKFILLS = {};
