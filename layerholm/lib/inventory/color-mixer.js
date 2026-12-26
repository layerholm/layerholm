// Filament mixer (feature color_mixer): suggests how much of two or three spools you own to mix for a target colour.
// This is an approximation: the colours are averaged in linear light, real filaments blend differently. The answer is
// always marked as a hint. Nothing is booked or changed. Route (area mixer): GET recipe?color=rrggbb&grams=100.
import { onShelf } from '../util/util.js';
import { colorRgb, colorDistancePerceived, COLOR_SAME_DISTANCE, COLOR_SIMILAR_DISTANCE } from './color-rules.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {{ id: number, name: string, hex: string, remaining: number }} MixSpool Open spool with colour and remaining grams */
/**
 * What createColorMixerRoutes adds to the core.
 * @typedef {object} CoreColorMixerRoutes
 * @property {import('../core/types.js').RouteTable} COLORMIXER_ROUTES
 */

const HTTP = { OK: 200, BAD_REQUEST: 400, FORBIDDEN: 403 };
/** Spools that take part (distinct colours, the fullest first): keeps the search small. */
export const CANDIDATES_MAX = 24;
/** Share steps in percent. */
export const STEP = 10;
const FULL = 100;
const SRGB_MAX = 255;
const GAMMA = 2.2;
const DEFAULT_GRAMS = 100;
const GRAMS_MIN = 10;
const GRAMS_MAX = 2000;
const RESULTS_MAX = 3;
/** A part below this share is not worth weighing. */
const SHARE_MIN = 10;
const CHANNELS = [0, 1, 2];
const HEX_BASE = 16;
const HEX_LENGTH = 7;
const HEX_DIGITS = 2;
const NOTE = 'Das ist eine Näherung. Echte Filamente mischen sich anders als Bildschirmfarben: Probiere die Mischung mit einem kleinen Stück aus.';

/**
 * Mix colours by weight in linear light.
 * @param {{ rgb: number[], share: number }[]} parts shares in percent (sum 100)
 * @returns {number[]} [r, g, b]
 */
export function mixRgb(parts) {
  const lin = CHANNELS.map((c) => parts.reduce((sum, p) => sum + (p.share / FULL) * (p.rgb[c] / SRGB_MAX) ** GAMMA, 0));
  return lin.map((v) => Math.round(SRGB_MAX * v ** (1 / GAMMA)));
}

/**
 * Share combinations for n parts in steps of STEP percent, each part at least SHARE_MIN.
 * @param {number} n 1 to 3 parts
 * @returns {number[][]}
 */
export function shareSets(n) {
  if (n === 1) return [[FULL]];
  const out = [];
  for (let a = SHARE_MIN; a < FULL; a += STEP) {
    if (n === 2) out.push([a, FULL - a]);
    else for (let b = SHARE_MIN; a + b < FULL; b += STEP) if (FULL - a - b >= SHARE_MIN) out.push([a, b, FULL - a - b]);
  }
  return out;
}

/**
 * Words for the distance of the mix to the target.
 * @param {number} distance perceived distance
 * @returns {string} one of the three visible quality words (close, roughly, far off)
 */
export function qualityOf(distance) {
  if (distance <= COLOR_SAME_DISTANCE) return 'nah dran';
  return distance <= COLOR_SIMILAR_DISTANCE ? 'ungefähr' : 'weit weg';
}

/**
 * Best recipes for a target colour from the given spools.
 * @param {string} targetHex colour code
 * @param {MixSpool[]} spools open spools with colour and remaining grams
 * @param {number} grams amount to mix
 * @returns {{ target: string, note: string, results: Record<string, any>[] }}
 */
