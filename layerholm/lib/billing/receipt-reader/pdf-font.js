// Fonts in the PDF for the receipt reader: which code stands for which character, and how wide is it?
// Order as in the PDF standard: first the /ToUnicode table (bfchar/bfrange), otherwise the encoding of the font
// (WinAnsi, MacRoman, Standard, plus /Differences with glyph names). Widths from /Widths or /W – the text reader needs them
// to recognise gaps between words (and thus spaces).
import { lexer, nextToken, parseValue, PdfStr, PdfRef, isDict, nameOf, numOf } from './pdf-syntax.js';
import { dget, dictAt, getObject, resolve, streamData } from './pdf-file.js';

/** @typedef {import('./pdf-syntax.js').PdfDict} PdfDict @typedef {import('./pdf-file.js').PdfDoc} PdfDoc */
/** @typedef {{ u: string, w: number, space: boolean }} Glyph  w in 1/1000 of the font size */
/**
 * @typedef {object} PdfFont
 * @property {(bytes: string) => Glyph[]} decode
 */
/** @typedef {{ len: number, lo: number, hi: number, dst: string|null, arr: string[]|null }} CmapRange */
/** @typedef {{ space: Array<{ len: number, lo: number, hi: number }>, chars: Map<number, string>, ranges: CmapRange[] }} Cmap */

// Glyph names in code order (names according to the Adobe Glyph List)
/** @type {string[]} glyph names for ASCII 0x20–0x7E */
const ASCII_NAMES = ('space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash '
  + 'zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z '
  + 'bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde').split(' ');
/** @type {string[]} glyph names for ISO-8859-1 0xA0–0xFF */
const LATIN1_NAMES = ('nbspace exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot sfthyphen registered macron '
  + 'degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown '
  + 'Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis '
  + 'Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls '
  + 'agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis '
  + 'eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis').split(' ');
// Windows-1252 0x80–0x9F (empty = unassigned)
const CP1252_HIGH = [0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0,
  0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178];
/** @type {string[]} glyph names for CP1252_HIGH ("-" = unassigned) */
const CP1252_NAMES = ('Euro - quotesinglbase florin quotedblbase ellipsis dagger daggerdbl circumflex perthousand Scaron guilsinglleft OE - Zcaron - '
  + '- quoteleft quoteright quotedblleft quotedblright bullet endash emdash tilde trademark scaron guilsinglright oe - zcaron Ydieresis').split(' ');
// MacRoman 0x80–0xFF (only for old Mac PDFs; order according to Apple)
const MAC_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
/** other common names that are not in the tables above */
const EXTRA_NAMES = { quoteright: '’', quoteleft: '‘', minus: '−', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', dotlessi: 'ı',
  space: ' ', nbspace: ' ', nonbreakingspace: ' ', sfthyphen: '­', softhyphen: '­', middot: '·', Euro: '€', euro: '€', Delta: '∆', Omega: 'Ω', mu: 'µ' };
const DEFAULT_SIMPLE_WIDTH = 556;
const DEFAULT_CID_WIDTH = 1000;
const NARROW = new Set([...' .,:;!|il1tfjrI\'()[]-/']);
const WIDE = new Set([...'mwMW@%']);
const NARROW_WIDTH = 278;
const WIDE_WIDTH = 833;
const CAPITAL_WIDTH = 667;
const MAX_WIDTH_ENTRIES = 70000;
const SPACE_CODE = 32;
const FONT_MATRIX_UNITS = 1000;
const CID_CODE_BYTES = 2;        // usual code length of composite fonts without codespacerange
const MAX_CODE_POINT = 0x10ffff; // largest valid Unicode code point

/** Glyph name → character (built from the tables above) */
const NAME_TO_UNICODE = buildNameTable();
/** Build the table glyph name → character. @returns {Map<string, string>} */
function buildNameTable() {
  const m = new Map(Object.entries(EXTRA_NAMES));
  ASCII_NAMES.forEach((n, i) => m.set(n, String.fromCharCode(0x20 + i)));
  LATIN1_NAMES.forEach((n, i) => m.set(n, String.fromCharCode(0xa0 + i)));
  CP1252_NAMES.forEach((n, i) => { if (n !== '-') m.set(n, String.fromCharCode(CP1252_HIGH[i])); });
  m.set('nbspace', ' ');
  return m;
}

