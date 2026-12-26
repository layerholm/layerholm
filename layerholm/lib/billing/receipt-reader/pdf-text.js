// Read text from the pages of a PDF (receipt reader). The content streams are recomputed: text matrix (Tm/Td/TD/T*),
// font (Tf), spacing (Tc/Tw/Tz/TL/Ts), output (Tj, TJ, ' and "), forms (Do) and the graphics matrix (cm, q/Q).
// Every piece of text thus gets a position on the page. Lines are built from that: pieces at the same height side by side,
// from left to right – so a label such as "invoice number:" and the value after it end up on one line, even if the PDF draws them
// separately. Large gaps (columns) become three spaces so that the rules can recognise columns.
import { lexer, nextToken, parseValue, PdfStr, PdfRef, isDict, nameOf, numOf } from './pdf-syntax.js';
import { checkTime, dget, dictAt, getObject, resolve, streamData, catalog } from './pdf-file.js';
import { loadFont } from './pdf-font.js';

/** @typedef {import('./pdf-syntax.js').PdfDict} PdfDict @typedef {import('./pdf-syntax.js').PdfValue} PdfValue */
/** @typedef {import('./pdf-file.js').PdfDoc} PdfDoc @typedef {import('./pdf-font.js').PdfFont} PdfFont */
/** @typedef {number[]} Matrix [a b c d e f] */
/** @typedef {{ x0: number, y0: number, x1: number, size: number, text: string }} Segment */
/** @typedef {{ dict: PdfDict, resources: PdfDict|null }} PdfPage */
/**
 * @typedef {object} TextState
 * @property {PdfDoc} doc
 * @property {Matrix} ctm
 * @property {Matrix[]} stack
 * @property {Matrix} tm
 * @property {Matrix} tlm
 * @property {PdfFont|null} font
 * @property {number} size
 * @property {number} tc character spacing
 * @property {number} tw word spacing
 * @property {number} th horizontal scaling (1 = 100 %)
 * @property {number} tl line spacing
 * @property {number} rise
 * @property {Segment[]} segs
 * @property {number} ops counted operators
 */

const IDENTITY = [1, 0, 0, 1, 0, 0];
/** the receipt reader does not read more pages – the data are on the first pages */
const MAX_TEXT_PAGES = 20;
const MAX_PAGES = 500;
/** forms in forms at most this deep (against loops) */
const MAX_FORM_DEPTH = 4;
/** this many operators per file, then it is over */
const MAX_OPS = 3000000;
const TIME_CHECK_EVERY = 2000;
const TEXT_UNITS = 1000;
const PERCENT = 100;
/** Gap from this fraction of the font size = space; from COLUMN_GAP = new column */
const SPACE_GAP = 0.2;
const COLUMN_GAP = 2.5;
const COLUMN_MARK = '   ';
/** Pieces count as one line if their baselines are at most this far apart (fraction of the font size) */
const LINE_TOLERANCE = 0.45;
const MIN_LINE_TOLERANCE = 1.5;

/**
 * Multiply two matrices.
 * @param {Matrix} m
 * @param {Matrix} n
 * @returns {Matrix} m × n
 */
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
/** Transform a point with a matrix. @param {Matrix} m @param {number} x @param {number} y @returns {number[]} */
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/**
 * Returns six numbers or null.
 * @param {PdfValue[]} a
 * @returns {Matrix|null} six numbers or null
 */
const matrixOf = (a) => (a.length >= 6 && a.slice(-6).every((v) => typeof v === 'number') ? /** @type {Matrix} */ (a.slice(-6)) : null);
/**
 * Returns the k-th number counted from the back, starting at the last operands.
 * @param {PdfValue[]} a
 * @param {number} [k=0]
 * @returns {number} k-th number counted from the back, starting at the last operands
 */
const num = (a, k = 0) => numOf(a[a.length - 1 - k]) ?? 0;

