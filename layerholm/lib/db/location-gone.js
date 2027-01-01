// A storage location is deleted: what lies there must not keep the name of a place that no longer exists. It moves to another place or
// stands without one; the trash remembers it, so that restoring the place brings everything back.
import { HttpError, mustExist } from '../http/http-error.js';
import { nameKey } from '../util/name-key.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {{ table: string, col: string, id: number, value: any, from?: string|null }} BackLink what the trash writes back, only where the column still holds "from" */

/** Columns that say where something lies now (history, sensors and labels keep the name: they come back with the place) */
const LYING = [['spools', 'location'], ['spools', 'prev_location'], ['hotends', 'location'], ['parts', 'location'], ['empty_spools', 'location'],
  ['accessory_stock', 'location']];

/**
 * The place the things go to, checked.
 * @param {Db} db
 * @param {number} goneId place being deleted
 * @param {string|null} wanted id from the address, null or empty = without a place
 * @returns {string|null} name
 * @throws {HttpError} 400 for the same place or one that takes no filament, 404 for an unknown one
 */
export function targetPlace(db, goneId, wanted) {
  if (!wanted) return null;
  const place = mustExist(db.prepare('SELECT id, name, only_accessories, product_store FROM locations WHERE id = ?').get(Number(wanted)), 'Neuer Lagerort nicht gefunden');
  if (place.id === goneId) throw new HttpError(400, 'Wähle einen anderen Lagerort als den, den du löschst');
  if (place.only_accessories || place.product_store === 1) throw new HttpError(400, `In „${place.name}“ liegt kein Filament. Wähle einen anderen Lagerort`);
  return String(place.name);
}

/** The compartment of a roll, so that it comes back too (the database clears it when the roll leaves). @param {Record<string, any>} row @returns {BackLink[]} */
const binLinks = (row) => (row.bin ? ['bin', 'bin_place'].map((col) => ({ table: 'spools', col, id: Number(row.id), value: row[col] })) : []);

/**
 * Move everything out of a place. Used-up rolls only lose the name, they do not lie anywhere.
 * @param {Db} db with the SQL function namekey
 * @param {string} name
 * @param {string|null} target new place, null = without one
 * @returns {BackLink[]}
 */
export function clearPlace(db, name, target) {
  const links = /** @type {BackLink[]} */ ([]), key = nameKey(name);
  for (const [table, col] of LYING) {
    const move = db.prepare(`UPDATE ${table} SET ${col} = ? WHERE id = ?`);
    for (const row of db.prepare(`SELECT * FROM ${table} WHERE namekey(${col}) = ?`).all(key)) {
      const from = table === 'spools' && row.status === 'empty' ? null : target;
      move.run(from, row.id);
      links.push({ table, col, id: Number(row.id), value: row[col], from }, ...(table === 'spools' && col === 'location' ? binLinks(row) : []));
    }
  }
  return links;
}
