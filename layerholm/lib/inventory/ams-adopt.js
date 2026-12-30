// AMS: take over the occupancy from the printer (feature "ams_import").
// The printer reports per slot whether a spool is inserted. If that differs from the app, the app asks – it never assigns silently:
//  - "take out": the app has a spool in the slot, the printer has reported the slot empty for a while → question "where does it go?"
//  - "new": the printer reports a spool without a chip (third-party spool) in the slot, the app has the slot empty → suggestion with a question
// Bambu spools with a chip are assigned unambiguously by the chip match (lib/inventory/rfid-spools.js) and do not belong here.
import { onShelf } from '../util/util.js';
import { spoolHex } from '../inventory/color-names.js';
import { monoMs } from '../util/clock.js';
import { amsUnitPairs } from './ams-detection.js';
import { colorDistanceHex, COLOR_SIMILAR_DISTANCE } from './color-rules.js';
import { placeWithPrinter, slotLabel } from '../db/slot-place.js';
import { mustExist } from '../http/http-error.js';
import { acceptValue } from '../core/legacy-values.js';
import { stockColorNames } from './color-rules.js';
import { storedMap } from '../core/stored-map.js';

/** How long a slot must be empty (or occupied) according to the printer before the app asks, in ms – short dropouts while swapping do not count. */
const AMS_OUT_STANDARD_MS = 60000;
/** At most this many suggestions are shown by the question for a third-party spool. */
const SUGGESTIONS_MAX = 8;

/**
 * What the two parts share.
 * @typedef {object} AmsQuestions
 * @property {Map<string, number>} since slot (“out:…” or “new:…”) → since when (ms) empty per the printer or occupied by a third-party spool
 * @property {Map<string, Record<string, any>>} open slot ("unit:slot") → open question {kind, unit_id, slot, pid, …}
 * @property {ReturnType<typeof storedMap>} answers answers that survive a restart, each for exactly one situation:
 *   "out:unit:slot" → spool id of "the spool is still inside" (until the printer reports the slot occupied or the app has another spool there),
 *   "new:unit:slot" → "type|color" of a refused third-party spool (until the printer reports something else for a while)
 */

/**
 * Take over the occupancy from the printer: collect questions and answer them.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ amsOccupancySync: Function, amsOpen: Function, amsOpenSolve: Function }}
 */
export function createAmsAdopt(deps, shared) {
  /** @type {AmsQuestions} */
  const state = { since: new Map(), open: new Map(), answers: storedMap(deps.db, 'ams_answers') };
  return { amsOccupancySync: createAmsOccupancySync(deps, shared, state), ...createAmsQueries(deps, shared, state) };
}

/** Since when the question about a slot stands (every report writes the question anew). @param {Map<string, any>} open @param {string} key @returns {string} */
const askedAt = (open, key) => open.get(key)?.at ?? new Date().toISOString();

/**
 * The part that compares the printer's reports with the app's slots and creates questions.
 * @param {Record<string, any>} deps dependencies from the server
 * @param {Record<string, any>} shared shared helpers
 * @param {AmsQuestions} state shared state
 * @returns {(summary: Record<string, any>, pid: number) => void} amsOccupancySync
 */
