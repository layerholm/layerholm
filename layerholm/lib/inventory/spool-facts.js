// What the evaluations know about a spool, also about one that was deleted: the view temp.spool_facts holds the spools of the stock and
// those that only prints and the consumption log still name. It also tells the shortfall apart: a spool a stocktaking could not find is
// neither printed empty nor printed consumption.
import { consumptionCounts } from './spool-booking.js';
import { trashedSpools } from '../db/trashed-spool.js';
import { labelledSpools } from './spool-label-parts.js';

/** @typedef {import('../core/types.js').Db} Db */

/** SQL: this used-up spool was booked out by a stocktaking (older versions left only the note). @param {string} [a] alias with dot */
export const lostSql = (a = '') => `(${a}status = 'empty' AND (${a}missing_at IS NOT NULL OR COALESCE(${a}notes, '') LIKE '%bei Inventur % nicht gefunden%'))`;

const COLUMNS = ['id', 'manufacturer', 'material', 'color', 'color_hex', 'more_colors', 'price', 'vat_mode', 'vat_pct', 'price_net', 'weight_g',
  'is_sample', 'status', 'emptied_at', 'missing_at', 'notes'];
/** Spools the prints or the log name that are not in the stock any more */
const GONE_SQL = `SELECT spool_id AS id FROM print_items WHERE spool_id IS NOT NULL AND spool_id NOT IN (SELECT id FROM spools)
  UNION SELECT spool_id FROM usage_log WHERE spool_id NOT IN (SELECT id FROM spools)`;

/** What was written into temp.gone_spools, per database: an unchanged list writes nothing (every write empties the caches of the app). */
const written = new WeakMap();

/** The deleted spools as far as something is known about them. @param {Db} db @returns {any[][]} rows in the order of COLUMNS */
function goneRows(db) {
  const ids = db.prepare(GONE_SQL).all().map((r) => Number(r.id));
  if (!ids.length) return [];
  const trashed = trashedSpools(db);
  const labelled = labelledSpools(db, ids.filter((id) => !trashed.has(id)), [...trashed.values()]);
  return ids.flatMap((id) => (trashed.has(id) ? [trashed.get(id)] : [])).concat(labelled).map((s) => COLUMNS.map((c) => s[c] ?? null));
}

/**
 * Bring temp.spool_facts up to date. Call it before a query that reads it.
 * @param {Db} db
 * @returns {void}
 */
export function spoolFacts(db) {
  // the type of the id matters: without it SQLite uses no index of the view and reads every spool for every print
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS gone_spools (${COLUMNS.map((c) => (c === 'id' ? 'id INTEGER' : c)).join(', ')});
    CREATE TEMP VIEW IF NOT EXISTS spool_facts AS SELECT ${COLUMNS.join(', ')} FROM spools UNION ALL SELECT ${COLUMNS.join(', ')} FROM gone_spools`);
  const rows = goneRows(db), state = JSON.stringify(rows);
  if ((written.get(db) || '[]') === state) return;
  db.exec('DELETE FROM temp.gone_spools');
  const insert = db.prepare(`INSERT INTO temp.gone_spools VALUES (${COLUMNS.map(() => '?').join(', ')})`);
  for (const row of rows) insert.run(...row);
  written.set(db, state);
}

/**
 * SQL: this line of the usage log took a lost spool out of the stock. Lines of a spool that is gone for good carry the source 'lost'
 * (stampLost); for the others it is the latest "used up" line since the spool went missing. Call spoolFacts first.
 * @param {string} a alias of usage_log with dot
 * @returns {string}
 */
export const shortfallLine = (a) => `(COALESCE(${a}source, '') = 'lost' OR ${a}id IN (SELECT MAX(l.id) FROM usage_log l JOIN spool_facts f ON f.id = l.spool_id
  WHERE l.source = 'empty' AND ${lostSql('f.')} AND l.date >= COALESCE(f.missing_at, f.emptied_at, '') GROUP BY l.spool_id))`;

/**
 * Condition for printed consumption: what counts as consumption (spool-booking.js) without the shortfall. Brings spool_facts up to date.
 * @param {Db} db
 * @param {string} [a] alias of usage_log with dot
 * @returns {string}
 */
export function consumedSql(db, a = 'usage_log.') {
  spoolFacts(db);
  return `${consumptionCounts(a)} AND NOT ${shortfallLine(a)}`;
}

/**
 * Before trash entries go for good: the shortfall of their spools stays one, so its line says so itself.
 * @param {Db} db
 * @param {number[]} spools ids of the spools that go
 * @returns {void}
 */
export function stampLost(db, spools) {
  if (!spools.length) return;
  spoolFacts(db);
  db.prepare(`UPDATE usage_log SET source = 'lost' WHERE ${shortfallLine('usage_log.')} AND spool_id IN (${spools.map(() => '?').join(',')})
    AND spool_id NOT IN (SELECT id FROM spools)`).run(...spools);
}
