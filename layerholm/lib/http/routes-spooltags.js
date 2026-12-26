// Routes for filament chips: interpret chip content from the phone (OpenSpool, OpenPrintTag), raw data from the ESP32 reader (TigerTag,
// otherwise NDEF) and generate the chip content for a roll.
//   POST /api/spooltag/decode { openspool | opt } · /api/spooltag/raw { uid, hex }   GET /api/spooltag/last · /api/spooltag/encode?id=[&format=openspool]
// Core part createSpooltagRoutes (lib/core/core.js); formats in lib/labels/spooltags.js, TigerTag (tigertag) from the core.
// The most recently read chip (lastRawTag) is kept in memory only: the user interface asks for it after the chip is placed.
import { decodeOpenPrintTag, encodeOpenPrintTag, OPT_MIME, OSP_MIME, decodeOpenSpool, encodeOpenSpool, ndefRecords, decodeNdefSpool } from '../labels/spooltags.js';
import { varietyWhere } from '../inventory/varieties.js';
import { mustExist } from './http-error.js';

/**
 * What createSpooltagRoutes registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreSpoolTagRoutes
 * @property {RouteTable} SPOOLTAG_ROUTES
 */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').RouteTable} RouteTable */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * API routes for filament chips (OpenPrintTag and OpenSpool from the phone, TigerTag from the ESP32 with PN532).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createSpooltagRoutes(core) {
  const { HttpError, db, readBody, getRow, effRemaining, reply, queryId, tigertag } = core;

  /**
   * Interpret chip content from the phone (OpenSpool or OpenPrintTag), otherwise error 422.
   * @param {JsonBody} body openspool or opt (Base64)
   * @returns {import('../labels/spooltags.js').SpoolTagData}
   */
  function decodeSpoolTag(body) {
    if (body.openspool) {
      try { return decodeOpenSpool(body.openspool); } catch (e) { throw new HttpError(422, `OpenSpool nicht lesbar: ${e.message}`); }
    }
    try { return decodeOpenPrintTag(Buffer.from(String(body.opt || ''), 'base64')); } catch (e) { throw new HttpError(422, `OpenPrintTag nicht lesbar: ${e.message}`); }
  }
  /**
   * Interpret raw data from the ESP32 reader: TigerTag, otherwise NDEF with OpenPrintTag or OpenSpool, otherwise null
   * @param {string} hex pages 4-39 as hex
   * @returns {import('../labels/spooltags.js').SpoolTagData|{ error: string }|null}
   */
  function rawTagInfo(hex) {
    let info = null;
    try { info = hex ? tigertag.decode(hex) : null; } catch (e) { info = { error: e.message }; }
    if (info || !hex) return info;
    try { return decodeNdefSpool(ndefRecords(Buffer.from(String(hex).replace(/[^0-9a-f]/gi, ''), 'hex'))); } catch { return null; } // unknown chip
  }
  /** @type {{ ts: string, uid: string, info: import('../labels/spooltags.js').SpoolTagData|{ error: string }|null }|null} most recently read chip */
  let lastRawTag = null;
  /**
   * ESP32 reader sends UID and raw data (pages 4-39 as hex) -> known chip, TigerTag or unknown.
   * @param {JsonBody} body uid, hex
   * @returns {{ ts: string, uid: string, info: import('../labels/spooltags.js').SpoolTagData|{ error: string }|null }}
   */
  function readRawTag(body) {
    const uid = String(body.uid || '').toUpperCase().replace(/[^0-9A-F]/g, '');
    const info = rawTagInfo(body.hex);
    lastRawTag = { ts: new Date().toISOString(), uid, info };
    return lastRawTag;
  }
  /** Content for the chip of a roll (?id=, format=openspool or OpenPrintTag). @param {URL} url @returns {{ mime: string, data?: string, text?: string }} */
  function encodeSpoolTag(url) {
    const spool = mustExist(getRow('spools', queryId(url)), 'Rolle nicht gefunden');
    if (url.searchParams.get('format') !== 'openspool') {
      return { mime: OPT_MIME, data: encodeOpenPrintTag({ ...spool, remaining_g: effRemaining(spool) }).toString('base64') };
    }
    const sort = db.prepare(`SELECT * FROM sorts WHERE ${varietyWhere()}`).get(spool.manufacturer || '', spool.material || '', spool.color ||
      '') || {};
    return { mime: OSP_MIME, text: encodeOpenSpool(spool, sort) };
  }
  /** @type {RouteTable} */
  const SPOOLTAG_ROUTES = {
    decode: { POST: async ({ req, res }) => reply(res, 200, decodeSpoolTag(await readBody(req))) },
    raw: { POST: async ({ req, res }) => reply(res, 200, readRawTag(await readBody(req))) },
    last: { GET: ({ res }) => reply(res, 200, lastRawTag || {}) },
    encode: { GET: ({ res, url }) => reply(res, 200, encodeSpoolTag(url)) },
  };

  Object.assign(core, /** @satisfies {CoreSpoolTagRoutes} */ ({ SPOOLTAG_ROUTES }));
}