function createAmsOccupancySync(deps, shared, state) {
  const { db, unitsOf } = deps;
  const { featOn } = shared;
  const { since, open, answers } = state;
  /** Wait time until the question in ms (environment variable AMS_OUT_MS only for tests). @returns {number} */
  const waitMs = () => Number(process.env.AMS_OUT_MS ?? AMS_OUT_STANDARD_MS);

  /** Spool in this slot according to the app. @param {number} unitId @param {number} slot @returns {Record<string, any>|undefined} */
  const spoolImCompartment = (unitId, slot) => db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(unitId, slot);

  /**
   * Has the state lasted long enough to ask?
   * @param {string} remember key in since
   * @returns {boolean}
   */
  function longEnough(remember) {
    const first = since.get(remember) ?? monoMs();
    since.set(remember, first);
    return monoMs() - first >= waitMs();
  }

  /**
   * A refused third-party spool is forgotten once the printer has reported something else for a while (a short dropout does not count).
   * @param {string} key slot
   * @returns {void}
   */
  function forgetRefusal(key) {
    if (answers.get(`new:${key}`) === undefined) return void since.delete(`other:${key}`);
    if (!longEnough(`other:${key}`)) return;
    answers.delete(`new:${key}`);
    since.delete(`other:${key}`);
  }

  /**
   * Slot empty according to the printer: if the app still has a spool in it, ask after a while.
   * @param {string} key slot
   * @param {Record<string, any>} unit unit
   * @param {number} slot slot
   * @param {number} pid printer
   * @returns {void}
   */
  function compartmentEmpty(key, unit, slot, pid) {
    since.delete(`new:${key}`);
    if (open.get(key)?.kind === 'new') open.delete(key);
    forgetRefusal(key);
    const spool = spoolImCompartment(unit.id, slot);
    if (!spool) { since.delete(`out:${key}`); open.delete(key); answers.delete(`out:${key}`); return; }
    if (answers.get(`out:${key}`) === spool.id) return;
    if (longEnough(`out:${key}`)) open.set(key, { kind: 'out', unit_id: unit.id, slot, pid, spool_id: spool.id, at: askedAt(open, key) });
  }

  /**
   * Slot occupied according to the printer: a "take out" question resolves itself; a third-party spool without a chip in a slot the app holds empty is suggested.
   * @param {string} key slot
   * @param {Record<string, any>} unit unit
   * @param {number} slot slot
   * @param {Record<string, any>} tray slot according to the printer
   * @param {number} pid printer
   * @returns {void}
   */
  function compartmentUsed(key, unit, slot, tray, pid) {
    since.delete(`out:${key}`);
    answers.delete(`out:${key}`);
    if (open.get(key)?.kind === 'out') open.delete(key);
    const taken = spoolImCompartment(unit.id, slot);
    if (tray.rfid || taken) {
      if (taken) answers.delete(`new:${key}`); else forgetRefusal(key); // the app has its own spool there now / a chip spool
      since.delete(`new:${key}`);
      if (open.get(key)?.kind === 'new') open.delete(key);
      return;
    }
    const sig = `${tray.type}|${tray.color}`;
    if (answers.get(`new:${key}`) === sig) return void since.delete(`other:${key}`);
    forgetRefusal(key);
    if (longEnough(`new:${key}`)) {
      open.set(key, { kind: 'new', unit_id: unit.id, slot, pid, type: tray.type, name: tray.name, color: tray.color, remain: tray.remain, sig, at: askedAt(open, key) });
    }
  }

  /** A spool is in, but the printer knows nothing about it: nothing to take out, nothing to suggest. @param {string} key */
  function compartmentUnknown(key) {
    since.delete(`out:${key}`);
    if (open.get(key)?.kind === 'out') open.delete(key);
  }

  /**
   * Check all slots of a printer unit.
   * @param {Record<string, any>} ams unit according to the printer
   * @param {Record<string, any>} unit the app's unit
   * @param {number} pid printer
   * @returns {void}
   */
  function unitCheck(ams, unit, pid) {
    for (const tray of ams.trays) {
      const slot = ams.trays.length === 1 ? 1 : tray.slot;
      const key = `${unit.id}:${slot}`;
      // present without type: a spool the printer knows nothing about – nothing to take out and nothing to suggest
      if (tray.empty && tray.present) compartmentUnknown(key);
      else if (tray.empty && !tray.rfid) compartmentEmpty(key, unit, slot, pid);
      else compartmentUsed(key, unit, slot, tray, pid);
    }
  }

  /**
   * Compare the printer's report with the app's slots.
   * @param {Record<string, any>} summary processed report
   * @param {number} pid printer
   * @returns {void}
   */
  function amsOccupancySync(summary, pid) {
    if (!pid) return;
    if (!featOn('ams_import')) { for (const [k, v] of [...open]) if (v.pid === pid) open.delete(k); return; }
    for (const { ams, unit } of amsUnitPairs(summary, unitsOf(pid))) unitCheck(ams, unit, pid);
  }
  return amsOccupancySync;
}

/**
 * The part that shows the questions to the UI and carries out their answers.
 * @param {Record<string, any>} deps dependencies from the server
 * @param {Record<string, any>} shared shared helpers
 * @param {AmsQuestions} state shared state
 * @returns {{ amsOpen: () => Record<string, any>[], amsOpenSolve: (body: Record<string, any>) => { ok: true } }}
 */
