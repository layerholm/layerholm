// Varieties (manufacturer + material + color) with a fixed number: color swatch tiles carry it as an NFC chip or print,
// /T/<nr> shows the variety page (spools, calibration values, shopping list) – even if there is currently no spool of this variety.
import { nameKey } from '../util/name-key.js';
import { nowIso } from '../core/input-values.js';
import { mustExist } from '../http/http-error.js';

/** @typedef {{ manufacturer?: string|null, material?: string|null, color?: string|null }} VarietyFields */

/**
 * Key of a variety "manufacturer|material|color" (lowercase, without leading/trailing spaces).
 * @param {VarietyFields} variety spool or variety
 * @returns {string}
 */
export const varietyKey = (variety) => [variety.manufacturer, variety.material, variety.color].map((x) => String(x || '').trim().toLowerCase()).join('|');
/**
 * Groups rows of one variety in memory, also an umlaut typed decomposed (NFD). Not for stored keys: those are varietyKey.
 * @param {Parameters<typeof varietyKey>[0]} variety
 * @returns {string}
 */
export const varietyGroupKey = (variety) => nameKey(varietyKey(variety));

/**
 * The spelling under which the profile of this variety is stored (an exact hit first), otherwise the given one.
 * @param {import('../core/types.js').Db} db
 * @param {string[]} key manufacturer, material, color
 * @returns {string[]} key to read and write sorts with
 */
export function profileKey(db, key) {
  const row = db.prepare(`SELECT manufacturer, material, color FROM sorts WHERE ${varietyWhere()}
    ORDER BY manufacturer = ? AND material = ? AND color = ? DESC, id LIMIT 1`).get(...key, ...key);
  return row ? [String(row.manufacturer), String(row.material), String(row.color)] : key;
}

/**
 * Condition "belongs to the variety" for tables with manufacturer, material and color (spools, shopping, sorts) – without case sensitivity,
 * umlauts included (lib/util/name-key.js). Placeholders: manufacturer, material, color.
 * @param {string} [alias] table alias, e.g. 's'
 * @returns {string}
 */
export const varietyWhere = (alias = '') => {
  const p = alias ? `${alias}.` : '';
  return `namekey(${p}manufacturer) = namekey(?) AND namekey(${p}material) = namekey(?) AND namekey(COALESCE(${p}color, '')) = namekey(?)`;
};

/** Display name of a variety "manufacturer material color" (empty parts omitted). @param {VarietyFields} variety @returns {string} */
export const varietyLabel = (variety) => [variety.manufacturer, variety.material, variety.color].filter(Boolean).join(' ');

/**
 * Variety numbers and the routes /api/sort-card/…
 * @param {import('./stock-workshop.js').StockWorkbenchContext} ctx
 * @returns {{ varietyIdOf: (variety: VarietyFields & { color_hex?: string|null }) => number,
 *   handleRoutes: (req: any, res: any, action: string, sub: string, id: number|null, url: URL) => boolean }}
 */
export function createVarieties({ db, HttpError, send, getRow, qrBase }) {
  /** Fixed number of a variety; if there is none yet, it is assigned now. @param {VarietyFields & { color_hex?: string|null }} variety @returns {number} */
  function varietyIdOf(variety) {
    const key = varietyKey(variety);
    const existing = db.prepare('SELECT id FROM sort_tags WHERE sort_key = ?').get(key);
    if (existing) return existing.id;
    const insert = db.prepare('INSERT INTO sort_tags (sort_key, manufacturer, material, color, color_hex, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    return Number(insert.run(key, variety.manufacturer || '', variety.material || '', variety.color || '', variety.color_hex || null, nowIso()).lastInsertRowid);
  }

  /**
   * Variety page: spools of this variety (empty ones last), calibration values per nozzle, is it on the shopping list?
   * @param {number} id variety number
   * @returns {object}
   */
  function varietyView(id) {
    const tag = mustExist(db.prepare('SELECT * FROM sort_tags WHERE id = ?').get(id), 'Sorte nicht gefunden');
    const keyParts = tag.sort_key.split('|');
    const spools = db.prepare(`SELECT id, cap_no, status, remaining_g, weight_g, location, ams_unit_id, ams_slot, opened_at, color_hex FROM spools
      WHERE namekey(trim(IFNULL(manufacturer, ''))) = namekey(?) AND namekey(trim(IFNULL(material, ''))) = namekey(?) AND namekey(trim(IFNULL(color, ''))) = namekey(?)
      ORDER BY status = 'empty', id`).all(...keyParts);
    const calib = db.prepare("SELECT * FROM calib WHERE kind = 'variety' AND sort_key = ? ORDER BY nozzle").all(tag.sort_key);
    const onList = !!db.prepare(`SELECT 1 FROM shopping WHERE kind = 'spool' AND namekey(IFNULL(manufacturer, '')) = namekey(?)
      AND namekey(IFNULL(material, '')) = namekey(?) AND namekey(IFNULL(color, '')) = namekey(?)`).get(...keyParts);
    return { ...tag, label: varietyLabel(tag), spools, calib, on_list: onList };
  }

  /**
   * Put a spool of this variety on the shopping list.
   * @param {number} id variety number
   * @returns {void}
   */
  function putVarietyOnShoppingList(id) {
    const tag = mustExist(db.prepare('SELECT * FROM sort_tags WHERE id = ?').get(id), 'Sorte nicht gefunden');
    db.prepare("INSERT INTO shopping (kind, manufacturer, material, color, qty, created_at) VALUES ('spool', ?, ?, ?, 1, ?)")
      .run(tag.manufacturer, tag.material, tag.color, nowIso());
  }

  /**
   * Varieties: /api/sort-card/<nr> (variety page), /api/sort-card/from?spool=<id> (number for a spool), /api/sort-card/list,
   * POST /api/sort-card/<nr>/shop (onto the shopping list).
   * @param {any} req
   * @param {any} res
   * @param {string} action second path part
   * @param {string} sub third path part
   * @param {number|null} id second path part as number
   * @param {URL} url
   * @returns {boolean} true if answered
   */
  function handleRoutes(req, res, action, sub, id, url) {
    const method = req.method;
    if (action === 'from' && method === 'GET') {
      const spool = mustExist(getRow('spools', Number(url.searchParams.get('spool'))), 'Rolle nicht gefunden');
      send(res, 200, { id: varietyIdOf(spool), url: `${qrBase(req)}/T/${varietyIdOf(spool)}` });
      return true;
    }
    if (action === 'list' && method === 'GET') { send(res, 200, db.prepare('SELECT * FROM sort_tags ORDER BY id').all()); return true; }
    if (id && !sub && method === 'GET') { send(res, 200, { ...varietyView(id), url: `${qrBase(req)}/T/${id}` }); return true; }
    if (id && sub === 'shop' && method === 'POST') { putVarietyOnShoppingList(id); send(res, 200, { ok: true }); return true; }
    return false;
  }

  return { varietyIdOf, handleRoutes };
}
