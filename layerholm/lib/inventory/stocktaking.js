// Stocktaking: save the result per storage location; missing stock (spools booked out during a stocktaking or recently booked as used up)
// bring back into stock or mark as done.
//   GET  /api/stocktaking (latest stocktaking per storage location) · /api/stocktaking/missing
//   POST /api/stocktaking · /api/stocktaking/restore · /api/stocktaking/dismiss
// Core part createStocktaking (lib/core/core.js); table inventories, booking out via the spools (status empty, missing_at, missing_prev).
import { mustExist } from '../http/http-error.js';
import { INV_NOTE } from '../util/util.js';
import { airtightReopen } from './airtight.js';
import { dropLostBadge } from '../billing/badges.js';

/** longest note of a stocktaking (characters) */
const INVENTORY_NOTES_MAX = 500;

/**
 * What createStocktaking registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreStocktaking
 * @property {() => DbRow[]} listMissing
 * @property {(body: JsonBody) => DbRow} restoreMissing Bring a booked-out spool back into stock (state before booking out, consumption booking reversed).
 * @property {(id: number) => { ok: boolean; }} dismissMissing Mark the missing stock of a spool as done.
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} inventoryRoutes /api/stocktaking/…
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * Stocktaking per storage location and missing stock including API routes /api/stocktaking/….
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createStocktaking(core) {
  const { HttpError, db, getRow, today, transaction, readBody, reply } = core;

  // ---------- Stocktaking: missing stock ----------
  // Spools booked out during a stocktaking. Older bookings out are recognized by the note.
  // kind 'stocktaking' = booked out during a stocktaking; 'recent' = booked as used up in the last 14 days
  /**
   * Returns spools including kind and missing_since.
   * @returns {DbRow[]} spools including kind and missing_since
   */
  function listMissing() {
    return db.prepare(`SELECT *, CASE WHEN missing_at IS NOT NULL OR notes LIKE '%bei Inventur % nicht gefunden%' THEN 'stocktaking' ELSE 'recent' END AS kind
      FROM spools WHERE status = 'empty' AND COALESCE(missing_prev, '') <> 'done'
        AND (missing_at IS NOT NULL OR notes LIKE '%bei Inventur % nicht gefunden%' OR emptied_at >= date('now', local_offset(), '-14 days'))
      ORDER BY (kind = 'recent'), COALESCE(missing_at, emptied_at) DESC, material, color`).all()
      .map((s) => {
        let since = s.missing_at;
        if (!since) { const mm = INV_NOTE.exec(s.notes || ''); if (mm) { const [d, mo, y] = mm[2].split('.'); since = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; } }
        return { ...s, missing_since: since || s.emptied_at };
      });
  }
  /**
   * Bring a booked-out spool back into stock (state before booking out, consumption booking reversed).
   * @param {JsonBody} body id, location (optional)
   * @returns {DbRow} spool afterwards
   */
  function restoreMissing(body) {
    const s = mustExist(getRow('spools', Number(body.id)), 'Rolle nicht gefunden');
    if (s.status !== 'empty') throw new HttpError(409, 'Die Rolle ist nicht ausgebucht');
    const since = listMissing().find((x) => x.id === s.id)?.missing_since || s.emptied_at || today();
    // missing_prev = "status|remaining weight|airtight since" (new bookings out); older ones: opened if an opening date is present
    const [pStatus, pRest, pAirtight] = String(s.missing_prev || '').split('|');
    const prev = ['new', 'opened'].includes(pStatus) ? pStatus : (s.opened_at ? 'opened' : 'new');
    const rest = pRest !== undefined && pRest !== '' && Number.isFinite(Number(pRest)) ? Number(pRest) : null;
    const loc = 'location' in body ? (String(body.location || '').trim() || null) : s.location;
    const packed = airtightReopen(s, pAirtight, since);
    const notes = (s.notes || '').replace(INV_NOTE, '').trim() || null;
    return transaction(() => {
      dropLostBadge(db, s);
      db.prepare(`UPDATE spools SET status = ?, emptied_at = NULL, remaining_g = ?, opened_at = CASE WHEN ? = 'new' THEN NULL ELSE opened_at END,
        location = ?, notes = ?, missing_at = NULL, missing_prev = NULL, ams_unit_id = NULL, ams_slot = NULL, airtight_since = ?, airtight_days = ? WHERE id = ?`)
        .run(prev, rest, prev, loc, notes, packed.airtight_since, packed.airtight_days, s.id);
      // reverse the consumption booking of the booking out, otherwise it counts as used up
      // only the booking of this booking out; with nothing left in the spool there was none
      if (rest !== 0) {
        db.prepare("DELETE FROM usage_log WHERE id = (SELECT MAX(id) FROM usage_log WHERE spool_id = ? AND source = 'empty' AND date >= ?)").run(s.id, since);
      }
      core.onSpoolRevived(s.id);
      return getRow('spools', s.id);
    });
  }
  /**
   * Mark the missing stock of a spool as done.
   * @param {number} id spool
   * @returns {{ ok: boolean }}
   */
  function dismissMissing(id) {
    const s = mustExist(getRow('spools', id), 'Rolle nicht gefunden');
    if (s.status !== 'empty') throw new HttpError(409, 'Die Rolle ist inzwischen wieder im Lager');
    if (s.missing_at && s.missing_prev !== 'done') core.onSpoolRevived(id); // an empty spool that an earlier version booked for a spool nobody found
    db.prepare("UPDATE spools SET missing_prev = 'done' WHERE id = ?").run(id); // missing_at stays: the spool remains a shortfall (spool-facts.js)
    return { ok: true };
  }

  // ---------- Stocktaking per storage location ----------
  /**
   * Save the stocktaking of a storage location.
   * @param {JsonBody} body location, expected, found, missing, extra, notes
   * @returns {{ id: number }}
   */
  function saveInventory(body) {
    const location = String(body.location || '').trim();
    if (!location) throw new HttpError(400, 'Lagerort fehlt');
    /** Count from the input, whole and not negative. @param {any} v @returns {number} */
    const count = (v) => Math.max(0, Math.round(Number(v) || 0));
    const info = db.prepare('INSERT INTO inventories (location, date, expected, found, missing, extra, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(location, today(), count(body.expected), count(body.found), count(body.missing), count(body.extra), body.notes ? String(body.notes).slice(0,
      INVENTORY_NOTES_MAX) : null);
    return { id: Number(info.lastInsertRowid) };
  }
  /** /api/stocktaking/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function inventoryRoutes({ req, res, method, action }) {
    if (method === 'GET' && action === 'missing') return reply(res, 200, listMissing());
    if (method === 'POST' && action === 'restore') return reply(res, 200, restoreMissing(await readBody(req)));
    if (method === 'POST' && action === 'dismiss') return reply(res, 200, dismissMissing(Number((await readBody(req)).id)));
    if (method === 'GET') return reply(res, 200, db.prepare('SELECT location, MAX(date) AS date, COUNT(*) AS n FROM inventories GROUP BY location').all());
    if (method === 'POST') return reply(res, 201, saveInventory(await readBody(req)));
    return false;
  }

  Object.assign(core, /** @satisfies {CoreStocktaking} */ ({ listMissing, restoreMissing, dismissMissing, inventoryRoutes }));
}
