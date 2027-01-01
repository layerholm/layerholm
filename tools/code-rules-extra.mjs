// Extra rules for code-check.mjs (audit run 8, J8-01 / audit run 7, J7-8): what the basic rules (length, depth, JSDoc on
// declarations, line length) do not see.
//   - silent catch: an empty catch block or .catch(() => {} / null / undefined) without a comment on the same line is an error.
//     An error may be skipped on purpose, but then the comment says why.
//   - magic numbers, duplicate code places, one-liners without JSDoc and factories longer than FACTORY_NEW lines: measured per file and
//     compared with the fixed state (tools/code-state.json). A value that rises is an error; when it falls, "--lower-state" writes the
//     new state. So the stock shrinks step by step and new code cannot make it bigger.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Factories that are new (or not in the state) may be at most this long. */
export const FACTORY_NEW = 150;
/** Factories above this length count as "large" (own number in the report, R23). */
export const FACTORY_LARGE = 250;
/** Target for the number of factories above FACTORY_NEW lines (owner decision, R23): only a visible goal, not an error. */
export const FACTORY_TARGET = 70;
/** Longest allowed file in lines (R22). Longer files are listed in the state under "long" and may only get shorter. */
export const MAX_FILE = 1100;
/** Window in tokens for duplicate places: this many tokens in the same order count as a copy. */
export const DUPLICATE_TOKEN = 70;
/** Numbers that are no magic numbers (zero, one, two: start, step, half/pair). */
const NO_MAGIC = new Set(['0', '1', '2']);
/** HTTP status codes (100-599) as argument, comparison or value are clear enough. */
const HTTP_STATUS = /^[1-5]\d\d$/;
/** Tokens before a number after which it counts as a status code. */
const STATUS_BEFORE = new Set(['(', '===', '!==', ',', ':']);
/** Line with a named constant in CAPITALS: the number is being named right there. */
const CONSTANT = /^\s*(?:export\s+)?const\s+[A-Z][A-Z0-9_]*\s*=/;
/** empty catch block: catch {} or catch (e) {} without a comment between the braces */
const EMPTY_CATCH = /\bcatch\s*(?:\([^()]*\))?\s*\{\s*\}/g;
/** .catch with a callback that does nothing */
const SILENT_CALLBACK = /\.catch\(\s*(?:\(\s*[\w$]*\s*\)|[\w$]+)\s*=>\s*(?:\{\s*\}|null|undefined|void 0)\s*\)/;
/** catch block that only returns a replacement value: catch { return null; } (strings have become "" before) */
const REPLACEMENT_CATCH = /\bcatch\s*(?:\([^()]*\))?\s*\{\s*return\b[^;{}]*;?\s*\}/;
/** .catch with a callback that only returns a fixed replacement value: .catch(() => false / [] / ({}) / "" / 0 / -1 / true) */
const REPLACEMENT_CALLBACK = /\.catch\(\s*(?:\(\s*[\w$]*\s*\)|[\w$]+)\s*=>\s*(?:false|true|\[\s*\]|\(\s*\{\s*\}\s*\)|""|-?\d+)\s*\)/;

/**
 * Silent catch places of a file.
 * @param {string} file relative name
 * @param {string} src source text
 * @returns {{ file: string, line: number, kind: 'catch', text: string }[]}
 */
export function silenceCatches(file, src) {
  const text = src.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const found = new Set();
  lines.forEach((line, i) => {
    const code = withoutStrings(line);
    EMPTY_CATCH.lastIndex = 0;
    const empty = EMPTY_CATCH.test(code), callback = SILENT_CALLBACK.test(code);
    if ((empty || callback) && !/\/\/|\/\*/.test(code)) found.add(i + 1);
  });
  // empty block over several lines (catch (e) {newline}): missed line by line (audit run 9, J9-09)
  EMPTY_CATCH.lastIndex = 0;
  for (const m of text.matchAll(EMPTY_CATCH)) {
    const line = text.slice(0, m.index).split('\n').length, code = withoutStrings(lines[line - 1]);
    if (m[0].includes('\n') && /\bcatch\b/.test(code) && !/\/\/|\/\*/.test(code)) found.add(line);
  }
  return [...found].sort((a, b) => a - b).map((line) => ({ file, line, kind: /** @type {'catch'} */ ('catch'),
    text: 'Error is skipped silently: write the reason as a comment or report it' }));
}

