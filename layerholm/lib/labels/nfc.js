// NFC chips and scale.
//
// Two ways to recognize a spool by radio:
//  • own stickers (NTAG213/215) on the lid or compartment: they hold the same link as the QR code
//    (…/R/7, …/F/1-01). Phone and scale read the link – no assignment needed.
//  • third-party chips (e.g. the Bambu chip in the spool): only the chip number (UID) is readable.
//    It is assigned once to a spool, a lid or a compartment (table nfc_tags).
//
// The scale (ESP32 with load cell + NFC reader) sends POST /api/scale with weight and chip;
// login via the key from the settings (header X-Scale-Key).
import { createScalesAccess, createReaderKey, createScaleKey } from '../scale/scale-access.js';
import { settingSet } from '../core/setting-save.js';
import { createScaleMeasurement } from '../scale/scale-measurement.js';
import { pendingAnswer } from '../scale/scale-rest-poll.js';
/** answer of a level 2 route while the switch is off */
const LEVEL2_OFF = 'Erweiterte Waage (Stufe 2) ist unter Einstellungen › Waage ausgeschaltet';
import { parseQrLink } from '../util/qr-link.js';
import { mustChange } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';
import { binOfCode } from '../inventory/bins.js';

// Chip numbers (UID) have 4–16 bytes depending on the chip → 8–32 hex characters
const UID_MIN_HEX = 8, UID_MAX_HEX = 32;
// Upper limit for the stored name of a chip
const TAG_LABEL_MAX = 80;
// Abbreviation in the link (…/R/7, …/S/12, …/T/3, …/D/4, …/F/1-01, …/G2) → kind of target; every letter of lib/util/qr-link.js (P = small part)
/** @type {Record<string, string>} */
const LINK_KINDS = { R: 'cap', S: 'spool', T: 'sort', D: 'print', F: 'loc', P: 'part', G: 'printer' };

/** What a compartment code is called: of a place with compartments, or a label somebody assigned. @param {NfcDeps['db']} db @param {string|number} ref */
function compartmentName(db, ref) {
  const bin = binOfCode(db, ref);
  if (bin) return `Fach ${bin.bin} · ${bin.location}`;
  const mapping = db.prepare('SELECT location FROM label_map WHERE code = ?').get(String(ref));
  return `Fach ${ref}${mapping ? ` · ${mapping.location}` : ''}`;
}

/**
  * Dependencies from the server.
 * @typedef {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, getRow: import('../core/types.js').GetRowFn,
 *   readBody: import('../core/types.js').ReadBodyFn, send: import('../core/types.js').SendFn, getSettings: import('../core/types.js').GetSettingsFn,
 *   updateRecord: Function, spoolLabel: (s: object) => string, dbTare?: Function, caps?: import('../scale/scale-lid.js').ScaleCaps,
 *   logEvent?: (level: string, area: string, text: string, user?: string|null) => void,
 *   activePrints?: () => { pid: number, name: string, pct: number|null }[], lentOn?: () => boolean }} NfcDeps
 */

/**
 * Target that is only a page of the app, without a spool: a variety (chip on a colour swatch), a print, a small part or a printer.
 * @param {import('../core/types.js').Db} db
 * @param {'sort'|'print'|'part'|'printer'} kind
 * @param {string} ref
 * @returns {{ kind: string, ref: string, label: string, hash: string, spool: null }}
 */
function pageTarget(db, kind, ref) {
  if (kind === 'printer') {
    const name = db.prepare('SELECT name FROM printers WHERE id = ?').get(Number(ref))?.name;
    return { kind, ref, label: name ? `Drucker ${name}` : `Drucker ${ref} (gelöscht)`, hash: `#printer?t=live&p=${encodeURIComponent(ref)}`, spool: null };
  }
  if (kind === 'print') return { kind, ref, label: `Druck ${ref}`, hash: `#prints?id=${encodeURIComponent(ref)}`, spool: null };
  if (kind === 'part') {
    const part = db.prepare('SELECT name FROM parts WHERE id = ?').get(Number(ref));
    return { kind, ref, label: part ? `Kleinteil ${part.name}` : `Kleinteil ${ref} (gelöscht)`, hash: `#small-parts?id=${encodeURIComponent(ref)}`, spool: null };
  }
  const sort = db.prepare('SELECT manufacturer, material, color FROM sort_tags WHERE id = ?').get(Number(ref));
  const name = sort ? [sort.manufacturer, sort.material, sort.color].filter(Boolean).join(' ') : ref;
  return { kind, ref, label: `Sorte ${name}`, hash: `#variety?id=${encodeURIComponent(ref)}`, spool: null };
}

