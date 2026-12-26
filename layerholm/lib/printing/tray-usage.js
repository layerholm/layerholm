// What the slot history of a job (printer_jobs.tray_log, lib/printing/order-history.js) says: which spools the printer really printed from,
// for how much of the print, which booked spool was the wrong one and which spool took over from which. Pure functions, the booking itself
// is done by lib/core/fallback-role.js.
import { round1 } from '../util/util.js';
import { sameMaterial, sameSort } from './spool-pick.js';

/** A slot that was only seen for this much of the print right at the start was still loaded from before */
const LEADING_BLIP_PCT = 1;

/**
 * @typedef {object} UsedSpool
 * @property {number} weight share of the progress printed from it
 * @property {number} from progress when it was first used
 * @property {boolean} ranOut the printer reported "filament ran out" while it was in use
 */
/**
 * @typedef {object} History
 * @property {Map<number, UsedSpool>} used by spool number, in the order of first use
 * @property {Array<{ spool: number, key: string }>} steps entries with a spool, in order
 */
/** Entries with a spool, without what was still loaded from the print before. @param {string|null|undefined} text @returns {any[][]} */
function knownEntries(text) {
  let log = [];
  try { log = JSON.parse(text || '[]'); } catch { /* broken history: nothing known */ }
  /** Entries of the slot history with a known spool. */
  const known = (Array.isArray(log) ? log : []).filter((entry) => Array.isArray(entry) && entry[2]);
  while (known.length > 1 && known[0][0] <= LEADING_BLIP_PCT && known[1][0] - known[0][0] <= LEADING_BLIP_PCT) known.shift();
  return known;
}
/**
 * Read the slot history.
 * @param {string|null|undefined} text JSON from printer_jobs
 * @param {number} end progress at the end of the print
 * @returns {History}
 */
export function readHistory(text, end) {
  const known = knownEntries(text);
  const used = new Map();
  known.forEach(([percent, , spool, ranOut], i) => {
    const start = i ? percent : 0; // the first spool seen is taken as used from the beginning
    const next = i + 1 < known.length ? known[i + 1][0] : end;
    const entry = used.get(spool) || { weight: 0, from: percent, ranOut: false };
    entry.weight += Math.max(0, next - start);
    entry.ranOut ||= !!ranOut;
    used.set(spool, entry);
  });
  return { used, steps: known.map(([, key, spool]) => ({ spool, key })) };
}

/** Corrections of the assignment during the print: [[wrong spool, right spool], ...]. @param {string|null|undefined} text @returns {number[][]} */
export function fixesOf(text) {
  let log = [];
  try { log = JSON.parse(text || '[]'); } catch { /* broken history: nothing known */ }
  return (Array.isArray(log) ? log : []).filter((entry) => Array.isArray(entry) && entry[1] === 'fix').map(([, , , wrong, right]) => [wrong, right]);
}

/** Spools the printer has printed from in a job so far. @param {{ tray_log?: string|null }|null|undefined} job @returns {Set<number>} */
export const reportedSpools = (job) => new Set(job?.tray_log ? readHistory(job.tray_log, 100).used.keys() : []);

/** @typedef {{ id: number, spool_id: number, grams: number, f?: number|null }} Item booked position; f = filament number in the file */
/**
 * Which spool did the printer use instead of a booked one it never touched?
 * @param {number} booked
 * @param {number[]} free used spools nothing is booked on
 * @param {{ spools: Map<number, any>, history: History, alone: boolean }} known alone = one booked spool and one used spool
 * @returns {number|undefined}
 */
function replacementFor(booked, free, { spools, history, alone }) {
  const from = spools.get(booked);
  /** Share of the print that came from a spool. */
  const weight = (/** @type {number} */ id) => history.used.get(id)?.weight || 0;
  const material = free.filter((id) => sameMaterial(from, spools.get(id))).sort((a, b) => weight(b) - weight(a));
  return material.find((id) => sameSort(from, spools.get(id))) ?? (alone ? material[0] : undefined);
}
/**
 * Positions booked on a spool the printer never printed from, while it printed from one that is not booked.
 * @param {Item[]} items
 * @param {History} history
 * @param {Map<number, any>} spools
 * @returns {Array<{ from: number, to: number }>}
 */
export function wrongSpools(items, history, spools) {
  const booked = [...new Set(items.map((i) => i.spool_id))];
  let free = [...history.used.keys()].filter((id) => !booked.includes(id));
  const alone = booked.length === 1 && history.used.size === 1;
  const moves = [];
  for (const from of booked.filter((id) => !history.used.has(id))) {
    const to = replacementFor(from, free, { spools, history, alone });
    if (to === undefined) continue;
    moves.push({ from, to });
    free = free.filter((id) => id !== to);
  }
  return moves;
}

