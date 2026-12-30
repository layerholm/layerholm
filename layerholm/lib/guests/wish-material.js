// The workshop edits the parts list of an accepted wish (owner request 15.12.): rows with quantity, material, colour and state (open/printed). It changes rows,
// splits one (4× PLA white → 2× PLA white + 2× PETG red) and adds rows (reprint) until the wish is handed over, also after "printed" (an open row takes the wish
// back to "angenommen"). The sum of the rows is the quantity of the wish, the first row is the short form (material/colour) of the wish itself.
// A change goes to the wish itself (the guest sees the workshop's version from the acceptance on, gateway-wish-send.js versionFrom and parts), to the project made
// from the wish (only while nothing is printed there), to the reminder entries in the queue (one per row) and into the message history as an entry of art
// "aenderung" with the changed lines and an optional note. The history entry is the carrier to the guest: no second channel (App → gateway only, via the sync).
import { readText, nowIso } from '../core/input-values.js';
import { MAX_COLOR, MAX_MATERIAL } from './wish-guest.js';
import { entriesRemove, entryFollow, rowsSave } from './wish-parts-queue.js';
import { messageSave, FROM_WORKSHOP } from './wish-history.js';
import { DELETED_NAME } from '../gateway/gateway-guest-delete.js';
import { mustExist } from '../http/http-error.js';
import { projectFinish, projectReopen } from './wish-state.js';
import { pickupTakeBack } from '../gateway/gateway-pickup.js';
import { PARTS_MAX, TOTAL_MAX, nothingPrinted, partsLoad, changeLines, changeLinesText, partsColorLines, openOf, givenForget } from './wish-parts.js';

/** Longest note of the workshop for the guest (like the reason when a wish is declined) */
export const NOTE_MAX = 500;
/** art of the history entry */
export const CHANGE_KIND = 'change';
const HEX_RE = /^#[0-9a-f]{6}$/i;
/** Only a wish in these states can be changed: before, the guest edits it himself; after the handover it is over (a printed wish takes new rows back to "accepted") */
export const CHANGEABLE = ['accepted', 'printed'];

/**
 * Text of the history entry: the changed lines, then the optional note of the workshop.
 * @param {string[]} lines from changeLines
 * @param {string|null} note
 * @returns {string} empty without lines (then there is no entry)
 */
export function changeText(lines, note) {
  const text = changeLinesText(lines);
  return text ? `${text}${note ? `\nNotiz der Werkstatt: ${note}` : ''}` : '';
}

/**
 * Quantity of a row from the request: a whole number from 1 to 99 (a number or a text with digits).
 * @param {unknown} value
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {number}
 */
function rowQty(value, HttpError) {
  const n = typeof value === 'number' ? value : /^\d{1,3}$/.test(String(value ?? '').trim()) ? Number(String(value).trim()) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > TOTAL_MAX) throw new HttpError(400, `Anzahl je Zeile als ganze Zahl von 1 bis ${TOTAL_MAX} angeben`);
  return n;
}

/**
 * Rows of the request checked: at most PARTS_MAX, known and unique numbers, quantity, material, colour (the code only with a colour), the sum at most TOTAL_MAX.
 * @param {unknown} list
 * @param {Set<number>} known numbers of the rows the wish has
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {Array<{ id: number|null, qty: number, material: string|null, color: string|null, color_hex: string|null, done?: boolean }>}
 */
export function rowsCheck(list, known, HttpError) {
  if (!Array.isArray(list) || !list.length || list.length > PARTS_MAX) throw new HttpError(400, `Die Liste braucht 1 bis ${PARTS_MAX} Zeilen`);
  const used = new Set();
  const rows = list.map((r) => {
    const o = r && typeof r === 'object' ? r : {};
    const id = o.id === undefined || o.id === null ? null : Number(o.id);
    if (id !== null && (!known.has(id) || used.has(id))) throw new HttpError(400, 'Zeile unbekannt oder doppelt');
    if (id !== null) used.add(id);
    const color = readText(o.color, MAX_COLOR);
    const hex = HEX_RE.test(String(o.color_hex || '')) ? String(o.color_hex).toLowerCase() : null;
    return { id, qty: rowQty(o.qty, HttpError), material: readText(o.material, MAX_MATERIAL), color, color_hex: color ? hex : null,
      ...(typeof o.done === 'boolean' ? { done: o.done } : {}) };
  });
  if (rows.reduce((sum, r) => sum + r.qty, 0) > TOTAL_MAX) throw new HttpError(400, `Zusammen höchstens ${TOTAL_MAX} Teile`);
  return rows;
}

