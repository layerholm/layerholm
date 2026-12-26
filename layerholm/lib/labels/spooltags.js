// Read open filament chips (and write OpenPrintTag/OpenSpool):
// - OpenSpool: NDEF record "application/json" with protocol "openspool" (phone and ESP32 reader).
// - Creality CFS deliberately not: encrypted Mifare Classic chips, reading would only work by bypassing the encryption.
// - OpenPrintTag (Prusa, MIT): NDEF record "application/vnd.openprinttag", with CBOR inside (meta, main and auxiliary region).
//   Specification: github.com/prusa3d/OpenPrintTag (data/*.yaml, docs_src/nfc_data_format.md)
// - TigerTag (specification CC-BY-4.0, database CC0): raw data NTAG pages 4–39 (no NDEF) – only a reader
//   like the ESP32 with PN532 reads it, not the phone browser. Specification: github.com/TigerTag-Project/TigerTag-RFID-Guide
import { readWithLimit } from '../printers/adapters/common.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { cutText } from '../../shared/cut-text.js';

// ---------- CBOR (only what OpenPrintTag needs) ----------
const CBOR_BREAK = 0xff;
const CBOR_INDEFINITE = -1;

/**
  * Read state while decoding CBOR (pos is advanced while reading).
 * @typedef {{ buf: Buffer, pos: number, dv: DataView }} CborReader
 */
/**
 * Filament data of a chip (common format of all chip kinds).
 * @typedef {{ format: string, brand: string|null, material: string|null, color_hex: string|null,
 *   weight_g: number|null, remaining_g: number|null, [key: string]: any }} SpoolTagData
 */

/** Length/value from the additional bits (ai) of the initial byte; -1 = indefinite length. @param {CborReader} reader @param {number} ai @returns {number} */
function cborReadLength(reader, ai) {
  const { buf, dv } = reader;
  if (ai < 24) return ai;
  if (ai === 24) return buf[reader.pos++];
  if (ai === 25) { const v = dv.getUint16(reader.pos); reader.pos += 2; return v; }
  if (ai === 26) { const v = dv.getUint32(reader.pos); reader.pos += 4; return v; }
  if (ai === 27) { const v = Number(dv.getBigUint64(reader.pos)); reader.pos += 8; return v; }
  if (ai === 31) return CBOR_INDEFINITE;
  throw new Error('CBOR: ungültige Länge');
}

/** Calls `readOne` until the break byte (0xFF) arrives, and skips it. @param {CborReader} reader @param {() => void} readOne @returns {void} */
function cborReadUntilBreak(reader, readOne) {
  while (reader.buf[reader.pos] !== CBOR_BREAK) readOne();
  reader.pos++;
}

