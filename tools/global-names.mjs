// List "global name → file" for the browser scripts of Layerholm (layerholm/public/*.js).
// Background: the scripts are classic <script> files without modules. Everything created at the very top of a file
// (outside any function) with function, class, const, let or var is visible to ALL files.
// If the same name is created with const/let/class in two files, the browser aborts the second file completely
// (SyntaxError "Identifier ... has already been declared"), and the page stays half empty. This tool finds that.
//
// Prefixes: every file names its prefix in the file header, e.g. "Prefix: stock". All global names of the file then start
// with stock... (stockWireFilters) or STOCK_... (constants). So every name shows which file it comes from,
// and two files do not get in each other's way. Names without the prefix of their file are reported as a
// warning (not an error). Exceptions with a reason: FILES_WITHOUT_PREFIX, EXCEPTIONS and page functions (render..., which register a
// page in ROUTES). Part files (PART_FILES, e.g. library-3d.js) share the prefix with their master file.
//
// Usage (in the repository folder):
//   node tools/global-names.mjs            write the list to tools/global-names.md, report duplicates and names without a prefix
//   node tools/global-names.mjs --check    only check, write nothing
//   node tools/global-names.mjs --counts   only totals (global names per file, prefix, guard checks typeof ... 'function')
// Return: 0 = no duplicate names (prefix warnings change nothing about that), 1 = duplicate names found.
// Order of the files = load order in layerholm/public/index.html (without vendor/).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeArgs } from './legacy-flags.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'layerholm', 'public');
/** Guest pages of the gateway: own pages (guest.html, invitation.html, privacy.html), each page has its own namespace (check run 11, j11-10) */
const GATEWAY_PUBLIC = path.join(HERE, '..', 'layerholm', 'gateway', 'public');
const TARGET = path.join(HERE, 'global-names.md');
const DECLARATION = new Set(['function', 'class', 'const', 'let', 'var']);
/** These kinds abort the whole file on a duplicate name; function/var only overwrite silently. */
const HARD = new Set(['const', 'let', 'class']);
/** After these words a "/" starts a regular expression, not a division. */
const REGEX_TO_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do',
  'else', 'yield', 'await']);
const PROTECTION = /typeof\s+[A-Za-z_$][\w$]*\s*[!=]==?\s*'(?:function|undefined)'/g;
/** Line in the file header (first HEAD_LINES lines) that names the prefix: "Prefix: stock" (the old spelling is still read) */
const PREFIX_LINE = /(?:Pr\u00e4fix|Prefix):\s*([A-Za-z][A-Za-z0-9]*)/;
const HEAD_LINES = 30;
/** Files without their own prefix, with a reason */
const FILES_WITHOUT_PREFIX = {
  'basics.js': 'long-established basic names ($, api, state, toast, me, isAdmin, esc, fmtEur ...), used in almost every file',
  'stock-basics.js': 'stock basic names moved out of basics.js (FIELDS, loadSuggest, loc..., tareOf, undoChange), '
    + 'used in many files: renaming would mean changing about 80 places',
  'types.js': 'only JSDoc types, no global names',
};
/**
 * Part files: split off a large file by topic, they deliberately carry the prefix of their master file
 * (part file → master file). The names stay unchanged; a prefix assigned twice only counts between files
 * of different masters.
 */
