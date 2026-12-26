// Calibration values (K value/pressure advance, flow, temperatures, speed) per variety or per single spool and nozzle.
// Values for the whole variety without a specific nozzle also end up in the profile of the variety (table sorts), where
// the same data lives; they should not be maintained twice.
import { readNumber, readText, nowIso, strictNumber } from '../core/input-values.js';
import { varietyKey, varietyLabel, varietyWhere } from '../inventory/varieties.js';
import { mustExist, mustChange } from '../http/http-error.js';
import { acceptValue } from '../core/legacy-values.js';

/** allowed range per calibration value [smallest, largest] */
/** Calibration values: [smallest, largest, name] @type {Record<string, [number, number, string]>} */
const CALIB_FIELDS = { k: [0, 2, 'K-Wert'], flow: [0.5, 1.5, 'Flow-Ratio'], temp: [150, 450, 'Düse °C'], bed: [0, 150, 'Bett °C'], speed: [1, 100, 'max. Volumen'] };
/** Profile entry of a variety (case-insensitive) */
// For the AMS view with several nozzles the value for 0.4 mm (the usual nozzle) counts, or the one without a nozzle specification:
// ORDER BY this expression sorts it to the end, the last value per spool/variety wins
const PREFERRED_NOZZLE_LAST = "(IFNULL(nozzle, '') = '' OR nozzle LIKE '0,4%' OR nozzle LIKE '0.4%')";

/** First number in a text ("220 °C" → 220, "0,025" → 0.025). @param {unknown} value @returns {number|null} */
const firstNumber = (value) => {
  const match = /-?\d+(?:[.,]\d+)?/.exec(String(value ?? ''));
  return match ? Number(match[0].replace(',', '.')) : null;
};

/**
 * Profiles store text ("0,025", "220 °C"), the way it is entered by hand.
 * @param {number|null} value
 * @param {number} digits Decimal places at most
 * @returns {string|null}
 */
const germanFixed = (value, digits) => (value == null ? null : String(Number(value.toFixed(digits))).replace('.', ','));

/**
 * Numbers from the profile of a variety and the texts as they stand there.
 * @param {Record<string, any>|undefined} profile Row from sorts
 * @returns {object|null}
 */
function profileValues(profile) {
  if (!profile) return null;
  const st = profile;
  return { k: firstNumber(st.k_value), flow: firstNumber(st.flow_ratio), temp: firstNumber(st.nozzle_temp), bed: firstNumber(st.bed_temp),
    raw: { k: st.k_value, flow: st.flow_ratio, temp: st.nozzle_temp, bed: st.bed_temp } };
}

/**
 * Calibration values and routes /api/calib/…
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @returns {{ handleRoutes: (req: any, res: any, action: string, id: number|null, url: URL) => Promise<boolean> }}
 */
