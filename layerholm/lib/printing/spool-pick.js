// Which spool is the suggestion for a filament of a print file (lib/printing/print-files.js), and are two spools the same sort?
// Pure functions. Rules: what the printer reports about its slot beats every guess from colour and remainder; different filaments of one
// plate get different slots as long as there are some; a sample is only picked when no other spool fits. A spool of another known colour is
// never picked, unless the printer says it prints from it.
import { colorDistanceHex, COLOR_SAME_SPOOL_GAP, COLOR_SIMILAR_DISTANCE } from '../inventory/color-rules.js';
import { spoolHex } from '../inventory/color-names.js';
import { isSampleSize } from '../util/util.js';

/** Places at the end of the order: a spool in another printer, then an empty one */
const TIER_AWAY = 3;
const TIER_EMPTY = 4;
/** More than any score, so that the tier counts before the score */
const TIER_STEP = 1000;
/** Text for comparing (lower case, without whitespace). @param {unknown} s @returns {string} */
export const plain = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
/** Same material. @param {any} a @param {any} b @returns {boolean} */
export const sameMaterial = (a, b) => !!a && !!b && plain(a.material) === plain(b.material);
/** Same sort (material and colour): the two spools are interchangeable. @param {any} a @param {any} b @returns {boolean} */
export function sameSort(a, b) {
  if (!sameMaterial(a, b)) return false;
  if (a.color && b.color && plain(a.color) === plain(b.color)) return true;
  const distance = colorDistanceHex(a.color_hex, b.color_hex);
  return distance !== null && distance < COLOR_SAME_SPOOL_GAP;
}
/** Printer of each multi-colour unit and holder; a unit without one belongs to the main printer. @param {any} db @param {number|null} mainP @returns {Map<number, number>} */
export const unitPrinters = (db, mainP) => new Map(db.prepare('SELECT id, printer_id FROM ams_units').all().map((u) => [u.id, u.printer_id ?? mainP]));
/**
 * Is the spool in the unit or on the holder of another printer? Then this one cannot print from it.
 * @param {any} spool
 * @param {number|null} printerId printing printer (null = any)
 * @param {Map<number, number>} unitPrinter from unitPrinters
 * @returns {boolean}
 */
export const elsewhere = (spool, printerId, unitPrinter) => !!printerId && !!spool.ams_unit_id && (unitPrinter.get(spool.ams_unit_id) ?? printerId) !== printerId;
/** Sample: marked as one or so small. @param {any} spool @returns {boolean} */
export const isSample = (spool) => !!spool.is_sample || isSampleSize(spool.weight_g);

/**
 * Does the colour of the spool fit the filament of the file? Without any colour information: yes.
 * @param {any} spool
 * @param {{ color?: string|null, word: string }} want colour of the file and colour word of its profile
 * @returns {boolean}
 */
export function colorFits(spool, want) {
  const distance = colorDistanceHex(spool.color_hex, want.color);
  const named = want.word && plain(spool.color) ? plain(spool.color).includes(want.word) || want.word.includes(plain(spool.color)) : false;
  if (distance !== null) return distance < COLOR_SIMILAR_DISTANCE || named;
  return named || !want.word;
}

/**
 * Is the colour of the spool known (code or name) and not the one of the file? Then only the printer can make it the spool of this print.
 * @param {any} spool
 * @param {{ color?: string|null, word: string }} want
 * @returns {boolean}
 */
export function otherColor(spool, want) {
  const hex = spoolHex(spool);
  return colorDistanceHex(hex, want.color) !== null && !colorFits({ ...spool, color_hex: hex }, want);
}

/** Order by remaining amount, the least first, unknown last. @param {{ remaining: number|null }} a @param {{ remaining: number|null }} b @returns {number} */
export const byRemaining = (a, b) => (a.remaining ?? 1e9) - (b.remaining ?? 1e9);

/** Answers of colorFits per wanted colour and colour of a spool: a stock has far fewer colours than spools. @type {WeakMap<object, Map<string, boolean>>} */
const answers = new WeakMap();
/** colorFits, asked once per colour. @param {any} spool @param {{ color?: string|null, word: string }} want @returns {boolean} */
function fitsColor(spool, want) {
  let known = answers.get(want);
  if (!known) answers.set(want, known = new Map());
  const key = `${spool.color_hex}|${spool.color}`;
  let answer = known.get(key);
  if (answer === undefined) known.set(key, answer = colorFits(spool, want));
  return answer;
}

/**
 * Candidates by place in the order (smaller first), on a tie the one with less left first.
 * @param {Rated[]} rated
 * @param {(c: Rated) => number} place
 * @returns {Rated[]}
 */
function byPlace(rated, place) {
  /** @type {Map<number, Rated[]>} */
  const groups = new Map();
  for (const c of rated) {
    const key = place(c), group = groups.get(key);
    if (group) group.push(c);
    else groups.set(key, [c]);
  }
  // a stock that comes in by remaining amount is already in order here, then each group is only walked once
  return [...groups.keys()].sort((a, b) => a - b).flatMap((key) => /** @type {Rated[]} */ (groups.get(key)).sort(byRemaining));
}