const PART_FILES = {
  'scale-remaining.js': 'scale.js',
  'gfx-ams.js': 'gfx.js',
  'library-3d.js': 'library.js',
  'library-settings.js': 'library.js',
  'invoice-settings.js': 'invoice.js',
  'invoice-print.js': 'invoice.js',
  'invoice-preview.js': 'invoice.js',
  'invoice-mail.js': 'invoice.js',
  'setup.js': 'auth-ui.js',
  'auth-link.js': 'auth-ui.js',
  'help-data.js': 'help.js',
  'help-faq-1.js': 'help.js',
  'help-faq-2.js': 'help.js',
  // Guest page of the gateway: guest.js is the master file, the other parts load with it on the same page
  'guest-head.js': 'guest.js',
  'guest-file.js': 'guest.js',
  'guest-image.js': 'guest.js',
  'guest-pickup.js': 'guest.js', 'guest-two-factor.js': 'guest.js',
  'guest-new.js': 'guest.js',
  'guest-wishes.js': 'guest.js',
};
/** Master file of a file (part file → master file, otherwise the file itself). @param {string} file @returns {string} */
const masterFile = (file) => PART_FILES[file] || file;
/** Names that deliberately do not carry their prefix, with a reason */
const EXCEPTIONS = {
  routeOff: 'basic name from feature-switches.js (docs/architecture.md §5.6), used in many files',
  applyFeatures: 'basic name from feature-switches.js; device.js wraps it (docs/architecture.md §5.5)',
  viewerOnly: 'basic name from feature-switches.js (role "view only"), used in many files',
  ROUTES: 'router basic name: every page file registers itself here (docs/architecture.md §5.5)',
  SUBNAV: 'router basic name: tabs at the top (docs/architecture.md §5.5)',
  MAIN_TABS: 'router basic name: bar at the bottom (docs/architecture.md §5.5)',
  route: 'router basic name: change or redraw the page, used in many files',
  printerType: 'Family printerType... (printer-drawings.js): the drawings stand under this name in tools/code-exceptions.json',
  ...Object.fromEntries(['H2', 'Box', 'Open', 'Slinger', 'H3', 'Mk', 'PrMini', 'Xl', 'Voron', 'Ender'].map((t) => [`printerType${t}`,
    'is spelled like this in tools/code-exceptions.json (length): rename only together with the exception (drawingKind...)'])),
};
/** render... functions that register a page in ROUTES (ROUTES.x = renderX or { x: renderX }) may be named without a prefix */
const PAGES_FUNCTION = /(?:ROUTES\.\w+\s*=\s*|[{,]\s*\w+:\s*)(render[A-Z]\w*)/g;

/**
 * Script files in load order from index.html.
 * @returns {string[]} file names relative to public/
 */
export function loadOrder() {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  // gen/ is made by the server (gen/features.js: FEATURE_LIST, USAGE_KINDS, usageDefaults, usageKindOf, usageDeviations), not a file in public/
  return [...html.matchAll(/<script src="([^"]+\.js)"/g)].map((m) => m[1]).filter((f) => !f.startsWith('vendor/') && !f.startsWith('gen/'));
}

/**
 * Splits source text into words and punctuation; strings, template texts, comments and regular expressions
 * are skipped (the contents of ${...} in templates are read, because parentheses stand there).
 * @param {string} src
 * @returns {Array<{ t: 'w'|'p', w: string, z: number }>} t: w = word, p = punctuation; z = line
 */
export function split(src) {
  const s = { src, i: 0, z: 1, toks: [], modes: [] };
  while (s.i < src.length) step(s);
  return s.toks;
}

/**
 * Read on one character or a whole piece (comment, string ...).
 * @param {{ src: string, i: number, z: number, toks: any[], modes: string[] }} s reading state
 */
function step(s) {
  if (s.modes.at(-1) === 'tpl') return templateText(s);
  const c = s.src[s.i], n = s.src[s.i + 1];
  if (c === '\n') { s.z++; s.i++; return; }
  if (/\s/.test(c)) { s.i++; return; }
  if (c === '/' && n === '/') { s.i = untilEnd(s.src.indexOf('\n', s.i), s.src.length); return; }
  if (c === '/' && n === '*') return skip(s, untilEnd(s.src.indexOf('*/', s.i + 2), s.src.length - 2) + 2);
  if (c === '"' || c === "'") return skip(s, closes(s.src, s.i + 1, (k) => s.src[k] === c || s.src[k] === '\n') + 1);
  if (c === '`') { s.modes.push('tpl'); s.i++; return; }
  if (c === '/' && regexAllowed(s.toks.at(-1)) && regex(s)) return;
  if (/[\w$\u0080-￿]/.test(c)) return word(s);
  punctuation(s, c);
}

/**
 * indexOf result or a replacement when not found.
 * @param {number} pos
 * @param {number} replacement
 * @returns {number}
 */
function untilEnd(pos, replacement) { return pos < 0 ? replacement : pos; }

/**
 * Jump to position "until" and count lines on the way.
 * @param {{ src: string, i: number, z: number }} s
 * @param {number} until
 */
function skip(s, until) {
  for (let j = s.i; j < until && j < s.src.length; j++) if (s.src[j] === '\n') s.z++;
  s.i = until;
}

/**
 * First position from start where isEnd holds (backslash sequences are skipped).
 * @param {string} src
 * @param {number} start
 * @param {(k: number) => boolean} isEnd
 * @returns {number}
 */
function closes(src, start, isEnd) {
  let j = start;
  while (j < src.length && !isEnd(j)) j += src[j] === '\\' ? 2 : 1;
  return j;
}

/**
 * Skip the text of a template literal up to the end or up to "${".
 * @param {{ src: string, i: number, z: number, toks: any[], modes: string[] }} s
 */
function templateText(s) {
  const j = closes(s.src, s.i, (k) => s.src[k] === '`' || (s.src[k] === '$' && s.src[k + 1] === '{'));
  const end = s.src[j] === '`';
  skip(s, j);
  s.i = j + (end ? 1 : 2);
  if (end) { s.modes.pop(); return; }
  s.modes.push('${');
  s.toks.push({ t: 'p', w: '${', z: s.z });
}

/**
 * May a regular expression start at this place?
 * @param {{ t: string, w: string }|undefined} v previous token
 * @returns {boolean}
 */
function regexAllowed(v) {
  if (!v) return true;
  if (v.t === 'w') return REGEX_TO_WORD.has(v.w);
  return ![')', ']', '}'].includes(v.w);
}

/**
 * Skip a regular expression; if the line ends first, it was none.
 * @param {{ src: string, i: number }} s
 * @returns {boolean} skipped?
 */
function regex(s) {
  let j = s.i + 1, kind = false;
  for (; j < s.src.length && s.src[j] !== '\n'; j++) {
    const c = s.src[j];
    if (c === '\\') j++;
    else if (c === '[' || c === ']') kind = c === '[';
    else if (c === '/' && !kind) break;
  }
  if (s.src[j] !== '/') return false;
  s.i = j + 1;
  while (/[a-z]/i.test(s.src[s.i] || '')) s.i++;
  return true;
}

/**
 * Read a word (identifier, keyword or number).
 * @param {{ src: string, i: number, z: number, toks: any[] }} s
 */
function word(s) {
  const m = /[\w$\u0080-￿]+/y;
  m.lastIndex = s.i;
  const w = m.exec(s.src)[0];
  s.toks.push({ t: 'w', w, z: s.z });
  s.i += w.length;
}

/**
 * Read punctuation; "{" and "}" manage the template stack (end of ${...}).
 * @param {{ src: string, i: number, z: number, toks: any[], modes: string[] }} s
 * @param {string} c
 */
function punctuation(s, c) {
  const arrow = c === '=' && s.src[s.i + 1] === '>';
  if (c === '{') s.modes.push('{');
  if (c === '}') s.modes.pop();
  s.toks.push({ t: 'p', w: arrow ? '=>' : c, z: s.z });
  s.i += arrow ? 2 : 1;
}

/**
 * All top-level declarations of a file.
 * @param {string} src
 * @returns {Array<{ name: string, kind: string, line: number }>}
 */
export function globalNames(src) {
  const toks = split(src), names = [];
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t === 'p') { depth += '{([$'.includes(t.w[0]) ? 1 : ')}]'.includes(t.w) ? -1 : 0; continue; }
    if (depth !== 0 || !DECLARATION.has(t.w) || isProperty(toks, k)) continue;
    k = t.w === 'function' || t.w === 'class' ? named(toks, k, names) : variables(toks, k, names);
  }
  return names;
}

