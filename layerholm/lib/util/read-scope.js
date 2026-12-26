// The reads of one synchronous computation: the same question goes to the database once, however many entries ask it.
// A scope lives for one request at most and is never kept, so no figure it gives can be out of date.

/** @typedef {import('../core/types.js').Db} Db */
/**
 * @typedef {object} ReadScope
 * @property {<T>(key: string, make: () => T) => T} once the value of the key, computed at the first question
 * @property {(sql: string) => { all: (...args: any[]) => any[], get: (...args: any[]) => any }} prepare like db.prepare, but each question is asked once
 */

/**
 * New scope. It can stand in for the database wherever only rows are read; the rows are shared, so nobody changes them.
 * @param {Db} db
 * @returns {ReadScope}
 */
export function readScope(db) {
  const known = new Map();
  /** The value of the key, computed once. @template T @param {string} key @param {() => T} make @returns {T} */
  const once = (key, make) => {
    if (!known.has(key)) known.set(key, make());
    return known.get(key);
  };
  /** Rows of a query. @param {'all'|'get'} how @param {string} sql @param {any[]} args @returns {any} */
  const read = (how, sql, args) => once(`${how} ${sql} ${JSON.stringify(args)}`, () => /** @type {any} */ (db.prepare(sql))[how](...args));
  return { once, prepare: (sql) => ({ all: (...args) => read('all', sql, args), get: (...args) => read('get', sql, args) }) };
}

/** A question about one entry: exactly one parameter, compared with its number */
const ONE_ENTRY = /\b((?:\w+\.)?(?:wish_id|project_id|customer_id|user_id|id)) = \?/;
/** Read for all entries at once, such a question would get another answer: it is asked entry by entry */
const NOT_AT_ONCE = /\b(?:LIMIT|OFFSET|DISTINCT|GROUP|HAVING|UNION|OR|OVER)\b|\(\s*SELECT\b/i;
/** Totals over the rows of an entry; at once only in the two forms of NOTHING */
const TOTAL = /\b(?:COUNT|SUM|MIN|MAX|AVG|TOTAL|GROUP_CONCAT)\(/i;
/** What the database answers for an entry without rows */
const NOTHING = [[/^SELECT COUNT\(\*\) AS n /, { n: 0 }], [/^SELECT MAX\(\w+\) AS n /, { n: null }]];

/**
 * The rows of a question about one entry, read for all entries at once and sorted by their number.
 * @param {Db} db
 * @param {string} sql the question about one entry
 * @param {string} column compared with the number of the entry
 * @returns {Map<unknown, any[]>}
 */
function rowsByEntry(db, sql, column) {
  const bulk = sql.replace('SELECT ', `SELECT ${column} AS group_key, `).replace(ONE_ENTRY, `${column} IS NOT NULL`);
  const total = NOTHING.some(([start]) => /** @type {RegExp} */ (start).test(sql)) ? ` GROUP BY ${column}` : '';
  const groups = new Map();
  for (const { group_key: key, ...row } of /** @type {any[]} */ (db.prepare(bulk + total).all())) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

/**
 * The column by which a question can be read for all entries at once, undefined = only entry by entry.
 * @param {string} sql
 * @returns {string|undefined}
 */
function entryColumn(sql) {
  if (sql.split('?').length !== 2 || NOT_AT_ONCE.test(sql)) return undefined;
  if (TOTAL.test(sql) && !(NOTHING.some(([start]) => /** @type {RegExp} */ (start).test(sql)) && sql.match(new RegExp(TOTAL, 'gi'))?.length === 1)) return undefined;
  return ONE_ENTRY.exec(sql)?.[1];
}

/**
 * Scope for a list: a question that every entry asks about itself goes to the database once for all of them, every other question once.
 * Same rule as readScope: one synchronous computation, never kept.
 * @param {Db} db
 * @returns {ReadScope}
 */
export function listScope(db) {
  const scope = readScope(db);
  /** Like db.prepare. @param {string} sql */
  const prepare = (sql) => {
    const column = entryColumn(sql);
    if (!column) return scope.prepare(sql);
    const nothing = NOTHING.find(([start]) => /** @type {RegExp} */ (start).test(sql))?.[1];
    /** The rows of one entry. @param {unknown} entry @returns {any[]} */
    const all = (entry) => scope.once(`grouped ${sql}`, () => rowsByEntry(db, sql, column)).get(entry) ?? (nothing ? [{ ...nothing }] : []);
    return { all, get: (/** @type {unknown} */ entry) => all(entry)[0] };
  };
  return { once: scope.once, prepare };
}
