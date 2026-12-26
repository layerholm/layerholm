// Guard against tests that only read source text: a check whose condition comes from the text of an app or project file stays green when
// the line is there and the behaviour is broken. Such a check is allowed only as a guard over code or texts and has to say so:
//   // source guard: <reason>          on the line of the check, above its statement or above the surrounding test()
//   // source guard (file): <reason>   in the head of a file that consists of guards only
// Unmarked checks are counted per file (tools/test-source-state.json). The count may only fall; a new file starts at 0.
// Call: node tools/test-source-checks.mjs [--list] [--lower-state]   (needs TypeScript like tools/type-check.mjs; return code 1 = risen)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsCandidates } from './type-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STATE_FILE = path.join(ROOT, 'tools', 'test-source-state.json');
/** A read path that points into the project (program, documentation, tools) and not into the data of a test run */
const PROJECT_PATH = new RegExp([String.raw`layerholm(?![\w.-]*\.(db|tar|zip))`, String.raw`\b(APP|APP_URL|PUBLIC|PUBLIC_DIR|ROOT)\b`,
  String.raw`['"/](lib|gateway|shared|docs|tools|scale|homeassistant|public)(?![\w.-])`, String.raw`README|CHANGELOG|server\.js|Dockerfile`].join('|'));
/** Code that runs the text instead of looking at it, or asks the page in the browser: the result is behaviour */
const RUNS_CODE = /runIn(New)?Context|new Function|loadScripts|\beval\(|\b(inPage|evalInPage|page\.open)\(/;
/** Listings whose items are files below the listed folder */
const LISTS_FILES = /\b(readdirSync|walkSource|listFiles)\(/;
/** Child processes: the program or git judges, the result is behaviour (not `.exec`, that is a regular expression on text) */
const EXECUTES = /^(exec|(cp\.|child_process\.)?(spawn|spawnSync|execFile|execFileSync|execSync))$/;
/** What a helper module of the tests can hand to the file that imports it */
const KINDS = ['taint', 'paths', 'temps', 'readers', 'runners', 'tempMakers'];
/** Modules of the app itself: what their functions answer is behaviour, also with a project file as input */
const APP_MODULE = /^\.\.?\/(\.\.\/)?layerholm\//;
/** A folder of the test run: made by the test, the data folder of a test server, or test fixtures */
const TEMP_FOLDER = /\b(tempDir|mkdtempSync|mkdtemp|tmpdir)\(|\b(s\d?|srv|server)\.(data|dir|tmp)\b|['"/](fixtures)\b/;
const MARK = /\/\/ source guard: \S/;
const FILE_MARK = /^\/\/ source guard \(file\): \S/m;
const LIST_METHODS = /^(map|filter|forEach|some|every|flatMap|find)$/;
/** An expression that runs code says so within its first characters */
const CALL_HEAD = 40;

/** TypeScript compiler API, or null without TypeScript. @returns {any} */
export function typescript() {
  const folder = tsCandidates().find((d) => fs.existsSync(path.join(d, 'typescript', 'package.json')));
  return folder ? createRequire(import.meta.url)(path.join(folder, 'typescript')) : null;
}

/** Visit a node and everything below it. @param {any} ts @param {any} node @param {(n: any) => void} f @returns {void} */
function walk(ts, node, f) {
  f(node);
  ts.forEachChild(node, (/** @type {any} */ c) => walk(ts, c, f));
}

/** Names declared directly by this node (variables, parameters, functions). @param {any} a @param {any} node @returns {any[]} */
function declaredBy(a, node) {
  const { ts } = a;
  if (ts.isSourceFile(node)) return [...specifiers(ts, node), ...declaredIn(a, node)];
  return declaredIn(a, node);
}

/** Import specifiers of a file, each with its name (`{ a as b }` is declared as b). @param {any} ts @param {any} sf @returns {any[]} */
function specifiers(ts, sf) {
  return sf.statements.flatMap((/** @type {any} */ st) => (ts.isImportDeclaration(st) ? [...(st.importClause?.namedBindings?.elements || [])] : []));
}

/** Variables, functions and parameters declared directly by this node. @param {any} a @param {any} node @returns {any[]} */
function declaredIn(a, node) {
  const { ts } = a;
  const lists = node.statements ? node.statements.flatMap((/** @type {any} */ st) => st.declarationList?.declarations || (ts.isFunctionDeclaration(st) ? [st] : [])) : [];
  const loop = node.initializer?.declarations || [];
  return [...lists, ...loop, ...(node.parameters || [])];
}

/** Declaration this identifier refers to, seen from its place (nearest scope first). @param {any} a @param {any} id @returns {any} */
function declarationOf(a, id) {
  for (let node = id; node; node = node.parent) {
    const hit = declaredBy(a, node).map((d) => named(a, d.name, id.text)).find(Boolean);
    if (hit) return hit;
  }
  return undefined;
}

/** The declaration of this name inside a (possibly destructured) name. @param {any} a @param {any} name @param {string} text @returns {any} */
function named(a, name, text) {
  if (!name) return undefined;
  if (a.ts.isIdentifier(name)) return name.text === text ? name.parent : undefined;
  return (name.elements || []).map((/** @type {any} */ e) => named(a, e.name, text)).find(Boolean);
}

/** Does this call run code or a program? @param {any} a @param {any} n @returns {boolean} */
function executes(a, n) {
  const name = n.expression.getText(a.sf);
  return EXECUTES.test(name) || RUNS_CODE.test(`${name}(`) || name === 'fetch';
}

/** Is this a call of a test function (of this file) that runs something? @param {any} a @param {any} n @returns {boolean} */
function isLocalRunnerCall(a, n) {
  return a.ts.isCallExpression(n) && a.ts.isIdentifier(n.expression) && a.runners.has(declarationOf(a, n.expression));
}

/** Is this a call of an app function, of an API caller or of a test function that runs something? @param {any} a @param {any} n @returns {boolean} */
function isRunnerCall(a, n) {
  if (!a.ts.isCallExpression(n) || !a.ts.isIdentifier(n.expression)) return false;
  const d = declarationOf(a, n.expression);
  return d ? a.runners.has(d) : a.product.has(n.expression.text);
}

/** Is the folder of this read a parameter of the function around it? Then the caller decides which file it is. @param {any} a @param {any} arg @returns {boolean} */
function placedByCaller(a, arg) {
  const joined = a.ts.isCallExpression(arg) && /^path\.(join|resolve)$/.test(arg.expression.getText(a.sf));
  const root = joined ? arg.arguments[0] : arg;
  if (!root || !a.ts.isIdentifier(root)) return false;
  const d = declarationOf(a, root);
  return !!d && a.ts.isParameter(d) && !a.paths.has(d) && !a.ts.isCallExpression(d.parent.parent);
}

/** Does this read argument point into the project (and not into a folder of the test run)? @param {any} a @param {any} arg @returns {boolean} */
function pointsIntoProject(a, arg) {
  if (placedByCaller(a, arg)) return false;
  let project = PROJECT_PATH.test(arg.getText(a.sf)), temp = TEMP_FOLDER.test(arg.getText(a.sf));
  walk(a.ts, arg, (x) => {
    if (!a.ts.isIdentifier(x)) return;
    const d = declarationOf(a, x);
    if (a.paths.has(d)) project = true;
    if (a.temps.has(d)) temp = true;
  });
  return project && !temp;
}

/** Does the call read a project file (directly or through a known reader function)? @param {any} a analysis @param {any} n @returns {boolean} */
function isRead(a, n) {
  if (!a.ts.isCallExpression(n)) return false;
  const name = n.expression.getText(a.sf);
  if (/(^|\.)(readFileSync|readFile)$/.test(name)) return !!n.arguments[0] && pointsIntoProject(a, n.arguments[0]);
  if (!a.ts.isIdentifier(n.expression)) return false;
  const d = declarationOf(a, n.expression);
  if (a.readers.has(d)) return true;
  const at = a.openers.get(d); // reads the file its caller names
  return at !== undefined && !!n.arguments[at] && pointsIntoProject(a, n.arguments[at]);
}

/** Is this identifier a use of a tainted value (not a property name)? @param {any} a @param {any} x @returns {boolean} */
function isTaintedName(a, x) {
  if (!a.ts.isIdentifier(x) || !a.taint.has(declarationOf(a, x))) return false;
  const p = x.parent;
  return !((a.ts.isPropertyAccessExpression(p) || a.ts.isPropertyAssignment(p)) && p.name === x);
}

/** Does the value of this node come from the text of a project file? @param {any} a @param {any} node @returns {boolean} */
function fromSource(a, node) {
  if (a.ts.isCallExpression(node) && executes(a, node)) return false;
  if (isRead(a, node) || isTaintedName(a, node)) return true;
  if (isRunnerCall(a, node)) return false;
  return a.ts.forEachChild(node, (/** @type {any} */ c) => fromSource(a, c) || undefined) === true;
}

/** Add the declarations behind a (possibly destructured) name. @param {any} a @param {any} name @param {Set<any>} set @returns {void} */
function bind(a, name, set) {
  if (a.ts.isIdentifier(name)) set.add(name.parent);
  else for (const e of name.elements || []) if (e.name) bind(a, e.name, set);
}

/** Does the function hand out text of a project file (expression body or a return)? @param {any} a @param {any} body @returns {boolean} */
function handsOut(a, body) {
  if (!a.ts.isBlock(body)) return fromSource(a, body);
  let found = false;
  walk(a.ts, body, (x) => { if (a.ts.isReturnStatement(x) && x.expression && fromSource(a, x.expression)) found = true; });
  return found;
}

/** Position of the parameter whose file a returned readFileSync reads, or -1. @param {any} a @param {any} decl @param {any} body @returns {number} */
function opensParameter(a, decl, body) {
  const params = (decl.initializer || decl).parameters || [];
  let at = -1;
  walk(a.ts, body, (x) => {
    if (!a.ts.isCallExpression(x) || !/(^|\.)(readFileSync|readFile)$/.test(x.expression.getText(a.sf)) || !x.arguments[0] || !isReturned(a, x, body)) return;
    walk(a.ts, x.arguments[0], (id) => {
      const i = a.ts.isIdentifier(id) ? params.indexOf(declarationOf(a, id)) : -1;
      if (i >= 0 && (at < 0 || i < at)) at = i;
    });
  });
  return at;
}

/** Is the value of this node what the function returns (also through methods and operators)? @param {any} a @param {any} x @param {any} body @returns {boolean} */
function isReturned(a, x, body) {
  for (let node = x; node !== body; node = node.parent) if (a.ts.isReturnStatement(node)) return true;
  return !a.ts.isBlock(body);
}

/** Does the function hand out a folder of the test run? @param {any} a @param {any} body @returns {boolean} */
function returnsTemp(a, body) {
  if (!a.ts.isBlock(body)) return TEMP_FOLDER.test(body.getText(a.sf).slice(0, CALL_HEAD));
  let found = false;
  walk(a.ts, body, (x) => { if (a.ts.isReturnStatement(x) && x.expression && carriesTemp(a, x.expression)) found = true; });
  return found;
}

/** A folder of the test run, alone or as a property of an object (`{ tmp, log }`). @param {any} a @param {any} e returned expression @returns {boolean} */
function carriesTemp(a, e) {
  const values = a.ts.isObjectLiteralExpression(e) ? e.properties.map((/** @type {any} */ p) => p.initializer || p.name || p.expression) : [e];
  return values.some((/** @type {any} */ v) => a.ts.isIdentifier(v) && a.temps.has(declarationOf(a, v)));
}

/** A function that runs code or a program and hands out no text of a project file. @param {any} a @param {any} decl @param {any} body @returns {void} */
function learnFunction(a, decl, body) {
  if (returnsTemp(a, body)) { a.tempMakers.add(decl); return; }
  if (handsOut(a, body)) { a.readers.add(decl); return; }
  const at = opensParameter(a, decl, body);
  if (at >= 0) a.openers.set(decl, at);
  let runs = false;
  walk(a.ts, body, (x) => { if (a.ts.isCallExpression(x) && (executes(a, x) || isLocalRunnerCall(a, x))) runs = true; });
  if (runs) a.runners.add(decl);
}

/** Is the value of this declaration a folder of the test run, or a path below one? @param {any} a @param {any} init @returns {boolean} */
function inTempFolder(a, init) {
  const t = init.getText(a.sf);
  if (TEMP_FOLDER.test(t.slice(0, CALL_HEAD)) && !a.ts.isArrowFunction(init)) return true;
  if (a.ts.isCallExpression(init) && a.ts.isIdentifier(init.expression) && a.tempMakers.has(declarationOf(a, init.expression))) return true;
  let first = a.ts.isTemplateExpression(init) && !init.head.text ? init.templateSpans[0].expression : /^path\.(join|resolve)\(/.test(t) && init.arguments?.[0];
  while (first && a.ts.isPropertyAccessExpression(first)) first = first.expression;
  return !!first && a.ts.isIdentifier(first) && a.temps.has(declarationOf(a, first));
}

/** A variable that takes over a project path, a reader function or source text. @param {any} a @param {any} n @returns {void} */
function learnVariable(a, n) {
  const init = n.initializer, t = init.getText(a.sf);
  if (inTempFolder(a, init)) bind(a, n.name, a.temps);
  else if (/^(path\.(join|resolve)|new URL|fileURLToPath)/.test(t) && PROJECT_PATH.test(t)) bind(a, n.name, a.paths);
  else if (a.ts.isArrowFunction(init) || a.ts.isFunctionExpression(init)) learnFunction(a, n, init.body);
  else if (/^client\(/.test(t)) bind(a, n.name, a.runners);
  else if (!RUNS_CODE.test(t.slice(0, CALL_HEAD)) && fromSource(a, init)) bind(a, n.name, a.taint);
}

/** A variable or function declaration that takes over text of a project file. @param {any} a @param {any} n @returns {void} */
function learnDeclaration(a, n) {
  if (a.ts.isVariableDeclaration(n) && n.initializer) learnVariable(a, n);
  if (a.ts.isFunctionDeclaration(n) && n.name && n.body) learnFunction(a, n, n.body);
}

/** Loop variables and callback parameters over a list of source texts. @param {any} a @param {any} n @returns {void} */
function learnLoop(a, n) {
  if (a.ts.isForOfStatement(n)) for (const d of n.initializer.declarations || []) learnItem(a, n.expression, d.name);
  const listCall = a.ts.isCallExpression(n) && a.ts.isPropertyAccessExpression(n.expression) && LIST_METHODS.test(n.expression.name.text);
  if (listCall) for (const p of n.arguments[0]?.parameters || []) learnItem(a, n.expression.expression, p.name);
}

/** One item of a list: source text, or a file of the project when the list names or lists project files. @param {any} a @param {any} list @param {any} name @returns {void} */
function learnItem(a, list, name) {
  if (fromSource(a, list)) bind(a, name, a.taint);
  if (namesProjectFiles(a, list)) bind(a, name, a.paths);
}

/** A literal list of project files, or a listing of a project folder. @param {any} a @param {any} list @returns {boolean} */
function namesProjectFiles(a, list) {
  if (a.ts.isArrayLiteralExpression(list)) return list.elements.some((/** @type {any} */ e) => a.ts.isStringLiteralLike(e) && PROJECT_PATH.test(e.getText(a.sf)));
  return LISTS_FILES.test(list.getText(a.sf)) && pointsIntoProject(a, list);
}

/** Arguments of a check that carry the condition (not the message), or null. @param {any} a @param {any} n @returns {any[] | null} */
function conditionOf(a, n) {
  if (!a.ts.isCallExpression(n)) return null;
  const name = n.expression.getText(a.sf);
  if (/^(ok|check|assert|assert\.ok|t\.ok)$/.test(name)) return n.arguments.slice(0, 1);
  return /^(t\.)?assert\.\w+$/.test(name) ? n.arguments.slice(0, 2) : null;
}

/** Is there a marker in the comment lines directly above this line (or on it)? @param {string[]} lines @param {number} at @returns {boolean} */
function markedAt(lines, at) {
  if (MARK.test(lines[at])) return true;
  for (let i = at - 1; i >= 0 && /^\s*(\/\/|\/\*|\*)/.test(lines[i]); i--) if (MARK.test(lines[i])) return true;
  return false;
}

/** Marker on the check, on a surrounding statement or on the surrounding test(). @param {any} a @param {any} n @returns {boolean} */
function isMarked(a, n) {
  for (let node = n; node && !a.ts.isSourceFile(node); node = node.parent) {
    const statement = a.ts.isExpressionStatement(node) || a.ts.isForOfStatement(node) || a.ts.isVariableStatement(node) || node === n;
    if (statement && markedAt(a.lines, a.sf.getLineAndCharacterOfPosition(node.getStart(a.sf)).line)) return true;
  }
  return false;
}

/** Names a test file imports from modules of the app. @param {any} a @param {any} st import statement @returns {void} */
function learnAppImport(a, st) {
  for (const e of st.importClause?.namedBindings?.elements || []) { a.product.add(e.name.text); a.runners.add(e); }
}

/**
 * Take over what the imports bring: app functions answer with behaviour, path constants of app and tools point into the project,
 * helper modules of the tests hand on their readers, runners, folders and source texts.
 * @param {any} a analysis
 * @param {string} file absolute path of the importing file
 * @param {Map<string, any>} cache helper modules
 * @returns {void}
 */
function learnImports(a, file, cache) {
  for (const st of a.sf.statements) {
    if (!a.ts.isImportDeclaration(st) || !st.moduleSpecifier.text.startsWith('.')) continue;
    const spec = st.moduleSpecifier.text, app = APP_MODULE.test(spec);
    if (app) learnAppImport(a, st);
    const target = path.resolve(path.dirname(file), spec);
    if (!/\.m?js$/.test(target) || !fs.existsSync(target)) continue;
    const handed = helperExports(a.ts, target, cache);
    const kinds = app || /[\\/]tools[\\/]/.test(target) ? ['paths'] : [...KINDS, 'openers'];
    for (const e of st.importClause?.namedBindings?.elements || []) takeOver(a, e, handed.get((e.propertyName || e.name).text), kinds);
  }
}

/** Give an imported name the kinds its declaration has in the helper. @param {any} a @param {any} e specifier @param {any} from @param {string[]} kinds @returns {void} */
function takeOver(a, e, from, kinds) {
  for (const kind of kinds) if (from?.has(kind)) { if (kind === 'openers') a.openers.set(e, from.get(kind)); else a[kind].add(e); }
}

/**
 * Exported names of a module with what the analysis knows about them.
 * @param {any} ts TypeScript
 * @param {string} file absolute path
 * @param {Map<string, any>} cache helper modules
 * @returns {Map<string, Map<string, any>>}
 */
function helperExports(ts, file, cache) {
  const seen = cache.get(file);
  if (seen) return seen;
  const out = new Map();
  cache.set(file, out); // a cycle of imports sees an empty module
  const a = analyse(ts, file, fs.readFileSync(file, 'utf8'), cache);
  for (const st of a.sf.statements) {
    if (!st.modifiers?.some((/** @type {any} */ m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    for (const d of st.declarationList?.declarations || [st]) if (d.name && ts.isIdentifier(d.name)) out.set(d.name.text, kindsOf(a, d));
  }
  return out;
}

/** The kinds of one declaration. @param {any} a @param {any} decl @returns {Map<string, any>} */
function kindsOf(a, decl) {
  const kinds = new Map(KINDS.filter((k) => a[k].has(decl)).map((k) => [k, true]));
  if (a.openers.has(decl)) kinds.set('openers', a.openers.get(decl));
  return kinds;
}

/** Parse a file and learn which names carry source text, project paths, readers and runners. @returns {any} the analysis */
function analyse(/** @type {any} */ ts, /** @type {string} */ file, /** @type {string} */ text, /** @type {Map<string, any>} */ cache) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const sets = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
  const a = { ts, sf, lines: text.split('\n'), ...sets, openers: new Map(), product: new Set() };
  learnImports(a, file, cache);
  // folders of the test run first: a function is judged before the variables inside it are visited
  walk(ts, sf, (n) => { if (ts.isVariableDeclaration(n) && n.initializer && inTempFolder(a, n.initializer)) bind(a, n.name, a.temps); });
  const ROUNDS = 4; // names that depend on names declared further down
  for (let i = 0; i < ROUNDS; i++) walk(ts, sf, (n) => { learnDeclaration(a, n); learnLoop(a, n); });
  return a;
}

/** Helper modules already analysed (per process) */
const HELPERS = new Map();

/**
 * All checks of a test file whose condition comes from the text of a project file.
 * @param {string} name file name relative to tests/ (messages and imports of helper modules)
 * @param {string} text source of the test file
 * @param {any} ts TypeScript compiler API
 * @returns {{ line: number, marked: boolean, code: string }[]}
 */
export function sourceChecks(name, text, ts) {
  const a = analyse(ts, path.join(ROOT, 'tests', name), text, HELPERS);
  const whole = FILE_MARK.test(text);
  const found = /** @type {{ line: number, marked: boolean, code: string }[]} */ ([]);
  walk(ts, a.sf, (n) => {
    if (!conditionOf(a, n)?.some((c) => fromSource(a, c))) return;
    const line = a.sf.getLineAndCharacterOfPosition(n.getStart(a.sf)).line + 1;
    found.push({ line, marked: whole || isMarked(a, n), code: n.getText(a.sf).replace(/\s+/g, ' ').slice(0, 160) });
  });
  return found;
}

/** Test files below tests/ and tests/unit/, names relative to tests/. @returns {string[]} */
function testFiles() {
  /** Test files of one folder. @param {string} sub @returns {string[]} */
  const of = (sub) => fs.readdirSync(path.join(ROOT, 'tests', sub)).filter((f) => f.endsWith('.mjs')).map((f) => (sub ? `${sub}/${f}` : f));
  return [...of(''), ...of('unit')].sort();
}

/** Unmarked checks per file. @param {any} ts @returns {Record<string, { line: number, code: string }[]>} */
export function unmarkedChecks(ts) {
  const out = /** @type {Record<string, { line: number, code: string }[]>} */ ({});
  for (const file of testFiles()) {
    const open = sourceChecks(file, fs.readFileSync(path.join(ROOT, 'tests', file), 'utf8'), ts).filter((c) => !c.marked);
    if (open.length) out[file] = open;
  }
  return out;
}

/** Files with more unmarked checks than recorded. @param {Record<string, any[]>} found @param {Record<string, number>} state @returns {string[]} */
export function risen(found, state) {
  return Object.entries(found).filter(([file, list]) => list.length > (state[file] || 0))
    .map(([file, list]) => `${file}: ${list.length} unmarked source checks, recorded ${state[file] || 0} (lines ${list.map((c) => c.line).join(', ')})`);
}

/** Command line. @returns {number} return code */
function main() {
  const ts = typescript();
  if (!ts) { console.log('TypeScript not found (see tools/type-check.mjs): test-source-checks skipped'); return 0; }
  const found = unmarkedChecks(ts);
  if (process.argv.includes('--list')) for (const [file, list] of Object.entries(found)) for (const c of list) console.log(`${file}:${c.line}  ${c.code}`);
  if (process.argv.includes('--lower-state')) {
    const counts = Object.fromEntries(Object.entries(found).map(([file, list]) => [file, list.length]));
    fs.writeFileSync(STATE_FILE, `${JSON.stringify(counts, null, 1)}\n`);
  }
  const up = risen(found, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')));
  for (const line of up) console.log(line);
  console.log(`unmarked source checks: ${Object.values(found).reduce((s, l) => s + l.length, 0)} in ${Object.keys(found).length} files`);
  return up.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main();