export function createCalibration({ db, HttpError, send, readBody, getRow, liveKOf }) {
  /**
   * All values for a spool: its variety, the spool itself, the profile and the K value the printer currently reports.
   * @param {number} spoolId
   * @returns {object}
   */
  function calibFor(spoolId) {
    const spool = mustExist(getRow('spools', spoolId), 'Rolle nicht gefunden');
    const variety = db.prepare("SELECT * FROM calib WHERE kind = 'variety' AND sort_key = ? ORDER BY updated_at DESC").all(varietyKey(spool));
    const spoolRows = db.prepare("SELECT * FROM calib WHERE kind = 'spool' AND spool_id = ? ORDER BY updated_at DESC").all(spoolId);
    const st = db.prepare(`SELECT * FROM sorts WHERE ${varietyWhere()}`).get(spool.manufacturer || '', spool.material || '', spool.color || '');
    let live = null;
    try { live = liveKOf(spoolId); } catch { /* no printer connected: without live value */ }
    return { sort_key: varietyKey(spool), label: varietyLabel(spool), variety, spool: spoolRows, sheet: profileValues(st), live };
  }

  /**
   * Write the values of the whole variety into its profile (create it if there is none); empty values stay untouched.
   * @param {Record<string, any>} spool Spool of the variety
   * @param {Record<string, number|null>} values k, flow, temp, bed
   * @returns {void}
   */
  function writeCalibToProfile(spool, values) {
    const existing = db.prepare(`SELECT id FROM sorts WHERE ${varietyWhere()}`).get(spool.manufacturer || '', spool.material || '', spool.color || '');
    const fields = { k_value: germanFixed(values.k, 3), flow_ratio: germanFixed(values.flow, 3),
      nozzle_temp: values.temp != null ? `${values.temp} °C` : null, bed_temp: values.bed != null ? `${values.bed} °C` : null };
    const set = Object.entries(fields).filter(([, v]) => v != null);
    if (!set.length) return;
    const setValues = set.map(([, v]) => v);
    if (existing) {
      db.prepare(`UPDATE sorts SET ${set.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...setValues, existing.id);
      return;
    }
    db.prepare(`INSERT INTO sorts (manufacturer, material, color, ${set.map(([k]) => k).join(', ')}) VALUES (?, ?, ?, ${set.map(() => '?').join(', ')})`)
      .run(spool.manufacturer || '', spool.material || '', spool.color || '', ...setValues);
  }

  /**
   * Existing row for variety or spool and nozzle.
   * @param {'variety'|'spool'} kind
   * @param {Record<string, any>} spool
   * @param {string|null} nozzle
   * @returns {any} Row { id } or undefined
   */
  function existingCalib(kind, spool, nozzle) {
    if (kind === 'variety') return db.prepare("SELECT * FROM calib WHERE kind = 'variety' AND sort_key = ? AND IFNULL(nozzle, '') = ?").get(varietyKey(spool), nozzle || '');
    return db.prepare("SELECT * FROM calib WHERE kind = 'spool' AND spool_id = ? AND IFNULL(nozzle, '') = ?").get(spool.id, nozzle || '');
  }

  /**
   * Save calibration values per variety or per spool (kind) and nozzle.
   * @param {Record<string, any>} body Form
   * @returns {object} all values of the spool (like calibFor)
   */
  function calibSave(body) {
    const kind = acceptValue('calib.kind', body.kind) === 'spool' ? 'spool' : 'variety';
    const spool = getRow('spools', readNumber(body.spool_id, 1));
    if (!spool) throw new HttpError(400, 'Rolle fehlt');
    const nozzle = readText(body.nozzle, 20);
    const existing = existingCalib(kind, spool, nozzle), given = { ...existing, ...body }; // what was not sent stays
    const values = Object.fromEntries(Object.entries(CALIB_FIELDS).map(([k, [min, max, label]]) => [k, strictNumber(given[k], label, { min, max })]));
    if (Object.values(values).every((v) => v === null) && !readText(given.note)) throw new HttpError(400, 'Mindestens einen Wert eintragen');
    const args = [values.k, values.flow, values.temp, values.bed, values.speed, readText(given.note, 300), nowIso()];
    // whole variety without a specific nozzle: also write into the profile (it holds the same values)
    if (kind === 'variety' && !nozzle) writeCalibToProfile(spool, values);
    if (existing) db.prepare('UPDATE calib SET k = ?, flow = ?, temp = ?, bed = ?, speed = ?, note = ?, updated_at = ? WHERE id = ?').run(...args, existing.id);
    else {
      db.prepare('INSERT INTO calib (kind, sort_key, spool_id, label, nozzle, k, flow, temp, bed, speed, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(kind, varietyKey(spool), kind === 'spool' ? spool.id : null, varietyLabel(spool), nozzle, ...args);
    }
    return calibFor(spool.id);
  }

  /** All calibration values for the overview (with lid number and state of the spool). @returns {object[]} */
  const calibAll = () => db.prepare(`SELECT c.*, s.cap_no, s.status AS spool_status FROM calib c LEFT JOIN spools s ON s.id = c.spool_id
    ORDER BY sortkey(c.label), c.kind DESC, c.nozzle`).all();

  /**
   * K value per spool in the AMS: spool → variety → profile. Bambu only reports the profile number on the LAN, not the value.
   * @returns {Record<number, number>} Spool number → K value
   */
  function amsKValues() {
    /** @type {Record<number, number>} */
    const out = {};
    const bySpool = new Map(db.prepare(`SELECT spool_id, k FROM calib WHERE kind = 'spool' AND k IS NOT NULL ORDER BY ${PREFERRED_NOZZLE_LAST}, updated_at`)
      .all().map((x) => [x.spool_id, x.k]));
    const byVariety = new Map(db.prepare(`SELECT sort_key, k FROM calib WHERE kind = 'variety' AND k IS NOT NULL ORDER BY ${PREFERRED_NOZZLE_LAST}, updated_at`)
      .all().map((x) => [x.sort_key, x.k]));
    const byProfile = new Map(db.prepare("SELECT manufacturer, material, color, k_value FROM sorts WHERE k_value IS NOT NULL AND k_value <> ''")
      .all().map((x) => [varietyKey(x), Number(String(x.k_value).replace(',', '.'))]));
    for (const spool of db.prepare("SELECT id, manufacturer, material, color FROM spools WHERE status <> 'empty' AND ams_unit_id IS NOT NULL").all()) {
      const k = bySpool.get(spool.id) ?? byVariety.get(varietyKey(spool)) ?? byProfile.get(varietyKey(spool));
      if (Number.isFinite(k) && k > 0) out[spool.id] = k;
    }
    return out;
  }

  /**
   * Routes /api/calib: k (AMS view), list or ?spool=<id>, PUT save, DELETE /<id>.
   * @param {any} req
   * @param {any} res
   * @param {string} action second path part
   * @param {number|null} id second path part as a number
   * @param {URL} url
   * @returns {Promise<boolean>} true if answered
   */
  async function handleRoutes(req, res, action, id, url) {
    const method = req.method;
    if (action === 'k' && method === 'GET') { send(res, 200, amsKValues()); return true; }
    if (!action && method === 'GET') {
      send(res, 200, url.searchParams.get('spool') ? calibFor(Number(url.searchParams.get('spool'))) : { items: calibAll() });
      return true;
    }
    if (!action && method === 'PUT') { send(res, 200, calibSave(await readBody(req))); return true; }
    if (id && method === 'DELETE') { mustChange(db.prepare('DELETE FROM calib WHERE id = ?').run(id), 'Eintrag nicht gefunden'); send(res, 200, { ok: true }); return true; }
    return false;
  }

  return { handleRoutes };
}