/**
 * Walk the page tree; resources are inherited from above.
 * @param {PdfDoc} doc
 * @param {PdfDict|null} node
 * @param {PdfDict|null} inherited
 * @param {PdfPage[]} out
 * @param {Set<PdfDict>} seen
 * @returns {void}
 */
function walkPages(doc, node, inherited, out, seen) {
  if (!node || seen.has(node) || out.length >= MAX_PAGES) return;
  seen.add(node);
  const resources = dictAt(doc, node, 'Resources') || inherited;
  const kids = dget(doc, node, 'Kids');
  if (!Array.isArray(kids)) { out.push({ dict: node, resources }); return; }
  for (const k of kids) {
    const kid = resolve(doc, k);
    if (isDict(kid)) walkPages(doc, kid, resources, out, seen);
  }
}

/** All pages in reading order (if the page tree is missing, the objects /Type /Page in file order). @param {PdfDoc} doc @returns {PdfPage[]} */
export function pdfPages(doc) {
  /** @type {PdfPage[]} */
  const out = [];
  walkPages(doc, dictAt(doc, catalog(doc), 'Pages'), null, out, new Set());
  if (out.length) return out;
  for (const num of doc.index.keys()) {
    const o = getObject(doc, num);
    if (o && isDict(o.value) && nameOf(o.value.get('Type')) === 'Page') out.push({ dict: o.value, resources: dictAt(doc, o.value, 'Resources') });
  }
  return out;
}

/** Content of a page (one stream or several in a row) as text. @param {PdfDoc} doc @param {PdfDict} page @returns {string} */
function pageContent(doc, page) {
  const c = page.get('Contents');
  const resolved = resolve(doc, c);
  const refs = Array.isArray(resolved) ? resolved : [c];
  const parts = refs.map((r) => (r instanceof PdfRef ? streamData(doc, getObject(doc, r.num)) : null));
  return parts.filter((p) => p && !p.imageFilter).map((p) => p.data.toString('latin1')).join('\n');
}

/**
 * Move the text on (after an output or a TJ adjustment).
 * @param {TextState} st
 * @param {number} tx in text space units
 * @returns {void}
 */
function advance(st, tx) {
  const m = st.tm;
  st.tm = [m[0], m[1], m[2], m[3], m[4] + tx * m[0], m[5] + tx * m[1]];
}

/**
 * Output text: decode characters, store a piece with its position, move the position on.
 * @param {TextState} st
 * @param {PdfValue} v String-Operand
 * @returns {void}
 */
function show(st, v) {
  if (!(v instanceof PdfStr) || !st.font) return;
  let tx = 0, text = '';
  for (const g of st.font.decode(v.s)) {
    text += g.u;
    tx += ((g.w / TEXT_UNITS) * st.size + st.tc + (g.space ? st.tw : 0)) * st.th;
  }
  const m = mul(st.tm, st.ctm);
  const [x0, y0] = apply(m, 0, st.rise);
  advance(st, tx);
  const [x1] = apply(mul(st.tm, st.ctm), 0, st.rise);
  const size = Math.abs(st.size * Math.hypot(m[2], m[3])) || 1;
  if (text) st.segs.push({ x0: Math.min(x0, x1), y0, x1: Math.max(x0, x1), size, text });
}
/**
 * Output a TJ text array: strings and adjustments.
 * @param {TextState} st
 * @param {PdfValue} arr TJ array: strings and adjustments (in 1/1000 of the font size)
 * @returns {void}
 */
function showArray(st, arr) {
  if (!Array.isArray(arr)) return;
  for (const el of arr) {
    if (typeof el === 'number') advance(st, (-el / TEXT_UNITS) * st.size * st.th);
    else show(st, el);
  }
}
/**
 * Returns a new line offset by tx/ty.
 * @param {TextState} st
 * @param {number} tx
 * @param {number} ty
 * @returns {void} new line offset by tx/ty
 */
function moveLine(st, tx, ty) { st.tlm = mul([1, 0, 0, 1, tx, ty], st.tlm); st.tm = st.tlm; }