/**
 * catch places that replace an error with a fixed value, without a comment on the same line (audit run 9,
 * J9-09). Often right (JSON with a default), but also the place where a database error silently becomes "empty", so they
 * count against the state (must not rise); new code writes the reason.
 * @param {string} file relative name
 * @param {string} src source text
 * @returns {{ file: string, line: number, kind: 'replacement', text: string }[]}
 */
export function replacementCatches(file, src) {
  const out = [];
  src.replace(/\r\n/g, '\n').split('\n').forEach((line, i) => {
    const code = withoutStrings(line);
    if ((REPLACEMENT_CATCH.test(code) || REPLACEMENT_CALLBACK.test(code)) && !/\/\/|\/\*/.test(code)) {
      out.push({ file, line: i + 1, kind: /** @type {'replacement'} */ ('replacement'), text: 'Error becomes a replacement value: write the reason as a comment' });
    }
  });
  return out;
}

/** Finding key of the audit runs in a comment: role (A, F, J, K, BT, L, D ...), run, optional part, then number (A2-705, bt11-3, F9b-04) */
const FINDING_KEY = /(?<![\w[\\-])(?:[A-Za-z]{1,2})\d{1,2}[a-z]{0,2}-\d{1,3}(?![\w-])/g;
/** Character ranges in patterns (z0-9, f0-9) are no keys */
const CHAR_RANGE = /^[A-Za-z]0-9$/;
/** A comment with a key needs at least this many words of reason (without the key and "audit run n") */
const MIN_REASON_WORDS = 5;

/**
 * Comment text of a line (after the first "//" outside a string), else empty.
 * @param {string} line
 * @returns {string}
 */
function lineComment(line) {
  const code = withoutStrings(line);
  const at = code.indexOf('//');
  if (at < 0) return '';
  const quotes = (code.slice(0, at).match(/""/g) || []).length;
  let from = 0;
  for (let k = 0; k <= quotes; k++) from = line.indexOf('//', from) + (k < quotes ? 2 : 0);
  return line.slice(from + 2);
}

/**
 * Comment blocks of a file: consecutive lines with "//", slash-star blocks and end-of-line comments, each with start line and text.
 * @param {string[]} lines
 * @returns {{ line: number, text: string }[]}
 */
function commentBlocks(lines) {
  const out = [];
  let open = null, inBlock = false;
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (inBlock) { open.text += ` ${trimmed}`; inBlock = !trimmed.includes('*/'); return; }
    const whole = trimmed.startsWith('//') || trimmed.startsWith('/*');
    const text = whole ? trimmed.slice(2) : lineComment(line);
    if (whole && open?.continuing && open.line - 1 + open.count === i && trimmed.startsWith('//')) { open.text += ` ${text}`; open.count++; return; }
    open = text ? { line: i + 1, text, count: 1, continuing: trimmed.startsWith('//') } : null;
    if (open) out.push(open);
    inBlock = Boolean(open) && trimmed.startsWith('/*') && !trimmed.includes('*/');
  });
  return out.map(({ line, text }) => ({ line, text }));
}

/**
 * Finding keys in comments without a reason (R15): the comment itself must say what it was about; the key is only a
 * reference. Measured per comment block, counted against the state (must not rise); new code writes the reason.
 * @param {string} file relative name
 * @param {string} src source text
 * @returns {{ file: string, line: number, kind: 'finding', text: string }[]}
 */
export function bareFindingKeys(file, src) {
  const out = [];
  for (const { line, text } of commentBlocks(src.replace(/\r\n/g, '\n').split('\n'))) {
    const keys = [...text.matchAll(FINDING_KEY)].filter((m) => !CHAR_RANGE.test(m[0]));
    if (!keys.length) continue;
    const reason = text.replace(FINDING_KEY, ' ').replace(/(?:audit|review) run\s*[\d.]+/gi, ' ').match(/[\p{L}ÄÖÜäöüß]{3,}/gu) || [];
    if (reason.length < MIN_REASON_WORDS) {
      out.push({ file, line, kind: /** @type {'finding'} */ ('finding'), text: `Finding key ${keys[0][0]} without a reason in the comment: write the reason` });
    }
  }
  return out;
}