function createAmsQueries(deps, shared, state) {
  const { db, getRow, HttpError, loadSlot, unloadSlot, effRemaining } = deps;
  const { since, open, answers } = state;

  /** Spool in this slot according to the app. @param {number} unitId @param {number} slot @returns {Record<string, any>|undefined} */
  const spoolImCompartment = (unitId, slot) => db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(unitId, slot);

  /**
   * Matching spools for a third-party spool: not empty, not in the AMS, material and color similar.
   * @param {Record<string, any>} entry question
   * @returns {Record<string, any>[]}
   */
  function suggestions(entry) {
    const material = String(entry.type || '').toUpperCase().replace(/[^A-Z]/g, '');
    return db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND ams_unit_id IS NULL").all()
      .filter(onShelf(shared.featOn('lent')))
      .map((s) => ({ s, dist: colorDistanceHex(spoolHex(s), entry.color), mat: String(s.material || '').toUpperCase().replace(/[^A-Z]/g, '') }))
      .filter((c) => !material || !c.mat || c.mat.includes(material) || material.includes(c.mat))
      .filter((c) => c.dist === null || c.dist < COLOR_SIMILAR_DISTANCE)
      .sort((a, b) => (a.dist ?? COLOR_SIMILAR_DISTANCE) - (b.dist ?? COLOR_SIMILAR_DISTANCE))
      .slice(0, SUGGESTIONS_MAX)
      .map(({ s }) => ({ id: s.id, manufacturer: s.manufacturer, material: s.material, color: s.color, color_hex: s.color_hex, remaining_g: effRemaining(s),
        location: s.location }));
  }

  /**
   * Prepare a question for the UI; null if it has resolved itself in the meantime.
   * @param {string} key slot
   * @param {Record<string, any>} entry question
   * @returns {Record<string, any>|null}
   */
  function prepare(key, entry) {
    const unit = getRow('ams_units', entry.unit_id);
    if (!unit) return null;
    const where = placeWithPrinter(db, unit.id, slotLabel(unit.name, unit.slots, entry.slot));
    const base = { key, kind: entry.kind, unit_id: unit.id, slot: entry.slot, where, since: entry.at };
    const spool = spoolImCompartment(unit.id, entry.slot);
    if (entry.kind === 'out') {
      if (!spool || spool.id !== entry.spool_id) return null;
      return { ...base, spool: { id: spool.id, manufacturer: spool.manufacturer, material: spool.material, color: spool.color, color_hex: spool.color_hex,
        remaining_g: effRemaining(spool), prev_location: spool.prev_location || null } };
    }
    if (spool) return null;
    return { ...base, type: entry.type, name: entry.name, color: entry.color, color_name: stockColorNames(db)(entry.color), remain: entry.remain, candidates: suggestions(entry) };
  }

  /**
   * Open questions (for the UI).
   * @returns {Record<string, any>[]}
   */
  function amsOpen() {
    const out = [];
    for (const [key, entry] of [...open]) {
      const item = prepare(key, entry);
      if (item) out.push(item); else open.delete(key);
    }
    return out;
  }

  /**
   * Carry out the answer to "spool out": into storage (with location), used up or "still inside".
   * @param {Record<string, any>} entry question
   * @param {string} key slot
   * @param {Record<string, any>} body action, location
   * @returns {void}
   */
  function outAnswer(entry, key, body) {
    const action = acceptValue('ams.action', body.action);
    if (action === 'stays') { answers.set(`out:${key}`, entry.spool_id); return; }
    if (action !== 'stock' && action !== 'empty') throw new HttpError(400, 'Unbekannte Antwort');
    unloadSlot({ unit_id: entry.unit_id, slot: entry.slot, action, location: action === 'stock' ? (body.location || null) : undefined });
  }

  /**
   * Carry out the answer to a third-party spool: put the chosen spool into the slot or reject.
   * @param {Record<string, any>} entry question
   * @param {Record<string, any>} body action, spool_id
   * @returns {void}
   */
  function newAnswer(entry, body) {
    if (body.action === 'nein') { answers.set(`new:${entry.unit_id}:${entry.slot}`, entry.sig); return; }
    if (acceptValue('ams.action', body.action) !== 'assign') throw new HttpError(400, 'Unbekannte Antwort');
    const spool = mustExist(getRow('spools', Number(body.spool_id)), 'Rolle nicht gefunden');
    loadSlot({ unit_id: entry.unit_id, slot: entry.slot, spool_id: spool.id, old_action: 'stock', lent_back: body.lent_back });
  }

  /**
   * Answer a question.
   * @param {{ key?: string, action?: string, location?: string, spool_id?: number }} body
   * @returns {{ ok: true }}
   */
  function amsOpenSolve(body) {
    const key = String(body.key || '');
    const entry = mustExist(open.get(key), 'Die Rückfrage gibt es nicht mehr');
    if (entry.kind === 'out') outAnswer(entry, key, body); else newAnswer(entry, body);
    open.delete(key);
    since.delete(`${entry.kind}:${key}`);
    return { ok: true };
  }

  return { amsOpen, amsOpenSolve };
}