/** Glyph name → character: table, "uni20AC", "u1F600", otherwise empty (custom names such as "g123" cannot be interpreted). @param {string} name @returns {string} */
export function glyphToUnicode(name) {
  const base = name.split('.')[0]; // 'a.sc', 'one.oldstyle' → base character
  if (NAME_TO_UNICODE.has(base)) return NAME_TO_UNICODE.get(base);
  const uni = /^uni([0-9A-Fa-f]{4})+$/.exec(base) ? base.slice(3).match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join('') : null;
  if (uni) return uni;
  const u = /^u([0-9A-Fa-f]{4,6})$/.exec(base);
  return u && parseInt(u[1], 16) <= MAX_CODE_POINT ? String.fromCodePoint(parseInt(u[1], 16)) : '';
}

/**
 * Base encoding as a table code → character.
 * @param {string|null} name WinAnsiEncoding | MacRomanEncoding | StandardEncoding | null
 * @returns {string[]}
 */
function baseEncoding(name) {
  const t = Array.from({ length: 256 }, (_, c) => (c >= 0x20 && c < 0x7f) || c >= 0xa0 ? String.fromCharCode(c) : '');
  if (name === 'MacRomanEncoding') for (let c = 0x80; c < 0x100; c++) t[c] = MAC_HIGH[c - 0x80] || '';
  if (name === 'MacRomanEncoding' || name === 'StandardEncoding') return t;
  CP1252_HIGH.forEach((u, i) => { t[0x80 + i] = u ? String.fromCharCode(u) : ''; });
  return t; // WinAnsi – also for a missing entry (most common encoding of German invoice PDFs)
}

/**
 * Encoding of a simple font including /Differences.
 * @param {PdfDoc} doc
 * @param {PdfDict} fd font
 * @returns {string[]}
 */
function simpleEncoding(doc, fd) {
  const enc = dget(doc, fd, 'Encoding');
  const t = baseEncoding(nameOf(enc) || (isDict(enc) ? nameOf(dget(doc, enc, 'BaseEncoding')) : null));
  const diffs = isDict(enc) ? dget(doc, enc, 'Differences') : null;
  if (!Array.isArray(diffs)) return t;
  let code = 0;
  for (const d of diffs) {
    if (typeof d === 'number') { code = d; continue; }
    const n = nameOf(d);
    if (n && code < 256) t[code++] = glyphToUnicode(n);
  }
  return t;
}

/** UTF-16BE-Bytes (latin1) → Text. @param {string} bytes @returns {string} */
function utf16be(bytes) {
  const b = Buffer.from(bytes.length % 2 ? `${bytes}\0` : bytes, 'latin1');
  return Buffer.from(b).swap16().toString('utf16le');
}
/**
 * Returns the code value (bytes as a large number)
 * @param {string} bytes
 * @returns {number} code value (bytes as a large number)
 */
const codeValue = (bytes) => [...bytes].reduce((v, ch) => v * 256 + ch.charCodeAt(0), 0);
/**
 * Returns a unique key for code + length.
 * @param {number} value
 * @param {number} len
 * @returns {number} unique key for code + length
 */
const codeKey = (value, len) => value * 4 + len;

/** Process the operands of a CMap section (codespacerange, bfchar, bfrange). @param {Cmap} cm @param {string} kw @param {any[]} ops @returns {void} */
function cmapSection(cm, kw, ops) {
  if (kw === 'endcodespacerange') codespaceSection(cm, ops);
  if (kw === 'endbfchar') bfcharSection(cm, ops);
  if (kw === 'endbfrange') for (let i = 0; i + 3 <= ops.length; i += 3) cm.ranges.push(bfRange(ops[i], ops[i + 1], ops[i + 2]));
}
/**
 * Read the codespacerange section of a ToUnicode table.
 * @param {Cmap} cm
 * @param {any[]} ops pairs <lo> <hi>
 * @returns {void}
 */
