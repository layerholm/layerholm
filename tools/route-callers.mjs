// Lists every HTTP route of the app that no part of the interface calls (finding m13-1: a route stayed, its button was removed).
// A route is its path words: area, then the fixed words behind it; ids and methods are not told apart.
// Sources on the server: object tables with method keys, 'METHOD word' tables, the area table of routes-table.js and comparisons of path parts.
// Callers: path strings in layerholm/public (also href="/api/…"). Routes for scripts and devices stand in EXCEPTIONS with their reason.
// Run by tests/unit/route-callers.test.mjs. Usage: node tools/route-callers.mjs  (exit 1 with findings)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { segments } from './js-segments.mjs';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm');

/** Name of a route table or of the function that returns it → area ('' = the keys of the table are the areas). */
const TABLE_AREA = {
  simpleRoutes: '', updateRoutes: 'update', areaHandler: '', PRINTER_ROUTES: 'printer', PRINT_DETAIL_ROUTES: 'prints', SPOOLTAG_ROUTES: 'spooltag',
  SPOOLPHOTO_ROUTES: 'spoolphoto', QUOTEPHOTO_ROUTES: 'quotephoto', STATUSLIGHT_ROUTES: 'statuslight', COLORMIXER_ROUTES: 'mixer', LABEL_ROUTES: 'labels',
  POWER_ROUTES: 'power', POWER_CLOUD_ROUTES: 'power/cloud', UI_ROUTES: 'ui', IMPORT_ROUTES: 'import',
};
/** 'METHOD word' tables: file → area. */
const WORD_TABLES = { 'lib/printing/print-wishes.js': 'wishes', 'lib/core/diagnosis.js': 'diagnosis' };

/** Routes without a caller in the interface, each with its reason. A route listed here that has a caller again is a finding too. */
export const EXCEPTIONS = {
  // Devices and other programs
  'spooltag/raw': 'device: the chip reader sends what it read',
  'spooltag/last': 'device and API key: the last tag of the chip reader',
  recent: 'device: the scale asks for the recent spools (/api/scale/recent)',
  health: 'Spoolman interface (/api/v1/health)',
  use: 'Spoolman interface: a slicer books the used weight',
  'printer/power': 'API key: switch the socket of a printer (INSTALLATION.md)',
  cii: 'API key: the CII XML as a file; the app puts it inside the PDF',
  lost: 'no route: value of a comparison in lib/power',
  // For scripts only, never had a button. Open question to the owner whether they stay.
  bot: 'API key: preview of the Telegram bot',
  'job-preview': 'API key: preview of the job notification',
  dryadvice: 'API key: drying advice',
  due: 'API key: number of due maintenance tasks',
  job: 'API key and tests: state of a running library job (the page reads it with library/settings)',
  'import/kinds': 'API key and tests: kinds the import knows',
  me: 'API key: the own account (the page uses auth/state)',
  sessions: 'API key: the own sign-ins',
  'printer/subnets': 'API key: networks of the server (the search takes a typed network)',
  'printer/book': 'API key: book a finished print job (the bot does it without HTTP)',
  'printer/jobbuttons': 'API key: the choices for booking a print job',
  'prints/rate': 'API key: rate a print (the bot does it without HTTP)',
};

/** Every .js file below a folder, without legacy folders, as paths relative to the app. @param {string} dir @param {string} app @returns {string[]} */
const jsFiles = (dir, app) => fs.readdirSync(path.join(app, dir), { recursive: true }).map((f) => `${dir}/${String(f).replace(/\\/g, '/')}`)
  .filter((f) => /\.(js|html)$/.test(f) && !/\/(legacy|vendor)\//.test(f));

/** The source with comments blanked (same length, same lines). @param {string} src @returns {string} */
function withoutComments(src) {
  let out = src;
  for (const s of segments(src)) if (s.kind === 'comment') out = out.slice(0, s.from) + out.slice(s.from, s.to).replace(/[^\n]/g, ' ') + out.slice(s.to);
  return out;
}

/** Label of the object or block that opens here: its key, its variable or the function it is the body of. @param {string} before @returns {string} */
function labelOf(before) {
  const key = /(?:'([^'\n]*)'|([\w$]+))\s*[:=]\s*$/.exec(before);
  if (key) return key[1] ?? key[2];
  const fn = /function\s+([\w$]+)\s*\([^{}]*\)\s*$/.exec(before);
  return fn ? fn[1] : '';
}

