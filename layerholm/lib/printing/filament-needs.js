// "Is there enough of this filament for everything in the queue?" All rolls of the same material and colour count together, and a
// gram counts for one demand only, also where two kinds of the queue can use the same roll.
import { spoolHex } from '../inventory/color-names.js';
import { colorDistanceHex, COLOR_PRINT_FITS_DISTANCE } from '../inventory/color-rules.js';
import { loadedTrays, slotTrays } from '../printers/bambu-send.js';
import { plain, sameSort } from './spool-pick.js';
import { picksSlots } from './ams-plan.js';
import { isOn } from '../core/features.js';
import { DEFAULT_SPOOL_G } from '../util/util.js';

/** Rest of a gram that counts as nothing (sums of decimal grams) */
const NOTHING_G = 1e-6;

/** @typedef {{ type: string, color: string, id: number }} SlotSpool a roll in a slot, as the printer reports the slot */

/**
 * The rolls in the slots of the printers whose slots the app chooses itself (picksSlots).
 * @param {Record<string, any>} deps printerIds, printerConfig, bambuLive, amsToApp, getSettings, db
 * @returns {SlotSpool[]}
 */
export function slotSpools({ db, printerIds, printerConfig, bambuLive, amsToApp, getSettings }) {
  /** Is the feature on? */
  const featOn = (/** @type {string} */ key) => isOn(getSettings(), key);
  const read = db.prepare('SELECT id FROM spools WHERE ams_unit_id = ? AND ams_slot = ?');
  return printerIds().flatMap((/** @type {number} */ pid) => {
    const live = bambuLive(pid);
    if (!live?.ams || !picksSlots(featOn, { iface: printerConfig(pid).iface, file: 'x.gcode.3mf', live })) return [];
    const units = amsToApp(live.ams, pid);
    return loadedTrays(live).flatMap((t) => {
      const row = units.has(t.amsId) ? read.get(units.get(t.amsId).id, t.slot) : null;
      return row ? [{ type: t.type, color: t.color, id: row.id }] : [];
    });
  });
}

/**
 * The rolls of the stock that a filament of a file can be printed with: same material and a fitting colour, the sort of the suggested
 * roll, and what the start command could take out of a slot.
 * @param {{ type: string, color: string, [key: string]: any }} filament type and colour from the file
 * @param {Record<string, any>|null} best suggested roll
 * @param {{ stock: Record<string, any>[], slotted: SlotSpool[] }} at stock: rolls that count (not lent, empty or a sample)
 * @returns {number[]} spool ids, ascending
 */
export function fittingSpools(filament, best, { stock, slotted }) {
  const material = plain(best?.material || filament.type);
  /** Does the colour fit the file, as for the start command? */
  const near = (/** @type {Record<string, any>} */ s) => (colorDistanceHex(filament.color, spoolHex(s)) ?? Infinity) < COLOR_PRINT_FITS_DISTANCE;
  const inSlot = new Set(slotTrays(filament, slotted).map((r) => r.id));
  return stock.filter((s) => inSlot.has(s.id) || (best && sameSort(best, s)) || (plain(s.material) === material && near(s)))
    .map((s) => s.id).sort((a, b) => a - b);
}

/**
 * Hands out the grams of the rolls to the demands so that as much as possible is covered (augmenting paths: a demand takes a roll
 * another one can give up for a different roll). Earlier demands keep what they got, so the gap shows at the later ones.
 * @param {Array<{ need: number, pool: number[] }>} demands
 * @param {Map<number, number>} rest grams per roll
 * @returns {number[]} grams missing per demand
 */
export function gaps(demands, rest) {
  const left = new Map(rest), flow = demands.map(() => /** @type {Map<number, number>} */ (new Map()));
  return demands.map((demand, i) => {
    let open = demand.need;
    while (open > NOTHING_G) {
      const path = pathToRest(demands, flow, left, i);
      if (!path) break;
      open -= shift(path, flow, left, open);
    }
    return Math.max(0, open);
  });
}

