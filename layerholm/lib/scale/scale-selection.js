// Scale level 2, roll selection (W2/W5/W9): the rolls to choose from, page by page. First all opened ones (last weighed on top, then by name),
// then the new ones by name; empty ones are missing. Per page at most SELECTION_MAX rolls and ANSWER_MAX_BYTE bytes.
import { spoolListName, bytes, color, ANSWER_MAX_BYTE } from './scale-text.js';
import { HttpError } from '../http/http-error.js';

/** this many rolls to choose from */
export const SELECTION_MAX = 8;
/** largest allowed offset of a request */
const OFFSET_MAX = 1000000;
/** this many last-weighed rolls and opened rolls are looked at for the selection */
const SEARCH_MAX = 24;
/** the selection looks only at the last this many rows of the log (a2cd2-01: same time, however full the table is) */
const SEARCH_LINES = 2000;

/**
 * Link of the roll for the label: …/R/<cap> (cap of the roll), otherwise …/S/<roll>; with a configured QR address in full, otherwise only the path.
 * @param {any} spool
 * @param {any} settings
 * @returns {string}
 */
function linkFrom(spool, settings) {
  const path = spool.cap_no ? `/R/${spool.cap_no}` : `/S/${spool.id}`;
  const base = String(settings.qr_base || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(base) ? `${base}${path}` : path;
}

/**
 * The selection of rolls for the scale.
 * @param {{ db: import('../core/types.js').Db, getRow: import('../core/types.js').GetRowFn, getSettings: import('../core/types.js').GetSettingsFn,
 * }} x
 * @returns {{ selection: (offset?: unknown) =>
 *   { rolls: { id: number, label: string, color: string|null, url: string, new?: true }[], more: boolean, next: number, total: number } }}
 */
export function createScaleSelection(x) {
  const { db, getRow, getSettings } = x;
  /** Roll in short form for the selection. @param {any} s @returns {{ id: number, label: string, color: string|null, url: string }} */
  const entry = (s) => ({ id: s.id, label: spoolListName(s), color: color(s.color_hex), url: linkFrom(s, getSettings()) });

  /**
   * All selectable rolls in a fixed order (numbers only): first the opened ones (last weighed on top, then by name),
   * then the new ones by name. Empty rolls are missing.
   * @returns {number[]}
   */
  function order() {
    /** Numbers of the rolls with this status by name. @param {string} status @returns {number[]} */
    const toName = (status) => db.prepare(`SELECT id FROM spools WHERE status = ? ORDER BY sortkey(manufacturer),
      sortkey(material), sortkey(color), id`).all(status).map((/** @type {any} */ r) => Number(r.id));
    const opened = toName('opened');
    const openSet = new Set(opened);
    const last = db.prepare(`SELECT spool_id FROM scale_log WHERE id > (SELECT COALESCE(MAX(id), 0) - ${SEARCH_LINES} FROM scale_log)
      AND spool_id IS NOT NULL GROUP BY spool_id ORDER BY MAX(id) DESC LIMIT ${SEARCH_MAX}`).all()
      .map((/** @type {any} */ r) => Number(r.spool_id)).filter((id) => openSet.has(id));
    const top = new Set(last);
    return [...last, ...opened.filter((id) => !top.has(id)), ...toName('new')];
  }

  /**
   * W2/W5/W9: one page of the rolls to choose from, starting at position `offset` of the full list (see order). At most SELECTION_MAX rolls,
   * answer per page under ANSWER_MAX_BYTE. If not all eight fit, fewer are sent, and `next` still counts on without gaps:
   * the scale asks with `next` as the next `offset` (not with offset + 8).
   * @param {unknown} [offset] position where the page starts (if missing, 0)
   * @returns {{ rolls: { id: number, label: string, color: string|null, url: string, new?: true }[], more: boolean, next: number, total: number }}
   * @throws {Error} HttpError 400 if offset is not an integer from 0 to 1 000 000
   */
  function selection(offset = 0) {
    const start = offset === undefined || offset === null ? 0 : offset;
    if (typeof start !== 'number' || !Number.isInteger(start) || start < 0 || start > OFFSET_MAX) throw new HttpError(400, 'offset: ganze Zahl ab 0 erwartet');
    const ids = order();
    /** @type {{ id: number, label: string, color: string|null, url: string, new?: true }[]} */
    const rolls = [];
    for (const id of ids.slice(start, start + SELECTION_MAX)) {
      const s = getRow('spools', id);
      if (s && s.status !== 'empty') rolls.push({ ...entry(s), ...(s.status === 'new' ? { new: true } : {}) });
    }
    /** Answer for this list of rolls; next counts only those actually sent. @param {typeof rolls} list @returns {ReturnType<typeof selection>} */
    const answer = (list) => {
      const next = Math.min(start + list.length, ids.length);
      return { rolls: list, more: next < ids.length, next, total: ids.length };
    };
    let a = answer(rolls);
    while (a.rolls.length > 1 && bytes(a) > ANSWER_MAX_BYTE) { rolls.pop(); a = answer(rolls); }
    // a single roll that is too large on its own (very long QR address): send without link so the page moves on
    if (a.rolls.length === 1 && bytes(a) > ANSWER_MAX_BYTE) { rolls[0].url = ''; a = answer(rolls); }
    return a;
  }

  return { selection };
}