/** Get the font from the resources. @param {TextState} st @param {PdfDict|null} res @param {PdfValue} name @returns {PdfFont|null} */
function fontFrom(st, res, name) {
  const fonts = dictAt(st.doc, res, 'Font');
  const fd = fonts && nameOf(name) ? resolve(st.doc, fonts.get(nameOf(name))) : null;
  return isDict(fd) ? loadFont(st.doc, fd) : loadFont(st.doc, null);
}

/** Operators that only set state. @type {Record<string, (st: TextState, a: PdfValue[]) => void>} */
const STATE_OPS = {
  q: (st) => { st.stack.push(st.ctm); },
  Q: (st) => { st.ctm = st.stack.pop() || st.ctm; },
  cm: (st, a) => { const m = matrixOf(a); if (m) st.ctm = mul(m, st.ctm); },
  BT: (st) => { st.tm = IDENTITY; st.tlm = IDENTITY; },
  Td: (st, a) => moveLine(st, num(a, 1), num(a)),
  TD: (st, a) => { st.tl = -num(a); moveLine(st, num(a, 1), num(a)); },
  Tm: (st, a) => { const m = matrixOf(a); if (m) { st.tm = m; st.tlm = m; } },
  'T*': (st) => moveLine(st, 0, -st.tl),
  Tc: (st, a) => { st.tc = num(a); },
  Tw: (st, a) => { st.tw = num(a); },
  Tz: (st, a) => { st.th = num(a) / PERCENT; },
  TL: (st, a) => { st.tl = num(a); },
  Ts: (st, a) => { st.rise = num(a); },
  Tj: (st, a) => show(st, a[a.length - 1]),
  TJ: (st, a) => showArray(st, a[a.length - 1]),
  "'": (st, a) => { moveLine(st, 0, -st.tl); show(st, a[a.length - 1]); },
  '"': (st, a) => { st.tw = num(a, 2); st.tc = num(a, 1); moveLine(st, 0, -st.tl); show(st, a[a.length - 1]); },
};

/**
 * Process a form XObject (Do) with its own matrix and its own resources.
 * @param {TextState} st
 * @param {PdfDict|null} res
 * @param {PdfValue} name
 * @param {number} depth
 * @returns {void}
 */
function runForm(st, res, name, depth) {
  const xo = dictAt(st.doc, res, 'XObject');
  const ref = xo && nameOf(name) ? xo.get(nameOf(name)) : null;
  const obj = ref instanceof PdfRef ? getObject(st.doc, ref.num) : null;
  if (!obj || !isDict(obj.value) || nameOf(obj.value.get('Subtype')) !== 'Form' || depth >= MAX_FORM_DEPTH) return;
  const raw = streamData(st.doc, obj);
  if (!raw || raw.imageFilter) return;
  const saved = st.ctm;
  const fm = dget(st.doc, obj.value, 'Matrix');
  if (Array.isArray(fm)) st.ctm = mul(matrixOf(fm) || IDENTITY, st.ctm);
  runContent(st, raw.data.toString('latin1'), dictAt(st.doc, obj.value, 'Resources') || res, depth + 1);
  st.ctm = saved;
}

/** Skip an inline image (BI … ID <data> EI) – the data are binary and not text. @param {import('./pdf-syntax.js').Lexer} lx @returns {void} */
function skipInlineImage(lx) {
  const id = lx.s.indexOf('ID', lx.i);
  const ei = /\sEI(?=[\s]|$)/g;
  ei.lastIndex = id < 0 ? lx.i : id + 2;
  lx.i = ei.exec(lx.s) ? ei.lastIndex : lx.s.length;
}

/**
 * Execute one operator.
 * @param {TextState} st
 * @param {string} op
 * @param {PdfValue[]} a operands
 * @param {PdfDict|null} res
 * @param {number} depth
 * @returns {void}
 */
