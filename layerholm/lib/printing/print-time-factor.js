// Print time experience: how accurate is the time the slicer estimates? From the latest successful prints with
// known planned and actual time a factor (median) is built, overall and per main material.

import { median } from '../util/util.js';
import { succeededSql } from '../db/open-print.js';
import { spoolFacts } from '../inventory/spool-facts.js';

// only the latest 60 prints: newer slicer versions and profiles estimate differently
const RECENT_PRINTS = 60;
// ratios outside 0.5…2.5 are outliers (pause overnight, wrongly assigned)
const MIN_RATIO = 0.5;
const MAX_RATIO = 2.5;
// below three prints a median is not meaningful
const MIN_SAMPLES = 3;

/** Round to three decimal places. @param {number} value @returns {number} */
const round3 = (value) => Math.round(value * 1000) / 1000;

/** Collect actual/planned time ratios per main material. @param {Array<{ ratio: number, material: string|null }>} rows @returns {Record<string, number[]>} */
function ratiosByMaterial(rows) {
  /** @type {Record<string, number[]>} */
  const byMaterial = {};
  for (const r of rows) {
    const key = String(r.material || '').toUpperCase();
    if (key) (byMaterial[key] = byMaterial[key] || []).push(r.ratio);
  }
  return byMaterial;
}

/**
  * Actual/planned time factor from the latest successful prints.
 * @param {any} db database
 * @returns {{ n: number, factor: number|null, by_material: Record<string, { n: number, factor: number|null }> }}
 */
export function timeFactor(db) {
  spoolFacts(db);
  const rows = db.prepare(`SELECT p.duration_s, p.planned_s,
      (SELECT s.material FROM print_items pi JOIN spool_facts s ON s.id = pi.spool_id WHERE pi.print_id = p.id ORDER BY pi.grams DESC LIMIT 1) AS material
    FROM prints p WHERE p.planned_s > 0 AND p.duration_s > 0 AND ${succeededSql('p')} ORDER BY p.id DESC LIMIT ${RECENT_PRINTS}`).all()
    .map((r) => ({ ...r, ratio: r.duration_s / r.planned_s })).filter((r) => r.ratio > MIN_RATIO && r.ratio < MAX_RATIO);
  const enough = Object.entries(ratiosByMaterial(rows)).filter(([, ratios]) => ratios.length >= MIN_SAMPLES);
  return {
    n: rows.length, factor: rows.length >= MIN_SAMPLES ? round3(median(rows.map((r) => r.ratio))) : null,
    by_material: Object.fromEntries(enough.map(([key, ratios]) => [key, { n: ratios.length, factor: round3(median(ratios)) }])),
  };
}
