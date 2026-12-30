// Who sits where: one nozzle per slot of a printer, changing a nozzle in one step ("Düse wechseln") and the undo of it.
//  - A slot is printer + tool slot; on a slot with a nozzle changer (H2C) also the compartment. Without a slot number
//    ("kein fester Platz") or without a compartment on a changer slot nothing counts as occupied.
//  - Changes made by hand (edit, status, create, goods receipt, API) that put a second nozzle on a slot are answered with
//    409; the field occupant_to (stock, defective, discarded) says where the one sitting there goes.
//  - The automatic hotend detection writes directly; what a user changed here wins over it (lib/printers/hotend-hold.js).
import crypto from 'node:crypto';
import { HttpError, mustExist } from '../http/http-error.js';
import { today } from '../util/util.js';
import { followPlaceNames, withPlaceNumbers } from '../db/location-names.js';
import { toolPlaces } from './hotend-slot.js';
import { createHotendHolds } from './hotend-hold.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow */

/** Answers to "where does it go?" -> new status */
export const WHEREABOUTS = { stock: 'stock', defective: 'defective', discarded: 'retired' };
const PLACE_FIELDS = ['printer_id', 'tool_slot', 'changer', 'slot_compartment'];
/** Everything a swap or a "put away" changes; the undo restores exactly these */
const UNDO_FIELDS = ['status', 'retired_at', ...PLACE_FIELDS, 'missing', 'location'];
const UNDO_KEPT = 20;
const CHANGED = 'Inzwischen hat sich etwas geändert. Nichts wurde geändert.';

/** Note how an installed hotend with serial number looks before a change by hand. @param {Db} db @param {DbRow} row @returns {void} */
function rememberForDetection(db, row) {
  if (row.status === 'installed' && row.serial) createHotendHolds(db).beforeHand(row.serial, row);
}

/**
 * Move a nozzle out of the printer: stock, defective or discarded. It stays assigned to its printer (only slot, changer and
 * compartment are cleared); one taken out of the only printer without an assignment gets that printer.
 * @param {Db} db
 * @param {DbRow} row nozzle as it is now
 * @param {string} answer key of WHEREABOUTS
 * @param {string|null} [location] new storage place for "stock" (undefined = keep)
 * @returns {void}
 */
export function putAway(db, row, answer, location) {
  rememberForDetection(db, row);
  const status = WHEREABOUTS[answer];
  const printer = row.printer_id ?? (row.status === 'installed' ? printersInUse(db).solo : null);
  db.prepare('UPDATE hotends SET status = ?, retired_at = ?, tool_slot = NULL, changer = 0, slot_compartment = NULL, missing = NULL, printer_id = ? WHERE id = ?')
    .run(status, status === 'stock' ? null : row.retired_at || today(), printer, row.id);
  if (status === 'stock' && location !== undefined) db.prepare('UPDATE hotends SET location = ? WHERE id = ?').run(String(location || '').trim() || null, row.id);
}

/** Printers in operation: a nozzle without printer belongs to the only one. @type {(db: Db) => { count: number, solo: number|null }} */
function printersInUse(db) {
  const rows = db.prepare('SELECT id FROM printers WHERE active = 1').all();
  return { count: rows.length, solo: rows.length === 1 ? Number(rows[0].id) : null };
}

/** Does this slot of the printer have a nozzle changer (by model)? @type {(db: Db, printerId: number|null, slot: number) => boolean} */
function changerSlot(db, printerId, slot) {
  const printer = printerId === null ? null : db.prepare('SELECT model FROM printers WHERE id = ?').get(printerId);
  return !!printer && (toolPlaces(printer.model, null, slot + 1)[slot]?.compartments || 0) > 0;
}

/**
 * Installed nozzles that sit where `place` says.
 * @param {Db} db
 * @param {DbRow} place printer_id, tool_slot, changer, slot_compartment
 * @param {number} [except] nozzle that is not counted (the one being moved)
 * @returns {DbRow[]}
 */
export function occupantsOf(db, place, except = 0) {
  if (place.tool_slot === null || place.tool_slot === undefined) return [];
  const printers = printersInUse(db), printer = place.printer_id ?? printers.solo;
  if (printer === null && printers.count > 1) return []; // several printers and none entered: unknown, no question
  const rows = db.prepare("SELECT * FROM hotends WHERE status = 'installed' AND tool_slot = ? AND id <> ? ORDER BY id").all(place.tool_slot, except);
  const changer = changerSlot(db, printer, Number(place.tool_slot));
  return rows.filter((row) => (row.printer_id ?? printers.solo) === printer && (!(changer || place.changer || row.changer)
    || (place.slot_compartment !== null && place.slot_compartment !== undefined && Number(row.slot_compartment) === Number(place.slot_compartment))));
}

/**
 * Groups of nozzles that the app has on the same slot (to show and to solve them; nothing is changed by itself).
 * @param {Db} db
 * @returns {number[][]} ids per occupied slot with more than one nozzle
 */