/**
 * Line without the content of its strings: otherwise the "//" in "https://..." counted as a comment (a silent catch on the same
 * line stayed unnoticed), and an empty catch block inside a text counted as code (audit run 9, J9-09).
 * @param {string} line
 * @returns {string}
 */
function withoutStrings(line) {
  return line.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""');
}

/**
 * Magic numbers: number tokens except 0/1/2, except HTTP status codes in a typical place and except in the value of a
 * CAPITAL constant (namedNumbers).
 * @param {{ t: string, w: string, z: number }[]} toks tokens from tokenize()
 * @param {string[]} lines source lines
 * @returns {number[]} line numbers of the findings (one per finding)
 */
export function magicNumbers(toks, lines) {
  const out = [], named = namedNumbers(toks, lines);
  toks.forEach((t, k) => {
    if (t.t !== 'n' || NO_MAGIC.has(t.w)) return;
    if (HTTP_STATUS.test(t.w) && STATUS_BEFORE.has(toks[k - 1]?.w)) return;
    if (named.has(k)) return;
    out.push(t.z);
  });
  return out;
}

/** Name of a constant in CAPITALS */
const LARGE_NAME = /^[A-Z][A-Z0-9_]*$/;
/** opening and closing brackets (for the depth inside a line) */
const OPENING = new Set(['(', '[', '{']), CLOSING = new Set([')', ']', '}']);

/**
 * Number tokens that name a CAPITAL constant: in a line "const NAME = ..." only the numbers in the value of a name in
 * CAPITALS. Before, the whole line counted: with "const LIMIT = 5, factor = 42" the 42 stayed unnoticed (audit run 9, J9-09).
 * @param {{ t: string, w: string, z: number }[]} toks
 * @param {string[]} lines
 * @returns {Set<number>} indexes of the number tokens
 */
function namedNumbers(toks, lines) {
  const free = new Set();
  let name = '', depth = 0, line = 0;
  toks.forEach((t, k) => {
    if (t.z !== line) { line = t.z; name = ''; depth = 0; }
    if (!CONSTANT.test(lines[t.z - 1] || '')) return;
    if (OPENING.has(t.w)) depth++;
    else if (CLOSING.has(t.w)) depth--;
    else if (depth === 0 && t.w === ',') name = '';
    else if (depth === 0 && t.t === 'w' && toks[k + 1]?.w === '=') name = t.w;
    else if (t.t === 'n' && LARGE_NAME.test(name)) free.add(k);
  });
  return free;
}

/**
 * Duplicate code places over all files: every sequence of DUPLICATE_TOKEN tokens that occurs a second time somewhere.
 * Per file the lines that lie in such a sequence are counted (both places count).
 * @param {{ file: string, toks: { t: string, w: string, z: number }[] }[]} files
 * @returns {{ lines: Map<string, number>, pairs: { a: string, b: string }[] }} lines: file to duplicate lines; pairs: examples
 */
export function duplicates(files) {
  const ids = new Map(), follow = files.map((d) => ({ file: d.file, z: d.toks.map((t) => t.z), id: d.toks.map((t) => tokenId(ids, t)) }));
  /** @type {Map<number, { f: number, k: number }>} first place per window checksum */
  const first = new Map(), marked = follow.map(() => new Set()), pairs = [];
  follow.forEach((f, fi) => windowRun(f.id, (k, h) => {
    const before = first.get(h);
    if (!before) { first.set(h, { f: fi, k }); return; }
    if ((before.f === fi && k - before.k < DUPLICATE_TOKEN) || !same(follow[before.f].id, before.k, f.id, k)) return;
    mark(marked[fi], f.z, k);
    mark(marked[before.f], follow[before.f].z, before.k);
    if (pairs.length < 50 && !alreadyReported(pairs, follow[before.f].file, f.file)) pairs.push({ a: `${follow[before.f].file}:${follow[before.f].z[before.k]}`, b:
      `${f.file}:${f.z[k]}` });
  }));
  return { lines: new Map(follow.map((f, i) => [f.file, marked[i].size])), pairs };
}

/**
 * Is there already an example for this pair of files? (A long block would give one example per token otherwise.)
 * @param {{ a: string, b: string }[]} pairs
 * @param {string} da
 * @param {string} db
 * @returns {boolean}
 */
const alreadyReported = (pairs, first, second) => pairs.some((x) => x.a.startsWith(`${first}:`) && x.b.startsWith(`${second}:`));