function operator(st, op, a, res, depth) {
  if (op in STATE_OPS) STATE_OPS[op](st, a);
  else if (op === 'Tf') { st.font = fontFrom(st, res, a[a.length - 2]); st.size = num(a); }
  else if (op === 'Do') runForm(st, res, a[a.length - 1], depth);
  if (++st.ops % TIME_CHECK_EVERY === 0) checkTime(st.doc);
  if (st.ops > MAX_OPS) throw new RangeError('zu viele Operatoren');
}

/** Process a content stream. @param {TextState} st @param {string} text @param {PdfDict|null} res @param {number} depth @returns {void} */
function runContent(st, text, res, depth) {
  const lx = lexer(text);
  let args = [];
  for (let tok = nextToken(lx); tok.t !== 'eof'; tok = nextToken(lx)) {
    if (tok.t !== 'kw') { args.push(parseValue(lx, 0, false, tok)); continue; }
    if (tok.v === 'BI') skipInlineImage(lx);
    else operator(st, String(tok.v), args, res, depth);
    args = [];
  }
}

/**
 * Gap between two pieces → '', a space or a column character.
 * @param {number} gap
 * @param {number} size
 * @param {string} before text before it (if it ends with a space, no further one is needed)
 * @returns {string}
 */
function gapText(gap, size, before) {
  if (gap > COLUMN_GAP * size) return COLUMN_MARK;
  return gap > SPACE_GAP * size && !/\s/.test(before.slice(-1)) ? ' ' : '';
}

/** Assemble the pieces of a line from left to right; text drawn twice (fake bold) only once. @param {Segment[]} items @returns {string} */
function lineText(items) {
  let out = '', prev = null;
  for (const it of [...items].sort((a, b) => a.x0 - b.x0)) {
    if (prev && it.text === prev.text && Math.abs(it.x0 - prev.x0) < 1) continue;
    out += prev ? gapText(it.x0 - prev.x1, Math.max(it.size, prev.size), out) + it.text : it.text;
    prev = it;
  }
  return withoutTrailingEmpty(out);
}
/**
 * Remove trailing spaces and tabs – without a regex (audit run 5, A2-01: /[ \t]+$/ ran quadratically on long runs of spaces).
 * @param {string} s
 * @returns {string}
 */
function withoutTrailingEmpty(s) {
  let e = s.length;
  while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t')) e--;
  return s.slice(0, e);
}

/** Arrange pieces into lines: top to bottom, same height = one line. @param {Segment[]} segs @returns {string[]} */
function segmentsToLines(segs) {
  /** @type {Array<{ y: number, size: number, items: Segment[] }>} */
  const lines = [];
  for (const s of [...segs].sort((a, b) => b.y0 - a.y0 || a.x0 - b.x0)) {
    const line = lines.at(-1);
    const tol = line ? Math.max(MIN_LINE_TOLERANCE, LINE_TOLERANCE * Math.min(line.size, s.size)) : 0;
    if (line && Math.abs(line.y - s.y0) <= tol) line.items.push(s);
    else lines.push({ y: s.y0, size: s.size, items: [s] });
  }
  return lines.map((l) => lineText(l.items)).filter((t) => t.trim());
}

/**
 * Text of a page.
 * @param {PdfDoc} doc
 * @param {PdfPage} page
 * @returns {string[]} lines
 */
function pageLines(doc, page) {
  /** @type {TextState} */
  const st = { doc, ctm: IDENTITY, stack: [], tm: IDENTITY, tlm: IDENTITY, font: null, size: 1, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, segs: [], ops: 0 };
  try { runContent(st, pageContent(doc, page.dict), page.resources, 0); } catch (e) {
    if (!(e instanceof RangeError)) throw e; // too many operators: what has been read so far counts
  }
  return segmentsToLines(st.segs);
}

/** Whole text of the first pages, line by line. @param {PdfDoc} doc @returns {string} */
export function extractText(doc) {
  return pdfPages(doc).slice(0, MAX_TEXT_PAGES).map((p) => pageLines(doc, p).join('\n')).join('\n');
}
