// Checks the code rules of Layerholm:
//   - at most 25 lines per function, at most 2 levels of control structures (if/for/while/switch/try/else/do)
//     in a function (function body = level 0);
//   - factory functions create[A-Z]... may be longer (they only collect inner functions), but at most 300 lines;
//     otherwise the factory becomes a confusing catch-all and should be split by topic; above FACTORY_NEW (150) lines
//     the state applies in addition (see below): an existing factory must not grow, a new one must not get that big;
//   - JSDoc with a description sentence before every named multi-line function: declarations, methods, object properties,
//     assignments such as res.write = (...) => {...}. Callbacks without an own name need none. One-liners without JSDoc count
//     against the state. Limit: arrow functions without a body as a property (own: (b) => b) are not recognized;
//   - lines at most 180 characters;
//   - no silent catch: an empty catch block or .catch(() => {}) only with a comment (reason) on the same line;
//   - browser scripts: no global const/let/class name twice (tools/global-names.mjs, only when running over everything).
// State (tools/code-state.json, code-rules-extra.mjs): magic numbers, duplicate lines (same sequence of 70 tokens),
//   one-liners without JSDoc, long lines in tests/ and factories above 150 lines, measured per file. If the sum of a measure
//   rises (moving between files is allowed) or a factory gets longer or new above 150 lines, that is an error.
//   If a value falls, --lower-state fixes it. Magic numbers in tests/ do not count (numbers are the expectation there).
//   Files above MAX_FILE (1 100) lines are listed in the state under "long": length may only fall, a new long file is an error (R22).
//   The line "Goals:" in the report names factories above 150 and above 250 lines against the goal 70 and the number of long files (R23, display only).
// Style rules apply per folder as error, only warning, state or not at all (FOLDER_RULES below).
// Checked: server.js, lib/ (recursive), public/*.js (without public/vendor), tools/*.mjs, tests/ (recursive, without tests/daten),
// gateway/ (guest gateway, lives in layerholm/gateway/, recursive, only .js; names are relative to layerholm/ like lib/, so gateway/lib/<file>.js).
// A folder without an entry in FOLDER_RULES is reported (return code 2), never treated silently as "off".
// Exceptions: tools/code-exceptions.json - [{ "file", "function", "reason", "remedy", "rule"? ("length"|"depth"|"factory") }]
//   reason = why it stays as it is (for now), remedy = what one would have to do to get rid of the exception.
// Finding keys (R15): comments in the code often name keys such as A2-705, bt11-3 or K6-8. They come from the AI audit runs; the reports
//   are not in the repository. Structure: letter = auditor (A attacker, F specialist tester, J junior developer, BT operations, K compliance,
//   D designer, L lay user), number = audit run, optionally a letter for part or pass, then the number of the finding. The
//   exceptions of early runs and the scheme are in docs/glossary.md section 8. Rule: the comment names the reason itself, the key is only
//   a reference. The checker measures that (measure "finding" in tools/code-state.json): a comment with a key and fewer than
//   five words of reason counts, the state must not rise. Counterproof: tools/code-check-test.mjs.
// Call: node tools/code-check.mjs [--report] [--json] [--warnings] [--lower-state] [file...]
//   without option: list + sums, return code 1 for violations outside the exceptions (2 for measurement errors)
//   --report:   only the list, always return code 0 · --json: result as JSON · with file names: without comparison to the state
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { silenceCatches, replacementCatches, bareFindingKeys } from './code-rules-extra.mjs';
import { magicNumbers, duplicates, stateRead, stateCompare, stateLower, stateHint, stateNullText } from './code-rules-extra.mjs';
import { FACTORY_NEW, FACTORY_LARGE, FACTORY_TARGET, MAX_FILE } from './code-rules-extra.mjs';
import { normalizeArgs } from './legacy-flags.mjs';

export const MAX_LINES = 25;
export const MAX_DEPTH = 2;
export const MAX_FACTORY = 300;
export const MAX_CHARS = 180;

// Per folder (first path part, '(root)' = server.js): 'error' counts as a violation, 'warning' is only reported, 'off' not at all.
// All three areas are on 'error'; 'warning' only for a short time for a folder that is being rebuilt.
// docs = JSDoc with content: at least one description sentence before the tags, at most one tag per line.
// catch = silent catch place; oneliner = one-liner without JSDoc; replacement = catch with a fixed replacement value without a comment;
// finding = finding key in a comment without a reason (see "Finding keys" above)
// ('state': counts only against tools/code-state.json).
// tools/ and tests/ (audit run 8, J8-01) are held to the same rules; length and depth apply there as well.
const RULES_FULL = { jsdoc: 'error', chars: 'error', docs: 'error', catch: 'error', oneliner: 'state', replacement: 'state', finding: 'state' };
export const FOLDER_RULES = {
  '(root)': RULES_FULL,
  lib: RULES_FULL,
  public: RULES_FULL,
  tools: RULES_FULL,
  gateway: RULES_FULL,
  // Test scripts: long ok(...) lines with message text are common there; line length counts only against the state (must not rise)
  tests: { ...RULES_FULL, chars: 'state' },
};

// ---------- Tokenizing (strings, template literals, comments and regex are skipped) ----------
const POINTS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=',
  '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
const REGEX_TO_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw',
  'case', 'do', 'else', 'yield', 'await', 'extends']);