/** Half precision (16 bit) → number. @param {number} h @returns {number} */
function halfToFloat(h) {
  const sign = h & 0x8000 ? -1 : 1, exponent = (h >> 10) & 31, fraction = h & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return sign * (fraction ? NaN : Infinity);
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/**
  * Byte sequence (major type 2) or text (major type 3), also in chunks with indefinite length.
 * @param {CborReader} reader
 * @param {number} majorType
 * @param {number} ai
 * @returns {Buffer|string}
 */
function cborReadString(reader, majorType, ai) {
  const n = cborReadLength(reader, ai);
  if (n < 0) {
    const parts = [];
    cborReadUntilBreak(reader, () => parts.push(cborReadItem(reader)));
    return majorType === 2 ? Buffer.concat(parts) : parts.join('');
  }
  const bytes = reader.buf.subarray(reader.pos, reader.pos + n);
  reader.pos += n;
  return majorType === 2 ? Buffer.from(bytes) : bytes.toString('utf8');
}

/** Read a CBOR list (OpenPrintTag). @param {CborReader} reader @param {number} ai @returns {any[]} */
function cborReadArray(reader, ai) {
  const n = cborReadLength(reader, ai);
  const items = [];
  const readOne = () => items.push(cborReadItem(reader));
  if (n < 0) cborReadUntilBreak(reader, readOne);
  else for (let i = 0; i < n; i++) readOne();
  return items;
}

/** Read a CBOR map (OpenPrintTag). @param {CborReader} reader @param {number} ai @returns {Map<any, any>} */
function cborReadMap(reader, ai) {
  const n = cborReadLength(reader, ai);
  const map = new Map();
  const readOne = () => { const key = cborReadItem(reader); map.set(key, cborReadItem(reader)); };
  if (n < 0) cborReadUntilBreak(reader, readOne);
  else for (let i = 0; i < n; i++) readOne();
  return map;
}

/** Simple values and floating point numbers (major type 7). @param {CborReader} reader @param {number} ai @returns {boolean|number|null} */
function cborReadSimple(reader, ai) {
  const { dv } = reader;
  if (ai === 20) return false;
  if (ai === 21) return true;
  if (ai === 22 || ai === 23) return null;
  if (ai === 25) { const h = dv.getUint16(reader.pos); reader.pos += 2; return halfToFloat(h); }
  if (ai === 26) { const v = dv.getFloat32(reader.pos); reader.pos += 4; return v; }
  if (ai === 27) { const v = dv.getFloat64(reader.pos); reader.pos += 8; return v; }
  return null;
}

/** Read any CBOR item. @param {CborReader} reader @returns {any} */
function cborReadItem(reader) {
  if (reader.pos >= reader.buf.length) throw new Error('CBOR zu kurz');
  const initial = reader.buf[reader.pos++], majorType = initial >> 5, ai = initial & 31;
  switch (majorType) {
    case 0: return cborReadLength(reader, ai);
    case 1: return -1 - cborReadLength(reader, ai);
    case 2: case 3: return cborReadString(reader, majorType, ai);
    case 4: return cborReadArray(reader, ai);
    case 5: return cborReadMap(reader, ai);
    case 6: cborReadLength(reader, ai); return cborReadItem(reader); // ignore tag
    default: return cborReadSimple(reader, ai); // major type 7 (there is nothing more with 3 bits)
  }
}

/**
 * Read a CBOR item from `pos`.
 * @param {Buffer} buf
 * @param {number} [pos]
 * @returns {{ value: any, end: number }} end = position directly after it
 */
function cborDecode(buf, pos = 0) {
  const reader = { buf, pos, dv: new DataView(buf.buffer, buf.byteOffset, buf.byteLength) };
  const value = cborReadItem(reader);
  return { value, end: reader.pos };
}
/** Write CBOR (numbers, text, bytes, map with number keys). @param {number|string|Buffer|Map<any, any>} v @returns {Buffer} */
function cborEncode(v) {
  /**
    * Initial byte(s): major type + length or value.
   * @param {number} mt major type
   * @param {number} n
   * @returns {Buffer}
   */
  const head = (mt, n) => {
    if (n < 24) return Buffer.from([(mt << 5) | n]);
    if (n < 256) return Buffer.from([(mt << 5) | 24, n]);
    if (n < 65536) { const b = Buffer.alloc(3); b[0] = (mt << 5) | 25; b.writeUInt16BE(n, 1); return b; }
    const b = Buffer.alloc(5); b[0] = (mt << 5) | 26; b.writeUInt32BE(n, 1); return b;
  };
  if (typeof v === 'number' && Number.isInteger(v)) return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'number') { const b = Buffer.alloc(5); b[0] = 0xfa; b.writeFloatBE(v, 1); return b; }
  if (typeof v === 'string') { const s = Buffer.from(v, 'utf8'); return Buffer.concat([head(3, s.length), s]); }
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cborEncode(k), cborEncode(x)])]);
  throw new Error('CBOR: Typ nicht unterstützt');
}