/**
 * NFC assignments (chip → spool/lid/compartment) and scale (/api/nfc/…, /api/scale/…).
 * @param {NfcDeps} x
 * @returns {{ handle: (req: object, res: object, parts: string[]) => Promise<boolean>, resolve: Function, scaleAuthorized: (req: object, path?: string) => boolean,
 *   level2On: () => boolean, restOn: () => boolean }}
 */
export function createNfc(x) {
  const { db, HttpError, getRow, readBody, send, getSettings, spoolLabel } = x;
  /**
   * Store a setting (as JSON).
   * @param {string} key
   * @param {unknown} value
   * @returns {unknown} result of the database command
   */
  const setSetting = (key, value) => settingSet(db, key, value);
  /** Book measurements to the spool automatically? @returns {boolean} */
  const autoBook = () => Number(getSettings().scale_auto ?? 0) === 1;
  /**
    * Normalize the chip number: hex without separators, uppercase ("04:A2:…" → "04A2…").
    * @param {unknown} uid chip number as it was read
   * @returns {string}
    * @throws {Error} HttpError 400 for an implausible length
   */
  const normalizeUid = (uid) => {
    const hex = String(uid || '').toUpperCase().replace(/[^0-9A-F]/g, '');
    if (hex.length < UID_MIN_HEX || hex.length > UID_MAX_HEX) throw new HttpError(400, 'Chip-Nummer ungültig');
    return hex;
  };

  const scaleKey = createScaleKey(getSettings, setSetting);
  const readerKey = createReaderKey(getSettings, setSetting);
  const scaleAuthorized = createScalesAccess(getSettings, HttpError, x.logEvent);

  // ---------- What is behind a link or chip? ----------
  /**
    * Spool that is currently in the lid.
   * @param {number} no lid number
   * @returns {any} spool or null
   */
  const spoolOfCap = (no) => db.prepare("SELECT * FROM spools WHERE cap_no = ? AND status <> 'empty' ORDER BY id DESC").get(no) || null;
  /**
    * Describe the target of a chip/link: display text, jump target in the app, related spool.
   * @param {string} kind 'cap' (lid), 'spool', 'loc' (compartment), 'sort' (variety), 'print' or 'part' (small part)
   * @param {string|number} ref lid number, spool ID or compartment code
   * @returns {{ kind: string, ref: string, label: string, hash: string, spool: any }|null} null for an unknown kind
   */
  function target(kind, ref) {
    if (kind === 'cap') {
      const spool = spoolOfCap(Number(ref));
      return { kind, ref: String(ref), label: `Deckel ${ref}${spool ? ` · ${spoolLabel(spool)}` : ' (frei)'}`, hash: `#lid?no=${encodeURIComponent(ref)}`, spool };
    }
    if (kind === 'spool') {
      const spool = getRow('spools', Number(ref));
      const label = spool ? spoolLabel(spool) : `Rolle ${ref} (gelöscht)`;
      return { kind, ref: String(ref), label, hash: `#spool?id=${encodeURIComponent(ref)}`, spool: spool && spool.status !== 'empty' ? spool : null };
    }
    if (kind === 'loc') {
      return { kind, ref: String(ref), label: compartmentName(db, ref), hash: `#compartment?code=${encodeURIComponent(ref)}`, spool: null };
    }
    return kind === 'sort' || kind === 'print' || kind === 'part' || kind === 'printer' ? pageTarget(db, kind, String(ref)) : null;
  }
  /**
   * Read the target from a label link (…/R/7, …/S/12, …/F/1-01).
   * @param {unknown} url
    * @returns {ReturnType<typeof target>} null if the link does not match
   */
  function fromUrl(url) {
    const link = parseQrLink(url);
    return link && LINK_KINDS[link.kind] ? target(LINK_KINDS[link.kind], link.value) : null;
  }
  /**
    * Resolve a link or chip; the link takes priority. A known chip gets "last seen".
   * @param {{ uid?: string|null, url?: string|null }} reading details that were read
    * @returns {any} target with via ('link'/'chip') or null
   */
  function resolve({ uid, url }) {
    const viaUrl = url ? fromUrl(url) : null;
    if (viaUrl) return { ...viaUrl, via: 'link' };
    if (!uid) return null;
    const row = db.prepare('SELECT * FROM nfc_tags WHERE uid = ?').get(normalizeUid(uid));
    if (!row) return null;
    db.prepare("UPDATE nfc_tags SET last_seen = datetime('now') WHERE uid = ?").run(row.uid);
    const found = target(row.kind, row.ref);
    return found ? { ...found, via: 'chip' } : null;
  }

  /** All chip assignments, last seen first, with the display text of the target. @returns {any[]} */
  function listTags() {
    return db.prepare('SELECT * FROM nfc_tags ORDER BY COALESCE(last_seen, created_at) DESC').all()
      .map((row) => { const found = target(row.kind, row.ref); return { ...row, target: found ? found.label : '?', hash: found ? found.hash : null }; });
  }
  /**
    * Assign a chip (new or overwrite).
   * @param {any} body { uid, kind: 'spool'|'cap'|'loc', ref, label? }
   * @returns {any[]} all assignments
    * @throws {Error} HttpError 400/404 for invalid input
   */
  function saveTag(body) {
    const uid = normalizeUid(body.uid);
    const kind = String(body.kind || '');
    if (!['spool', 'cap', 'loc'].includes(kind)) throw new HttpError(400, 'Art: spool, cap oder loc');
    const ref = String(body.ref ?? '').trim();
    if (!ref) throw new HttpError(400, 'Ziel fehlt');
    if (kind === 'spool' && !getRow('spools', Number(ref))) throw new HttpError(404, 'Rolle nicht gefunden');
    if (kind === 'cap' && !/^\d{1,4}$/.test(ref)) throw new HttpError(400, 'Deckel-Nummer ungültig');
    db.prepare(`INSERT INTO nfc_tags (uid, kind, ref, label) VALUES (?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET kind = excluded.kind, ref = excluded.ref, label = excluded.label`)
      .run(uid, kind, ref, body.label ? cutText(String(body.label), TAG_LABEL_MAX) : null);
    return listTags();
  }

  // ---------- Scale ----------
  // Measurements, booking and log: lib/scale/scale-measurement.js (scale level 2 with switch scale_level2: lib/scale/scale-level2.js)
  const { w2, rest, scaleReading, bookReading, recentReadings } = createScaleMeasurement({ ...x, setSetting, resolve, target, normalizeUid, saveTag });

  /**
    * /api/nfc/…: read, save, delete assignments; resolve a link or chip.
   * @param {any} req
   * @param {any} res
   * @param {string|undefined} action second path part ('tags', 'resolve')
    * @param {string|undefined} param third path part (chip number when deleting)
   * @param {string} method HTTP method
    * @returns {Promise<boolean>} true if the request was answered
   */
  async function handleNfc(req, res, action, param, method) {
    if (action === 'tags' && method === 'GET') return send(res, 200, listTags()), true;
    if (action === 'tags' && method === 'POST') return send(res, 200, saveTag(await readBody(req))), true;
    if (action === 'tags' && param && method === 'DELETE') {
      mustChange(db.prepare('DELETE FROM nfc_tags WHERE uid = ?').run(normalizeUid(decodeURIComponent(param))), 'Chip nicht gefunden');
      return send(res, 200, listTags()), true;
    }
    if (action === 'resolve' && method === 'POST') {
      const found = resolve(await readBody(req));
      const answer = found ? { known: true, kind: found.kind, ref: found.ref, label: found.label, hash: found.hash, via: found.via } : { known: false };
      return send(res, 200, answer), true;
    }
    return false;
  }
  /** State of the switches for the settings page. @param {boolean} [renew] create a new key @returns {object} */
  const config = (renew = false) => ({ key: scaleKey(renew), reader_key: getSettings().scale_reader_key || null, auto: autoBook(), level2: w2.enabled(),
    stock: Number(getSettings().scale_stock ?? 0) === 1, rest: rest.enabled() });
  /**
    * Save the scale settings (instant apply, level 2, storage weighing); when switched off a waiting job expires.
   * @param {any} body { auto?, level2?, stock?, reader?, renew_reader?, rest? }
   * @returns {void}
   */
  function configSave(body) {
    if ('auto' in body) setSetting('scale_auto', body.auto ? 1 : 0);
    if ('level2' in body) setSetting('scale_level2', body.level2 ? 1 : 0);
    if ('stock' in body) setSetting('scale_stock', body.stock ? 1 : 0);
    if ('reader' in body || body.renew_reader) readerKey(!!body.reader || (!('reader' in body) && !!getSettings().scale_reader_key), !!body.renew_reader);
    if (!w2.stockOn()) w2.waitDone();
    rest.config(body);
  }
  /**
   * /api/scale/…: measurement of the scale, settings, log, book a measurement.
   * @param {any} req
   * @param {any} res
    * @param {string|undefined} action second path part ('config', 'log' or measurement ID; empty = new measurement)
   * @param {string|undefined} param third path part ('book')
   * @param {string} method HTTP method
    * @returns {Promise<boolean>} true if the request was answered
   */
  async function handleScale(req, res, action, param, method) {
    if (!action && method === 'POST') return send(res, 200, scaleReading(await readBody(req))), true;
    if (action === 'config' && method === 'GET') return send(res, 200, config()), true;
    if (action === 'config' && method === 'PUT') {
      const body = await readBody(req);
      configSave(body);
      return send(res, 200, config(!!body.renew)), true;
    }
    if (action === 'rest') return rest.handle(req, res, param, method);
    if (action === 'log' && method === 'GET') return send(res, 200, recentReadings(new URL(req.url || '/', 'http://x').searchParams.get('limit'))), true;
    if (action && /^\d+$/.test(action) && param === 'book' && method === 'POST') return send(res, 200, bookReading(Number(action), !!req.device)), true;
    return handleScaleLevel2(req, res, action, method);
  }
  /**
    * Paths of the scale "level 2": choice of the spools, waiting job, storage weighing (only with the switches; otherwise 403).
   * @param {any} req
   * @param {any} res
   * @param {string|undefined} action 'recent', 'pending' or 'wait'
   * @param {string} method HTTP method
    * @returns {Promise<boolean>} true if the request was answered
    * @throws {Error} HttpError 403 if the switch is off
   */
  async function handleScaleLevel2(req, res, action, method) {
    if ((action === 'recent' || action === 'pending') && method === 'POST') {
      if (!w2.enabled() && !(action === 'pending' && rest.enabled())) throw new HttpError(403, LEVEL2_OFF); // the job poll also serves "weigh with scale"
      return send(res, 200, action === 'recent' ? w2.selection((await readBody(req)).offset) : pendingAnswer({ w2, rest }, await readBody(req), !!req.device)), true;
    }
    if (action === 'wait' && (method === 'GET' || method === 'POST')) {
      if (req.device || !w2.stockOn()) throw new HttpError(403, 'Lager-Wiegen ist unter Einstellungen › Waage ausgeschaltet');
      return send(res, 200, method === 'GET' ? w2.waitDisplay() : w2.waitSet(await readBody(req))), true;
    }
    return false;
  }
  /**
   * Answer requests under /api/nfc/… and /api/scale/….
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
    * @returns {Promise<boolean>} true if the request was answered
   */
  async function handle(req, res, parts) {
    const [area, action, param] = parts;
    if (area === 'nfc') return handleNfc(req, res, action, param, req.method);
    if (area === 'scale') return handleScale(req, res, action, param, req.method);
    return false;
  }

  return { handle, resolve, scaleAuthorized, level2On: w2.enabled, restOn: rest.enabled };
}
