// Flush and prime tower of a print position (columns flush_g, tower_g, waste_source of print_items): values typed by hand, and how
// the shares of a print file are spread over the positions. Both are parts of the booked grams, never added on top: nothing here
// changes stock, costs or invoices. waste_source: 'file', 'estimate' (aborted or part of the plate), 'hand', 'unknown' (looked, not found).
import { strictNumber } from '../core/input-values.js';
import { germanDecimal, round2 } from '../util/util.js';

/** Rounding slack in grams */
const SLACK_G = 0.005;
/** A position differs from the file by more than this: estimated */
const DIFF_G = 1, DIFF_SHARE = 0.02;
/** A position matches a filament of the file by grams within this */
const MATCH_G = 0.5;

/** Was a value sent? @param {unknown} v */
const given = (v) => v !== undefined && v !== null && v !== '';

/**
 * Flush and tower typed by hand, checked against the grams of the position.
 * @param {Record<string, any>} it input with flush_g and/or tower_g
 * @param {number} grams used grams of the position
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ flush_g?: number, tower_g?: number }} empty if neither was sent
 * @throws {HttpError} 400 if both together exceed the used grams or a value is unreadable
 */
export function handWaste(it, grams, HttpError) {
  if (!given(it.flush_g) && !given(it.tower_g)) return {};
  const flush = strictNumber(it.flush_g, 'Spülung (g)', { min: 0 }) || 0, tower = strictNumber(it.tower_g, 'Wischturm (g)', { min: 0 }) || 0;
  if (flush + tower > grams + SLACK_G) {
    throw new HttpError(400, `Spülung und Wischturm zusammen höchstens so viel wie der Verbrauch (${germanDecimal(round2(grams))} g)`);
  }
  return { flush_g: round2(flush), tower_g: round2(tower) };
}

/** Columns flush_g, tower_g, waste_source of a new position (nothing typed: not looked yet). @param {{ flush_g?: number, tower_g?: number }} it */
export const wasteColumns = (it) => [it.flush_g ?? null, it.tower_g ?? null, it.flush_g === undefined ? null : 'hand'];

/**
 * The filament numbers of the file that belong to a position.
 * @param {{ spool_id: number|null, grams: number }} item
 * @param {Array<{ id: number, used_g: number }>} filaments of the plate
 * @param {Map<number, number[]>} hints spool → filament numbers (from the form or the automatic booking)
 * @param {number} positions number of positions of the print
 * @returns {number[]} empty = cannot be told
 */
export function filamentsOf(item, filaments, hints, positions) {
  if (filaments.length === 1) return [filaments[0].id];
  const hinted = hints.get(Number(item.spool_id));
  if (hinted?.length) return hinted;
  if (positions !== filaments.length) return [];
  const same = filaments.filter((f) => Math.abs(f.used_g - item.grams) <= MATCH_G);
  return same.length === 1 ? [same[0].id] : [];
}

/**
 * Flush and tower of one position from the shares of the file; several filaments on one spool count by their grams.
 * @param {{ spool_id: number|null, grams: number }} item
 * @param {number[]} ids filament numbers
 * @param {{ filaments: Record<string, any>[], shares: Record<string, { flush: number, tower: number }> }} file
 * @param {boolean} failed the print failed or was stopped
 * @returns {{ flush_g: number, tower_g: number, source: 'file'|'estimate' }|null} null = not known
 */
export function positionWaste(item, ids, file, failed) {
  const parts = ids.map((id) => ({ used: file.filaments.find((f) => f.id === id)?.used_g || 0, share: file.shares[String(id)] ?? file.shares['*'] }));
  const used = parts.reduce((s, p) => s + p.used, 0);
  if (!ids.length || parts.some((p) => !p.share) || !(used > 0)) return null;
  /** Grams of the position times the share of one kind, weighted by the filaments. */
  const weighted = (/** @type {'flush'|'tower'} */ kind) => round2((item.grams * parts.reduce((s, p) => s + p.used * p.share[kind], 0)) / used);
  const flush = weighted('flush');
  const partial = failed || Math.abs(item.grams - used) > Math.max(DIFF_G, used * DIFF_SHARE);
  return { flush_g: flush, tower_g: Math.min(weighted('tower'), round2(item.grams - flush)), source: partial ? 'estimate' : 'file' };
}