// ---------- OpenPrintTag ----------
export const OPT_MIME = 'application/vnd.openprinttag';
const OPT_TYPES = ['PLA', 'PETG', 'TPU', 'ABS', 'ASA', 'PC', 'PCTG', 'PP', 'PA6', 'PA11', 'PA12', 'PA66', 'CPE', 'TPE', 'HIPS', 'PHA', 'PET', 'PEI', 'PBT', 'PVB',
  'PVA', 'PEKK', 'PEEK', 'BVOH', 'TPC', 'PPS', 'PPSU', 'PVC', 'PEBA', 'PVDF', 'PPA', 'PCL', 'PES', 'PMMA', 'POM', 'PPE', 'PS', 'PSU', 'TPI', 'SBS', 'OBC', 'EVA', 'PA612'];
const DEFAULT_DIAMETER_MM = 1.75;
const OPT_META_BYTES = 16;     // fixed space for the meta region (contains only the offsets)
const OPT_AUX_RESERVE = 32;    // make the auxiliary region large enough that the remaining amount can be added later
/**
 * Returns "#rrggbb".
 * @param {unknown} b RGBA bytes
 * @returns {string|null} "#rrggbb"
 */
const rgbaHex = (b) => (Buffer.isBuffer(b) && b.length >= 3 ? `#${[...b.subarray(0, 3)].map((x) => x.toString(16).padStart(2, '0')).join('')}` : null);
/**
 * Read OpenPrintTag.
 * @param {Buffer|Uint8Array} payload NDEF payload of the OpenPrintTag record
 * @returns {SpoolTagData}
 */
export function decodeOpenPrintTag(payload) {
  const buf = Buffer.from(payload);
  const meta = cborDecode(buf, 0);
  const m = meta.value instanceof Map ? meta.value : new Map();
  const mainOff = m.has(0) ? m.get(0) : meta.end;
  const main = cborDecode(buf, mainOff).value;
  let aux = null;
  if (m.has(2)) { try { aux = cborDecode(buf, m.get(2)).value; } catch { aux = null; } } // auxiliary region broken: without remaining amount
  // Key numbers per specification (data/*.yaml)
  const field = (k) => (main instanceof Map ? main.get(k) : undefined);
  const full = field(17) ?? field(16) ?? null;
  const consumed = aux instanceof Map ? aux.get(0) ?? null : null;
  const type = Number.isInteger(field(9)) ? OPT_TYPES[field(9)] || `Typ ${field(9)}` : null;
  return {
    format: 'OpenPrintTag',
    brand: field(11) || null, material: field(10) || field(52) || type, material_type: type,
    color_hex: rgbaHex(field(19)), weight_g: full != null ? Math.round(full) : null,
    remaining_g: full != null && consumed != null ? Math.max(0, Math.round(full - consumed)) : null,
    empty_spool_g: field(18) ?? null, density: field(29) ?? null, diameter: field(30) ?? DEFAULT_DIAMETER_MM,
    nozzle_min: field(34) ?? null, nozzle_max: field(35) ?? null, bed_min: field(37) ?? null, bed_max: field(38) ?? null,
    dry_temp: field(57) ?? null, dry_min: field(58) ?? null, gtin: field(4) ?? null,
    location: aux instanceof Map ? aux.get(4) || null : null,
  };
}
/**
  * Build the OpenPrintTag payload for a spool (for writing a chip).
 * @param {{ material?: string, manufacturer?: string, weight_g?: number, color_hex?: string, remaining_g?: number|null }} s spool
 * @returns {Buffer}
 */