/**
 * Fixed number per token (kind and text), so windows compare fast.
 * @param {Map<string, number>} ids
 * @param {{ t: string, w: string }} t
 * @returns {number}
 */
function tokenId(ids, t) {
  const key = `${t.t}${t.w}`;
  if (!ids.has(key)) ids.set(key, ids.size + 1);
  return /** @type {number} */ (ids.get(key));
}

/** Base of the rolling checksum (a prime). */
const HASH_BASE = 1000003;

/**
 * Rolling checksum over all windows of length DUPLICATE_TOKEN; calls visit(start, checksum) for every window.
 * @param {number[]} id token numbers
 * @param {(k: number, h: number) => void} visit
 * @returns {void}
 */
function windowRun(id, visit) {
  if (id.length < DUPLICATE_TOKEN) return;
  let h = 0, high = 1;
  for (let i = 0; i < DUPLICATE_TOKEN; i++) { h = (Math.imul(h, HASH_BASE) + id[i]) | 0; if (i) high = Math.imul(high, HASH_BASE); }
  visit(0, h);
  for (let k = 1; k + DUPLICATE_TOKEN <= id.length; k++) {
    h = (Math.imul(h - Math.imul(id[k - 1], high), HASH_BASE) + id[k + DUPLICATE_TOKEN - 1]) | 0;
    visit(k, h);
  }
}

/**
 * Are the two windows really equal (checksums may match by chance)?
 * @param {number[]} a
 * @param {number} ka
 * @param {number[]} b
 * @param {number} kb
 * @returns {boolean}
 */
function same(a, ka, b, kb) {
  for (let i = 0; i < DUPLICATE_TOKEN; i++) if (a[ka + i] !== b[kb + i]) return false;
  return true;
}

/**
 * Remember the lines of a window as duplicate.
 * @param {Set<number>} lineSet
 * @param {number[]} z line per token
 * @param {number} k start of the window
 * @returns {void}
 */
function mark(lineSet, z, k) {
  for (let i = k; i < k + DUPLICATE_TOKEN; i++) lineSet.add(z[i]);
}


// ---------- State: measured values per file that must not rise ----------

/** @typedef {{ files: Record<string, Record<string, number>>, factories: Record<string, number>, long?: Record<string, number> }} StateData */

/** Old German keys of the state files and their English names (tools/legacy/state-keys.json). */
const LEGACY_KEYS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'legacy', 'state-keys.json'), 'utf8')).keys;

/**
 * Note text at the top of the state files (code-state.json, type-state.json): what the file is and how missing entries read.
 * @param {string} what what is measured, e.g. "Measured values per file"
 * @param {string} tool tool that measures, e.g. "tools/code-check.mjs"
 * @returns {string}
 */
export function stateHint(what, tool) {
  return `${what} (${tool}); the totals over all files must not rise. Change only with --lower-state. Only files with at least one value above 0 `
    + 'are listed: a file without an entry counts as 0 for every measure, and a total that rises is an error at once.';
}

/**
 * How many measured files are not written to the state because all their values are 0 (note after --create-state/--lower-state).
 * @param {{ files: Record<string, unknown> }} measured measurement
 * @param {{ files: Record<string, unknown> }} fresh state that was written
 * @returns {string}
 */
export function stateNullText(measured, fresh) {
  const n = Object.keys(measured.files).length - Object.keys(fresh.files).length;
  return `${Object.keys(fresh.files).length} files with a value above 0 written; ${n} files with only 0 are left out on purpose (missing entry = 0).`;
}

/**
 * Read the fixed state (when the file is missing: empty state, then everything counts as 0). Old German keys are still read.
 * @param {string} file path of code-state.json
 * @returns {StateData}
 */
export function stateRead(file) {
  if (!fs.existsSync(file)) return { files: {}, factories: {}, long: {} };
  const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const s = Object.fromEntries(Object.entries(raw).map(([k, v]) => [LEGACY_KEYS[k] || k, v]));
  return { files: s.files || {}, factories: s.factories || {}, long: s.long || {} };
}

/**
 * Sum per measure over all files.
 * @param {Record<string, Record<string, number>>} files
 * @returns {Record<string, number>}
 */
export function stateSums(files) {
  /** @type {Record<string, number>} */
  const sum = {};
  for (const values of Object.values(files)) for (const [kind, n] of Object.entries(values)) sum[kind] = (sum[kind] || 0) + n;
  return sum;
}