/**
 * Is the word behind a dot (obj.class)? Then it is no declaration.
 * @param {Array<{ t: string, w: string }>} toks
 * @param {number} k
 * @returns {boolean}
 */
function isProperty(toks, k) { return toks[k - 1]?.t === 'p' && toks[k - 1].w === '.'; }

/**
 * Enter function NAME / function* NAME / class NAME.
 * @param {Array<{ t: string, w: string, z: number }>} toks
 * @param {number} k position of function/class
 * @param {Array<{ name: string, kind: string, line: number }>} names
 * @returns {number} position where reading goes on
 */
function named(toks, k, names) {
  let j = k + 1;
  if (toks[j]?.w === '*') j++;
  if (toks[j]?.t === 'w') names.push({ name: toks[j].w, kind: toks[k].w, line: toks[k].z });
  return k;
}

/**
 * Enter const/let/var with one or more names (also { a, b } = ... and [a, b] = ...).
 * Reads up to the end of the statement (";" on the same level).
 * @param {Array<{ t: string, w: string, z: number }>} toks
 * @param {number} k position of const/let/var
 * @param {Array<{ name: string, kind: string, line: number }>} names
 * @returns {number} last position read
 */
function variables(toks, k, names) {
  const kind = toks[k].w;
  let j = k + 1, depth = 0, binding = true;
  for (; j < toks.length; j++) {
    const t = toks[j];
    if (t.t === 'p' && '{([$'.includes(t.w[0])) depth++;
    else if (t.t === 'p' && ')}]'.includes(t.w)) depth--;
    if (depth < 0 || (depth === 0 && t.w === ';')) break;
    if (depth === 0 && t.w === '=') binding = false;
    else if (depth === 0 && t.w === ',') binding = true;
    else if (binding && t.t === 'w' && isBinding(toks, j)) names.push({ name: t.w, kind: kind, line: t.z });
    if (depth === 0 && !binding && newInstruction(toks, j)) break;
  }
  return j;
}