function codespaceSection(cm, ops) {
  for (let i = 0; i + 2 <= ops.length; i += 2) {
    if (ops[i] instanceof PdfStr && ops[i + 1] instanceof PdfStr) cm.space.push({ len: ops[i].s.length, lo: codeValue(ops[i].s), hi: codeValue(ops[i + 1].s) });
  }
  cm.space.sort((a, b) => a.len - b.len); // check shortest codes first
}
/**
 * Read the bfchar section of a ToUnicode table.
 * @param {Cmap} cm
 * @param {any[]} ops pairs <code> <target> (target as UTF-16 or glyph name)
 * @returns {void}
 */
function bfcharSection(cm, ops) {
  for (let i = 0; i + 2 <= ops.length; i += 2) {
    if (!(ops[i] instanceof PdfStr)) continue;
    const dst = ops[i + 1] instanceof PdfStr ? utf16be(ops[i + 1].s) : glyphToUnicode(nameOf(ops[i + 1]) || '');
    cm.chars.set(codeKey(codeValue(ops[i].s), ops[i].s.length), dst);
  }
}
/**
 * bfrange entry: "<lo> <hi> <target>" (the target counts along) or "<lo> <hi> [<z1> <z2> …]".
 * @param {any} lo
 * @param {any} hi
 * @param {any} dst
 * @returns {CmapRange}
 */
function bfRange(lo, hi, dst) {
  const len = lo instanceof PdfStr ? lo.s.length : 1;
  const r = { len, lo: lo instanceof PdfStr ? codeValue(lo.s) : 0, hi: hi instanceof PdfStr ? codeValue(hi.s) : -1, dst: null, arr: null };
  if (dst instanceof PdfStr) r.dst = utf16be(dst.s);
  if (Array.isArray(dst)) r.arr = dst.map((d) => (d instanceof PdfStr ? utf16be(d.s) : ''));
  return r;
}

/** Read a ToUnicode CMap. @param {string} text @returns {Cmap} */
function parseCmap(text) {
  /** @type {Cmap} */
  const cm = { space: [], chars: new Map(), ranges: [] };
  const lx = lexer(text);
  let ops = [];
  for (let tok = nextToken(lx); tok.t !== 'eof'; tok = nextToken(lx)) {
    if (tok.t === 'kw') { cmapSection(cm, String(tok.v), ops); ops = []; continue; }
    ops.push(parseValue(lx, 0, false, tok));
  }
  return cm;
}

/** Character for a code from the CMap ('' = not contained). @param {Cmap} cm @param {number} value @param {number} len @returns {string|null} */
function cmapLookup(cm, value, len) {
  const hit = cm.chars.get(codeKey(value, len));
  if (hit !== undefined) return hit;
  const r = cm.ranges.find((x) => x.len === len && value >= x.lo && value <= x.hi);
  if (!r) return null;
  if (r.arr) return r.arr[value - r.lo] ?? null;
  if (!r.dst) return null;
  const last = r.dst.charCodeAt(r.dst.length - 1) + (value - r.lo);
  return r.dst.slice(0, -1) + String.fromCharCode(last & 0xffff);
}

/**
 * Length of the next code according to codespacerange (otherwise the default).
 * @param {Cmap|null} cm
 * @param {string} bytes
 * @param {number} i
 * @param {number} fallback
 * @returns {number}
 */
function codeLength(cm, bytes, i, fallback) {
  if (!cm || !cm.space.length) return fallback;
  for (const sp of cm.space) {
    const v = codeValue(bytes.slice(i, i + sp.len));
    if (i + sp.len <= bytes.length && v >= sp.lo && v <= sp.hi) return sp.len;
  }
  return fallback;
}

/** Estimate the width of a character without width information (standard fonts such as Helvetica bring no /Widths). @param {string} u @returns {number} */
function guessWidth(u) {
  if (NARROW.has(u)) return NARROW_WIDTH;
  if (WIDE.has(u)) return WIDE_WIDTH;
  return /[A-ZÄÖÜ]/.test(u) ? CAPITAL_WIDTH : DEFAULT_SIMPLE_WIDTH;
}

/** /W of a CID font: 'c [w1 w2 …]' or 'c1 c2 w'. @param {PdfDoc} doc @param {any[]} w @returns {Map<number, number>} */
function cidWidths(doc, w) {
  const out = new Map();
  for (let i = 0; i < w.length && out.size < MAX_WIDTH_ENTRIES;) {
    const first = numOf(w[i]), next = resolve(doc, w[i + 1]);
    if (first === null) { i++; continue; }
    if (Array.isArray(next)) { next.forEach((x, k) => out.set(first + k, numOf(x) ?? DEFAULT_CID_WIDTH)); i += 2; continue; }
    const last = numOf(next), width = numOf(w[i + 2]);
    for (let c = first; last !== null && c <= last && out.size < MAX_WIDTH_ENTRIES; c++) out.set(c, width ?? DEFAULT_CID_WIDTH);
    i += 3;
  }
  return out;
}