/**
 * Shortest way from a demand to a roll with something left.
 * @param {Array<{ pool: number[] }>} demands
 * @param {Map<number, number>[]} flow grams per demand and roll
 * @param {Map<number, number>} left grams left per roll
 * @param {number} start demand
 * @returns {Array<[number, number]>|null} pairs [demand, roll] that take, from the start to the roll with rest
 */
function pathToRest(demands, flow, left, start) {
  /** @type {Map<number, Array<[number, number]>>} */
  const ways = new Map([[start, []]]), seen = new Set();
  for (const [x, way] of ways) { // a Map walks entries added while walking
    const fresh = demands[x].pool.filter((r) => !seen.has(r));
    const free = fresh.find((r) => (left.get(r) ?? 0) > NOTHING_G);
    if (free !== undefined) return [...way, [x, free]];
    fresh.forEach((id) => { seen.add(id); waysOver(ways, flow, [...way, [x, id]]); });
  }
  return null;
}

/**
 * Note every demand that holds grams of the roll at the end of a way.
 * @param {Map<number, Array<[number, number]>>} ways
 * @param {Map<number, number>[]} flow
 * @param {Array<[number, number]>} way
 */
function waysOver(ways, flow, way) {
  const id = way[way.length - 1][1];
  flow.forEach((given, y) => { if (!ways.has(y) && (given.get(id) ?? 0) > NOTHING_G) ways.set(y, way); });
}

/**
 * Move grams along a way.
 * @param {Array<[number, number]>} path
 * @param {Map<number, number>[]} flow
 * @param {Map<number, number>} left
 * @param {number} most
 * @returns {number} grams moved
 */
function shift(path, flow, left, most) {
  const end = path[path.length - 1][1];
  // every step but the first takes its roll over from the next demand, which gives up exactly that much
  const amount = Math.min(most, left.get(end) ?? 0, ...path.slice(1).map(([x], k) => flow[x].get(path[k][1]) ?? 0));
  path.forEach(([x, id], k) => {
    flow[x].set(id, (flow[x].get(id) ?? 0) + amount);
    if (k) flow[x].set(path[k - 1][1], (flow[x].get(path[k - 1][1]) ?? 0) - amount);
  });
  left.set(end, (left.get(end) ?? 0) - amount);
  return amount;
}

/**
 * The demands against the stock. An unweighed roll is not called empty: what it could hold at most is not called missing.
 * @param {Array<{ need: Record<string, any>, pool: number[] }>} demands need: label, material … and need_g
 * @param {Record<string, any>[]} stock
 * @param {{ effRemaining: (s: any) => number|null, spoolLabel: (s: any) => string }} of
 * @returns {Array<Record<string, any>>} rows with have_g, missing_g (for certain) and unknown_rest (rolls to weigh)
 */
export function against(demands, stock, { effRemaining, spoolLabel }) {
  const byId = new Map(stock.map((s) => [s.id, s]));
  const asked = demands.map((d) => ({ need: d.need.need_g, pool: d.pool }));
  const weighed = gaps(asked, new Map(stock.map((s) => [s.id, effRemaining(s) ?? 0])));
  const atMost = gaps(asked, new Map(stock.map((s) => [s.id, effRemaining(s) ?? (s.weight_g || DEFAULT_SPOOL_G)])));
  return demands.map(({ need, pool }, i) => {
    const gap = Math.round(weighed[i]), there = pool.reduce((g, id) => g + (effRemaining(byId.get(id)) ?? 0), 0);
    const unknown = gap ? pool.map((id) => byId.get(id)).filter((s) => effRemaining(s) === null).map(spoolLabel) : [];
    return { ...need, need_g: Math.round(need.need_g), have_g: Math.round(gap ? need.need_g - weighed[i] : there),
      missing_g: Math.round(atMost[i]), unknown_rest: unknown };
  });
}