/**
 * Is the word in a binding pattern a new name (not the key in { key: name })?
 * @param {Array<{ t: string, w: string }>} toks
 * @param {number} j
 * @returns {boolean}
 */
function isBinding(toks, j) {
  const n = toks[j + 1];
  return !/^\d/.test(toks[j].w) && !(n && n.t === 'p' && n.w === ':');
}

/**
 * Statement ended without a semicolon? (the next token on a new line is a declaration)
 * @param {Array<{ t: string, w: string, z: number }>} toks
 * @param {number} j
 * @returns {boolean}
 */
function newInstruction(toks, j) {
  const n = toks[j + 1];
  return !!n && n.z > toks[j].z && n.t === 'w' && DECLARATION.has(n.w);
}

/**
 * Read all files.
 * @returns {Array<{ file: string, lines: number, names: Array<{ name: string, kind: string, line: number }>, guards: number,
 *   prefix: string|null, pages: string[] }>} prefix from the file header; pages = render... functions that this file enters in ROUTES
 */
export function collect() {
  return loadOrder().map((file) => fileRead(PUBLIC, file));
}

/**
 * Read one script file.
 * @param {string} folder
 * @param {string} file
 * @returns {ReturnType<typeof collect>[number]}
 */
function fileRead(folder, file) {
  const src = fs.readFileSync(path.join(folder, file), 'utf8');
  return { file, lines: src.split('\n').length, names: globalNames(src), guards: (src.match(PROTECTION) || []).length,
    prefix: prefixFrom(src), pages: [...src.matchAll(PAGES_FUNCTION)].map((m) => m[1]) };
}

/**
 * Guest pages of the gateway: per HTML page its scripts in load order (every page has its own namespace; privacy-text.js loads on all three).
 * @returns {Array<{ page: string, files: ReturnType<typeof collect> }>}
 */