const WORD = /[\w$#\u0080-￿]+/y;
const WORD_START = /[\w$#\u0080-￿]/;
const NUMBER = /(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*(?:[eE][+-]?\d+)?)n?/y;

/**
 * Split source text into tokens (words, numbers, strings, regex, punctuation); comments and template text are dropped, every token knows its line.
 * @param {string} src source text
 * @returns {{ t: string, w: string, z: number, pair?: number }[]} Token: t = kind (w, n, s, r, p, tpl), w = text, z = line
 */
export function split(src) {
  const s = { src, i: 0, line: 1, toks: [], modes: [] };
  if (src.startsWith('#!')) s.i = Math.max(src.indexOf('\n'), 0);
  while (s.i < src.length) step(s);
  return s.toks;
}

/**
 * One step of the tokenizer: handle the next character or token from s.i on.
 * @param {any} s state of the tokenizer (src, i, line, toks, modes)
 * @returns {void}
 */
function step(s) {
  if (s.modes.at(-1) === 'tpl') return templateText(s);
  const c = s.src[s.i], n = s.src[s.i + 1];
  if (c === '\n') { s.line++; s.i++; return; }
  if (/\s/.test(c)) { s.i++; return; }
  if (c === '/' && n === '/') { s.i = s.src.indexOf('\n', s.i); if (s.i < 0) s.i = s.src.length; return; }
  if (c === '/' && n === '*') return blockComment(s);
  if (c === '"' || c === "'") return string(s, c);
  if (c === '`') { s.modes.push('tpl'); s.i++; return; }
  if (c === '/' && regexAllowed(s.toks.at(-1)) && regex(s)) return;
  if (/\d/.test(c) || (c === '.' && /\d/.test(n))) return fitting(s, NUMBER, 'n');
  if (WORD_START.test(c)) return fitting(s, WORD, 'w');
  chars(s);
}

function fresh(s, t, w, line = s.line) { s.toks.push({ t, w, z: line }); }

/**
 * Take a token by regular expression (with y flag) from s.i on.
 * @param {any} s state of the tokenizer
 * @param {RegExp} re pattern with y flag
 * @param {string} t kind of the token
 * @returns {void}
 */
function fitting(s, re, t) {
  re.lastIndex = s.i;
  const m = re.exec(s.src);
  fresh(s, t, m[0]);
  s.i += m[0].length;
}

/**
 * Skips a section up to the end character (escapes respected) and counts the lines on the way.
 * @param {any} s state of the tokenizer
 * @param {number} start first position
 * @param {(k: number) => boolean} isEnd end reached?
 * @returns {number} position of the end character
 */
function run(s, start, isEnd) {
  let j = start;
  while (j < s.src.length && !isEnd(j)) {
    if (s.src[j] === '\\') j++;
    if (s.src[j] === '\n') s.line++;
    j++;
  }
  return j;
}

/**
 * Skip a block comment and count its lines.
 * @param {any} s state of the tokenizer
 * @returns {void}
 */
function blockComment(s) {
  const end = s.src.indexOf('*/', s.i + 2);
  const until = end < 0 ? s.src.length : end + 2;
  for (let j = s.i; j < until; j++) if (s.src[j] === '\n') s.line++;
  s.i = until;
}

/**
 * Take a string in single or double quotes as a token.
 * @param {any} s state of the tokenizer
 * @param {string} q opening quote
 * @returns {void}
 */
function string(s, q) {
  const z = s.line;
  const j = run(s, s.i + 1, (k) => s.src[k] === q || s.src[k] === '\n');
  fresh(s, 's', s.src.slice(s.i + 1, j), z);
  s.i = j + 1;
}

/**
 * Skip the text of a template literal up to its end or the next placeholder.
 * @param {any} s state of the tokenizer
 * @returns {void}
 */
function templateText(s) {
  const j = run(s, s.i, (k) => s.src[k] === '`' || (s.src[k] === '$' && s.src[k + 1] === '{'));
  fresh(s, 'tpl', '');
  if (s.src[j] === '`') { s.modes.pop(); s.i = j + 1; return; }
  s.modes.push('${');
  fresh(s, 'p', '${');
  s.i = j + 2;
}

/**
 * Can a regex literal follow this token (instead of a division)?
 * @param {{ t: string, w: string }|undefined} v previous token
 * @returns {boolean}
 */
function regexAllowed(v) {
  if (!v) return true;
  if (v.t === 'w') return REGEX_TO_WORD.has(v.w);
  return v.t === 'p' && ![')', ']', '++', '--'].includes(v.w);
}

/**
 * Read a regex literal up to the closing slash outside a character class; when the line ends before, it was none.
 * @param {any} s state of the tokenizer
 * @returns {boolean} true when a regex literal was taken
 */
function regex(s) {
  let j = s.i + 1, kind = false;
  for (; j < s.src.length && s.src[j] !== '\n'; j++) {
    const c = s.src[j];
    if (c === '\\') j++;
    else if (c === '[') kind = true;
    else if (c === ']') kind = false;
    else if (c === '/' && !kind) break;
  }
  if (s.src[j] !== '/') return false;
  j++;
  while (/[a-z]/i.test(s.src[j] || '')) j++;
  fresh(s, 'r', s.src.slice(s.i, j));
  s.i = j;
  return true;
}

/**
 * Take punctuation (also multi-part such as === or =>) as a token and count curly braces for template placeholders.
 * @param {any} s state of the tokenizer
 * @returns {void}
 */
function chars(s) {
  const p = POINTS.find((x) => s.src.startsWith(x, s.i)) || s.src[s.i];
  s.i += p.length;
  if (p === '{') s.modes.push('{');
  if (p === '}') s.modes.pop(); // if it was the end of ${...}, the template text goes on after it
  fresh(s, 'p', p);
}

// ---------- Recognize functions and control structures ----------
const CONTROL = new Set(['if', 'for', 'while', 'switch', 'try', 'do', 'else']);
const TAX_BRACKET = new Set(['if', 'for', 'while', 'switch', 'catch', 'with']);
const TAX_WORD = new Set(['else', 'try', 'finally', 'do', 'catch']);
const ASSIGNMENT = new Set(['=', '||=', '&&=', '??=']);
const NO_CALL = new Set(['return', 'typeof', 'await', 'new', 'in', 'of', 'yield', 'void', 'delete', 'case', 'throw',
  'else', 'instanceof', 'async', 'function', ...TAX_BRACKET]);
const PAIRS = { '(': ')', '[': ']' };
const isP = (t, w) => !!t && t.t === 'p' && t.w === w;
const isW = (t, w) => !!t && t.t === 'w' && t.w === w;

/**
 * Find the functions of a source text and measure name, start line, length, nesting depth and own flow per function.
 * @param {string} src source text
 * @returns {{ functions: any[], error: string[], toks: any[] }}
 */
export function analyze(src) {
  const toks = split(src);
  const p = { toks, stack: [{ kind: 'module', depth: 0, func: null, line: 1 }], fns: [], classLevel: null, error: [] };
  toks.forEach((tok, k) => handleToken(p, tok, k));
  if (p.stack.length > 1) p.error.push(`Bracket from line ${p.stack.at(-1).line} is not closed`);
  for (const f of p.fns) f.length = (f.end ?? f.line) - f.line + 1;
  return { functions: p.fns, error: p.error, toks };
}

/**
 * Sort a token into the bracket stack (blocks, brackets, control words).
 * @param {any} p state of the measurement
 * @param {{ t: string, w: string, z: number }} tok Token
 * @param {number} k index of the token
 * @returns {void}
 */
function handleToken(p, tok, k) {
  if (tok.t === 'w') return wordToken(p, tok, k);
  if (tok.t !== 'p') return;
  if (tok.w === '{') return openBlock(p, k);
  if (tok.w === '(') return pushFrame(p, { kind: '(', call: callName(p.toks, k) }, k);
  if (tok.w === '[' || tok.w === '${') return pushFrame(p, { kind: tok.w }, k);
  if (tok.w === '}' || tok.w === ')' || tok.w === ']') closeScope(p, tok);
}

/**
 * Put a new frame on the stack (inherits depth and function from the outer frame).
 * @param {any} p state of the measurement
 * @param {Record<string, any>} frame kind and extra data
 * @param {number} k index of the opening token
 * @returns {void}
 */
function pushFrame(p, frame, k) {
  const top = p.stack.at(-1);
  p.stack.push({ depth: top.depth, func: top.func, ...frame, at: k, line: p.toks[k].z });
}

/**
 * Close a frame; when the bracket does not fit or a function ends, that is noted.
 * @param {any} p state of the measurement
 * @param {{ w: string, z: number, pair?: number }} tok closing token
 * @returns {void}
 */
function closeScope(p, tok) {
  if (p.stack.length < 2) { p.error.push(`Line ${tok.z}: extra ${tok.w}`); return; }
  const f = p.stack.pop();
  if ((PAIRS[f.kind] || '}') !== tok.w) p.error.push(`Line ${tok.z}: ${tok.w} does not match line ${f.line}`);
  if (tok.w === ')') tok.pair = f.at;
  if (f.kind === 'fn') f.func.end = tok.z;
}

/**
 * Evaluate a word token: remember classes, count control structures of the current function and measure their depth.
 * @param {any} p state of the measurement
 * @param {{ w: string, z: number }} tok Token
 * @param {number} k index of the token
 * @returns {void}
 */
function wordToken(p, tok, k) {
  const t = p.toks, v = t[k - 1], top = p.stack.at(-1);
  if (isP(v, '.') || isP(v, '?.') || isP(t[k + 1], ':')) return;
  if (tok.w === 'class') { p.classLevel = p.stack.length; return; }
  if (!CONTROL.has(tok.w) || !top.func) return;
  if (tok.w === 'else' && isW(t[k + 1], 'if')) return;
  top.func.flow++; // control structure in the own body (not in an inner function)
  const level = top.depth + 1;
  if (level > top.func.depth) { top.func.depth = level; top.func.depthLine = tok.z; }
}

/**
 * Open a curly brace: as a function body (new measurement), control block (one level deeper) or other block.
 * @param {any} p state of the measurement
 * @param {number} k index of the bracket
 * @returns {void}
 */
function openBlock(p, k) {
  const kind = blockKind(p, k), top = p.stack.at(-1);
  if (kind.kind !== 'fn') return pushFrame(p, { kind: kind.kind, toggle: kind.toggle, depth: top.depth + (kind.kind === 'ctrl' ? 1 : 0) }, k);
  const radio = { name: kind.name, line: p.toks[kind.head].z, end: null, depth: 0, depthLine: null, outer: top.func?.name ?? null, flow: 0 };
  p.fns.push(radio);
  pushFrame(p, { kind: 'fn', depth: 0, func: radio }, k);
}

/**
 * What kind of block starts at this brace? Class, function, control structure, object or plain block.
 * @param {any} p state of the measurement
 * @param {number} k index of the bracket
 * @returns {{ kind: string, head?: number, name?: string, toggle?: boolean }}
 */
function blockKind(p, k) {
  const v = p.toks[k - 1], top = p.stack.at(-1);
  if (p.classLevel === p.stack.length) { p.classLevel = null; return { kind: 'classLevel' }; }
  if (!v) return { kind: 'block' };
  if (isP(v, '=>')) return arrow(p, k - 1);
  if (isP(v, ')')) return toBracket(p, v.pair);
  if (v.t === 'w' && TAX_WORD.has(v.w)) return { kind: 'ctrl' };
  if (isP(v, ':') && top.toggle) return { kind: 'block' };
  if (v.t === 'p' && [';', '{', '}'].includes(v.w)) return { kind: 'block' };
  return { kind: 'obj' };
}

/**
 * Arrow function: determine head (parameters, maybe async) and name from the surroundings.
 * @param {any} p state of the measurement
 * @param {number} pi index of =>
 * @returns {{ kind: string, head: number, name: string }}
 */
function arrow(p, pi) {
  const t = p.toks, v = t[pi - 1];
  let head = isP(v, ')') ? v.pair : pi - 1;
  if (isW(t[head - 1], 'async')) head--;
  return { kind: 'fn', head: head, name: contextName(p, head) };
}

/**
 * Block after a closing round bracket: control structure, function expression or declaration, or method.
 * @param {any} p state of the measurement
 * @param {number} on index of the opening round bracket
 * @returns {{ kind: string, head?: number, name?: string, toggle?: boolean }}
 */
function toBracket(p, on) {
  const t = p.toks, b = t[on - 1];
  if (!b) return { kind: 'block' };
  if (b.t === 'w' && TAX_BRACKET.has(b.w)) return { kind: 'ctrl', toggle: b.w === 'switch' };
  if (isW(b, 'await') && isW(t[on - 2], 'for')) return { kind: 'ctrl' };
  const fk = isP(b, '*') ? on - 2 : on - 1;
  if (isW(t[fk], 'function')) return { kind: 'fn', head: withAsync(t, fk), name: contextName(p, withAsync(t, fk)) };
  const nk = isP(t[on - 2], '*') ? on - 3 : on - 2;
  if (b.t === 'w' && isW(t[nk], 'function')) return { kind: 'fn', head: withAsync(t, nk), name: b.w };
  if (['w', 's', 'n'].includes(b.t)) return { kind: 'fn', head: on - 1, name: b.w };
  if (isP(b, ']')) return { kind: 'fn', head: on - 1, name: '[berechnet]' };
  return { kind: 'block' };
}

const withAsync = (t, k) => (isW(t[k - 1], 'async') ? k - 1 : k);

/**
 * Name of an unnamed function from the surroundings: variable, property or calling function (...-callback).
 * @param {any} p state of the measurement
 * @param {number} head index of the first token of the function
 * @returns {string}
 */
function contextName(p, head) {
  const t = p.toks, v = t[head - 1], top = p.stack.at(-1);
  if (v && v.t === 'p' && ASSIGNMENT.has(v.w)) return chain(t, head - 2) || '(anonymous)';
  const own = t[head - 2], before = t[head - 3];
  if (isP(v, ':') && own && ['w', 's', 'n'].includes(own.t) && (isP(before, '{') || isP(before, ','))) return own.w;
  if (top.kind === '(' && top.call) return `${top.call}-callback`;
  if (isW(v, 'default')) return 'default';
  return '(anonymous)';
}

/**
 * Read an identifier chain a.b.c backwards from token j (only identifiers and dots).
 * @param {{ t: string, w: string }[]} t Token
 * @param {number} j index of the last identifier
 * @returns {string}
 */
function chain(t, j) {
  if (!t[j] || t[j].t !== 'w') return '';
  const parts = [t[j].w];
  while ((isP(t[j - 1], '.') || isP(t[j - 1], '?.')) && t[j - 2]?.t === 'w') { j -= 2; parts.unshift(t[j].w); }
  if (isP(t[j - 1], '.') || isP(t[j - 1], '?.')) parts.unshift('…');
  return parts.join('.');
}

/**
 * Name of the call before a round bracket (for callback names), with the first string argument.
 * @param {{ t: string, w: string }[]} t Token
 * @param {number} k index of the round bracket
 * @returns {string|null} null when it is no call
 */
function callName(t, k) {
  const v = t[k - 1];
  if (!v || v.t !== 'w' || NO_CALL.has(v.w)) return null;
  const name = chain(t, k - 1);
  return t[k + 1]?.t === 's' ? `${name}('${t[k + 1].w}')` : name;
}

/**
 * Check the exceptions list: every entry needs file, function, reason and remedy.
 * @param {unknown} list content of code-exceptions.json
 * @returns {{ validEntries: any[], error: string[] }}
 */
export function checkExceptions(list) {
  const validEntries = [], error = [];
  if (!Array.isArray(list)) return { validEntries, error: ['code-exceptions.json muss eine Liste sein'] };
  list.forEach((e, i) => {
    if (exceptionValid(e)) validEntries.push({ ...e, used: false });
    else error.push(`Exception no. ${i + 1} invalid (file, function, reason and remedy needed; rule only length/depth/factory): ${JSON.stringify(e)}`);
  });
  return { validEntries, error: error };
}

/**
 * Does the exception have all required fields (reason AND remedy) and a known rule?
 * @param {any} e entry of code-exceptions.json
 * @returns {boolean}
 */
function exceptionValid(e) {
  const text = (v) => typeof v === 'string' && !!v.trim();
  const ok = e && typeof e.file === 'string' && typeof e.function === 'string' && text(e.reason) && text(e.remedy);
  return !!ok && (!e.rule || ['length', 'depth', 'factory'].includes(e.rule));
}

const FACTORY = /^create[A-Z]/;
/**
 * At most this many control structures (if/for/while/switch/try/else/do) may a factory have in its own body,
 * outside its inner functions. More own flow means: no factory, but a function that is too long.
 */
export const MAX_FACTORY_FLOW = 3;

/**
 * Is the function a real factory? Name create[A-Z]... AND the body consists mostly of inner functions and
 * constants (at most MAX_FACTORY_FLOW own control structures).
 * @param {{ name: string, flow?: number }} f measured function
 * @returns {boolean}
 */
export function isFactory(f) {
  return FACTORY.test(f.name) && (f.flow ?? 0) <= MAX_FACTORY_FLOW;
}

/**
 * Which rules does the function violate? Factories (isFactory): exempt up to MAX_FACTORY lines, above that rule "factory".
 * @param {{ name: string, length: number, depth: number, flow?: number }} f measured function
 * @returns {string[]} 'length' | 'factory' | 'depth'
 */
function violatedRules(f) {
  const rules = [];
  const factory = isFactory(f);
  if (f.length > MAX_LINES && !(factory && f.length <= MAX_FACTORY)) rules.push(factory ? 'factory' : 'length');
  if (f.depth > MAX_DEPTH) rules.push('depth');
  return rules;
}

/**
 * One entry per function with a rule violation; exempt = reason why it does not count (exception or factory up to MAX_FACTORY).
 * @param {string} file relative name
 * @param {any[]} features measurement from analyze
 * @param {any[]} [exceptions] valid exceptions
 * @returns {any[]}
 */
export function rate(file, features, exceptions = []) {
  const out = [];
  for (const f of features) {
    const rules = violatedRules(f);
    const smallFactory = !rules.length && isFactory(f) && f.length > MAX_LINES;
    if (smallFactory) out.push({ file, ...f, rules: ['length'], exempt: 'factory function' });
    if (rules.length) out.push({ file, ...f, rules: rules, exempt: freeReason(file, f, rules, exceptions) });
  }
  return out;
}

/**
 * Does an exception cover all violated rules of the function? Then its reason, else null; used exceptions are marked.
 * @param {string} file relative name
 * @param {{ name: string }} f measured function
 * @param {string[]} open violated rules
 * @param {any[]} exceptions valid exceptions
 * @returns {string|null}
 */
function freeReason(file, f, open, exceptions) {
  const hit = exceptions.filter((a) => a.file === file && a.function === f.name);
  hit.forEach((a) => { a.used = true; });
  const rest = open.filter((r) => !hit.some((a) => !a.rule || a.rule === r));
  return rest.length ? null : `Exception: ${hit.map((a) => a.reason).join('; ')}`;
}

// ---------- Style rules: JSDoc before named functions, line length ----------
const DECLARATION = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?(?:function\b|\([^()]*\)\s*=>|[\w$]+\s*=>)/,
];
// "const x = (" at the end of a line: a parameter list over several lines, or only a bracketed value. Counts only
// when the measurement really finds a function there. "= (() => ...)()" (run at once) is a value, no function.
const BRACKET_ON = /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?\((?!\s*(?:async\s*)?\()/;

/**
 * Name of the function declared in this line (or null).
 * @param {string} text line
 * @param {{ name: string, line: number }[]} features measurement (for the uncertain case "= (")
 * @param {number} line line number
 * @returns {string|null}
 */
function declared(text, features, line) {
  for (const re of DECLARATION) {
    const m = re.exec(text);
    if (m) return m[1];
  }
  const m = BRACKET_ON.exec(text);
  return m && features.some((f) => f.line === line && f.name === m[1]) ? m[1] : null;
}

/**
 * Lines of the JSDoc block directly above line i (empty lines skipped), or null when there is none.
 * @param {string[]} lines
 * @param {number} i index of the declaration line
 * @returns {string[]|null}
 */
function jsdocBefore(lines, i) {
  let j = i - 1;
  while (j >= 0 && !lines[j].trim()) j--;
  if (j < 0 || !lines[j].trimEnd().endsWith('*/')) return null;
  const end = j;
  while (j >= 0 && !lines[j].includes('/*')) j--;
  return j >= 0 && /\/\*\*(?!\*)/.test(lines[j]) ? lines.slice(j, end + 1) : null;
}

/** A JSDoc tag at the start of a word (not {@link ...} in the text). */
const TAG = /(?:^|\s)@[a-zA-Z]+/g;

/** up to this many lines a function that is not exported counts as a short helper (description sentence optional) */
export const SHORT_LINES = 8;

/**
 * Content defects of a JSDoc block (concept of 01.12., stage 2: content instead of scaffolding):
 * - a description sentence before the tags is required, except for short, not exported helpers with a one-line JSDoc
 *   (only parameter and return type in one line: name and types say enough there);
 * - in a multi-line block there is at most one tag per line; a one-line block may have several.
 * @param {string[]} block lines of the block including start and end mark
 * @param {{ short?: boolean }} [kind] short: function <= SHORT_LINES lines and not exported
 * @returns {string[]} texts of the defects (empty = fine)
 */
export function jsdocDefects(block, { short = false } = {}) {
  const content = block.map((z) => z.replace(/^\s*\/\*\*/, '').replace(/\*\/\s*$/, '').replace(/^\s*\*(?!\/)/, '').trim());
  const defects = [];
  const singleLine = block.length === 1;
  const firstTag = content.findIndex((z) => z.startsWith('@'));
  const description = content.slice(0, firstTag < 0 ? content.length : firstTag).some((z) => /[A-Za-zÄÖÜäöüß]{2}/.test(z));
  const tagLines = content.filter((z) => (z.match(TAG) || []).length > 1);
  if (!description && !(short && singleLine)) defects.push('JSDoc without a description sentence');
  if (tagLines.length && !singleLine) defects.push('JSDoc with several tags in one line');
  return defects;
}

/**
 * Does the declaration run over more than one line? With body {...}: by measurement; without body: line does not end with ; or ,
 * @param {string} text line without line end
 * @param {{ length: number }|undefined} f measured function that starts in this line
 * @returns {boolean}
 */
function multiline(text, f) {
  if (f) return f.length > 1;
  const withoutComment = text.replace(/\s\/\/.*$/, '').trimEnd();
  return !/[;,]$/.test(withoutComment) && !/^\s*(?:export\s+)?(?:async\s+)?function\b/.test(text);
}

/**
 * Style violations of a file: missing JSDoc, lines that are too long.
 * @param {string} file relative name
 * @param {string} src source text
 * @param {{ name: string, line: number, length: number }[]} features measurement from analyze
 * @returns {{ file: string, line: number, kind: 'jsdoc'|'docs'|'chars', text: string }[]}
 */
export function checkStyle(file, src, features) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out = [], checked = new Set();
  lines.forEach((text, i) => {
    if (text.length > MAX_CHARS) out.push({ file, line: i + 1, kind: 'chars', text: `${text.length} Zeichen > ${MAX_CHARS}` });
    const name = declared(text, features, i + 1);
    if (!name) return;
    checked.add(i + 1);
    const f = features.find((x) => x.line === i + 1 && x.name === name);
    out.push(...jsdocFinding(file, lines, i, name, multiline(text, f), f ? f.length : 1));
  });
  out.push(...methodsWithoutJsdoc(file, lines, features, checked));
  return out;
}

/**
 * Check the JSDoc above line i: if it is missing, that is an error for multi-line functions ('jsdoc'), for one-liners a measured value
 * ('oneliner', counts against the state); if it is there, it must have content ('docs').
 * @param {string} file
 * @param {string[]} lines
 * @param {number} i index of the head line
 * @param {string} name
 * @param {boolean} more multi-line?
 * @param {number} length lines of the function (for "short helper")
 * @returns {{ file: string, line: number, kind: 'jsdoc'|'docs'|'oneliner', text: string }[]}
 */
function jsdocFinding(file, lines, i, name, more, length) {
  const block = jsdocBefore(lines, i);
  const short = length <= SHORT_LINES && !/^\s*export\b/.test(lines[i]);
  if (block) return jsdocDefects(block, { short }).map((m) => ({ file, line: i + 1, kind: /** @type {'docs'} */ ('docs'), text: `${name}: ${m}` }));
  return [{ file, line: i + 1, kind: more ? 'jsdoc' : 'oneliner', text: `${name} without JSDoc` }];
}

/**
 * Named functions that are no declaration (methods, object properties, assignments such as res.write = ...), audit run 8,
 * J8-01: missed before. Callbacks without an own name (...-callback, anonymous) need no JSDoc. Once per line.
 * @param {string} file
 * @param {string[]} lines
 * @param {{ name: string, line: number, length: number }[]} features
 * @param {Set<number>} checked lines that were already checked as a declaration
 * @returns {{ file: string, line: number, kind: 'jsdoc'|'docs'|'oneliner', text: string }[]}
 */
function methodsWithoutJsdoc(file, lines, features, checked) {
  const out = [];
  for (const f of features) {
    if (checked.has(f.line) || !named(f.name)) continue;
    checked.add(f.line);
    out.push(...jsdocFinding(file, lines, f.line - 1, f.name, f.length > 1, f.length));
  }
  return out;
}

/**
 * Does the function have an own name (not anonymous, no callback, no export default)?
 * @param {string} name
 * @returns {boolean}
 */
const named = (name) => name !== '(anonymous)' && name !== 'default' && !name.endsWith('-callback');

/**
 * How strict is a style rule for this file? ('error' | 'warning' | 'off')
 * @param {string} file relative name, e.g. lib/<folder>/<file>.js
 * @param {'jsdoc'|'docs'|'chars'} kind
 * @returns {string}
 */
export function styleLevel(file, kind) {
  const folder = file.includes('/') ? file.split('/')[0] : '(root)';
  return (FOLDER_RULES[folder] || {})[kind] || 'off';
}

// ---------- Files, output, call ----------
const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(TOOLS, '..');
const APP = path.join(ROOT, 'layerholm');
const STATE_FILE = path.join(TOOLS, 'code-state.json');

/**
 * All checked files: server.js, lib/ (with subfolders), public/ (only .js, app: names relative to layerholm/), plus
 * tools/ (.mjs) and tests/ with subfolders (names relative to the project root; test data under tests/daten is not checked).
 * @returns {{ file: string, full: string }[]}
 */
export function filesCollect() {
  // a copy of a file that is measured at its source (byte equality: layerholm/shared/sync-check.mjs) does not count a second time
  const COPIES = new Set(['gateway/lib/qr.js']);
  const app = ['server.js', ...filesUnder(APP, 'lib', true), ...filesUnder(APP, 'public', false)].filter((n) => n.endsWith('.js'))
    .map((file) => ({ file, full: path.join(APP, file) }));
  const gateway = filesUnder(APP, 'gateway', true).filter((n) => /\.m?js$/.test(n) && !/^gateway\/(data|node_modules)\//.test(n) && !COPIES.has(n))
    .map((file) => ({ file, full: path.join(APP, file) }));
  const rest = [...filesUnder(ROOT, 'tools', false), ...filesUnder(ROOT, 'tests', true)]
    .filter((n) => /\.m?js$/.test(n) && !n.startsWith('tests/data/')).map((file) => ({ file, full: path.join(ROOT, file) }));
  return [...app, ...gateway, ...rest].sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * Folders (first path part) for which FOLDER_RULES says nothing. Such a file would stay unchecked silently (R2: move of the gateway).
 * @param {string[]} names relative file names
 * @returns {string[]} sorted, without repetition
 */
export function unknownFolder(names) {
  const folder = names.map((n) => (n.includes('/') ? n.split('/')[0] : '(root)'));
  return [...new Set(folder.filter((o) => !Object.hasOwn(FOLDER_RULES, o)))].sort();
}

/**
 * File names in a folder as "folder/name" (with a slash, also on Windows).
 * @param {string} base
 * @param {string} folder
 * @param {boolean} recursive
 * @returns {string[]}
 */
function filesUnder(base, folder, recursive) {
  return fs.readdirSync(path.join(base, folder), { recursive: recursive }).map((n) => `${folder}/${String(n).replace(/\\/g, '/')}`);
}

/**
 * Load and check the exceptions from tools/code-exceptions.json (when the file is missing: none).
 * @returns {{ validEntries: any[], error: string[] }}
 */
function loadExceptions() {
  const file = path.join(TOOLS, 'code-exceptions.json');
  if (!fs.existsSync(file)) return { validEntries: [], error: [] };
  try { return checkExceptions(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))); } catch (e) {
    return { validEntries: [], error: [`code-exceptions.json not readable: ${e.message}`] };
  }
}

/**
 * Measure all files: rule violations, style, silent catch and the measured values for the state (magic numbers, one-liners without
 * JSDoc, duplicate places, factory lengths).
 * @param {{ file: string, full: string }[]} files
 * @param {any[]} exceptions valid exceptions
 * @returns {Record<string, any>} result
 */
export function checkAll(files, exceptions) {
  const result = { files: files.length, unknown: unknownFolder(files.map((d) => d.file)), functions: 0, violations: [], measureErrors: [],
    folders: {}, style: [], state: { files: {}, factories: {}, long: {} } };
  const forDuplicates = [];
  for (const { file, full } of files) {
    const src = fs.readFileSync(full, 'utf8');
    const { functions: features, error: error, toks } = analyze(src);
    result.functions += features.length;
    error.forEach((f) => result.measureErrors.push(`${file}: ${f}`));
    const list = rate(file, features, exceptions);
    result.violations.push(...list);
    countDirectory(result.folders, file, features.length, list);
    const style = styleWithLevel(file, src, features);
    result.style.push(...style.filter((v) => v.level !== 'state'));
    stateMeasure(result.state, file, src, toks, features, style);
    forDuplicates.push({ file, toks });
  }
  const duplicate = duplicates(forDuplicates);
  for (const [file, n] of duplicate.lines) result.state.files[file].duplicate = n;
  result.duplicateExamples = duplicate.pairs;
  return result;
}

/**
 * Enter the measured values of a file into the state.
 * @param {{ files: Record<string, Record<string, number>>, factories: Record<string, number>, long?: Record<string, number> }} state
 * @param {string} file
 * @param {string} src
 * @param {{ t: string, w: string, z: number }[]} toks
 * @param {{ name: string, line: number, length: number, flow?: number }[]} features
 * @param {{ kind: string, level: string }[]} style
 * @returns {void}
 */
function stateMeasure(state, file, src, toks, features, style) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const n = (kind) => style.filter((v) => v.level === 'state' && v.kind === kind).length;
  // in tests fixed numbers are the expected values: do not count magic numbers there
  const magic = file.startsWith('tests/') ? 0 : magicNumbers(toks, lines).length;
  state.files[file] = { magic, oneliner: n('oneliner'), chars: n('chars'), replacement: n('replacement'), finding: n('finding') };
  const long = src.endsWith('\n') ? lines.length - 1 : lines.length;
  if (long > MAX_FILE) (state.long ||= {})[file] = long;
  for (const f of features) if (isFactory(f) && f.length > FACTORY_NEW) state.factories[`${file}#${f.name}`] = f.length;
}

/**
 * Style violations of the file with their level (switched-off rules drop out).
 * @param {string} file
 * @param {string} src
 * @param {{ name: string, line: number, length: number }[]} features
 * @returns {{ file: string, line: number, kind: string, text: string, level: string }[]}
 */
function styleWithLevel(file, src, features) {
  return [...checkStyle(file, src, features), ...silenceCatches(file, src), ...replacementCatches(file, src), ...bareFindingKeys(file, src)]
    .map((v) => ({ ...v, level: styleLevel(file, v.kind) })).filter((v) => v.level !== 'off');
}

/**
 * Carry the sums per folder forward (functions, length, depth, exempt).
 * @param {Record<string, any>} folder sums per folder
 * @param {string} file relative name
 * @param {number} count measured functions of the file
 * @param {any[]} list violations of the file
 * @returns {void}
 */
function countDirectory(folder, file, count, list) {
  const name = file.includes('/') ? path.posix.dirname(file) : '(root)';
  const e = (folder[name] ||= { functions: 0, length: 0, depth: 0, exempt: 0 });
  e.functions += count;
  for (const v of list) {
    if (v.exempt) { e.exempt++; continue; }
    if (v.rules.includes('length') || v.rules.includes('factory')) e.length++;
    if (v.rules.includes('depth')) e.depth++;
  }
}

/**
 * Length text for the output (limit depends on the rule).
 * @param {{ rules: string[], length: number }} v
 * @returns {string}
 */
function lengthText(v) {
  if (v.rules.includes('factory')) return `${v.length} lines > ${MAX_FACTORY} (factory)`;
  return v.rules.includes('length') ? `${v.length} lines > ${MAX_LINES}` : `${v.length} lines`;
}

/**
 * Output line for a violation.
 * @param {any} v violation from evaluate
 * @returns {string}
 */
function formatLine(v) {
  const l = lengthText(v);
  const t = v.rules.includes('depth') ? `depth ${v.depth} > ${MAX_DEPTH} (line ${v.depthLine})` : `depth ${v.depth}`;
  return `${v.file}:${v.line}  ${v.name} – ${l}, ${t}${v.exempt ? `  [${v.exempt}]` : ''}`;
}

/**
 * Print sums and an overview per folder.
 * @param {Record<string, any>} result result of checkAll
 * @param {string[]} outError errors while reading the exceptions
 * @returns {number} number of functions with a violation
 */
function sums(result, outError) {
  const notExempt = result.violations.filter((v) => !v.exempt);
  const n = (r) => notExempt.filter((v) => v.rules.includes(r)).length;
  console.log(`\n${result.files} files, ${result.functions} functions measured.`);
  console.log(`Length > ${MAX_LINES} lines: ${n('length')} · factory > ${MAX_FACTORY}: ${n('factory')} · depth > ${MAX_DEPTH}: ${n('depth')} · `
    + `functions with a violation: ${notExempt.length} · exempt: ${result.violations.length - notExempt.length}`);
  const style = (kind, level) => result.style.filter((v) => v.kind === kind && v.level === level).length;
  console.log(`Without JSDoc: ${style('jsdoc', 'error')} errors, ${style('jsdoc', 'warning')} warnings · JSDoc without content: ${style('docs', 'error')} errors, `
    + `${style('docs', 'warning')} warnings · lines > ${MAX_CHARS} characters: ${style('chars', 'error')} errors, ${style('chars', 'warning')} warnings`);
  console.log('\nPer folder (functions / length / depth / exempt):');
  for (const [folder, e] of Object.entries(result.folders)) console.log(`  ${folder.padEnd(24)} ${e.functions} / ${e.length} / ${e.depth} / ${e.exempt}`);
  [...outError, ...result.measureErrors].forEach((f) => console.log(`Warnung: ${f}`));
  return notExempt.length;
}

/**
 * Browser scripts share one global namespace: duplicate const/let/class break a whole file.
 * Checks that with tools/global-names.mjs --check (only when running over all files).
 * @returns {number} 1 when duplicate names were found, else 0
 */
function globalNamesDuplicate() {
  const r = spawnSync(process.execPath, [path.join(TOOLS, 'global-names.mjs'), '--check'], { encoding: 'utf8' });
  if (r.status === 0) return 0;
  console.log(`Globale Namen im Browser doppelt:\n${r.stdout || ''}${r.stderr || ''}`);
  return 1;
}

/**
 * A file named on the command line: name relative to layerholm/ (app) or to the project root (tools/, tests/).
 * @param {string} n path as entered
 * @returns {{ file: string, full: string }}
 */
function fileEntry(n) {
  const full = path.resolve(n);
  const base = full.startsWith(APP + path.sep) ? APP : ROOT;
  return { file: path.relative(base, full).replace(/\\/g, '/'), full };
}

/** What to do about a risen value: the state is never raised by hand (j13-4). */
const RISEN_WAY_OUT = 'Way out: shorten the function, or move its data (a list of columns or texts) into a constant outside it. Never raise the state.';

/**
 * Compare the measured values with the state (code-state.json) and report; risen values are errors.
 * @param {{ files: Record<string, Record<string, number>>, factories: Record<string, number>, long?: Record<string, number> }} measured
 * @param {boolean} quiet print nothing (JSON)
 * @returns {number} number of risen values
 */
function stateCheck(measured, quiet) {
  const { risen: risen, fallen: fallen } = stateCompare(measured, stateRead(STATE_FILE));
  if (quiet) return risen.length;
  const sum = (kind) => Object.values(measured.files).reduce((n, w) => n + (w[kind] || 0), 0);
  console.log(`State (must not rise): magic numbers ${sum('magic')} · one-liners without JSDoc ${sum('oneliner')} · duplicate lines `
    + `${sum('duplicate')} · catch with replacement value ${sum('replacement')} · finding keys without reason ${sum('finding')} · `
    + `factories > ${FACTORY_NEW} lines ${Object.keys(measured.factories).length}`);
  console.log(goalsLine(measured));
  risen.forEach((g) => console.log(`Risen: ${g}`));
  if (risen.length) console.log(RISEN_WAY_OUT);
  if (fallen.length) console.log(`${fallen.length} value(s) fell: fix them with "node tools/code-check.mjs --lower-state".`);
  return risen.length;
}

/**
 * Line with the rebuild goals (R22, R23): factories above 150 and above 250 lines against the goal, files above MAX_FILE lines. Display only, no error.
 * @param {{ factories: Record<string, number>, long?: Record<string, number> }} measured
 * @returns {string}
 */
export function goalsLine(measured) {
  const lengths = Object.values(measured.factories);
  const n = lengths.length, large = lengths.filter((l) => l > FACTORY_LARGE).length, files = Object.keys(measured.long || {}).length;
  const goal = n > FACTORY_TARGET ? `goal ${FACTORY_TARGET}, still ${n - FACTORY_TARGET} above` : `goal ${FACTORY_TARGET} reached`;
  return `Goals: factories > ${FACTORY_NEW} lines ${n} (${goal}) · of them > ${FACTORY_LARGE} lines ${large} · files > ${MAX_FILE} lines ${files}`;
}

/**
 * --lower-state (set the state to the smaller values) or --create-state (take over the first measurement, only without a file).
 * @param {string[]} argv
 * @param {{ files: Record<string, Record<string, number>>, factories: Record<string, number>, long?: Record<string, number> }} measured
 * @returns {boolean} true when a state command was run
 */
function stateCommand(argv, measured) {
  argv = normalizeArgs(argv);
  const create = argv.includes('--create-state');
  if (!create && !argv.includes('--lower-state')) return false;
  if (create && fs.existsSync(STATE_FILE)) {
    console.error('code-state.json exists already: only --lower-state (a state never rises).');
    process.exitCode = 1;
    return true;
  }
  const updated = stateLower(measured, stateRead(STATE_FILE), create);
  if (!updated) {
    console.error('State not written: a measure has risen (see the run without option); fix that first.');
    process.exitCode = 1;
    return true;
  }
  const head = stateHint('Measured values per file', 'tools/code-check.mjs');
  // one line per file and per factory: changes of the state stay readable in the diff
  const lines = (obj) => Object.entries(obj).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  const sections = ['files', 'factories', 'long'].map((name) => ` "${name}": {\n${lines(updated[name] || {})}\n }`);
  fs.writeFileSync(STATE_FILE, `{\n "note": ${JSON.stringify(head)},\n${sections.join(',\n')}\n}\n`);
  console.log(`State written: ${STATE_FILE}`);
  console.log(stateNullText(measured, updated));
  return true;
}

/**
 * Print the list of violations (style violations with level "warning only" only with --warnings).
 * @param {Record<string, any>} result
 * @param {string[]} argv
 * @returns {void}
 */
function listOutput(result, argv) {
  argv = normalizeArgs(argv);
  /** @param {any} v style finding */
  const style = (v) => console.log(`${v.file}:${v.line}  ${v.text}${v.level === 'warning' ? '  [nur Warnung]' : ''}`);
  // the real violations first: exempt ones and warnings must not hide them
  result.violations.filter((v) => !v.exempt).forEach((v) => console.log(formatLine(v)));
  result.style.filter((v) => v.level === 'error').forEach(style);
  if (argv.includes('--warnings')) result.style.filter((v) => v.level !== 'error').forEach(style);
}

/**
 * Print the functions that are exempt and exceptions without a match. Comes last: on red, what has to be fixed stands above.
 * @param {Record<string, any>} result
 * @returns {void}
 */
function closingOutput(result) {
  result.violations.filter((v) => v.exempt).forEach((v) => console.log(formatLine(v)));
  result.unusedExceptions.forEach((a) => console.log(`Note: exception without a match: ${a.file} ${a.function}`));
}

/**
 * Call from the command line.
 * @param {string[]} argv
 * @returns {number} return code (0 fine, 1 violations, 2 measurement errors)
 */
function main(argv) {
  argv = normalizeArgs(argv);
  const report = argv.includes('--report'), json = argv.includes('--json');
  const names = argv.filter((a) => !a.startsWith('--'));
  // file outside the project: no folder fits, all rules would be "off"; before, return 0 without checking (audit run 9, J9-09)
  const foreign = names.filter((n) => { const r = path.relative(ROOT, path.resolve(n)); return !r || r.startsWith('..') || path.isAbsolute(r); });
  if (foreign.length) { console.error(`Not in the project (${ROOT}), not checked: ${foreign.join(', ')}`); return 2; }
  const out = loadExceptions();
  const result = checkAll(names.length ? names.map(fileEntry) : filesCollect(), out.validEntries);
  if (result.unknown.length) { console.error(`No entry in FOLDER_RULES for: ${result.unknown.join(', ')}; the files there would not be checked.`); return 2; }
  if (!names.length && stateCommand(argv, result.state)) return Number(process.exitCode) || 0;
  result.violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  result.unusedExceptions = out.validEntries.filter((a) => !a.used).map(({ used: _b, ...a }) => a);
  result.exceptionError = out.error;
  if (json) console.log(JSON.stringify(result, null, 2));
  else listOutput(result, argv);
  if (report) { if (!json) closingOutput(result); return 0; }
  const styleError = result.style.filter((v) => v.level === 'error').length;
  const namesError = names.length ? 0 : globalNamesDuplicate();
  const stateError = names.length ? 0 : stateCheck(result.state, json);
  const notExempt = (json ? result.violations.filter((v) => !v.exempt).length : sums(result, out.error)) + styleError + namesError + stateError;
  if (!json) closingOutput(result);
  if (result.measureErrors.length || out.error.length) return 2;
  return notExempt ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
