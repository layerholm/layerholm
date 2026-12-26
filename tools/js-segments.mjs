// Splits JavaScript source into segments: code, comment, string, template (the text parts of a template literal), regex.
// The expressions inside `${...}` of a template are code. Segments cover the whole text without gaps, so positions map back to the source.
// Used by tools/german-all.mjs (count names in code only) and tools/rename-field.mjs (replace in code, report everything else),
// and by tools/route-callers.mjs (read code without comments).
// Not a full parser: a `/` after `)` or `]` counts as division, a `/` after `}` or a keyword such as `return` starts a regular expression.

const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'yield', 'await', 'void', 'delete', 'throw', 'new', 'else', 'do']);

/**
 * @typedef {{ kind: 'code'|'comment'|'string'|'template'|'regex', from: number, to: number }} Segment
 */

/**
 * Scanner state for one source text.
 * @param {string} src source text
 * @returns {{ s: string, i: number, out: Segment[], open: number[], depth: number, last: string, word: string }}
 */
const startState = (src) => ({ s: src, i: 0, out: [], open: [], depth: 0, last: '', word: '' });

/**
 * Add a segment; neighbouring segments of the same kind are merged.
 * @param {ReturnType<typeof startState>} st state
 * @param {Segment['kind']} kind segment kind
 * @param {number} from start (inclusive)
 * @param {number} to end (exclusive)
 * @returns {void}
 */
function push(st, kind, from, to) {
  if (to <= from) return;
  const prev = st.out.at(-1);
  if (prev && prev.kind === kind && prev.to === from) prev.to = to;
  else st.out.push({ kind, from, to });
}

/**
 * Remember the last significant character and the word it ends (to tell division from a regular expression).
 * @param {ReturnType<typeof startState>} st state
 * @param {string} c character just read as code
 * @returns {void}
 */
function remember(st, c) {
  if (/\s/.test(c)) return;
  st.last = c;
  st.word = /[\w$]/.test(c) ? st.word + c : '';
}

/**
 * Skip a quoted string starting at the quote.
 * @param {ReturnType<typeof startState>} st state
 * @returns {void}
 */
function skipString(st) {
  const q = st.s[st.i], from = st.i++;
  while (st.i < st.s.length && st.s[st.i] !== q && st.s[st.i] !== '\n') st.i += st.s[st.i] === '\\' ? 2 : 1;
  if (st.s[st.i] === q) st.i++;
  push(st, 'string', from, Math.min(st.i, st.s.length));
  st.last = "'"; st.word = '';
}

/**
 * Read template text from the current position (after the backtick or after the closing brace of an expression) up to the end
 * of the template or the next `${`.
 * @param {ReturnType<typeof startState>} st state
 * @returns {void}
 */
function templateText(st) {
  const from = st.i;
  while (st.i < st.s.length && st.s[st.i] !== '`' && !(st.s[st.i] === '$' && st.s[st.i + 1] === '{')) st.i += st.s[st.i] === '\\' ? 2 : 1;
  const expression = st.s[st.i] === '$';
  if (expression) st.open.push(st.depth);
  st.i = Math.min(st.i + (expression ? 2 : 1), st.s.length);
  push(st, 'template', from - 1, st.i);
  st.last = expression ? '{' : "'"; st.word = '';
}

/**
 * Skip a regular expression literal if one starts here (a line break before the closing slash means it was a division).
 * @param {ReturnType<typeof startState>} st state
 * @returns {boolean} true when a regular expression was skipped
 */
function skipRegex(st) {
  let j = st.i + 1;
  while (j < st.s.length && st.s[j] !== '/' && st.s[j] !== '\n') {
    if (st.s[j] === '\\') j++;
    else if (st.s[j] === '[') while (j < st.s.length && st.s[j] !== ']' && st.s[j] !== '\n') j += st.s[j] === '\\' ? 2 : 1;
    j++;
  }
  if (st.s[j] !== '/') return false;
  while (/[a-z]/.test(st.s[j + 1] || '')) j++;
  push(st, 'regex', st.i, j + 1);
  st.i = j + 1; st.last = "'"; st.word = '';
  return true;
}

/**
 * Skip a line or block comment starting here.
 * @param {ReturnType<typeof startState>} st state
 * @returns {void}
 */
function skipComment(st) {
  const from = st.i, line = st.s.startsWith('//', from);
  const end = line ? st.s.indexOf('\n', from) : st.s.indexOf('*/', from + 2);
  st.i = end < 0 ? st.s.length : end + (line ? 0 : 2);
  push(st, 'comment', from, st.i);
}

/**
 * Handle one `{` or `}` in code: count the depth, and close a `${` expression so that the template text goes on.
 * @param {ReturnType<typeof startState>} st state
 * @param {string} c brace
 * @returns {boolean} true when the closing brace ended an expression and the template text went on
 */
function brace(st, c) {
  if (c === '{') st.depth++;
  else if (st.open.length && st.open.at(-1) === st.depth) { st.open.pop(); st.i++; templateText(st); return true; }
  else st.depth--;
  return false;
}

/**
 * Read one step: a comment, string, template, regular expression or a code character.
 * @param {ReturnType<typeof startState>} st state
 * @returns {void}
 */
function step(st) {
  const c = st.s[st.i], two = st.s.slice(st.i, st.i + 2);
  if (two === '//' || two === '/*') return skipComment(st);
  if (c === "'" || c === '"') return skipString(st);
  if (c === '`') { st.i++; return templateText(st); }
  if (c === '/' && (REGEX_AFTER.has(st.last) || REGEX_KEYWORDS.has(st.word)) && skipRegex(st)) return;
  if ((c === '{' || c === '}') && brace(st, c)) return;
  push(st, 'code', st.i, st.i + 1);
  remember(st, c);
  st.i++;
}

/**
 * Split the source into segments.
 * @param {string} src source text
 * @returns {Segment[]}
 */
export function segments(src) {
  const st = startState(src);
  while (st.i < src.length) step(st);
  return st.out;
}

/**
 * The source with everything but code replaced by spaces (line breaks stay), so positions and lines are unchanged.
 * @param {string} src source text
 * @returns {string}
 */
export function codeOf(src) {
  return segments(src).map((g) => {
    const text = src.slice(g.from, g.to);
    return g.kind === 'code' ? text : text.replace(/[^\n]/g, ' ');
  }).join('');
}
