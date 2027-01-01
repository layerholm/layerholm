// "Undo" for spools: a change answers with the state before and after it (tracked), and POST spools/undo takes back only what still
// is as that change left it. A booking made meanwhile by another device, the printer, the bot or the scale stays.
import { followPlaceNames, withPlaceNumbers } from '../db/location-names.js';
import { HttpError } from '../http/http-error.js';
import { knownKind } from './own-kinds.js';
import { columnsOf, fitColumn } from '../util/stored-value.js';
import { spoolLabel } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {Record<string, any>} Snap one spool as far as an undo can write it back, plus `mark` (its bookings) */
/** @typedef {{ id: number, was: Snap, now: Snap }} SpoolChange */

const STATE = ['status', 'opened_at', 'emptied_at', 'remaining_g', 'sealed', 'unpacked_at', 'airtight_since', 'airtight_days', 'airtight_base',
  'missing_at', 'missing_prev'];
const LOAN = ['lent_to', 'lent_at', 'lent_until'];
const PLACE = ['location', 'prev_location', 'ams_unit_id', 'ams_slot', 'bin', 'bin_place', ...LOAN];
const FIELDS = [...STATE, ...PLACE, 'notes', 'dried_at', 'custom_kind'];
const MAX_ITEMS = 1000;
const MAX_LINES = 50;
/** Sources of the usage log that a change by hand writes */
const HAND = ['manual', 'empty'];
const HAND_SQL = `SELECT * FROM usage_log WHERE spool_id = ? AND source IN ('manual', 'empty') ORDER BY id`;
/** A drying entry made by "dried today" that nothing filled in since */
const DRY_PLAIN = "spool_id = ? AND source = 'manual' AND minutes IS NULL";
const MAX_TEXT = 200;

/** A spool as an undo sees it; null if it is gone. @param {Db} db @param {number} id @returns {Snap|null} */
function snapshot(db, id) {
  const row = db.prepare('SELECT * FROM spools WHERE id = ?').get(id);
  if (!row) return null;
  const log = /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS last, ROUND(TOTAL(delta_g), 2) AS sum FROM usage_log WHERE spool_id = ?').get(id));
  return { ...withPlaceNumbers(db, Object.fromEntries(FIELDS.map((f) => [f, row[f] ?? null]))), mark: `${log.n}:${log.last}:${log.sum}` };
}

/** Is one of these fields different? @param {Snap} a @param {Snap} b @param {string[]} fields @returns {boolean} */
const differs = (a, b, fields) => fields.some((f) => (a[f] ?? null) !== (b[f] ?? null));

/** The hand lines and drying entries of a spool before a change. @param {Db} db @param {number} id */
const records = (db, id) => ({ lines: /** @type {Snap[]} */ (db.prepare(HAND_SQL).all(id)),
  dried: new Set(db.prepare('SELECT id FROM dry_log WHERE spool_id = ?').all(id).map((r) => Number(r.id))) });

/**
 * What a change did to the logs: the lines it removed or shrank (to write back) and the ones it added (to remove). The two lists of the added
 * ones are always there, also empty: a page from before the update sends none, and then the logs stay as the step back writes them.
 * @param {Db} db
 * @param {number} id
 * @param {ReturnType<typeof records>} old
 * @returns {{ was: { log?: Snap[] }, now: { added: number[], dried: number[] } }}
 */
function logChange(db, id, old) {
  const fresh = records(db, id), kept = new Map(fresh.lines.map((l) => [l.id, l]));
  const log = old.lines.filter((l) => !kept.has(l.id) || kept.get(l.id)?.delta_g !== l.delta_g);
  const known = new Set(old.lines.map((l) => l.id)), added = fresh.lines.filter((l) => !known.has(l.id)).map((l) => Number(l.id));
  const dried = [...fresh.dried].filter((d) => !old.dried.has(d));
  return { was: log.length ? { log } : {}, now: { added, dried } };
}

/**
 * Run a change and report what it did to these spools.
 * @param {Db} db
 * @param {number[]} ids spools the change may touch
 * @param {() => any} change synchronous
 * @returns {{ result: any, undo: SpoolChange[] }}
 */
export function tracked(db, ids, change) {
  const before = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))].map((id) => ({ id, was: snapshot(db, id), old: records(db, id) }));
  const result = change();
  /** @type {SpoolChange[]} */
  const undo = [];
  for (const { id, was, old } of before) {
    const now = was && snapshot(db, id);
    if (!was || !now || !differs(was, now, FIELDS)) continue;
    const logs = logChange(db, id, old);
    undo.push({ id, was: { ...was, ...logs.was }, now: { ...now, ...logs.now } });
  }
  return { result, undo };
}

