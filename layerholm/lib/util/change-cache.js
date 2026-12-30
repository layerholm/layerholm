// A value computed from the database, kept until something changes.

/**
 * Keep the result of an expensive calculation: it is computed again after a write on this connection, a commit of another one
 * or a new stamp. Inside a transaction nothing is kept, because a rollback leaves the change counter as it is.
 * Callers share the result and must not change it.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {() => string} stamp what else the result depends on, mostly the day
 * @param {() => T} compute the calculation
 * @returns {() => T}
 */
export function keptUntilChange(db, stamp, compute) {
  const changes = db.prepare('SELECT total_changes() AS n'), others = db.prepare('PRAGMA data_version');
  let key = '', value = /** @type {T} */ (undefined);
  return () => {
    if (db.isTransaction) return compute();
    const now = `${changes.get()?.n} ${others.get()?.data_version} ${stamp()}`;
    if (now !== key) { value = compute(); key = now; }
    return value;
  };
}
