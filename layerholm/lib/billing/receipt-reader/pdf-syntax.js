// PDF basic syntax for the receipt reader (lib/billing/receipt-reader.js): split characters into values – numbers, names, strings,
// arrays, dictionaries, references ("12 0 R") and operators of the content streams. Written in-house (no third-party
// library, project rule). Works on a latin1 string: one character = one byte of the file.
// Robust rather than strict: broken parts are skipped, reading never goes on forever (nesting and sizes are limited).

/** deepest nesting of arrays/dictionaries – real PDFs need < 10, more is broken or an attack */
const MAX_NEST = 64;
/** no sensible dictionary or array has more entries than this */
const MAX_ITEMS = 100000;
const OCTAL_DIGITS = 3;
const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
const WS_RE = /[\0\t\n\f\r ]/;
const DELIMS = '()<>[]{}/%';
const NUMBER_RE = /^[+-]?(\d+(?:\.\d*)?|\.\d+)$/;

/** Reference to an object ("num gen R"). */
export class PdfRef {
  /**
   * Stores the object and generation number of the reference.
   * @param {number} num object number
   * @param {number} gen generation number
   */
  constructor(num, gen) { this.num = num; this.gen = gen; }
}
/** String (bytes as latin1); hex = written in <…>. */
export class PdfStr {
  /**
   * Stores the content and whether it was written in hexadecimal.
   * @param {string} s bytes as latin1
   * @param {boolean} hex written in <…>
   */
  constructor(s, hex) { this.s = s; this.hex = hex; }
}
/** Operator in the content stream or keyword (obj, stream, R …). */
class PdfKw {
  /**
   * Stores the keyword.
   * @param {string} kw operator or keyword
   */
  constructor(kw) { this.kw = kw; }
}
/** Error while reading that concerns the receipt (the text is for the user). */
export class PdfError extends Error {}
/** Limit exceeded (size, time, count) – aborts the whole reading, not just one object. */
export class PdfLimitError extends PdfError {}

/**
 * @typedef {number|string|boolean|null|PdfRef|PdfStr|PdfKw|any[]|Map<string, any>} PdfValue  names are strings with a leading slash
 * @typedef {Map<string, PdfValue>} PdfDict  keys without "/"
 * @typedef {{ s: string, i: number }} Lexer
 * @typedef {{ t: string, v?: any }} Token  t: num | name | str | hex | kw | [ | ] | << | >> | { | } | eof
 */

/**
 * Set the read head to a text.
 * @param {string} s latin1
 * @param {number} [i=0]
 * @returns {Lexer}
 */
export const lexer = (s, i = 0) => ({ s, i });
/** Is the character whitespace in the PDF sense? @param {string} c @returns {boolean} */
const isWs = (c) => WS_RE.test(c);
/** Is the character a regular character (no whitespace, no delimiter)? @param {string} c @returns {boolean} */
const isRegular = (c) => !isWs(c) && !DELIMS.includes(c);

/** Skip whitespace and comments (% to end of line). @param {Lexer} lx @returns {void} */
function skipWs(lx) {
  const s = lx.s;
  while (lx.i < s.length) {
    const c = s[lx.i];
    if (c === '%') { lx.i = lineEnd(s, lx.i); continue; }
    if (!isWs(c)) return;
    lx.i++;
  }
}
/**
 * Returns the position of the next line end (or the end of the text)
 * @param {string} s
 * @param {number} i
 * @returns {number} position of the next line end (or the end of the text)
 */
function lineEnd(s, i) {
  const m = /[\r\n]/g;
  m.lastIndex = i;
  return m.exec(s) ? m.lastIndex - 1 : s.length;
}

/**
 * Backslash sequence in a (…) string: \n, \(, \053 (octal), line continuation.
 * @param {string} s
 * @param {number} i position after the backslash
 * @returns {{ ch: string, next: number }}
 */
function readEscape(s, i) {
  const c = s[i];
  if (c in ESCAPES) return { ch: ESCAPES[c], next: i + 1 };
  const oct = /^[0-7]{1,3}/.exec(s.slice(i, i + OCTAL_DIGITS));
  if (oct) return { ch: String.fromCharCode(parseInt(oct[0], 8) & 0xff), next: i + oct[0].length };
  if (c === '\r') return { ch: '', next: s[i + 1] === '\n' ? i + 2 : i + 1 };
  if (c === '\n') return { ch: '', next: i + 1 };
  return { ch: c || '', next: i + 1 }; // unknown sequence: the backslash is dropped (as the standard requires)
}

/**
 * (…) string with parenthesis counting and escapes.
 * @param {Lexer} lx positioned on "("
 * @returns {string} Bytes als latin1
 */
function readLiteral(lx) {
  const s = lx.s;
  let depth = 1, out = '', i = lx.i + 1;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') { const e = readEscape(s, i + 1); out += e.ch; i = e.next; continue; }
    if (c === '(') depth++;
    if (c === ')' && --depth === 0) break;
    out += c; i++;
  }
  lx.i = i + 1;
  return out;
}

/**
 * <…> string: hex digits, whitespace ignored, odd count → last digit padded with 0.
 * @param {Lexer} lx positioned on "<"
 * @returns {string} Bytes als latin1
 */
function readHex(lx) {
  const end = lx.s.indexOf('>', lx.i + 1);
  const stop = end < 0 ? lx.s.length : end;
  let hex = lx.s.slice(lx.i + 1, stop).replace(/[^0-9a-fA-F]/g, '');
  if (hex.length % 2) hex += '0';
  lx.i = stop + 1;
  return Buffer.from(hex, 'hex').toString('latin1');
}