/**
 * Compare the measurement with the state. Per measure the sum over all files counts: code may move between files (split a factory,
 * pull a part into a new file), but must not grow in total. Files that rose are named for orientation.
 * Factories above FACTORY_NEW lines count one by one (by file and name).
 * @param {StateData} measured
 * @param {StateData} state
 * @returns {{ risen: string[], fallen: string[] }}
 */
export function stateCompare(measured, state) {
  const risen = [], fallen = [];
  const now = stateSums(measured.files), before = stateSums(state.files);
  for (const kind of new Set([...Object.keys(now), ...Object.keys(before)])) {
    const n = now[kind] || 0, old = before[kind] || 0;
    if (n > old) risen.push(`${kind}: ${old} → ${n} (more in: ${filesWithMore(measured, state, kind).join(', ') || '–'})`);
    if (n < old) fallen.push(`${kind}: ${old} → ${n}`);
  }
  for (const [name, length] of Object.entries(measured.factories)) {
    const old = state.factories[name] ?? FACTORY_NEW;
    const extra = name in state.factories ? ' (state)' : ' (limit for factories, not in the state yet: split the factory)';
    if (length > old) risen.push(`${name}: factory ${length} lines > ${old}${extra}`);
    if (length < old && name in state.factories) fallen.push(`${name}: factory ${old} → ${length} lines`);
  }
  longFiles(measured, state, risen, fallen);
  return { risen, fallen };
}

/**
 * Files above MAX_FILE lines against the state: a file in the state must not get longer, a new long file is an error.
 * @param {{ long?: Record<string, number> }} measured
 * @param {{ long?: Record<string, number> }} state
 * @param {string[]} risen risen values (is extended)
 * @param {string[]} fallen fallen values (is extended)
 * @returns {void}
 */
function longFiles(measured, state, risen, fallen) {
  const was = state.long || {};
  for (const [name, n] of Object.entries(measured.long || {})) {
    const old = was[name] ?? MAX_FILE;
    const extra = name in was ? ' (state)' : ' (limit for files, not in the state yet: split the file)';
    if (n > old) risen.push(`${name}: file ${n} lines > ${old}${extra}`);
    if (n < old && name in was) fallen.push(`${name}: file ${old} → ${n} lines`);
  }
  for (const name of Object.keys(was)) if (!(name in (measured.long || {}))) fallen.push(`${name}: file under ${MAX_FILE} lines (take it out of the state)`);
}

/**
 * Files in which a measure is higher than in the state (at most ten, with values).
 * @param {{ files: Record<string, Record<string, number>> }} measured
 * @param {{ files: Record<string, Record<string, number>> }} state
 * @param {string} kind
 * @returns {string[]}
 */
function filesWithMore(measured, state, kind) {
  const MAX_NAMED = 10;
  return Object.entries(measured.files).filter(([d, w]) => (w[kind] || 0) > (state.files[d]?.[kind] || 0))
    .map(([d, w]) => `${d} ${state.files[d]?.[kind] || 0}→${w[kind]}`).slice(0, MAX_NAMED);
}

/**
 * Write a new state: allowed only when no sum has risen (otherwise null). The measurement per file is taken over;
 * factories above FACTORY_NEW only when they are already in the state (a new big factory stays an error until it is split),
 * and never longer than there. With `first` everything is taken over (only when the file is created the first time).
 * @param {StateData} measured
 * @param {StateData} state
 * @param {boolean} first
 * @returns {StateData|null}
 */
export function stateLower(measured, state, first) {
  if (!first && stateCompare(measured, state).risen.length) return null;
  const files = Object.fromEntries(Object.entries(measured.files).filter(([, w]) => Object.values(w).some((n) => n > 0)));
  const factories = Object.fromEntries(Object.entries(measured.factories).filter(([name, l]) => l > FACTORY_NEW && (first || name in state.factories))
    .map(([name, l]) => [name, first ? l : Math.min(l, state.factories[name])]));
  const long = Object.fromEntries(Object.entries(measured.long || {}).filter(([name, n]) => n > MAX_FILE && (first || name in (state.long || {})))
    .map(([name, n]) => [name, first ? n : Math.min(n, /** @type {Record<string, number>} */ (state.long)[name])]));
  return { files, factories, long };
}
