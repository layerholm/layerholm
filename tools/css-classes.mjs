// Finds CSS classes that browser code sets but nothing styles or selects (a spelling that differs between JS and CSS).
// Used by tests/unit/markup-css.test.mjs. A class counts as known when a stylesheet or an inline <style> names it,
// or when some string in the browser code or in a test uses it as a selector (marker classes such as `.bom-q`).

/**
 * A usable class name: letters, digits, dash, underscore; no leftovers of code.
 * @param {string} t token
 * @returns {boolean}
 */
function isClassName(t) { return /^-?[A-Za-z_][\w-]*$/.test(t); }

/**
 * The class names that one `${...}` part adds to the text before it. A literal glued to a prefix ("amp-${x ? 'red' : 'none'}") completes
 * the name; a literal that starts with a space is a class of its own.
 * @param {string} text class text before the part
 * @param {string[]} literals raw string literals of the part
 * @returns {string[]}
 */
function completeNames(text, literals) {
  const glued = /[\w-]+$/.exec(text);
  const names = [];
  for (const raw of literals) {
    const words = raw.split(/\s+/);
    if (glued && raw && !/^\s/.test(raw)) names.push(glued[0] + words[0], ...words.slice(1));
    else names.push(...words);
  }
  return names;
}

/**
 * Splits a class value into tokens, keeping the literals of `${...}` and dropping the rest.
 * @param {string} body text after the opening quote
 * @param {string} quote the closing quote character
 * @returns {{ tokens: string[], end: number }} class names and the position after the closing quote
 */
function readClassValue(body, quote) {
  const tokens = [];
  let text = '', i = 0;
  while (i < body.length && body[i] !== quote && !(body[i] === '\n' && quote !== '`')) {
    if (!body.startsWith('${', i)) { text += body[i++]; continue; }
    const { literals, end } = readInterpolation(body, i + 2);
    tokens.push(...completeNames(text, literals));
    text += ' ';
    i = end;
  }
  tokens.push(...text.split(/\s+/));
  return { tokens: tokens.filter(isClassName), end: i + 1 };
}

/**
 * Is the string literal at `at` a result of the part (after ?, :, &&, || or ??) and not a compared value (=== 'x')?
 * @param {string} s text
 * @param {number} from start of the part
 * @param {number} at position of the quote
 * @returns {boolean}
 */
function isResultLiteral(s, from, at) { return at === from || /(?:\?|:|&&|\|\||\?\?)\s*$/.test(s.slice(from, at)); }

/**
 * Reads one `${...}` part; returns its string literals (raw, so leading spaces stay visible).
 * @param {string} s text
 * @param {number} from position after `${`
 * @returns {{ literals: string[], end: number }}
 */
function readInterpolation(s, from) {
  const literals = [];
  let depth = 1, i = from;
  while (i < s.length && depth > 0) {
    const c = s[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === "'" || c === '"') i = readLiteral(s, from, i, literals);
    i++;
  }
  return { literals, end: i };
}

/**
 * Reads the string literal that starts at `at`; keeps it when it is a result of the part.
 * @param {string} s text
 * @param {number} from start of the part
 * @param {number} at position of the opening quote
 * @param {string[]} literals collected literals
 * @returns {number} position of the closing quote (end of the text when it is missing)
 */
function readLiteral(s, from, at, literals) {
  const close = s.indexOf(s[at], at + 1);
  if (close < 0) return s.length;
  if (isResultLiteral(s, from, at)) literals.push(s.slice(at + 1, close));
  return close;
}

/**
 * Class names inside the arguments of one classList.add/toggle call (toggle(name, condition): only the name is a class).
 * @param {string} call the call text
 * @param {string} args text between the brackets
 * @returns {string[]}
 */
function classListNames(call, args) {
  const names = call.startsWith('classList.add') ? args : args.split(',')[0];
  return [...names.matchAll(/(["'])([^"']+)\1/g)].flatMap((m) => m[2].split(/\s+/)).filter(isClassName);
}

/**
 * All classes that a browser source sets: class="..." in markup, className = '...', classList.add/toggle('...').
 * @param {string} src source text
 * @returns {Set<string>}
 */
export function classesSet(src) {
  const found = new Set();
  for (const m of src.matchAll(/\bclass(?:Name)?\s*=\s*\\?(["'`])/g)) {
    readClassValue(src.slice(m.index + m[0].length), m[1]).tokens.forEach((t) => found.add(t));
  }
  for (const m of src.matchAll(/classList\.(?:add|toggle)\(([^)]*)\)/g)) classListNames(m[0], m[1]).forEach((t) => found.add(t));
  return found;
}

/**
 * Classes a stylesheet (or inline style text) names as selectors.
 * @param {string} css stylesheet text
 * @returns {Set<string>}
 */
export function classesStyled(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '""');
  return new Set([...plain.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]));
}

/**
 * Classes that code uses as a selector inside a string ('.bom-q', 'div.item > .grow') or asks for with classList.contains.
 * @param {string} src source text
 * @returns {Set<string>}
 */
export function classesSelected(src) {
  const found = new Set();
  for (const m of src.matchAll(/(?:classList\.contains|getElementsByClassName)\(\s*(["'])([^"']+)\1/g)) found.add(m[2]);
  for (const m of src.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    for (const c of m[2].matchAll(/(?<![\w/.-])[a-z]*\.(-?[A-Za-z_][\w-]*)/g)) found.add(c[1]);
  }
  return found;
}

/**
 * Classes set by the browser code that nothing styles or selects.
 * @param {{ code: Record<string,string>, css: string[], selectors: string[] }} input code files by name, stylesheet texts, texts that may select (tests)
 * @returns {Map<string, string[]>} class name to the files that set it
 */
export function unknownClasses({ code, css, selectors }) {
  const known = new Set();
  css.forEach((c) => classesStyled(c).forEach((t) => known.add(t)));
  [...Object.values(code), ...selectors].forEach((s) => classesSelected(s).forEach((t) => known.add(t)));
  selectors.forEach((s) => classesSet(s).forEach((t) => known.add(t))); // a test that asserts class="x" makes x a marker on purpose
  /** A class is known by its name, or as a prefix of a known one (`amp-` of `amp-${x}`). @param {string} t @returns {boolean} */
  function isKnown(t) { return known.has(t) || (/[-_]$/.test(t) && [...known].some((k) => k.startsWith(t))); }
  const unknown = new Map();
  for (const [file, src] of Object.entries(code)) {
    for (const t of classesSet(src)) if (!isKnown(t)) unknown.set(t, [...(unknown.get(t) || []), file]);
  }
  return unknown;
}