/** ToUnicode table of a font (if present and readable). @param {PdfDoc} doc @param {PdfDict} fd @returns {Cmap|null} */
function toUnicodeOf(doc, fd) {
  const ref = fd.get('ToUnicode');
  const obj = ref instanceof PdfRef ? getObject(doc, ref.num) : null; // a name (/Identity-H) does not help
  const raw = obj ? streamData(doc, obj) : null;
  return raw ? parseCmap(raw.data.toString('latin1')) : null;
}

/**
 * Composite font (Type0): codes usually 2 bytes, widths from the descendant font.
 * @param {PdfDoc} doc
 * @param {PdfDict} fd
 * @param {Cmap|null} cm
 * @returns {PdfFont}
 */
function type0Font(doc, fd, cm) {
  const kids = dget(doc, fd, 'DescendantFonts');
  const cid = Array.isArray(kids) ? resolve(doc, kids[0]) : null;
  const w = isDict(cid) ? dget(doc, cid, 'W') : null;
  const widths = Array.isArray(w) ? cidWidths(doc, w) : new Map();
  const dw = (isDict(cid) && numOf(dget(doc, cid, 'DW'))) || DEFAULT_CID_WIDTH;
  /** Split bytes into characters with width (code length according to the CMap). @param {string} bytes @returns {Glyph[]} */
  const decode = (bytes) => {
    const out = [];
    for (let i = 0; i < bytes.length;) {
      const len = codeLength(cm, bytes, i, CID_CODE_BYTES), code = bytes.slice(i, i + len), v = codeValue(code);
      out.push({ u: (cm && cmapLookup(cm, v, len)) || '', w: widths.get(v) ?? dw, space: len === 1 && v === SPACE_CODE });
      i += len;
    }
    return out;
  };
  return { decode };
}

/** Simple font (Type1, TrueType, Type3): one byte per code. @param {PdfDoc} doc @param {PdfDict} fd @param {Cmap|null} cm @returns {PdfFont} */
function simpleFont(doc, fd, cm) {
  const enc = simpleEncoding(doc, fd);
  const first = numOf(dget(doc, fd, 'FirstChar')) || 0;
  const wv = dget(doc, fd, 'Widths');
  const widths = Array.isArray(wv) ? wv.map((x) => numOf(resolve(doc, x))) : null;
  const missing = numOf(dget(doc, dictAt(doc, fd, 'FontDescriptor'), 'MissingWidth'));
  const fm = dget(doc, fd, 'FontMatrix');
  const scale = Array.isArray(fm) && numOf(fm[0]) ? numOf(fm[0]) * FONT_MATRIX_UNITS : 1; // Type3: widths in glyph space
  /** Character and width for a one-byte code. @param {number} code @returns {Glyph} */
  const glyph = (code) => {
    const u = (cm && cmapLookup(cm, code, 1)) ?? enc[code] ?? '';
    const w = widths ? widths[code - first] ?? missing : null;
    return { u, w: w !== null && w !== undefined ? w * scale : guessWidth(u), space: code === SPACE_CODE };
  };
  return { decode: (bytes) => [...bytes].map((ch) => glyph(ch.charCodeAt(0))) };
}

/** @type {WeakMap<PdfDict, PdfFont>} */
const FONT_CACHE = new WeakMap();

/** Load a font (cached per dictionary). @param {PdfDoc} doc @param {PdfDict|null} fd @returns {PdfFont} */
export function loadFont(doc, fd) {
  if (!fd) return simpleFont(doc, new Map(), null);
  if (FONT_CACHE.has(fd)) return FONT_CACHE.get(fd);
  const cm = toUnicodeOf(doc, fd);
  const font = nameOf(fd.get('Subtype')) === 'Type0' ? type0Font(doc, fd, cm) : simpleFont(doc, fd, cm);
  FONT_CACHE.set(fd, font);
  return font;
}
