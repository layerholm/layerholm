// How much filament went into flush and prime tower: sums by month, printer and material for the overview, the reviews and the export.
// Only positions whose values are known count; the report says for how many prints that is.
import { round2 } from '../util/util.js';
import { spoolFacts } from '../inventory/spool-facts.js';

/** Percent per unit */
const PERCENT = 100;
/** One decimal of a percentage */
const TENTHS = 10;
/** Length of "YYYY-MM" */
const MONTH_CHARS = 7;

/** An empty sum. */
const emptySum = () => ({ flush_g: 0, tower_g: 0, known_g: 0, eur: 0 });

/** Add one position with known values. @param {ReturnType<typeof emptySum>} sum @param {Record<string, any>} row */
function addRow(sum, row) {
  const waste = row.flush_g + row.tower_g;
  sum.flush_g += row.flush_g;
  sum.tower_g += row.tower_g;
  sum.known_g += row.grams;
  if (row.grams > 0) sum.eur += (row.cost * waste) / row.grams;
}

/** Rounded sum with waste and its share of the consumption of the known positions. @param {ReturnType<typeof emptySum>} s */
function finished(s) {
  const waste = s.flush_g + s.tower_g;
  return { flush_g: round2(s.flush_g), tower_g: round2(s.tower_g), waste_g: round2(waste), grams: round2(s.known_g), eur: round2(s.eur),
    share_pct: s.known_g > 0 ? Math.round((waste / s.known_g) * PERCENT * TENTHS) / TENTHS : 0 };
}

/** Sums grouped by a key, biggest waste first. @param {Record<string, any>[]} rows @param {(r: Record<string, any>) => string} keyOf */
function grouped(rows, keyOf) {
  /** @type {Map<string, ReturnType<typeof emptySum>>} */
  const sums = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!sums.has(key)) sums.set(key, emptySum());
    addRow(/** @type {ReturnType<typeof emptySum>} */ (sums.get(key)), row);
  }
  return [...sums].map(([name, s]) => ({ name, ...finished(s) })).sort((a, b) => b.waste_g - a.waste_g);
}

/**
 * Waste of the prints that match a condition on prints p.
 * @param {import('../core/types.js').Db} db
 * @param {string} where SQL condition on `p`
 * @param {Array<string|number>} args
 * @returns {Record<string, any>} totals, prints/known_prints, months, printers, materials
 */
export function wasteReport(db, where, args) {
  spoolFacts(db);
  const rows = db.prepare(`SELECT p.id, p.date, pt.name AS printer, s.material, i.grams, i.cost, i.flush_g, i.tower_g
    FROM print_items i JOIN prints p ON p.id = i.print_id LEFT JOIN printers pt ON pt.id = p.printer_id LEFT JOIN spool_facts s ON s.id = i.spool_id
    WHERE ${where}`).all(...args);
  const known = rows.filter((r) => r.flush_g !== null);
  const open = new Set(rows.filter((r) => r.flush_g === null).map((r) => r.id));
  const sum = emptySum();
  known.forEach((r) => addRow(sum, r));
  const prints = Number(/** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM prints p WHERE ${where}`).get(...args)).n);
  return { ...finished(sum), prints, known_prints: new Set(known.map((r) => r.id).filter((id) => !open.has(id))).size,
    months: grouped(known, (r) => String(r.date).slice(0, MONTH_CHARS)).sort((a, b) => a.name.localeCompare(b.name)),
    printers: grouped(known, (r) => r.printer || 'ohne Drucker'), materials: grouped(known, (r) => r.material || 'ohne Rolle') };
}