/** Filaments of the same sort as the first one, each on a used spool of its own. @param {Item[]} items @param {History} history @param {Map<number, any>} spools */
function twinItems(items, history, spools) {
  const own = items.filter((i) => i.f !== null && i.f !== undefined && history.used.has(i.spool_id)
    && items.filter((other) => other.spool_id === i.spool_id).length === 1);
  return own.filter((i) => own.some((other) => other !== i && sameSort(spools.get(i.spool_id), spools.get(other.spool_id))));
}
/**
 * Two filaments of one sort in two slots: the printer does not say which came from which. The bigger amount belongs to the slot it printed from longer.
 * @param {Item[]} items
 * @param {History} history
 * @param {Map<number, any>} spools
 * @returns {Array<{ item: number, to: number }>} positions that change their spool
 */
export function twinOrder(items, history, spools) {
  const twins = twinItems(items, history, spools);
  if (!twins.length || !twins.every((i) => sameSort(spools.get(i.spool_id), spools.get(twins[0].spool_id)))) return [];
  /** Share of the print that came from the spool of a position. */
  const weight = (/** @type {Item} */ i) => history.used.get(i.spool_id)?.weight || 0;
  const byGrams = [...twins].sort((a, b) => b.grams - a.grams);
  const byWeight = [...twins].sort((a, b) => weight(b) - weight(a));
  if (byGrams[0].grams === byGrams[byGrams.length - 1].grams || weight(byWeight[0]) === weight(byWeight[byWeight.length - 1])) return [];
  return byGrams.map((item, i) => ({ item: item.id, to: byWeight[i].spool_id })).filter((m, i) => m.to !== byGrams[i].spool_id);
}

/**
 * The booked spool that a spool took over from (or that took over from it): the nearest one before it in the history, otherwise after it,
 * with the same slot (spool swapped in place) or of the same sort.
 * @param {number} id spool nothing is booked on
 * @param {{ history: History, owner: Map<number, number>, spools: Map<number, any> }} known owner = used spool -> booked spool of its chain
 * @returns {number|undefined}
 */
function ownerOf(id, { history, owner, spools }) {
  const at = history.steps.findIndex((s) => s.spool === id);
  const before = history.steps.slice(0, at).reverse(), after = history.steps.slice(at + 1);
  const match = [...before, ...after].find((s) => owner.has(s.spool) && (s.key === history.steps[at].key || sameSort(spools.get(s.spool), spools.get(id))));
  return match ? owner.get(match.spool) : undefined;
}
/**
 * Chains of spools that printed one filament one after the other.
 * @param {Item[]} items
 * @param {History} history
 * @param {Map<number, any>} spools
 * @returns {Array<{ booked: number, members: number[] }>} members in the order of first use, only chains with an unbooked spool
 */
export function takeovers(items, history, spools) {
  const booked = new Set(items.map((i) => i.spool_id));
  const owner = new Map([...history.used.keys()].filter((id) => booked.has(id)).map((id) => [id, id]));
  for (const id of history.used.keys()) {
    if (booked.has(id)) continue;
    const found = ownerOf(id, { history, owner, spools });
    if (found !== undefined) owner.set(id, found);
  }
  /** Spools that took over from a booked one, in the order of the history. */
  const members = (/** @type {number} */ b) => [...history.used.keys()].filter((id) => owner.get(id) === b);
  return [...booked].filter((b) => members(b).length > 1).map((b) => ({ booked: b, members: members(b) }));
}

/** @typedef {{ spool: number, grams: number, ranOut: boolean }} Share */
/**
 * Spools that ran out for certain: the known remainder before the print did not cover what was booked. Each gives what it had.
 * @param {number[]} members
 * @param {number} grams booked on the chain
 * @param {(spool: number) => number|null} before remainder before the print (Infinity = enough, null = unknown)
 * @returns {Map<number, number>} spool -> grams
 */
function shortSpools(members, grams, before) {
  const short = new Map();
  let rest = grams;
  for (const id of members.slice(0, -1)) {
    const left = before(id);
    if (left === null || left >= rest) continue;
    short.set(id, left);
    rest -= left;
  }
  return short;
}
/**
 * Split the booked grams over a chain: a spool that ran out gives its remainder, the others share the rest by the progress printed from them.
 * @param {number[]} members in the order of first use
 * @param {number} grams booked on the chain
 * @param {(spool: number) => number|null} before
 * @param {History} history
 * @returns {Share[]} sum = grams
 */
export function shares(members, grams, before, history) {
  const short = shortSpools(members, grams, before);
  const others = members.filter((id) => !short.has(id));
  const rest = grams - [...short.values()].reduce((sum, g) => sum + g, 0);
  const total = others.reduce((sum, id) => sum + history.used.get(id).weight, 0);
  let given = 0;
  return members.map((id) => {
    const share = short.get(id);
    if (share !== undefined) return { spool: id, grams: round1(share), ranOut: true };
    const last = id === others[others.length - 1];
    const part = last ? rest - given : round1(total ? (rest * history.used.get(id).weight) / total : rest / others.length);
    given += part;
    return { spool: id, grams: round1(part), ranOut: history.used.get(id).ranOut && id !== members[members.length - 1] };
  });
}