/**
 * A slot action (load, unload, answer to a slot question), with what it did to the spools if the app asks for it (`_undo`).
 * @param {Db} db
 * @param {Record<string, any>} body request
 * @param {(body: Record<string, any>) => Record<string, any>} act
 * @returns {Record<string, any>}
 */
export function slotTracked(db, body, act) {
  if (!body._undo) return act(body);
  const slotted = db.prepare('SELECT id FROM spools WHERE ams_unit_id IS NOT NULL').all().map((r) => Number(r.id));
  const { result, undo } = tracked(db, [...slotted, Number(body.spool_id)], () => act(body));
  return { ...result, undo };
}

/** The answer to a question about a slot, tracked like a slot action. @param {Db} db @param {any} assist @returns {(body: any) => Record<string, any>} */
export const amsOpenAnswerTracked = (db, assist) => (body) => slotTracked(db, body, (b) => assist.amsOpenSolve(b));

/** A step back that only fits the state the window showed (`_if_status`). @param {Record<string, any>|undefined} row @param {unknown} status */
export function refuseOtherStatus(row, status) {
  if (status && row && row.status !== status) throw new HttpError(409, 'Die Rolle hat sich inzwischen geändert. Lade die Seite neu');
}

/**
 * Which parts of a change can be taken back without losing anything done since.
 * @param {SpoolChange} item
 * @param {Snap} cur the spool now
 * @returns {{ state: boolean, place: boolean, dried: boolean, notes: boolean, kind: boolean, blocked: boolean, loaded: boolean }}
 */
function plan({ was, now }, cur) {
  const used = cur.mark !== now.mark;
  const touched = { state: differs(was, now, STATE), place: differs(was, now, PLACE), dried: differs(was, now, ['dried_at']), notes: differs(was, now, ['notes']),
    kind: differs(was, now, ['custom_kind']) };
  // a spool put into a slot since then stays opened and unpacked: "new" or shrink-wrapped cannot lie in the printer
  const loaded = touched.state && !!cur.ams_unit_id && differs(cur, now, PLACE) && differs(was, cur, ['ams_unit_id', 'ams_slot'])
    && ((was.status === 'new' && cur.status !== 'new') || (!!was.sealed && !cur.sealed));
  const stateLost = touched.state && (used || loaded || differs(cur, now, STATE));
  // a spool the printer printed from since stays where it is, as far as a slot is involved
  const printedThere = used && (was.ams_unit_id || now.ams_unit_id);
  const free = { state: !stateLost, place: !stateLost && !printedThere && !differs(cur, now, PLACE), dried: !differs(cur, now, ['dried_at']),
    notes: !stateLost && !differs(cur, now, ['notes']), kind: !differs(cur, now, ['custom_kind']) };
  const keys = /** @type {('state'|'place'|'dried'|'notes'|'kind')[]} */ (Object.keys(touched));
  const taken = /** @type {Record<'state'|'place'|'dried'|'notes'|'kind', boolean>} */ (Object.fromEntries(keys.map((k) => [k, touched[k] && free[k]])));
  return { ...taken, blocked: keys.some((k) => touched[k] && !free[k]), loaded };
}

/** A stored text from the request. @param {unknown} v @returns {string|null} */
const text = (v) => (v === null || v === undefined ? null : cutText(String(v), MAX_TEXT));

/** The values of state, drying, note and own kind to write back. @param {Snap} was @param {ReturnType<typeof plan>} p @returns {Snap} */
function oldValues(was, p) {
  const fields = [...(p.state ? STATE : []), ...(p.dried ? ['dried_at'] : []), ...(p.notes ? ['notes'] : []), ...(p.kind ? ['custom_kind'] : [])];
  return Object.fromEntries(fields.map((f) => [f, was[f] ?? null]));
}

/** @typedef {{ item: SpoolChange, cur: Snap, p: ReturnType<typeof plan> }} UndoEntry a change whose spool still exists */

/** Does the step back take the spool out of the slot it is in now? @param {UndoEntry} entry @returns {boolean} */
const leavesSlot = ({ item, p, cur }) => p.place && !!cur.ams_unit_id && differs(item.was, cur, ['ams_unit_id', 'ams_slot']);

/** Is this slot gone, because the unit was deleted or has fewer places now? @param {Db} db @param {number} unit @param {number|null} slot */
function slotGone(db, unit, slot) {
  const row = db.prepare('SELECT slots FROM ams_units WHERE id = ?').get(unit);
  return !row || Number(slot) > Number(row.slots);
}

/**
 * Put a spool back where it was: into its slot if that is free, otherwise to its storage place.
 * @param {{ db: Db, core: any, updateRecord: Function }} deps
 * @param {{ item: SpoolChange, p: ReturnType<typeof plan>, cur: Snap, moving: number[] }} entry moving: all rolls of this step back that go back
 * @returns {'slot'|'unit'|null} why it is not in its slot again
 */