/**
 * @typedef {object} Rated a candidate spool with its points
 * @property {any} spool row from spools
 * @property {number} score
 * @property {number|null} remaining
 * @property {boolean} slot sits in a slot of the printing printer
 * @property {boolean} [away] sits in another printer: chosen by hand only
 */
/**
 * Order of the candidates: the slot the printer reported, then by points, on a tie the one with less left (an empty one last); a sample
 * comes behind every other spool that fits in colour and points, a spool in another printer behind all.
 * @param {Rated[]} rated
 * @param {{ color?: string|null, word: string }} want
 * @param {Set<number>} reported spools the printer says it prints from
 * @param {number} minScore points from which a spool counts as fitting
 * @returns {Rated[]}
 */
export function rankSpools(rated, want, reported, minScore) {
  /** @param {Rated} c */
  const fits = (c) => c.score >= minScore && fitsColor(c.spool, want);
  const another = rated.some((c) => !isSample(c.spool) && fits(c));
  /** 0 = reported by the printer, 2 = a sample that has to wait, 3 = in another printer, 4 = empty, otherwise 1. @param {Rated} c @returns {number} */
  const tier = (c) => {
    if (reported.has(c.spool.id) && fits(c)) return 0;
    if (c.remaining !== null && c.remaining <= 0) return TIER_EMPTY;
    if (c.away) return TIER_AWAY;
    return another && isSample(c.spool) ? 2 : 1;
  };
  return byPlace(rated, (c) => tier(c) * TIER_STEP - c.score);
}

/**
 * A fitting spool sits in another printer: without one in a slot of this printer only a single remaining fitting spool is certain.
 * @param {Rated[]} ranked
 * @param {{ color?: string|null, word: string }} want
 * @param {number} minScore
 * @returns {boolean}
 */
function unsure(ranked, want, minScore) {
  if (ranked[0].slot) return false;
  const fitting = ranked.filter((c) => c.score >= minScore && fitsColor(c.spool, want));
  return fitting.some((c) => c.away) && fitting.filter((c) => !c.away).length !== 1;
}

/**
 * Pick one spool per filament of a plate. A second filament of the same sort takes another slot as long as there is one. A spool of another
 * colour is out, except one the printer reports and no filament of the plate explains by its colour.
 * @param {Array<{ ranked: Rated[], want: { color?: string|null, word: string } }>} plate filaments in the order of the file
 * @param {Set<number>} reported
 * @param {number} minScore
 * @returns {Array<{ best: number|null, guess: boolean }>} guess = an equal spool sits in another slot and the printer did not say which
 */
export function pickSpools(plate, reported, minScore) {
  const taken = new Set();
  // with two filaments that nothing fits in colour, nobody knows which of them a named spool is
  const open = plate.filter((p) => !p.ranked.some((c) => !otherColor(c.spool, p.want))).length;
  /** The slot the printer names counts, whatever the colour. @param {any} spool */
  const named = (spool) => open <= 1 && reported.has(spool.id) && plate.every((p) => otherColor(spool, p.want));
  return plate.map(({ ranked: all, want }) => {
    const ranked = all.filter((c) => !otherColor(c.spool, want) || named(c.spool));
    const top = ranked[0];
    if (!top || top.score < minScore || top.away || unsure(ranked, want, minScore)) return { best: null, guess: false };
    /** Another roll of the same sort in a slot that no filament of the plate has taken. */
    const free = () => ranked.find((c) => !taken.has(c.spool.id) && c.slot && c.score >= minScore && fitsColor(c.spool, want) && sameSort(c.spool, top.spool));
    const chosen = taken.has(top.spool.id) ? free() || top : top;
    taken.add(chosen.spool.id);
    const twin = chosen.slot && ranked.some((c) => c !== chosen && c.slot && sameSort(c.spool, chosen.spool));
    return { best: chosen.spool.id, guess: twin && !reported.has(chosen.spool.id) };
  });
}

/**
 * What the search for a spool says when no spool is certain. The job card and the start warning both use it.
 * @param {Record<string, any>[]} candidates spools, best first (away: it sits in another printer; other_color: does not count)
 * @returns {{ here: Record<string, any>[], away: number, detail: string }} detail is empty when there is no possible spool at all
 */
export function unsureSpool(candidates) {
  const possible = candidates.filter((c) => !c.other_color);
  const here = possible.filter((c) => !c.away), away = possible.length - here.length;
  if (!here.length) return { here, away, detail: away ? 'sie steckt in einem anderen Drucker' : '' };
  const top = here[0];
  const count = here.length === 1 ? '1 mögliche Rolle' : `${here.length} mögliche Rollen`;
  const likeliest = `${top.label}${top.location ? ` · ${top.location}` : ''}`;
  return { here, away, detail: `${count}, keine passt sicher; am ehesten ${likeliest}` };
}