export function encodeOpenPrintTag(s) {
  const main = new Map();
  main.set(8, 0); // FFF
  const t = OPT_TYPES.indexOf(String(s.material || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(PLA|PETG|ABS|ASA|TPU|PC|PA\d*).*/, '$1'));
  if (t >= 0) main.set(9, t);
  if (s.material) main.set(10, cutText(String(s.material), 63));
  if (s.manufacturer) main.set(11, cutText(String(s.manufacturer), 31));
  if (s.weight_g) main.set(16, Number(s.weight_g));
  const colorMatch = String(s.color_hex || '').match(/^#?([0-9a-f]{6})/i);
  if (colorMatch) main.set(19, Buffer.from(colorMatch[1], 'hex'));
  const mainBytes = cborEncode(main);
  const aux = new Map();
  const full = Number(s.weight_g) || 0, remaining = s.remaining_g != null ? Number(s.remaining_g) : null;
  aux.set(0, full && remaining != null ? Math.max(0, full - remaining) : 0);
  let auxBytes = cborEncode(aux);
  auxBytes = Buffer.concat([auxBytes, Buffer.alloc(Math.max(0, OPT_AUX_RESERVE - auxBytes.length))]); // room to add later
  // Meta with fixed offsets: meta (max. OPT_META_BYTES) | main | auxiliary
  const meta = cborEncode(new Map([[0, OPT_META_BYTES], [2, OPT_META_BYTES + mainBytes.length]]));
  return Buffer.concat([meta, Buffer.alloc(OPT_META_BYTES - meta.length), mainBytes, auxBytes]);
}

// ---------- OpenSpool ----------
// NDEF record "application/json" with { protocol: "openspool", version: "1.0", type, color_hex (without #), brand, min_temp, max_temp }
// (temperatures as text or number; further fields like subtype are read too, if present)
export const OSP_MIME = 'application/json';
/**
  * Read an OpenSpool record; throws if it is not OpenSpool.
 * @param {string|object} obj JSON text or already parsed object
 * @returns {SpoolTagData}
 */
export function decodeOpenSpool(obj) {
  const o = typeof obj === 'string' ? JSON.parse(obj) : obj;
  if (!o || typeof o !== 'object' || String(o.protocol || '').toLowerCase() !== 'openspool') throw new Error('Kein OpenSpool-Datensatz');
  const positive = (v) => { const x = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : null; };
  const hex = String(o.color_hex || '').replace(/^#/, '').match(/^[0-9a-f]{6}/i);
  const type = cutText(String(o.type || '').trim(), 40) || null;
  return {
    format: 'OpenSpool', brand: cutText(String(o.brand || '').trim(), 60) || null,
    material: cutText([type, String(o.subtype || '').trim()].filter(Boolean).join(' '), 60) || null, material_type: type,
    color_hex: hex ? `#${hex[0].toLowerCase()}` : null, nozzle_min: positive(o.min_temp), nozzle_max: positive(o.max_temp),
    bed_min: positive(o.bed_min_temp), bed_max: positive(o.bed_max_temp), diameter: positive(o.diameter) || DEFAULT_DIAMETER_MM,
    weight_g: positive(o.weight) ? Math.round(positive(o.weight)) : null, remaining_g: null,
  };
}
/** Temperature from the data sheet ("240–250 °C", "220 °C") → [min, max]. @param {string|null|undefined} s @returns {[number|null, number|null]} */
const tempPair = (s) => { const m = String(s || '').match(/(\d{3})(?:\s*[–-]\s*(\d{3}))?/); return m ? [Number(m[1]), Number(m[2] || m[1])] : [null, null]; };
/**
  * OpenSpool JSON for a spool (temperatures from the variety data sheet).
 * @param {{ material?: string, manufacturer?: string, color_hex?: string }} s spool
 * @param {{ nozzle_temp?: string }} [sort] variety
 * @returns {string}
 */
export function encodeOpenSpool(s, sort = {}) {
  const [lo, hi] = tempPair(sort.nozzle_temp);
  const colorMatch = String(s.color_hex || '').match(/^#?([0-9a-f]{6})/i);
  /** @type {Record<string, string>} */
  const o = {
    protocol: 'openspool', version: '1.0', type: cutText(String(s.material || '').split(/\s+/)[0].toUpperCase(), 20) || 'PLA',
    color_hex: colorMatch ? colorMatch[1].toUpperCase() : 'FFFFFF', brand: cutText(String(s.manufacturer || 'Generic'), 40),
  };
  const sub = String(s.material || '').split(/\s+/).slice(1).join(' ').trim();
  if (sub) o.subtype = cutText(sub, 30);
  if (lo) { o.min_temp = String(lo); o.max_temp = String(hi); }
  return JSON.stringify(o);
}

// ---------- NDEF from raw data (ESP32 reader, NTAG from page 4): TLV 0x03 → records ----------
const TLV_NULL = 0x00;
const TLV_NDEF = 0x03;
const TLV_TERMINATOR = 0xfe;
const NDEF_FLAG_LAST = 0x40;
const NDEF_FLAG_SHORT = 0x10;
const NDEF_FLAG_ID = 0x08;

/** Records of an NDEF message. @param {Buffer} msg @returns {Array<{ tnf: number, type: string, payload: Buffer }>} */
function parseNdefMessage(msg) {
  const out = [];
  let p = 0;
  while (p < msg.length) {
    const header = msg[p++], tnf = header & 0x07;
    const typeLength = msg[p++];
    const payloadLength = header & NDEF_FLAG_SHORT ? msg[p++] : msg.readUInt32BE((p += 4) - 4);
    const idLength = header & NDEF_FLAG_ID ? msg[p++] : 0;
    const type = msg.subarray(p, p + typeLength).toString('latin1');
    p += typeLength + idLength;
    out.push({ tnf, type, payload: Buffer.from(msg.subarray(p, p + payloadLength)) });
    p += payloadLength;
    if (header & NDEF_FLAG_LAST) break;
  }
  return out;
}

/**
  * NDEF records from the raw data of a chip (TLV blocks from page 4).
 * @param {Buffer} buf
 * @returns {Array<{ tnf: number, type: string, payload: Buffer }>|null}
 */
export function ndefRecords(buf) {
  let i = 0;
  while (i < buf.length) {
    const tag = buf[i++];
    if (tag === TLV_NULL) continue; // fill byte
    if (tag === TLV_TERMINATOR) return null; // end without NDEF
    let len = buf[i++];
    if (len === 0xff) { len = buf.readUInt16BE(i); i += 2; } // 3-byte length
    if (tag === TLV_NDEF) return parseNdefMessage(buf.subarray(i, i + len));
    i += len;
  }
  return null;
}
/**
  * Read OpenSpool without throwing.
 * @param {Buffer} payload
  * @returns {SpoolTagData|null} null for other JSON (application/json can be anything)
 */
function openSpoolOrNull(payload) {
  try { return decodeOpenSpool(payload.toString('utf8')); } catch { return null; }
}

/**
  * Filament data from NDEF records (OpenPrintTag or OpenSpool) – null if neither.
 * @param {Array<{ tnf: number, type: string, payload: Buffer }>|null|undefined} records
 * @returns {SpoolTagData|null}
 */
export function decodeNdefSpool(records) {
  for (const r of records || []) {
    if (r.tnf === 2 && r.type === OPT_MIME) return decodeOpenPrintTag(r.payload);
    const openSpool = r.tnf === 2 && r.type === OSP_MIME ? openSpoolOrNull(r.payload) : null;
    if (openSpool) return openSpool;
  }
  return null;
}

// ---------- TigerTag (raw data from page 4, big-endian) ----------
const TT_MAGIC = { 0x5bf59264: 'TigerTag', 0xbc0fcb97: 'TigerTag+', 0x6c41a2e1: 'TigerTag (leer)' };
const TT_MIN_BYTES = 80;                    // up to and including the remaining amount (bytes 76–78)
const TT_FETCH_TIMEOUT_MS = 30000;
const TT_MAX_BYTES = 5 * 1024 * 1024;        // the lists are a few hundred kB
const TT_REFRESH_MS = 30 * 86400000;        // reload the list after 30 days
const GRAMS_PER_KG = 1000;
const MINUTES_PER_HOUR = 60;                // drying time is stored in hours on the chip
/**
  * TigerTag reader with the material/manufacturer list of the project (cached in DATA_DIR, refreshed monthly).
 * @param {{ DATA_DIR: string }} deps
 * @returns {{ decode: (hex: string) => SpoolTagData|null, refresh: () => Promise<void> }}
 */
export function createTigerTag({ DATA_DIR }) {
  const DB_FILE = path.join(DATA_DIR, 'tigertag-db.json');
  let tigerDb = { material: {}, brand: {}, ts: 0 };
  try { tigerDb = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { /* not loaded yet */ }
  const BASE = 'https://raw.githubusercontent.com/TigerTag-Project/TigerTag-RFID-Guide/main/database/';
  /** Reload and save the material and manufacturer list. @returns {Promise<void>} */
  async function refresh() {
    /** Read a JSON file with chip data (cached). @param {string} file @returns {Promise<any>} */
    const get = async (file) => {
      const r = await fetch(BASE + file, { signal: AbortSignal.timeout(TT_FETCH_TIMEOUT_MS) });
      if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
      return JSON.parse((await readWithLimit(r, TT_MAX_BYTES, file)).toString('utf8'));
    };
    const [materials, brands] = await Promise.all([get('id_material.json'), get('id_brand.json')]);
    /** List (or object) → { id: name }. @param {any} list @param {string} name @returns {Record<string, string>} */
    const toMap = (list, name) => Object.fromEntries((Array.isArray(list) ? list : Object.values(list || {}))
      .filter((x) => x && x.id != null).map((x) => [x.id, x[name] || x.label || x.name]));
    tigerDb = { material: toMap(materials, 'label'), brand: toMap(brands, 'name'), ts: Date.now() };
    fs.writeFileSync(DB_FILE, JSON.stringify(tigerDb));
  }
  const maybeRefresh = () => { if (Date.now() - (tigerDb.ts || 0) > TT_REFRESH_MS) refresh().catch((e) => console.error('TigerTag-Liste:', errorText(e))); };
  /**
   * Read raw data.
   * @param {string} hex pages 4..39 as hex text (144 bytes)
   * @returns {SpoolTagData|null} null = not a TigerTag
   */
  function decode(hex) {
    const b = Buffer.from(String(hex || '').replace(/[^0-9a-f]/gi, ''), 'hex');
    if (b.length < TT_MIN_BYTES) throw new Error('Zu wenig Daten (Seiten 4–39 nötig)');
    const magic = b.readUInt32BE(0);
    if (!TT_MAGIC[magic]) return null;
    maybeRefresh();
    const unit = { 21: 'g', 35: 'kg', 48: 'ml' }[b[23]] || 'g';
    const measure = b.readUIntBE(20, 3), available = b.readUIntBE(76, 3);
    const toGrams = (v) => (unit === 'kg' ? v * GRAMS_PER_KG : v);
    const materialId = b.readUInt16BE(8), brandId = b.readUInt16BE(14);
    return {
      format: TT_MAGIC[magic],
      brand: tigerDb.brand[brandId] || `Hersteller ${brandId}`, material: tigerDb.material[materialId] || `Material ${materialId}`,
      color_hex: `#${b.subarray(16, 19).toString('hex')}`, diameter: { 56: 1.75, 221: 2.85 }[b[13]] || null,
      weight_g: unit === 'ml' ? null : toGrams(measure), remaining_g: unit === 'ml' || !available ? null : toGrams(available),
      nozzle_min: b.readUInt16BE(24) || null, nozzle_max: b.readUInt16BE(26) || null,
      dry_temp: b[28] || null, dry_min: b[29] ? b[29] * MINUTES_PER_HOUR : null,
      bed_min: b[30] || null, bed_max: b[31] || null, note: b.subarray(48, 76).toString('utf8').replace(/\0+$/, '').trim() || null,
    };
  }
  return { decode, refresh };
}