function putBack({ db, core, updateRecord }, { item: { id, was }, cur, moving }) {
  const unit = Number(was.ams_unit_id) || null, slot = Number(was.ams_slot) || null;
  const stays = unit === cur.ams_unit_id && slot === cur.ams_slot;
  let lost = /** @type {'slot'|'unit'|null} */ (null);
  if (unit && !stays && slotGone(db, unit, slot)) lost = 'unit';
  else if (unit && !stays && db.prepare("SELECT 1 FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(unit, slot)) lost = 'slot';
  if (unit && !stays && !lost) core.loadSlot({ unit_id: unit, slot, spool_id: id, lent_back: true });
  if (!unit || lost) updateRecord('spools', id, { location: text(unit ? was.prev_location : was.location) });
  if (!lost) db.prepare('UPDATE spools SET prev_location = ? WHERE id = ?').run(text(was.prev_location), id);
  if (!unit) binBack(db, id, was, moving);
  db.prepare('UPDATE spools SET lent_to = ?, lent_at = ?, lent_until = ? WHERE id = ?').run(...LOAN.map((f) => text(was[f])), id);
  return lost;
}

/**
 * The compartment again, if the roll is back at its place and nobody took it since.
 * @param {Db} db
 * @param {number} id
 * @param {Snap} was
 * @param {number[]} moving rolls of the same step back, which leave it again
 */
function binBack(db, id, was, moving) {
  const bin = Number(was.bin) || 0, place = Number(was.bin_place) || 0;
  const fits = bin && db.prepare(`SELECT 1 FROM spools s JOIN locations l ON l.id = ? AND namekey(l.name) = namekey(s.location) WHERE s.id = ?
    AND l.bins >= ? AND NOT EXISTS (SELECT 1 FROM spools o WHERE o.bin_place = l.id AND o.bin = ? AND o.status <> 'empty'
      AND o.id NOT IN (SELECT value FROM json_each(?)))`)
    .get(place, id, bin, bin, JSON.stringify([id, ...moving]));
  db.prepare('UPDATE spools SET bin = ?, bin_place = ? WHERE id = ?').run(fits ? bin : null, fits ? place : null, id);
}

/** Is this a usage line of a hand change, safe to write back? @param {any} l */
const handLine = (l) => Number.isSafeInteger(l?.id) && HAND.includes(l.source) && /^\d{4}-\d{2}-\d{2}$/.test(l.date) && Number.isFinite(l.delta_g)
  && (l.remaining_after === null || Number.isFinite(l.remaining_after));
/** The ids of a list in the request. @param {unknown} v @returns {Set<number>} */
const idSet = (v) => new Set((Array.isArray(v) ? v.slice(0, MAX_LINES) : []).filter(Number.isSafeInteger));

/**
 * Write the usage log as it was before the change: the lines the change added go, the ones it removed or shrank come back with their day.
 * What writing the old values has logged meanwhile goes too.
 * @param {Db} db
 * @param {SpoolChange & { was: any, now: any }} item
 * @param {Snap[]} lines hand lines of the spool before the step back
 */
function logBack(db, { id, was, now }, lines) {
  const added = idSet(now.added), old = (Array.isArray(was.log) ? was.log.slice(0, MAX_LINES) : []).filter(handLine);
  const target = new Map([...lines.filter((l) => !added.has(Number(l.id))), ...old].map((l) => [l.id, l]));
  db.prepare("DELETE FROM usage_log WHERE spool_id = ? AND source IN ('manual', 'empty')").run(id);
  const taken = db.prepare('SELECT 1 FROM usage_log WHERE id = ?');
  const insert = db.prepare('INSERT INTO usage_log (id, spool_id, date, delta_g, remaining_after, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const l of target.values()) {
    if (!taken.get(l.id)) insert.run(l.id, id, l.date, l.delta_g, l.remaining_after, l.source, fitColumn('TEXT', 'created_at', l.created_at) ?? new Date().toISOString());
  }
}

/** The status rules fill fields of their own on a change of status (what a spool had before "used up"): write the old state exactly. */
function stateBack(/** @type {Db} */ db, /** @type {SpoolChange} */ { id, was }) {
  db.prepare(`UPDATE spools SET ${STATE.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`).run(...STATE.map((f) => was[f] ?? null), id);
}

/** Write state, drying date and note back; the logs follow. @param {{ db: Db, updateRecord: Function }} deps @param {UndoEntry} entry */
function writeBack({ db, updateRecord }, { item, p }) {
  const values = oldValues(item.was, p);
  if (!Object.keys(values).length) return;
  if (values.custom_kind) values.custom_kind = knownKind(db, values.custom_kind); // deleted meanwhile: none
  const lines = /** @type {Snap[]} */ (db.prepare(HAND_SQL).all(item.id));
  updateRecord('spools', item.id, { ...values, _drylog: true });
  if (p.state) stateBack(db, item);
  if (p.state && Array.isArray(/** @type {any} */ (item.now).added)) logBack(db, item, lines);
  const drop = db.prepare(`DELETE FROM dry_log WHERE id = ? AND ${DRY_PLAIN}`);
  if (p.dried) for (const d of idSet(/** @type {any} */ (item.now).dried)) drop.run(d, item.id);
}

/** The old state from the request, each field as its column may hold it. @param {Snap} was @param {ReturnType<typeof columnsOf>} columns @returns {Snap} */
const fitting = (was, columns) => ({ ...was, ...Object.fromEntries(FIELDS.filter((f) => f in was).map((f) => [f, fitColumn(columns.get(f)?.type ?? 'TEXT', f, was[f])])) });

/** The entries of the request, each with the spool as it is now. @param {Db} db @param {unknown} items */
function readItems(db, items) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) throw new HttpError(400, 'Liste der Rollen fehlt (höchstens 1000)');
  const columns = columnsOf(db, 'spools');
  return items.map((item) => {
    const id = Number(item?.id);
    if (!Number.isSafeInteger(id) || id <= 0 || !item.was || !item.now) throw new HttpError(400, 'Ungültiger Eintrag');
    const cur = snapshot(db, id), was = fitting(followPlaceNames(db, item.was), columns), now = followPlaceNames(db, item.now);
    return { item: { id, was, now }, cur, p: cur ? plan({ id, was, now }, cur) : null };
  });
}