export function doubledSlots(db) {
  const groups = new Map();
  for (const row of db.prepare("SELECT * FROM hotends WHERE status = 'installed' ORDER BY id").all()) {
    const ids = [Number(row.id), ...occupantsOf(db, row, row.id).map((r) => Number(r.id))].sort((a, b) => a - b);
    if (ids.length > 1) groups.set(ids.join(), ids);
  }
  return [...groups.values()];
}

/** Name of a nozzle in a message. @type {(h: DbRow) => string} */
const label = (h) => [h.name, h.size ? `${String(h.size).replace('.', ',')} mm` : '', h.serial ? `SN ${h.serial}` : ''].filter(Boolean).join(' · ');

/** 409 for an occupied slot, with the nozzles sitting there. @type {(others: DbRow[]) => HttpError} */
function occupiedError(others) {
  const text = `Dort sitzt laut App schon „${others.map(label).join('“ und „')}“. Wohin damit? Schicke occupant_to mit: stock, defective oder discarded.`;
  return Object.assign(new HttpError(409, text), { occupied: others.map((o) => ({ id: o.id, name: o.name, size: o.size, serial: o.serial, printer_id: o.printer_id })) });
}

/** Does this change put the nozzle onto a slot it was not on before? @type {(old: DbRow, now: DbRow) => boolean} */
const movesIn = (old, now) => old.status !== 'installed' || PLACE_FIELDS.some((k) => Number(old[k] ?? -1) !== Number(now[k] ?? -1));

/**
 * Before a nozzle is saved as installed (call inside the transaction of the write): if its slot is taken, put the old one
 * away as answered, or refuse with 409.
 * @param {Db} db
 * @param {DbRow} rec change or new record (cleaned, status rules applied)
 * @param {DbRow} existing record before ({} for a new one)
 * @param {unknown} answer field occupant_to of the request
 * @returns {void}
 */
export function claimSlot(db, rec, existing, answer) {
  rememberForDetection(db, existing);
  const now = { ...existing, ...rec };
  if (now.status !== 'installed' || !movesIn(existing, now)) return;
  const others = occupantsOf(db, now, existing.id || 0);
  if (!others.length) return;
  if (!answer) throw occupiedError(others);
  if (!Object.hasOwn(WHEREABOUTS, String(answer))) throw new HttpError(400, 'occupant_to: stock, defective oder discarded');
  for (const other of others) putAway(db, other, String(answer));
}

/** The undo fields of a nozzle. @type {(db: Db, id: number) => DbRow} */
const snapshot = (db, id) => {
  const row = db.prepare('SELECT * FROM hotends WHERE id = ?').get(id);
  return row ? withPlaceNumbers(db, { id, ...Object.fromEntries(UNDO_FIELDS.map((k) => [k, row[k]])) }) : { id };
};
/** Equal in all undo fields? @type {(a: DbRow, b: DbRow) => boolean} */
const unchanged = (a, b) => UNDO_FIELDS.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Refuse when the nozzle to take out is no longer where the window showed it. @type {(old: DbRow, expect?: DbRow) => void} */
function checkStillThere(old, expect) {
  const moved = expect && PLACE_FIELDS.some((k) => (old[k] ?? null) !== (expect[k] ?? null));
  if (old.status !== 'installed' || moved) throw new HttpError(409, `„${label(old)}“ sitzt nicht mehr an diesem Platz. ${CHANGED}`);
}

/** The new nozzle from stock, or null when only the old one is taken out. @type {(db: Db, id: unknown, old: DbRow) => DbRow|null} */
function fromStock(db, id, old) {
  if (id === null || id === undefined || id === '') return null;
  const next = mustExist(db.prepare('SELECT * FROM hotends WHERE id = ?').get(Number(id)), 'Die neue Düse gibt es nicht mehr');
  if (next.status !== 'stock' || next.id === old.id) throw new HttpError(409, `„${label(next)}“ ist nicht mehr im Lager. ${CHANGED}`);
  return next;
}

/** Put the new nozzle where the old one was. @type {(db: Db, next: DbRow, old: DbRow) => void} */
function moveIn(db, next, old) {
  db.prepare(`UPDATE hotends SET status = 'installed', retired_at = NULL, missing = NULL, printer_id = ?, tool_slot = ?, changer = ?, slot_compartment = ?
    WHERE id = ?`).run(old.printer_id, old.tool_slot, old.changer, old.slot_compartment, next.id);
}

/**
 * Change nozzles in one transaction and remember how to take it back.
 * @param {{ db: Db, transaction: (fn: () => any) => any }} deps
 * @returns {{ swap: (id: number, body: Record<string, any>) => { old: DbRow, fresh: DbRow|null, token: string },
 *   undo: (token: string) => void }}
 */
