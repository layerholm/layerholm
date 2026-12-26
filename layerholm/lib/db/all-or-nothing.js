// A request that saves several values saves all of them or none: a value refused halfway must not leave the earlier ones stored.

/**
 * Run synchronous writes in one step. A savepoint, so it also works inside a running transaction.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {() => T} fn writes and checks; throwing takes every write of fn back
 * @returns {T} result of fn
 */
export function allOrNothing(db, fn) {
  db.exec('SAVEPOINT all_or_nothing');
  try {
    const result = fn();
    db.exec('RELEASE all_or_nothing');
    return result;
  } catch (e) {
    try { db.exec('ROLLBACK TO all_or_nothing; RELEASE all_or_nothing'); } catch { /* already rolled back */ }
    throw e;
  }
}

/**
 * The same as a wrapper for a whole synchronous function.
 * @template {any[]} A
 * @template R
 * @param {import('../core/types.js').Db} db
 * @param {(...args: A) => R} fn
 * @returns {(...args: A) => R}
 */
export const inOneStep = (db, fn) => (...args) => allOrNothing(db, () => fn(...args));