/**
 * Take changes back as far as nothing gets lost.
 * @param {{ db: Db, core: any, updateRecord: Function, getRow: Function }} deps
 * @param {unknown} items SpoolChange[] as the changes answered them
 * @returns {{ restored: number, kept: { label: string, why: 'changed'|'loaded'|'slot'|'unit'|'gone' }[] }}
 */
export function undoSpools(deps, items) {
  const { db, core, getRow } = deps;
  const entries = readItems(db, items), todo = /** @type {UndoEntry[]} */ (entries.filter((e) => e.p));
  /** Name of a spool for the notice. @param {{ item: SpoolChange, cur: Snap|null }} e @param {'changed'|'loaded'|'slot'|'unit'|'gone'} why */
  const keep = (e, why) => ({ label: e.cur ? spoolLabel(getRow('spools', e.item.id)) : `#${e.item.id}`, why });
  const kept = [...entries.filter((e) => !e.p).map((e) => keep(e, 'gone')), ...todo.filter((e) => e.p.blocked).map((e) => keep(e, e.p.loaded ? 'loaded' : 'changed'))];
  // first out of the slots, so that the one that lay there before finds it free
  for (const e of todo.filter(leavesSlot)) core.unloadSlot({ unit_id: e.cur.ams_unit_id, slot: e.cur.ams_slot, action: 'stock', location: text(e.item.was.location) });
  for (const e of todo) writeBack(deps, e);
  const moving = todo.filter((x) => x.p.place).map((x) => x.item.id); // swapped rolls go back one after the other
  for (const e of todo.filter((x) => x.p.place)) {
    const why = putBack(deps, { ...e, moving, cur: /** @type {Snap} */ (snapshot(db, e.item.id)) });
    if (why) kept.push(keep(e, why));
  }
  return { restored: todo.filter((e) => e.p.state || e.p.place || e.p.dried || e.p.notes || e.p.kind).length, kept };
}

/**
 * The two writes of the routes that know about "Undo": a change that reports what it did, and the step back.
 * @param {{ db: Db, send: Function, readBody: Function, transaction: (fn: () => any) => any, updateRecord: Function, getRow: Function, fetchCore: () => any }} deps
 */
export function createSpoolWrites({ db, send, readBody, transaction, updateRecord, getRow, fetchCore }) {
  /** Change a record; a spool change that asks for it (`_undo`) also answers what it did. @param {string} resource @param {number} id @param {any} body */
  function saveRow(resource, id, body) {
    if (resource === 'spools') refuseOtherStatus(getRow(resource, id), body?._if_status);
    if (resource !== 'spools' || !body?._undo) return updateRecord(resource, id, body);
    const { result, undo } = tracked(db, [id, Number(body.swap_with) || 0], () => updateRecord(resource, id, body));
    return { ...result, undo };
  }
  /** POST spools/undo { items }: take changes back as far as nothing done since gets lost. @param {any} req @param {any} res */
  async function handleSpoolUndo(req, res) {
    const { items } = await readBody(req);
    send(res, 200, transaction(() => undoSpools({ db, core: fetchCore(), updateRecord, getRow }, items)));
  }
  return { saveRow, handleSpoolUndo };
}