export function recipesFor(targetHex, spools, grams) {
  const target = /** @type {number[]} */ (colorRgb(targetHex));
  const seen = new Set();
  const pool = spools.filter((s) => !seen.has(s.hex.toLowerCase()) && seen.add(s.hex.toLowerCase())).slice(0, CANDIDATES_MAX);
  const found = combinations(pool).flatMap((picked) => scoreSets(target, picked, grams));
  found.sort((a, b) => a.distance - b.distance || a.picked.length - b.picked.length);
  const results = found.slice(0, RESULTS_MAX).map((f) => ({
    color: toHex(f.mix), distance: Math.round(f.distance), quality: qualityOf(f.distance),
    parts: f.picked.map((s, i) => ({ spool_id: s.id, name: s.name, hex: s.hex, share: f.shares[i], grams: Math.round((grams * f.shares[i]) / FULL) })),
  }));
  return { target: toHex(target), note: NOTE, results };
}

/**
 * Every share split of one spool set that the spools can cover, with its mix and distance to the target.
 * @param {number[]} target [r, g, b]
 * @param {MixSpool[]} picked
 * @param {number} grams amount to mix
 * @returns {{ picked: MixSpool[], shares: number[], mix: number[], distance: number }[]}
 */
function scoreSets(target, picked, grams) {
  /** Can the spools cover these shares? @param {number[]} shares @returns {boolean} */
  function covers(shares) { return picked.every((s, i) => (grams * shares[i]) / FULL <= s.remaining); }
  return shareSets(picked.length).filter(covers).map((shares) => {
    const mix = mixRgb(picked.map((s, i) => ({ rgb: /** @type {number[]} */ (colorRgb(s.hex)), share: shares[i] })));
    return { picked, shares, mix, distance: colorDistancePerceived(target, mix) };
  });
}

/** All sets of one, two and three spools. @template T @param {T[]} pool @returns {T[][]} */
function combinations(pool) {
  const out = [];
  pool.forEach((first, i) => {
    out.push([first]);
    const rest = pool.slice(i + 1);
    rest.forEach((second, j) => {
      out.push([first, second]);
      for (const third of rest.slice(j + 1)) out.push([first, second, third]);
    });
  });
  return out;
}

/** Colour code from [r, g, b]. @param {number[]} rgb @returns {string} */
function toHex(rgb) {
  return `#${rgb.map((v) => v.toString(HEX_BASE).padStart(HEX_DIGITS, '0')).join('')}`;
}

/**
 * Route of the mixer.
 * @param {Core} core shared core (lib/core/core.js)
 * @returns {void}
 */
export function createColorMixerRoutes(core) {
  const { db, HttpError, reply, functionAn, effRemaining } = core;

  /** Open spools with a colour code, fullest first. @returns {{ id: number, name: string, hex: string, remaining: number }[]} */
  function openSpools() {
    const rows = /** @type {Record<string, any>[]} */ (db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0 AND color_hex IS NOT NULL").all());
    return rows.filter(onShelf(functionAn('lent'))).filter((r) => colorRgb(r.color_hex)).map((r) => ({
      id: r.id, name: [r.manufacturer, r.material, r.color].filter(Boolean).join(' '), hex: String(r.color_hex).slice(0, HEX_LENGTH), remaining: effRemaining(r) || 0,
    })).filter((s) => s.remaining > 0).sort((a, b) => b.remaining - a.remaining);
  }

  /** Recipes for ?color= and ?grams=. @param {{ res: any, url: URL }} route @returns {true} */
  function recipe({ res, url }) {
    if (!functionAn('color_mixer')) throw new HttpError(HTTP.FORBIDDEN, 'Der Farbmischer ist unter Einstellungen › Funktionen ausgeschaltet');
    const color = `#${String(url.searchParams.get('color') || '').replace('#', '')}`;
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new HttpError(HTTP.BAD_REQUEST, 'Die Zielfarbe fehlt oder ist ungültig (sechs Zeichen, zum Beispiel ff8800)');
    const grams = Number(url.searchParams.get('grams') || DEFAULT_GRAMS);
    if (!Number.isFinite(grams) || grams < GRAMS_MIN || grams > GRAMS_MAX) throw new HttpError(HTTP.BAD_REQUEST, `Die Menge liegt zwischen ${GRAMS_MIN} und ${GRAMS_MAX} g`);
    return reply(res, HTTP.OK, recipesFor(color, openSpools(), grams));
  }

  Object.assign(core, { COLORMIXER_ROUTES: { recipe: { GET: recipe } } });
}
