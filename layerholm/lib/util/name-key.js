// One comparison for names, the same as in the gateway (gateway/lib/accounts.js, smallName): Unicode form NFC and lower case.
// SQLite's NOCASE and lower() fold ASCII letters only, so „Jörg“ and „JÖRG“ would count as two names there.

/** The name as it is compared. @param {unknown} name @returns {string} */
export const nameKey = (name) => String(name ?? '').normalize('NFC').toLowerCase();

/** Numbers count by value: this many digits are compared */
const DIGITS = 12;

/**
 * Key for sorting names the German way, like the lists of the page (Intl.Collator 'de', numeric): umlauts next to their plain letter, upper and lower case equal,
 * "Regal 2" before "Regal 10". Names that differ only in a mark or case follow each other (plain letter first).
 * @param {unknown} name
 * @returns {string}
 */
export function germanSortKey(name) {
  const own = nameKey(name).replace(/\d+/g, (n) => n.padStart(DIGITS, '0'));
  return `${own.normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')}\u0001${own}`;
}

/** SQL functions namekey(x) and sortkey(x) (ORDER BY) for this connection. Not for triggers or the schema: other programs open the database without it.
 * @param {import('node:sqlite').DatabaseSync | import('../core/types.js').Db} db */
export function nameKeyRegister(db) {
  /** @type {any} */ (db).function('namekey', { deterministic: true }, (/** @type {unknown} */ v) => (v === null ? null : nameKey(v)));
  /** @type {any} */ (db).function('sortkey', { deterministic: true }, (/** @type {unknown} */ v) => (v === null ? null : germanSortKey(v)));
}

/**
 * The account with this name. An exact hit (as SQLite compares) wins: old pairs that differ in an umlaut stay usable.
 * @param {import('../core/types.js').Db} db
 * @param {unknown} name
 * @returns {any} row of users or undefined
 */
export function userByName(db, name) {
  return db.prepare('SELECT * FROM users WHERE name = ?').get(String(name))
    ?? db.prepare('SELECT * FROM users WHERE namekey(name) = namekey(?) ORDER BY role = \'guest\', id').get(String(name));
}