export function collectGateway() {
  return fs.readdirSync(GATEWAY_PUBLIC).filter((f) => f.endsWith('.html')).sort().map((page) => ({ page,
    files: [...fs.readFileSync(path.join(GATEWAY_PUBLIC, page), 'utf8').matchAll(/<script src="\/([^"]+\.js)"/g)].map((m) => fileRead(GATEWAY_PUBLIC, m[1])) }));
}

/**
 * Prefix from the file header ("Prefix: stock" in the first HEAD_LINES lines).
 * @param {string} src
 * @returns {string|null}
 */
export function prefixFrom(src) {
  const m = PREFIX_LINE.exec(src.split('\n').slice(0, HEAD_LINES).join('\n'));
  return m ? m[1] : null;
}

/**
 * Prefix as a constants lead: settingsEv → SETTINGS_EV.
 * @param {string} p
 * @returns {string}
 */
const constantsPrefix = (p) => p.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

/**
 * Does the name carry the prefix? stockWireFilters / STOCK_STATUS_FILTER / stock itself, but not stockfire.
 * @param {string} name
 * @param {string} p prefix of the file
 * @returns {boolean}
 */
export function hasPrefix(name, p) {
  if (/^[A-Z][A-Z0-9_]*$/.test(name) && name.length > 1) {
    const large = constantsPrefix(p);
    return name === large || name.startsWith(`${large}_`);
  }
  return name === p || (name.startsWith(p) && /[A-Z0-9_$]/.test(name.charAt(p.length)));
}

/**
 * Warnings about prefixes: files without a prefix line, prefixes assigned twice, names without the prefix of their file.
 * @param {ReturnType<typeof collect>} files
 * @returns {Array<{ file: string, name?: string, line?: number, text: string }>}
 */
export function prefixWarnings(files) {
  const pages = new Set(files.flatMap((d) => d.pages)), warnings = [], assign = new Map();
  for (const d of files) {
    if (FILES_WITHOUT_PREFIX[d.file]) continue;
    if (!d.prefix) { warnings.push({ file: d.file, text: 'no line "Prefix: ..." in the file header' }); continue; }
    const earlier = assign.get(d.prefix);
    if (earlier && masterFile(earlier) !== masterFile(d.file)) warnings.push({ file: d.file, text: `prefix "${d.prefix}" is also used by ${earlier}` });
    if (!earlier) assign.set(d.prefix, d.file);
    warnings.push(...withoutPrefix(d, pages));
  }
  return warnings;
}

/**
 * Names of a file without their prefix (exceptions and page functions excluded).
 * @param {ReturnType<typeof collect>[number]} d
 * @param {Set<string>} pages render... functions that register a page in ROUTES
 * @returns {Array<{ file: string, name: string, line: number, text: string }>}
 */
function withoutPrefix(d, pages) {
  return d.names.filter((n) => !hasPrefix(n.name, d.prefix) && !EXCEPTIONS[n.name] && !pages.has(n.name))
    .map((n) => ({ file: d.file, name: n.name, line: n.line, text: `without prefix "${d.prefix}"` }));
}

/**
 * Names that are created more than once.
 * @param {ReturnType<typeof collect>} files
 * @returns {Array<{ name: string, places: Array<{ file: string, kind: string, line: number }>, hard: boolean }>}
 */
export function duplicate(files) {
  const perFile = new Map();
  for (const d of files) for (const n of d.names) {
    if (!perFile.has(n.name)) perFile.set(n.name, []);
    perFile.get(n.name).push({ file: d.file, kind: n.kind, line: n.line });
  }
  return [...perFile].filter(([, st]) => st.length > 1)
    .map(([name, places]) => ({ name, places, hard: places.some((s) => HARD.has(s.kind)) }));
}

/**
 * Markdown list: per file the global names, plus an alphabetical directory.
 * @param {ReturnType<typeof collect>} files
 * @param {ReturnType<typeof duplicate>} duplicates
 * @returns {string}
 */
function markdown(files, duplicates) {
  const all = files.flatMap((d) => d.names.map((n) => ({ ...n, file: d.file })));
  const warnings = prefixWarnings(files);
  const withoutPer = (file) => warnings.filter((w) => w.file === file && w.name).length;
  const head = ['# Global names of the browser scripts', '',
    'Generated with `node tools/global-names.mjs`, do not change by hand.', '',
    'All scripts in `layerholm/public/` share one global namespace (classic `<script>` files, in the same order as in',
    '`index.html`). A name from one file can be used in every file loaded later; inside functions also in',
    'files loaded earlier, because functions only run after all files are loaded.', '',
    'Every file has its own prefix (line "Prefix: ..." in the file header): `stock.js` → `stock...` or `STOCK_...`.', '',
    `${all.length} global names in ${files.length} files. Created twice: ${duplicates.length}. Without prefix: ${warnings.filter((w) => w.name).length}.`, ''];
  const order = ['## Files in load order', '', '| No. | File | Prefix | Lines | global names | without prefix |', '|---:|---|---|---:|---:|---:|',
    ...files.map((d, i) => `| ${i + 1} | ${d.file} | ${prefixText(d)} | ${d.lines} | ${d.names.length} | ${withoutPer(d.file)} |`), ''];
  const exceptions = ['## Exceptions (deliberately without prefix)', '', '| Name / file | Reason |', '|---|---|',
    ...Object.entries(FILES_WITHOUT_PREFIX).map(([file, reason]) => `| ${file} (whole file) | ${reason} |`),
    ...Object.entries(EXCEPTIONS).map(([name, reason]) => `| \`${name}\` | ${reason} |`),
    ...Object.entries(PART_FILES).map(([file, master]) => `| ${file} (prefix) | part file of ${master}, carries its prefix |`),
    '| `render...` | Functions that register a page in ROUTES (`ROUTES.x = renderX`) |', ''];
  const directory = ['## Directory (name → file)', '', '| Name | Kind | File:line |', '|---|---|---|',
    ...all.sort((a, b) => a.name.localeCompare(b.name, 'de')).map((n) => `| \`${n.name}\` | ${n.kind} | ${n.file}:${n.line} |`), ''];
  return [...head, ...order, ...exceptions, ...directory].join('\n');
}

/**
 * Prefix of a file for the table.
 * @param {ReturnType<typeof collect>[number]} d
 * @returns {string}
 */
function prefixText(d) {
  if (FILES_WITHOUT_PREFIX[d.file]) return '–';
  return d.prefix ? `\`${d.prefix}\`` : '**missing**';
}

/**
 * Output duplicate names.
 * @param {ReturnType<typeof duplicate>} duplicates
 */
export function reportDuplicate(duplicates) {
  for (const d of duplicates) {
    const where = d.places.map((s) => `${s.file}:${s.line} (${s.kind})`).join(', ');
    // both are an error (return 1); a duplicate function is even the silent case (check run 9, J9-09)
    const sequence = d.hard ? 'the script aborts on load' : 'the later function silently replaces the earlier one';
    console.log(`ERROR: "${d.name}" created more than once (${sequence}): ${where}`);
  }
}

/**
 * File name on the guest page of the gateway for the output.
 * @param {string} file
 * @returns {string}
 */
function gatewayFile(file) { return `layerholm/gateway/public/${file}`; }

/**
 * Add a message only if it does not exist yet (privacy-text.js loads on all three pages).
 * @param {Array<{ file: string, name?: string, line?: number, text: string }>} list is extended
 * @param {{ file: string, name?: string, line?: number, text: string }} w
 * @returns {void}
 */
function onceTo(list, w) {
  if (!list.some((v) => v.file === w.file && v.line === w.line && v.name === w.name && v.text === w.text)) list.push(w);
}

/**
 * Guest pages of the gateway (j11-10): check duplicate names and prefixes per page and add them to the results of the app scripts.
 * @param {ReturnType<typeof duplicate>} duplicates is extended
 * @param {ReturnType<typeof prefixWarnings>} warnings is extended
 * @returns {ReturnType<typeof collectGateway>} the pages
 */
function gatewayTo(duplicates, warnings) {
  const pages = collectGateway();
  for (const p of pages) {
    for (const d of duplicate(p.files)) duplicates.push({ ...d, places: d.places.map((st) => ({ ...st, file: gatewayFile(st.file) })) });
    prefixWarnings(p.files).forEach((w) => onceTo(warnings, { ...w, file: gatewayFile(w.file) }));
  }
  return pages;
}

/**
 * Entry point.
 * @param {string[]} argv
 * @returns {number} exit code
 */
function main(argv) {
  argv = normalizeArgs(argv);
  const files = collect(), duplicates = duplicate(files), warnings = prefixWarnings(files);
  const gateway = gatewayTo(duplicates, warnings);
  const sum = files.reduce((n, d) => n + d.names.length, 0), protection = files.reduce((n, d) => n + d.guards, 0);
  if (argv.includes('--counts')) {
    for (const d of files) {
      console.log(`${String(d.lines).padStart(6)} lines ${String(d.names.length).padStart(5)} names ${String(d.guards).padStart(3)} guards  ${d.file} (${d.prefix || '–'})`);
    }
  }
  reportDuplicate(duplicates);
  for (const w of warnings) console.log(`Warning: ${w.file}${w.line ? `:${w.line}` : ''}: ${w.name ? `"${w.name}" ` : ''}${w.text}`);
  if (!argv.includes('--check') && !argv.includes('--counts')) fs.writeFileSync(TARGET, markdown(files, duplicates), 'utf8');
  console.log(`Guest pages of the gateway: ${gateway.map((p) => `${p.page} (${p.files.length} scripts, ${p.files.reduce((n, d) => n + d.names.length, 0)} names)`).join(', ')}.`);
  console.log(`${sum} global names in ${files.length} files, ${duplicates.length} duplicate, ${warnings.length} prefix warnings, `
  + `${protection} guard checks typeof ... 'function'/'undefined'.`);
  return duplicates.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