/** Run of regular characters (name, number, keyword). @param {Lexer} lx @returns {string} */
function readRegular(lx) {
  const start = lx.i;
  while (lx.i < lx.s.length && isRegular(lx.s[lx.i])) lx.i++;
  return lx.s.slice(start, lx.i);
}
/**
 * Decode a PDF name with #xx sequences.
 * @param {string} raw name without '/', #xx sequences encoded
 * @returns {string}
 */
const decodeName = (raw) => raw.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/** Characters starting with "<" or ">": dictionary brackets or hex string. @param {Lexer} lx @param {string} c @returns {Token} */
function angleToken(lx, c) {
  if (c === '<' && lx.s[lx.i + 1] === '<') { lx.i += 2; return { t: '<<' }; }
  if (c === '>' && lx.s[lx.i + 1] === '>') { lx.i += 2; return { t: '>>' }; }
  if (c === '<') return { t: 'hex', v: readHex(lx) };
  lx.i++;
  return { t: 'kw', v: '>' }; // a single ">" is broken – pass on as a keyword, it gets skipped
}

/** Next token. @param {Lexer} lx @returns {Token} */
export function nextToken(lx) {
  skipWs(lx);
  if (lx.i >= lx.s.length) return { t: 'eof' };
  const c = lx.s[lx.i];
  if (c === '(') return { t: 'str', v: readLiteral(lx) };
  if (c === '<' || c === '>') return angleToken(lx, c);
  if ('[]{}'.includes(c)) { lx.i++; return { t: c }; }
  if (c === '/') { lx.i++; return { t: 'name', v: decodeName(readRegular(lx)) }; }
  if (c === ')') { lx.i++; return { t: 'kw', v: ')' }; }
  const word = readRegular(lx);
  if (NUMBER_RE.test(word)) return { t: 'num', v: Number(word) };
  return { t: 'kw', v: word || lx.s[lx.i++] };
}

/**
 * Integer followed by "gen R"? Then a reference, otherwise a number (the read head stays after the number).
 * @param {Lexer} lx
 * @param {number} num
 * @returns {number|PdfRef}
 */
function maybeRef(lx, num) {
  if (!Number.isInteger(num) || num < 0) return num;
  const save = lx.i;
  const gen = nextToken(lx);
  if (gen.t === 'num' && Number.isInteger(gen.v)) {
    const r = nextToken(lx);
    if (r.t === 'kw' && r.v === 'R') return new PdfRef(num, gen.v);
  }
  lx.i = save;
  return num;
}

/**
 * Read an array […].
 * @param {Lexer} lx
 * @param {number} depth
 * @param {boolean} refs recognise references (not in the content stream)
 * @returns {PdfValue[]}
 */
function parseArray(lx, depth, refs) {
  const out = [];
  for (let n = 0; n < MAX_ITEMS; n++) {
    const tok = nextToken(lx);
    if (tok.t === ']' || tok.t === 'eof') return out;
    out.push(parseValue(lx, depth + 1, refs, tok));
  }
  return out;
}

/**
 * Read a dictionary <<…>>; entries without a name as key are skipped.
 * @param {Lexer} lx
 * @param {number} depth
 * @param {boolean} refs
 * @returns {PdfDict}
 */
function parseDict(lx, depth, refs) {
  /** @type {PdfDict} */
  const d = new Map();
  for (let n = 0; n < MAX_ITEMS; n++) {
    const tok = nextToken(lx);
    if (tok.t === '>>' || tok.t === 'eof') return d;
    if (tok.t === 'name') d.set(tok.v, parseValue(lx, depth + 1, refs));
  }
  return d;
}

/**
 * Read one value.
 * @param {Lexer} lx
 * @param {number} [depth=0]
 * @param {boolean} [refs=true] recognise references like 1 0 R
 * @param {Token} [tok] first token already read
 * @returns {PdfValue}
 */
export function parseValue(lx, depth = 0, refs = true, tok = nextToken(lx)) {
  if (depth > MAX_NEST) throw new PdfError('PDF zu tief verschachtelt');
  switch (tok.t) {
    case 'num': return refs ? maybeRef(lx, tok.v) : tok.v;
    case 'name': return `/${tok.v}`;
    case 'str': return new PdfStr(tok.v, false);
    case 'hex': return new PdfStr(tok.v, true);
    case '[': return parseArray(lx, depth, refs);
    case '<<': return parseDict(lx, depth, refs);
    case 'eof': return null;
    default: return keywordValue(tok);
  }
}
/**
 * Returns true/false/null or a keyword.
 * @param {Token} tok
 * @returns {PdfValue} true/false/null or keyword
 */
function keywordValue(tok) {
  if (tok.v === 'true') return true;
  if (tok.v === 'false') return false;
  if (tok.v === 'null') return null;
  return new PdfKw(String(tok.v ?? tok.t));
}

/** Is the PDF value a dictionary? @param {PdfValue} v @returns {v is PdfDict} */
export const isDict = (v) => v instanceof Map;
/**
 * Returns the name without '/'.
 * @param {PdfValue} v
 * @returns {string|null} name without '/'
 */
export const nameOf = (v) => (typeof v === 'string' && v.startsWith('/') ? v.slice(1) : null);
/** Number from a PDF value, otherwise null. @param {PdfValue} v @returns {number|null} */
export const numOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