/**
 * The row as it was before the change: by number; a wish without stored rows has one derived row (no number) that the first row of the request stands for.
 * @param {import('./wish-parts.js').WishPart[]} before
 * @param {{ id: number|null }} row
 * @param {number} index
 * @returns {import('./wish-parts.js').WishPart|undefined}
 */
function previous(before, row, index) {
  if (before[0] && before[0].id === null) return index === 0 ? before[0] : undefined;
  return before.find((o) => o.id !== null && o.id === row.id);
}

/**
 * Printed quantity of a row after the change: a tick sets all, a removed tick takes a fully printed row back to none (a part-printed one keeps its count),
 * no statement keeps what was there, never more than the row has.
 * @param {{ qty: number, done?: boolean }} row
 * @param {import('./wish-parts.js').WishPart|null|undefined} old
 * @returns {number}
 */
function doneAfter(row, old) {
  const before = old ? old.done_qty : 0;
  if (row.done === true) return row.qty;
  if (row.done === false) return old && before >= old.qty ? 0 : Math.min(before, row.qty);
  return Math.min(before, row.qty);
}

/**
 * Pieces given up after a change: a tick says "all printed" again, a smaller row needs that many fewer.
 * @param {{ qty: number, done?: boolean }} row
 * @param {import('./wish-parts.js').WishPart|null|undefined} old
 * @returns {number}
 */
function givenAfter(row, old) {
  if (!old || row.done === true) return 0;
  return Math.max(0, old.given_up - Math.max(0, old.qty - row.qty));
}

/**
 * Signature of a list for "did anything change": order, quantity, material, colour, printed. The colour code alone does not count (as before).
 * @param {Array<{ qty: number, material: string|null, color: string|null, done_qty: number }>} rows
 * @returns {string}
 */
const signature = (rows) => JSON.stringify(rows.map((r) => [r.qty, r.material || null, r.color || null, r.done_qty]));

/**
 * Mark of the parts list a window showed: a change or tick from an older list is refused.
 * @param {import('./wish-parts.js').WishPart[]} rows
 * @returns {string}
 */
export const partsMark = (rows) => signature(rows);
const PARTS_CHANGED = 'Die Teile haben sich inzwischen geändert. Nichts wurde geändert. Lies die neue Liste und entscheide dann.';

/**
 * Change of the parts list of an accepted wish.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, transaction: <T>(fn: () => T) => T,
 *   wishById: (id: number) => Record<string, any>|undefined, wishPublic: (wish: Record<string, any>) => object }} deps
 * @returns {{ handle: (id: number, body: Record<string, any>) => object }}
 */
