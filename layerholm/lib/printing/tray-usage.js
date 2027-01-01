// What the slot history of a job (printer_jobs.tray_log, lib/printing/order-history.js) says: which spools the printer really printed from,
// for how much of the print, which booked spool was the wrong one and which spool took over from which. Pure functions, the booking itself
// is done by lib/core/fallback-role.js.
import { round1 } from '../util/util.js';
import { sameMaterial, sameSort } from './spool-pick.js';

/** A slot that was only seen for this much of the print right at the start was still loaded from before */
const LEADING_BLIP_PCT = 1;
/** Bed levelling and heating take up to this much of the progress: a slot nobody chose was loaded from before until then */
const PREPARING_PCT = 10;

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
/** The slot history as it is stored, broken = empty. @param {string|null|undefined} text @returns {any[][]} */
function entriesOf(text) {
  let log = [];
  try { log = JSON.parse(text || '[]'); } catch { /* broken history: nothing known */ }
  return (Array.isArray(log) ? log : []).filter((entry) => Array.isArray(entry));
}
/** Spools in the slots chosen when the print was sent, by filament of the project (0 = none). @param {string|null|undefined} text @returns {number[]} */
const chosenList = (text) => entriesOf(text).find((entry) => entry[1] === 'chosen')?.at(-1) ?? [];
/** Entries with a spool, without what was still loaded from the print before. @param {string|null|undefined} text @returns {any[][]} */
function knownEntries(text) {
  const chosen = chosenList(text);
  /** Entries of the slot history with a known spool. */
  const known = entriesOf(text).filter((entry) => entry[2]);
  while (known.length > 1 && !chosen.includes(known[0][2]) && chosen.includes(known[1][2]) && known[1][0] <= PREPARING_PCT) known.shift();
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
  return entriesOf(text).filter((entry) => entry[1] === 'fix').map(([, , , wrong, right]) => [wrong, right]);
}

/** Spools the printer has printed from in a job so far. @param {{ tray_log?: string|null }|null|undefined} job @returns {Set<number>} */
export const reportedSpools = (job) => new Set(job?.tray_log ? readHistory(job.tray_log, 100).used.keys() : []);

/**
 * What a job says about its spools before it is booked: the slots chosen when sending count, otherwise the slot it prints from.
 * @param {{ filaments: any[] }} plate plate from the file
 * @param {{ tray_log?: string|null }|null|undefined} job
 * @returns {{ plate: any, reported: Set<number> }} filaments with chosen = spool in the chosen slot
 */
export function plateOfJob(plate, job) {
  const chosen = chosenList(job?.tray_log);
  const filaments = plate.filaments.map((f) => ({ ...f, chosen: chosen[f.id - 1] || null }));
  const named = filaments.map((f) => f.chosen).filter(Boolean);
  return named.length ? { plate: { ...plate, filaments }, reported: new Set(named) } : { plate, reported: reportedSpools(job) };
}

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

/** Markers in the slot history that name no slot */
const NO_SLOT = ['fix', 'at', 'chosen'];
/** Up to this number in the key the printer means a unit, from it on the external holder */
const EXTERNAL_FROM = 254;
/** Is this slot key ("nozzle:AMS:slot") the external holder? @param {string} key @returns {boolean} */
const onHolder = (key) => Number(String(key).split(':')[1]) >= EXTERNAL_FROM;
/**
 * The printer names the empty external holder for a moment before the slot it prints from: that is no spool nobody knows.
 * @param {any[][]} entries slot entries in order
 * @returns {any[][]}
 */
function withoutHolderBlip(entries) {
  const [first, next] = entries;
  const blip = next && !first[2] && onHolder(first[1]) && !onHolder(next[1]) && first[0] <= LEADING_BLIP_PCT && next[0] - first[0] <= LEADING_BLIP_PCT;
  return blip ? entries.slice(1) : entries;
}
/**
 * The one spool a job names before anything is booked: the slots chosen when sending, else the slots printed from.
 * @param {{ tray_log?: string|null }} job
 * @returns {number|null} null = none or several
 */
export function reportedSpool(job) {
  const chosen = new Set(chosenList(job.tray_log).filter(Boolean)), named = chosen.size ? chosen : reportedSpools(job);
  return named.size === 1 ? [...named][0] : null;
}
/**
 * The one spool a print came from: the app watched it from start to end and every slot the printer named holds this spool.
 * @param {string|null|undefined} text JSON from printer_jobs
 * @returns {number|null} null = several, unknown or not watched all the time
 */
export function onlySpool(text) {
  const entries = withoutHolderBlip(entriesOf(text).filter((entry) => !NO_SLOT.includes(entry[1])));
  const known = new Set(knownEntries(text).map((entry) => entry[2]));
  return known.size === 1 && entries.every((entry) => entry[2]) ? [...known][0] : null;
}
/** Up to this share of the print the other filaments are a trace: the printer never took them although the file names them */
const TRACE_SHARE = 0.05;
/**
 * The file names a main filament and traces of others, but the printer took everything from one spool: the whole print belongs to that spool,
 * also if another slot was chosen when sending.
 * @template {Item} T
 * @param {T[]} items
 * @param {number|null} only from onlySpool
 * @param {Map<number, any>} spools
 * @returns {{ main: T, others: T[], to: number, grams: number }|null}
 */
export function wholePrint(items, only, spools) {
  if (only === null || items.length < 2) return null;
  const [main, ...others] = [...items].sort((a, b) => b.grams - a.grams);
  /** Sum of the traces. */
  const traces = others.reduce((sum, i) => sum + i.grams, 0);
  if (traces > (main.grams + traces) * TRACE_SHARE || !sameMaterial(spools.get(main.spool_id), spools.get(only))) return null;
  return { main, others, to: only, grams: round1(main.grams + traces) };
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
