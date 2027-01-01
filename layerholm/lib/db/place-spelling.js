// A storage location is referred to by its name. „SOLO“ written past the list (CSV, API, assistant, Telegram) is the place „Solo“:
// writing takes over the name of the place (temporary triggers on this connection, so that no write path is left out), and what is stored
// under another spelling from earlier is shown under the name of the place without changing it.
import { nameKey } from '../util/name-key.js';

/** @typedef {import('../core/types.js').Db} Db */

/** Columns that say where something lies */
const LYING = ['spools.location', 'spools.prev_location', 'hotends.location', 'parts.location', 'empty_spools.location', 'accessory_stock.location'];

/**
 * Set up the writing under the name of the place.
 * @param {Db} db with the SQL function namekey, after all tables are set up
 * @returns {void}
 */
export function installPlaceSpelling(db) {
  for (const entry of LYING) {
    const [table, column] = entry.split('.');
    const same = `namekey(name) = namekey(NEW.${column})`;
    for (const [when, event] of [['new', 'INSERT'], ['change', `UPDATE OF ${column}`]]) {
      db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS place_spelling_${table}_${column}_${when} AFTER ${event} ON main.${table}
        WHEN NEW.${column} IS NOT NULL AND EXISTS (SELECT 1 FROM main.locations WHERE ${same} AND name <> NEW.${column} COLLATE BINARY)
        BEGIN UPDATE ${table} SET ${column} = (SELECT name FROM main.locations WHERE ${same}) WHERE id = NEW.id; END`);
    }
  }
}

/**
 * Rows as they are shown: the place under its name in the list.
 * @template {Record<string, any>} T
 * @param {Db} db
 * @param {T[]} rows rows with location and perhaps prev_location
 * @returns {T[]} the same rows; a row with another spelling is a copy
 */
export function spelledPlaces(db, rows) {
  const names = new Map(db.prepare('SELECT name FROM locations').all().map((l) => [nameKey(l.name), String(l.name)]));
  /** @param {unknown} value */
  const spelled = (value) => (typeof value === 'string' ? names.get(nameKey(value)) ?? value : value);
  return rows.map((row) => {
    const location = spelled(row.location), prev = spelled(row.prev_location);
    if (location === row.location && prev === row.prev_location) return row;
    return { ...row, ...(location === row.location ? {} : { location }), ...(prev === row.prev_location ? {} : { prev_location: prev }) };
  });
}