export function createWishMaterial({ db, HttpError, transaction, wishById, wishPublic }) {
  /**
   * Project made from the wish follows, as long as nothing is printed there: its colour lines are replaced by the new ones (or added); otherwise only a hint.
   * @param {Record<string, any>} wish wish before the change
   * @param {Record<string, any>} after wish after the change
   * @param {import('./wish-parts.js').WishPart[]} before
   * @param {import('./wish-parts.js').WishPart[]} rows
   * @returns {'updated'|'already_printed'|null} null: no project
   */
  function projectFollow(wish, after, before, rows) {
    const project = wish.project_id ? db.prepare('SELECT id, notes, quote_qty FROM projects WHERE id = ?').get(wish.project_id) : null;
    if (!project) return null;
    if (Number(db.prepare('SELECT COUNT(*) AS n FROM prints WHERE project_id = ?').get(project.id)?.n) > 0) return 'already_printed';
    const old = partsColorLines(before, wish), fresh = partsColorLines(rows, after);
    const lines = (project.notes ? String(project.notes).split('\n') : []);
    const at = old.length ? lines.indexOf(old[0]) : -1;
    const rest = lines.filter((z) => !old.includes(z));
    rest.splice(at >= 0 ? Math.min(at, rest.length) : rest.length, 0, ...fresh);
    const oldTotal = before.reduce((sum, r) => sum + r.qty, 0), total = Number(after.qty);
    const quote = Number(project.quote_qty) === oldTotal || (project.quote_qty == null && oldTotal === 1) ? (total > 1 ? total : null) : project.quote_qty;
    db.prepare('UPDATE projects SET notes = ?, quote_qty = ? WHERE id = ?').run(rest.join('\n') || null, quote ?? null, project.id);
    return 'updated';
  }
  /**
   * Rows of the request as full rows: number kept or new, position, printed quantity, and "reprint" for a row added to an already printed wish.
   * @param {Record<string, any>} wish
   * @param {import('./wish-parts.js').WishPart[]} before
   * @param {ReturnType<typeof rowsCheck>} input
   * @returns {import('./wish-parts.js').WishPart[]}
   */
  function rowsFrom(wish, before, input) {
    return input.map((r, i) => {
      const o = previous(before, r, i);
      return { id: r.id, qty: r.qty, material: r.material, color: r.color, color_hex: r.color_hex, position: i,
        done_qty: o || r.done ? doneAfter(r, o) : 0, reprint: o ? o.reprint : Number(wish.status === 'printed'), given_up: givenAfter(r, o) };
    });
  }
  /**
   * State of the wish after the change: all rows printed → printed; an open row on a printed wish → accepted again.
   * @param {Record<string, any>} wish
   * @param {import('./wish-parts.js').WishPart[]} rows
   * @returns {string}
   */
  function statusAfter(wish, rows) {
    const all = rows.every((r) => openOf(r) === 0) && !nothingPrinted(rows);
    if (wish.status === 'accepted' && all) return 'printed';
    return wish.status === 'printed' && !all ? 'accepted' : wish.status;
  }
  /**
   * Write the change in one go: rows, wish (quantity = sum, first row as short form, state), queue, history entry, project.
   * @param {Record<string, any>} wish row before the change
   * @param {import('./wish-parts.js').WishPart[]} before
   * @param {import('./wish-parts.js').WishPart[]} rows
   * @param {string|null} note
   * @returns {'updated'|'already_printed'|null}
   */
  function commit(wish, before, rows, note) {
    const status = statusAfter(wish, rows), first = rows[0];
    const after = { ...wish, qty: rows.reduce((sum, r) => sum + r.qty, 0), material: first.material, color: first.color, color_hex: first.color_hex, status };
    return transaction(() => {
      rowsSave(db, wish.id, before, rows);
      db.prepare('UPDATE wishes SET qty = ?, material = ?, color = ?, color_hex = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(after.qty, after.material, after.color, after.color_hex, status, nowIso(), wish.id);
      entriesRemove(db, wish.id, before, rows);
      rows.forEach((r, i) => entryFollow(db, wish, r, i, previous(before, r, i)));
      if (status === 'printed') db.prepare('UPDATE planned_prints SET done = 1 WHERE wish_id = ? AND COALESCE(done, 0) = 0').run(wish.id);
      // a deleted guest is not reachable any more: no entry for him
      const text = changeText(changeLines(before, rows), note);
      if (text && wish.user_name !== DELETED_NAME) messageSave(db, wish.id, FROM_WORKSHOP, text, nowIso(), CHANGE_KIND);
      if (status === 'printed' && wish.status !== 'printed') projectFinish(db, wish.id);
      // reset without a reprint (an existing row is open again): the project goes back; a reprint row keeps it at "fertig" and the card shows the hint
      if (status === 'accepted' && wish.status === 'printed' && !rows.some((r) => r.reprint && openOf(r) > 0)) projectReopen(db, wish.id);
      if (status !== 'printed') pickupTakeBack(db, wish); // open pieces: the workshop says anew when it can be picked up
      return projectFollow(wish, after, before, rows);
    });
  }
  /**
   * The request as a list of rows: the new list, or (older form: material, colour, colour code) the first row with new material and colour.
   * @param {Record<string, any>} body
   * @param {import('./wish-parts.js').WishPart[]} before
   * @returns {ReturnType<typeof rowsCheck>}
   */
  function listFrom(body, before) {
    const known = new Set(before.map((r) => r.id).filter((id) => id !== null).map(Number));
    if (Array.isArray(body.parts)) return rowsCheck(body.parts, known, HttpError);
    const rows = rowsCheck(before.map((r) => ({ id: r.id, qty: r.qty })), known, HttpError);
    rows[0] = { ...rows[0], material: readText(body.material, MAX_MATERIAL), color: readText(body.color, MAX_COLOR),
      color_hex: readText(body.color, MAX_COLOR) && HEX_RE.test(String(body.color_hex || '')) ? String(body.color_hex).toLowerCase() : null };
    return rows;
  }
  /** Wish for a change: it must exist and be in a changeable state. @param {number} id @returns {Record<string, any>} */
  function changeable(id) {
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    if (!CHANGEABLE.includes(wish.status)) throw new HttpError(400, 'Die Teile lassen sich nur bei einem angenommenen oder gedruckten Wunsch ändern, der noch nicht abgeholt ist');
    return wish;
  }
  /**
   * Change the parts list of a wish; project_material says what happened to the project (null: none).
   * @param {number} id
   * @param {Record<string, any>} body { parts: [{ id?, qty, material, color, color_hex?, done? }], note? } or (older) { material, color, color_hex?, note? }
   * @returns {object} the wish as the app shows it
   */
  function change(id, body) {
    const wish = changeable(id), before = partsLoad(db, wish);
    const rows = rowsFrom(wish, before, listFrom(body, before));
    if (signature(rows) === signature(before)) throw new HttpError(400, 'Die Teile sind schon so eingetragen');
    const project = commit(wish, before, rows, readText(body.note, NOTE_MAX));
    return { ...wishPublic(/** @type {Record<string, any>} */ (wishById(id))), project_material: project };
  }
  /**
   * Mark one row or all rows as printed; when every row is printed the wish is printed.
   * @param {number} id
   * @param {unknown} which number of the row or 'all'
   * @returns {object} the wish as the app shows it
   */
  function mark(id, which) {
    const wish = changeable(id), before = partsLoad(db, wish);
    if (wish.status !== 'accepted') throw new HttpError(400, 'Nur bei einem angenommenen Wunsch lässt sich etwas als gedruckt markieren');
    if (which !== 'all' && !before.some((r) => r.id !== null && r.id === Number(which))) throw new HttpError(400, 'Zeile unbekannt');
    const rows = before.map((r) => (which === 'all' || r.id === Number(which) ? { ...r, done_qty: r.qty, given_up: 0 } : r));
    if (signature(rows) === signature(before)) throw new HttpError(400, 'Schon als gedruckt markiert');
    for (const r of rows) if (which === 'all' || r.id === Number(which)) givenForget(db, Number(r.id));
    commit(wish, before, rows, null);
    return wishPublic(/** @type {Record<string, any>} */ (wishById(id)));
  }
  /**
   * One entry for the route: {mark: row|'all'} marks printed, anything else changes the list.
   * @param {number} id
   * @param {Record<string, any>} body
   * @returns {object}
   */
  const handle = (id, body) => {
    if (body.parts_mark !== undefined && body.parts_mark !== partsMark(partsLoad(db, changeable(id)))) throw new HttpError(409, PARTS_CHANGED);
    return 'mark' in body ? mark(id, body.mark) : change(id, body);
  };
  return { handle };
}