export function createHotendSwap({ db, transaction }) {
  /** @type {Map<string, { before: DbRow[], after: DbRow[] }>} only in memory: after a restart there is no undo */
  const kept = new Map(), run = crypto.randomUUID(); // a token starts with the run it was made in
  /** The nozzle with its number, 404 if gone. @type {(id: number) => DbRow} */
  const row = (id) => mustExist(db.prepare('SELECT * FROM hotends WHERE id = ?').get(id), 'Die Düse gibt es nicht mehr');

  /**
   * Take nozzle `id` out (body.old_to, body.old_location) and put body.with from stock in its place (empty = slot stays free).
   * @param {number} id nozzle in the printer
   * @param {Record<string, any>} body { with, old_to, old_location, expect }
   * @returns {{ old: DbRow, fresh: DbRow|null, token: string }}
   */
  function swap(id, body) {
    if (!Object.hasOwn(WHEREABOUTS, String(body.old_to))) throw new HttpError(400, 'old_to: stock, defective oder discarded');
    return transaction(() => {
      const old = row(id);
      checkStillThere(old, body.expect);
      const next = fromStock(db, body.with, old);
      const ids = next ? [old.id, next.id] : [old.id];
      const before = ids.map((i) => snapshot(db, i));
      putAway(db, old, body.old_to, body.old_location);
      if (next) moveIn(db, next, old);
      const token = remember(before, ids.map((i) => snapshot(db, i)));
      return { old: row(old.id), fresh: next ? row(next.id) : null, token };
    });
  }

  /** Keep the latest changes for "undo". @type {(before: DbRow[], after: DbRow[]) => string} */
  function remember(before, after) {
    const token = `${run}.${crypto.randomUUID()}`;
    kept.set(token, { before, after });
    if (kept.size > UNDO_KEPT) kept.delete(kept.keys().next().value);
    return token;
  }

  /**
   * Restore the state before a swap; refused if one of the nozzles changed since, or another one took the slot.
   * @param {string} token from swap()
   * @returns {void}
   */
  function undo(token) {
    const found = kept.get(token), follow = (/** @type {DbRow} */ state) => followPlaceNames(db, state);
    const entry = found && { before: found.before.map(follow), after: found.after.map(follow) };
    const refused = 'Rückgängig geht nicht mehr: Inzwischen wurde etwas geändert. Nichts wurde geändert.';
    if (!entry) {
      const why = token.startsWith(`${run}.`) ? 'Dieser Wechsel liegt zu weit zurück oder ist schon zurückgenommen.' : 'Die App wurde inzwischen neu gestartet.';
      throw new HttpError(409, `Rückgängig geht nicht mehr: ${why} Nichts wurde geändert.`);
    }
    transaction(() => {
      if (!entry.after.every((a) => unchanged(a, snapshot(db, a.id)))) throw new HttpError(409, refused);
      const back = entry.before.filter((b) => b.status === 'installed');
      if (back.some((b) => occupantsOf(db, b).some((o) => !entry.before.some((x) => x.id === o.id)))) throw new HttpError(409, refused);
      const set = UNDO_FIELDS.map((k) => `${k} = ?`).join(', ');
      for (const b of entry.before) db.prepare(`UPDATE hotends SET ${set} WHERE id = ?`).run(...UNDO_FIELDS.map((k) => b[k]), b.id);
    });
    kept.delete(token);
  }

  return { swap, undo };
}

/**
 * Routes of the nozzle change: GET hotends/doubles (slots with more than one nozzle), POST hotends/<id>/swap,
 * POST hotends/<id>/swap-undo { token }. POSTs not for "view only" (lib/auth/auth.js).
 * @param {{ db: Db, transaction: (fn: () => any) => any, readBody: Function, reply: Function, logEvent: Function }} core
 * @returns {(route: import('../core/types.js').ApiRoute) => Promise<boolean>}
 */
export function createHotendPlaceRoutes({ db, transaction, readBody, reply, logEvent }) {
  const { swap, undo } = createHotendSwap({ db, transaction });
  /** GET doubles, POST swap and swap-undo. @param {import('../core/types.js').ApiRoute} route @returns {Promise<boolean>} */
  return async function hotendPlaceRoutes({ req, res, method, action, sub, numericId: id }) {
    if (method === 'GET' && action === 'doubles') return reply(res, 200, doubledSlots(db));
    if (method !== 'POST' || !id || (sub !== 'swap' && sub !== 'swap-undo')) return false;
    const body = await readBody(req), user = req.me?.name || null;
    if (sub === 'swap-undo') {
      undo(String(body.token || ''));
      logEvent('info', 'hotends', `Düsenwechsel rückgängig (#${id})`, user);
      return reply(res, 200, { ok: true });
    }
    const done = swap(id, body);
    logEvent('info', 'hotends', `Düse „${done.old.name}“ (#${id}) herausgenommen${done.fresh ? `, „${done.fresh.name}“ (#${done.fresh.id}) eingebaut` : ''}`, user);
    return reply(res, 200, done);
  };
}
