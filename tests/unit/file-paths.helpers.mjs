// Finds fixed paths in the program (files and folders that code, scripts and pages point at) and checks that each one exists.
// Used by file-paths.test.mjs on the source tree and on the trees of the packages. Only paths made of literal parts can be checked;
// paths below the data folder come from variables and are skipped.
import fs from 'node:fs';
import path from 'node:path';

/** Names of parameters that carry the program folder (server.js passes its own folder) */
const APP_PARAMS = ['APP_DIR', 'appDir', 'APP_FOLDER'];

/** All files below a folder. @param {string} dir @param {(name: string) => boolean} want @returns {string[]} */
export function filesIn(dir, want) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', 'data'].includes(e.name) ? [] : filesIn(full, want);
    return want(e.name) ? [full] : [];
  });
}

/** Split call arguments at the commas of the top level. @param {string} text @returns {string[]} */
function splitArgs(text) {
  const parts = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Text between the parenthesis at `open` and its partner. @param {string} code @param {number} open @returns {string} */
function insideParens(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    if (code[i] === ')' && --depth === 0) return code.slice(open + 1, i);
  }
  return '';
}

/** Literal string or undefined. @param {string} expr @returns {string|undefined} */
const literal = (expr) => /^(['"`])([^'"`$]*)\1$/.exec(expr)?.[2];

/**
 * Value of a path expression made of literals and known constants; undefined when a part is only known at run time.
 * @param {string} expr source text
 * @param {{ file: string, names: Map<string, string> }} ctx the source file and its path constants
 * @returns {string|undefined}
 */
function evaluate(expr, ctx) {
  const text = expr.trim();
  if (ctx.names.has(text)) return ctx.names.get(text);
  const url = /^new URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)$/.exec(text);
  if (url) return path.resolve(path.dirname(ctx.file), url[2]);
  if (text === 'import.meta.url') return ctx.file;
  const call = /^(fileURLToPath|path\.dirname|path\.join|path\.resolve)\(/.exec(text);
  if (!call || !text.endsWith(')')) return undefined;
  const args = splitArgs(insideParens(text, call[1].length));
  if (call[1] === 'fileURLToPath') return evaluate(args[0], ctx);
  if (call[1] === 'path.dirname') { const inner = evaluate(args[0], ctx); return inner && path.dirname(inner); }
  return joined(args, ctx);
}

/** Value of path.join / path.resolve. @param {string[]} args @param {{ file: string, names: Map<string, string> }} ctx @returns {string|undefined} */
function joined(args, ctx) {
  const base = evaluate(args[0], ctx);
  if (!base) return undefined;
  const rest = args.slice(1).map(literal);
  return rest.every((r) => r !== undefined) ? path.join(base, ...rest) : undefined;
}

/** Constants of a file that hold a path, in the order of the file. @param {string} code @param {{ file: string, names: Map<string, string> }} ctx */
function collectNames(code, ctx) {
  for (const m of code.matchAll(/^[ \t]*(?:export )?const (\w+) = ((?:fileURLToPath|path\.\w+|new URL)\(.*)$/gm)) {
    const line = m[2].replace(/;\s*(\/\/.*)?$/, '');
    const value = evaluate(line, ctx);
    if (value) ctx.names.set(m[1], value);
  }
}

/** All path expressions of one JavaScript file with their value. @param {string} file @param {string} appRoot @returns {{ from: string, target: string }[]} */
export function scriptPaths(file, appRoot) {
  const code = fs.readFileSync(file, 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  const ctx = { file, names: new Map([['__dirname', path.dirname(file)], ...APP_PARAMS.map((n) => /** @type {[string, string]} */ ([n, appRoot]))]) };
  collectNames(code, ctx);
  const found = [];
  for (const m of code.matchAll(/new URL\(\s*['"][^'"]+['"]\s*,\s*import\.meta\.url\s*\)|path\.(?:join|resolve)\(|\bimport\(\s*(?=['"]\.)/g)) {
    const at = m.index + m[0].length;
    let expr = m[0];
    if (expr.startsWith('path.')) expr = `${m[0]}${insideParens(code, at - 1)})`;
    if (expr.startsWith('import(')) expr = `new URL(${/^['"][^'"]+['"]/.exec(code.slice(at))?.[0]}, import.meta.url)`;
    const target = evaluate(expr, ctx);
    if (target) found.push({ from: file, target });
  }
  for (const m of code.matchAll(/^(?:import|export)\b[^'"\n]*?\bfrom\s+['"](\.[^'"]+)['"]/gm)) found.push({ from: file, target: path.resolve(path.dirname(file), m[1]) });
  return found;
}

/** Patterns of fixed program paths in shell, PowerShell, batch and service files; group 1 is the path below the program folder */
const SHELL_PATTERNS = [
  /\$\{?APP_DIR\}?\/([A-Za-z0-9_./-]+)(?![A-Za-z0-9_./${-])/g,
  /\$GATEWAY_PROG\/([A-Za-z0-9_./-]+)/g,
  /(?<![\w./-])\/app\/(lib\/[A-Za-z0-9_./-]+)/g,
  /\$\(dirname "\$0"\)\/([A-Za-z0-9_./-]+)/g,
  /Join-Path \$(?:PSScriptRoot|App) '([^'$]+)'/g,
  /%~dp0([A-Za-z0-9_.\\-]+)/g,
  /\/opt\/layerholm\/([A-Za-z0-9_./-]+)/g,
];
/** Paths that only exist at run time or belong to an older version that a way back still reads */
const SHELL_RUNTIME = [/^installation\.json$/, /^\.git$/, /^gemeinsam\/legacy-env\.tsv$/, /^VERSION$/];

/** Fixed paths in the scripts of the program folder. @param {string} appRoot @returns {{ from: string, target: string }[]} */
export function shellPaths(appRoot) {
  const files = filesIn(appRoot, (n) => /\.(sh|ps1|cmd|service|path)$/.test(n));
  return files.flatMap((file) => {
    const code = fs.readFileSync(file, 'utf8').replace(/^\s*#.*$/gm, '');
    // gateway-https.sh and friends start from their own folder, every other script from the program folder
    /** Folder the path starts from. @param {string} p the matched text @returns {string} */
    const base = (p) => (/dirname|PSScriptRoot|dp0/.test(p) ? path.dirname(file) : appRoot);
    return SHELL_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => ({ rel: m[1].replace(/\\/g, '/'), base: base(m[0]) })))
      .filter((h) => !SHELL_RUNTIME.some((x) => x.test(h.rel)))
      .map((h) => ({ from: file, target: path.join(h.base, h.rel) }));
  });
}

/** Pages ask for these from the server, which builds them at run time */
const GENERATED_ASSETS = /^\/?(api\/|gen\/)/;

/** Files that the pages of a public folder load (script, style, image, manifest, worker list). @param {string} folder @returns {{ from: string, target: string }[]} */
export function pagePaths(folder) {
  return filesIn(folder, (n) => /\.(html|webmanifest)$/.test(n)).flatMap((file) => {
    const code = fs.readFileSync(file, 'utf8');
    const refs = [...code.matchAll(/(?:src|href)\s*[=:]\s*["']([^"'#?{$]+\.(?:js|css|png|svg|pdf|webmanifest|html))["']/g)].map((m) => m[1]);
    return refs.filter((r) => !/^[a-z]+:|^\/\//i.test(r) && !GENERATED_ASSETS.test(r)).map((r) => ({ from: file, target: path.join(folder, r) }));
  });
}

/** Paths that are written while the program runs or by the build, so they need not be in the tree */
const MADE_LATER = [/(^|\/)VERSION$/, /^data(\/|$)/, /^installation\.json$/, /^\.\.\/update-state$/];
/** Look-ups with a second choice: the clone keeps the scale files next to the program folder, the packages inside it */
const SECOND_CHOICE = [/^\.\.\/scale$/, /^scale-kit$/];

/**
 * Every fixed path of a program tree that does not exist.
 * @param {string} appRoot program folder (layerholm/ or a copy made like a package)
 * @returns {{ checked: string[], missing: string[] }} paths relative to the program folder
 */
export function checkTree(appRoot) {
  const scripts = filesIn(appRoot, (n) => /\.(js|mjs)$/.test(n)).filter((f) => !/[\\/](public|vendor)[\\/]/.test(f));
  const all = [...scripts.flatMap((f) => scriptPaths(f, appRoot)), ...shellPaths(appRoot),
    ...pagePaths(path.join(appRoot, 'public')), ...pagePaths(path.join(appRoot, 'gateway', 'public'))];
  /** Path below the program folder. @param {string} p @returns {string} */
  const rel = (p) => path.relative(appRoot, p).split(path.sep).join('/');
  const missing = all.filter((h) => !fs.existsSync(h.target) && ![...MADE_LATER, ...SECOND_CHOICE].some((x) => x.test(rel(h.target))));
  return { checked: all.map((h) => rel(h.target)), missing: [...new Set(missing.map((h) => `${rel(h.from)} -> ${rel(h.target)}`))] };
}