/** Route of a stack of labels, if one of them names a table. @param {string[]} stack @returns {string|null} */
function routeOfStack(stack) {
  const at = stack.findLastIndex((label) => Object.hasOwn(TABLE_AREA, label));
  if (at < 0) return null;
  return [TABLE_AREA[stack[at]], ...stack.slice(at + 1)].filter((p) => p && p !== '*').join('/');
}

/**
 * One token of the source: opens or closes a block, or names a method (in the area table: a key).
 * @param {RegExpMatchArray} m
 * @param {string[]} stack labels of the open blocks
 * @param {string} code
 * @param {Array<{ route: string, at: number }>} out found routes
 * @returns {void}
 */
function tableToken(m, stack, code, out) {
  const at = Number(m.index);
  if (m[0] === '{') stack.push(labelOf(code.slice(Math.max(0, at - 200), at)));
  else if (m[0] === '}') stack.pop();
  else if (m[1] || (m[2] && stack.at(-2) !== undefined && stack.at(-1) === 'areaHandler')) {
    const route = routeOfStack(m[2] ? [...stack, m[2].replace(/'/g, '')] : stack);
    if (route) out.push({ route, at });
  }
}

/**
 * Routes of object tables: every method key ({ GET: … }), and in the area table every key.
 * @param {string} code source without comments
 * @returns {Array<{ route: string, at: number }>}
 */
function tableRoutes(code) {
  const out = [], stack = [];
  const token = /'(?:[^'\\\n]|\\.)*'(?=\s*:)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|[{}]|\b(GET|PUT|POST|DELETE)\s*[:(]|(?<=[{,]\s*)('?[\w-]+'?)\s*:/g;
  for (const m of code.matchAll(token)) tableToken(m, stack, code, out);
  return out;
}

/** Keys of the area table (every top-level key of the object areaHandler returns). @param {string} code @returns {Array<{ route: string, at: number }>} */
function areaKeys(code) {
  const start = code.indexOf('function areaHandler(');
  if (start < 0) return [];
  const from = code.indexOf('\n  return {', start);
  const body = code.slice(from, code.indexOf('\n  };', from));
  return [...body.matchAll(/^ {4}'?([a-z][\w-]*)'?:/gm)].map((m) => ({ route: m[1], at: from + m.index }));
}

/** Routes of 'METHOD word' tables. @param {string} code @param {string} area @returns {Array<{ route: string, at: number }>} */
const wordRoutes = (code, area) => [...code.matchAll(/'(?:GET|PUT|POST|DELETE) ([a-z0-9-]+)'\s*:/g)].map((m) => ({ route: `${area}/${m[1]}`, at: m.index }));

/** Variables that hold a word of the request path in a handler written as comparisons. */
const PATH_VARS = 'action|subAction|sub|resource|area|what|a|b|c|parts\\[\\d\\]';
/** The rules of rights and the checks before sign-in name path parts without serving them. */
const RIGHTS_LINE = /\(m, p\) =>|^\s*if \(parts\[0\] === /;
const COMPARE = new RegExp(`(?<![\\w.$])(?:${PATH_VARS})\\s*([!=])==\\s*'([a-z0-9][\\w.-]*)'`, 'g');

/**
 * Words of comparisons. Such a handler does not say where it hangs, so each word is looked for anywhere in the paths of the interface.
 * @param {string} code
 * @returns {Array<{ route: string, at: number, loose: boolean }>}
 */
function comparedRoutes(code) {
  const out = [];
  for (const line of code.matchAll(/^.*$/gm)) {
    if (RIGHTS_LINE.test(line[0])) continue;
    for (const m of line[0].matchAll(COMPARE)) out.push({ route: m[2], at: line.index, loose: true });
  }
  return out;
}

/**
 * Every route the server source names, with the place it was found.
 * @param {string} [app] folder of the app
 * @returns {Map<string, { where: string, loose: boolean }>}
 */
export function serverRoutes(app = APP) {
  const routes = new Map();
  for (const file of jsFiles('lib', app).filter((f) => !NOT_HANDLERS.test(f))) {
    const code = withoutComments(fs.readFileSync(path.join(app, file), 'utf8'));
    const found = [...tableRoutes(code), ...areaKeys(code), ...(WORD_TABLES[file] ? wordRoutes(code, WORD_TABLES[file]) : []), ...comparedRoutes(code)];
    for (const { route, at, loose = false } of found.filter((f) => !routes.has(f.route))) routes.set(route, { where: lineOf(file, code, at), loose });
  }
  return routes;
}

/** Place of a route for the finding. @param {string} file @param {string} code @param {number} at @returns {string} */
const lineOf = (file, code, at) => `${file}:${code.slice(0, at).split('\n').length}`;

/** Sources that compare such names without serving a route. */
const NOT_HANDLERS = /^lib\/(billing\/receipt-reader|db\/values|core\/feature-lock|http\/request-security|profiles\/profile-)/;

/** The source with every innermost ${…} replaced by *, from the inside out. @param {string} text @returns {string} */
function filledIn(text) {
  const next = text.replace(/\$\{[^{}]*\}/g, '*');
  return next === text ? text : filledIn(next);
}

/** Path strings of one source file: quoted strings that look like a path, and every api/… in markup. @param {string} source @returns {string[][]} */
function pathsOf(source) {
  const flat = `${source}\n${filledIn(source)}`;
  const quoted = [...flat.matchAll(/(['"`])\/?(?:api\/)?([a-z][\w.*-]*(?:\/[\w.*-]*)*)(?:[?#][^'"`\n]*)?\1/g)].map((m) => m[2]);
  const inMarkup = [...flat.matchAll(/\bapi\/([a-z][\w.*-]*(?:\/[\w.*-]*)*)/g)].map((m) => m[1]);
  return [...quoted, ...inMarkup].map((p) => p.split('/').map((part) => part.replace(/(?<=[\w.-])\*+$/, ''))); // printer/discover${net}
}

/**
 * Does one path call the route? A `*` part (a value put in) stands for a word the same file names as a string.
 * @param {string[]} segs parts of a path in the interface
 * @param {string[]} words area and words of the route
 * @param {string} text source of the file
 * @returns {boolean}
 */
function calls(segs, words, text) {
  let next = 0;
  for (const [i, word] of words.entries()) {
    const at = segs.findIndex((s, j) => j >= next && (s === word || (i > 0 && s === '*' && (text.includes(`'${word}'`) || text.includes(`"${word}"`)))));
    if (at < 0 || (i === 0 && at !== 0)) return false;
    next = at + 1;
  }
  return true;
}

/**
 * The findings: routes without a caller and without a reason, and reasons that are no longer needed.
 * @param {string} [app] folder of the app
 * @param {Record<string, string>} [exceptions] route → reason
 * @returns {{ uncalled: string[], stale: string[] }}
 */
export function routeFindings(app = APP, exceptions = EXCEPTIONS) {
  const routes = serverRoutes(app);
  const sources = jsFiles('public', app).map((f) => fs.readFileSync(path.join(app, f), 'utf8')).map((text) => ({ text, paths: pathsOf(text) }));
  /** Does some path of the interface call the route? @param {string} route @param {boolean} [loose] one word only @returns {boolean} */
  const called = (route, loose) => sources.some((s) => s.paths.some((segs) => (loose
    ? segs.includes(route) || (segs.includes('*') && (s.text.includes(`'${route}'`) || s.text.includes(`"${route}"`)))
    : calls(segs, route.split('/'), s.text))));
  const uncalled = [...routes].filter(([route, r]) => !called(route, r.loose) && !exceptions[route]).map(([route, r]) => `${route}  (${r.where})`);
  const stale = Object.keys(exceptions).filter((route) => !routes.has(route) || called(route, routes.get(route).loose));
  return { uncalled: uncalled.sort(), stale };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = routeFindings();
  console.log(JSON.stringify(found, null, 1));
  process.exit(found.uncalled.length + found.stale.length ? 1 : 0);
}
