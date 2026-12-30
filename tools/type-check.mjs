// Type check via JSDoc (tsc with checkJs, produces nothing): server and browser interface, reported separately.
// Usage: node tools/type-check.mjs [--only server|browser] [--list] [--code TS2345] [file-part ...]
//   without arguments: number of errors per file and total, first server, then browser
//   --only server   only server.js + lib/ (type-check/tsconfig.server.json)
//   --only browser  only public/: the scripts from index.html (tsconfig.browser.json), the order page
//                  (tsconfig.order-page.json, own namespace) and the service worker (tsconfig.sw.json, lib webworker)
//   --list        additionally print every message (filtered by file-part / --code, if given)
// TypeScript is only a development tool and does not belong in the app. It is searched in
//   %LAYERHOLM_TS% (folder with node_modules), %LOCALAPPDATA%\layerholm-dev\ts (Windows) or
//   ~/.local/share/layerholm-dev/ts (Linux/macOS, also without HOME set).
// If TypeScript is missing, that is an error (exit code 2); it is skipped explicitly only with LAYERHOLM_NO_TS=1 (exit code 0),
// e.g. for the package build on a machine without development tools (check run 8, J8-02: before, it silently "passed").
// State (tools/type-state.json): noImplicitAny in the files outside STRICT and strictNullChecks everywhere are counted per
// file; if a sum rises, that is an error. --lower-state writes improvements down (--create-state: the first time).
// Exit code: 0 = no errors, 1 = type error or state rose, 2 = tsc is missing/could not be run / wrong call.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stateHint, stateRead, stateNullText, stateLower, stateSums, stateCompare } from './code-rules-extra.mjs';
import { normalizeArgs, envValue } from './legacy-flags.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FOLDER = path.join(HERE, 'type-check');
const BYTES_PER_MB = 1048576;
/**
 * Files that are additionally checked without a silent any (noImplicitAny, tsconfig.server-strict.json): patterns for the
 * path from the repository. Please add new files here as soon as they are cleanly typed.
 */
export const STRICT = [/^layerholm\/lib\/core\/core(-[^/]*)?\.js$/, /^layerholm\/lib\/(http\/routes-[^/]*|mail\/routes-mail)\.js$/,
  /^layerholm\/lib\/printing\/print-costs\.js$/, /^layerholm\/lib\/core\/feature-lock\.js$/, /^layerholm\/lib\/(db\/tables-rules|http\/http-error)\.js$/,
  // Routes that moved from the former collective routes to their topic (already checked strictly there)
  /^layerholm\/lib\/inventory\/(purchasing-routes|stocktaking|variety-profile)\.js$/,
  // Guest gateway: without a silent any from the start
  /^layerholm\/gateway\/.*\.js$/, /^layerholm\/lib\/gateway\/gateway-[^/]*\.js$/,
  // Server split (R24): start-up, security at the entrance, request chain, body limits
  /^layerholm\/lib\/http\/(server-start|request-security|request-chain|body-limits)\.js$/];
/** Areas and their configurations; node = include @types/node, scope = count messages only for these files. */
const AREAS = {
  server: [
    { title: 'Server', file: 'tsconfig.server.json', node: true },
    { title: 'Server – strict (noImplicitAny for core, routes, print costs)', file: 'tsconfig.server-strict.json', node: true, scope: STRICT,
      measure: 'noImplicitAny' },
    { title: 'Server – strictNullChecks (state only)', file: 'tsconfig.server-nullchecks.json', node: true, scope: [], measure: 'strictNullChecks' },
  ],
  browser: [
    { title: 'Browser', file: 'tsconfig.browser.json' },
    { title: 'Browser – order page', file: 'tsconfig.order-page.json' },
    { title: 'Browser – service worker', file: 'tsconfig.sw.json' },
    { title: 'Browser – guest pages of the gateway', file: 'tsconfig.gateway-guest.json' },
  ],
};

/**
 * Places where TypeScript can be. The home directory comes from os.homedir(), which also works without HOME set
 * (non-login shells, services, CI), because Node then looks it up in the user database.
 * @param {NodeJS.ProcessEnv} [env] environment (default: that of the process)
 * @param {string} [home] home directory (default: os.homedir())
 * @returns {string[]} candidates (node_modules folders), the first hit counts
 */
export function tsCandidates(env = process.env, home = os.homedir()) {
  const candidates = [];
  const own = env.LAYERHOLM_TS;
  if (own) candidates.push(own, path.join(own, 'node_modules'));
  const local = env.LOCALAPPDATA || (home ? path.join(home, '.local', 'share') : '');
  if (local) candidates.push(path.join(local, 'layerholm-dev', 'ts', 'node_modules'));
  return candidates;
}

/** Folder where typescript/ and @types/ are (or null). */
function tsFolder() {
  return tsCandidates().find((d) => fs.existsSync(path.join(d, 'typescript', 'bin', 'tsc'))) || null;
}

/**
 * Split tsc output into messages. One message: file(line,column): error TSnnnn: text  (following lines indented)
 * @param {string} output
 * @returns {Array<{ file: string, line: string, code: string, text: string }>}
 */
function split(output) {
  const messages = [];
  for (const line of output.split(/\r?\n/)) {
    const m = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
    if (m) messages.push({ file: path.relative(path.join(HERE, '..'), path.resolve(FOLDER, m[1])).replace(/\\/g, '/'), line: m[2], code: m[4], text: m[5] });
    else if (line.startsWith(' ') && messages.length) messages[messages.length - 1].text += `\n    ${line.trim()}`;
    else if (/error TS\d+/.test(line)) messages.push({ file: '(configuration)', line: '0', code: (line.match(/TS\d+/) || [''])[0], text: line });
  }
  return messages;
}

/**
 * tsconfig.browser.json must contain the scripts exactly in the load order of public/index.html
 * (shared global namespace: a forgotten new file would otherwise stay unchecked).
 * @returns {ReturnType<typeof split>} empty = matches
 */
function checkLoadOrder() {
  const config = JSON.parse(fs.readFileSync(path.join(FOLDER, 'tsconfig.browser.json'), 'utf8'));
  const inConfig = (config.files || []).filter((f) => f.endsWith('.js')).map((f) => path.basename(f));
  const html = fs.readFileSync(path.join(HERE, '..', 'layerholm', 'public', 'index.html'), 'utf8');
  // gen/ is made by the server (no file)
  const inHtml = [...html.matchAll(/<script src="([^"]+\.js)"/g)].map((m) => m[1]).filter((f) => !f.startsWith('vendor/') && !f.startsWith('gen/')).map((f) => path.basename(f));
  if (inConfig.join(',') === inHtml.join(',')) return [];
  return [{ file: 'tools/type-check/tsconfig.browser.json', line: '0', code: 'TS0000',
    text: `files do not match public/index.html (there: ${inHtml.join(', ')})` }];
}

/**
 * All .js files of the guest gateway (without its data folder), paths from the repository with "/" (e.g. layerholm/gateway/lib/db.js).
 * @param {string} [root] root of the repository
 * @returns {string[]} sorted; empty when the folder layerholm/gateway is missing
 */
export function gatewayFilesList(root = path.join(HERE, '..')) {
  const base = path.join(root, 'layerholm', 'gateway');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base, { recursive: true }).map((n) => String(n).replace(/\\/g, '/'))
    .filter((n) => n.endsWith('.js') && !/^(data|node_modules)\//.test(n)).map((n) => `layerholm/gateway/${n}`).sort();
}

/**
 * Gateway files that no strict pattern hits: noImplicitAny would silently drop out for them (R2). Empty is good.
 * @param {string[]} files paths from the repository
 * @param {RegExp[]} [pattern] patterns of the strictly checked files
 * @returns {string[]} files without a pattern; with an empty list the note that the gateway was not found
 */
export function gatewayWithoutStrictPattern(files, pattern = STRICT) {
  if (!files.length) return ['(no gateway files found: is the folder still under layerholm/gateway?)'];
  return files.filter((d) => !pattern.some((m) => m.test(d)));
}

/**
 * Messages for the strict configuration: every gateway file must hit a pattern from STRICT.
 * @returns {ReturnType<typeof split>} empty = everything is covered
 */
function checkGatewayStrict() {
  return gatewayWithoutStrictPattern(gatewayFilesList()).map((d) => ({ file: d, line: '0', code: 'TS0000',
    text: 'gateway file without a strict pattern in STRICT (tools/type-check.mjs): noImplicitAny would silently drop out for it' }));
}

/**
 * tsconfig.gateway-guest.json must contain exactly the scripts that the pages in gateway/public/ load (a new file would otherwise stay unchecked; j11-10).
 * @returns {ReturnType<typeof split>} empty = fine
 */
function checkGatewayScripts() {
  const config = JSON.parse(fs.readFileSync(path.join(FOLDER, 'tsconfig.gateway-guest.json'), 'utf8'));
  const inConfig = (config.files || []).filter((f) => f.endsWith('.js')).map((f) => f.split('/public/')[1] ?? path.basename(f)).sort();
  const folder = path.join(HERE, '..', 'layerholm', 'gateway', 'public');
  const inHtml = [...new Set(fs.readdirSync(folder).filter((f) => f.endsWith('.html')).flatMap((h) => [...fs.readFileSync(path.join(folder, h), 'utf8')
    .matchAll(/<script src="\/([^"]+\.js)"/g)].map((m) => m[1])))].sort();
  if (inConfig.join(',') === inHtml.join(',')) return [];
  return [{ file: 'tools/type-check/tsconfig.gateway-guest.json', line: '0', code: 'TS0000',
    text: `files do not match the pages in layerholm/gateway/public/ (there: ${inHtml.join(', ')})` }];
}

/**
 * Start tsc as its own process and wait for the end (asynchronous: several configurations run at the same time).
 * @param {string[]} args
 * @returns {Promise<{ status: number|null, signal?: string|null, stdout: string, stderr: string, error?: Error }>}
 */
function tscRun(args) {
  return new Promise((done) => {
    const p = spawn(process.execPath, args, { cwd: FOLDER });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (error) => done({ status: null, stdout, stderr, error }));
    p.on('close', (status, signal) => done({ status, signal, stdout, stderr }));
  });
}

/**
 * Text for a tsc run that failed without a single type message: exit status or signal, free memory and all it printed.
 * A process ended from outside or short of memory often prints nothing, so that is said as well.
 * @param {{ status: number|null, signal?: string|null }} r result of the run
 * @param {string} output stdout and stderr
 * @param {number} [freeBytes]
 * @returns {string}
 */
export function tscFailure(r, output, freeBytes = os.freemem()) {
  const end = r.signal ? `signal ${r.signal}` : String(r.status);
  const text = output.trim() || '(no output: the process was probably ended from outside or ran out of memory)';
  return `tsc ended with ${end} (free memory ${Math.round(freeBytes / BYTES_PER_MB)} MB):\n${text}`;
}

/**
 * Check one configuration.
 * @param {string} nm folder node_modules with typescript
 * @param {{ file: string, node?: boolean, scope?: RegExp[], measure?: string }} k scope = count only messages of these files
 * @returns {Promise<{ messages: ReturnType<typeof split>, rest: ReturnType<typeof split>, error?: string }>}
 */
async function check(nm, k) {
  const config = path.join(FOLDER, k.file);
  const args = [path.join(nm, 'typescript', 'bin', 'tsc'), '-p', config, '--pretty', 'false'];
  if (k.node && fs.existsSync(path.join(nm, '@types', 'node'))) args.push('--typeRoots', path.join(nm, '@types'));
  const r = await tscRun(args);
  if (r.error) return { messages: [], rest: [], error: `tsc could not be started: ${r.error.message}` };
  const output = `${r.stdout || ''}${r.stderr || ''}`;
  const all = split(output);
  if (r.status !== 0 && !all.length) return { messages: all, rest: [], error: tscFailure(r, output) };
  /** Does the message count as an error (file in k.scope or no restriction)? @type {(m: { file: string }) => boolean} */
  const fits = (m) => !k.scope || k.scope.some((pattern) => pattern.test(m.file));
  // rest: messages of the other files: they do not count as errors, but against the state (k.measure)
  return { messages: all.filter(fits), rest: k.measure ? all.filter((m) => !fits(m)) : [] };
}

/**
 * Print the report for one configuration.
 * @param {string} title
 * @param {ReturnType<typeof split>} messages
 * @param {{ list: boolean, code: string, filter: string[] }} opt
 * @returns {void}
 */
export function reports(title, messages, opt) {
  const perFile = new Map();
  for (const m of messages) perFile.set(m.file, (perFile.get(m.file) || 0) + 1);
  listShow(messages, opt); // every message is an error: name file and line
  for (const [file, n] of [...perFile].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) console.log(`${String(n).padStart(5)}  ${file}`);
  const codes = new Map();
  for (const m of messages) codes.set(m.code, (codes.get(m.code) || 0) + 1);
  if (messages.length) console.log(`By kind: ${[...codes].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(', ')}`);
  console.log(`Type check ${title}: ${messages.length} errors in ${perFile.size} file(s).`);
}

/**
 * Print single messages (filtered by --code and parts of file names).
 * @param {ReturnType<typeof split>} messages
 * @param {{ code: string, filter: string[] }} opt
 * @returns {void}
 */
function listShow(messages, opt) {
  const fits = (m) => (!opt.code || m.code === opt.code) && (!opt.filter.length || opt.filter.some((f) => m.file.includes(f)));
  for (const m of messages.filter(fits)) console.log(`${m.file}:${m.line} ${m.code} ${m.text}`);
  if (messages.length) console.log('');
}

/**
 * Read the command line: --list, --code TSxxxx, --only area, other words = file name filter.
 * @param {string[]} argv
 * @returns {{ list: boolean, code: string, area: string, filter: string[], badArea: boolean }}
 */
function optionsRead(argv) {
  argv = normalizeArgs(argv);
  const codeIdx = argv.indexOf('--code'), onlyIdx = argv.indexOf('--only');
  const only = onlyIdx >= 0 ? argv[onlyIdx + 1] : '';
  const values = new Set([codeIdx + 1, onlyIdx + 1].filter((i) => i > 0));
  return { list: argv.includes('--list'), code: codeIdx >= 0 ? argv[codeIdx + 1] : '', area: only, badArea: onlyIdx >= 0 && !AREAS[only],
    filter: argv.filter((a, i) => !a.startsWith('--') && !values.has(i)) };
}

/**
 * Check and report all configurations of the chosen areas.
 * @param {string} nm folder node_modules with typescript
 * @param {ReturnType<typeof optionsRead>} opt
 * @returns {Promise<{ sum: number, files: number, broken: boolean, state: { files: Record<string, Record<string, number>>, factories: {} },
 *   others: ReturnType<typeof split> }>}
 */
async function allAreas(nm, opt) {
  const result = { sum: 0, files: 0, broken: false, state: { files: {}, factories: {} }, others: [] };
  const configs = (opt.area ? [opt.area] : Object.keys(AREAS)).flatMap((name) => AREAS[name]);
  // all tsc runs at the same time (concept 01.12., A3); reported afterwards in the usual order
  const results = await Promise.all(configs.map((k) => check(nm, k)));
  for (const [i, k] of configs.entries()) {
    const { messages, rest, error } = results[i];
    if (error) { console.error(`${k.title}: ${error}`); result.broken = true; continue; }
    if (k.file === 'tsconfig.browser.json') messages.unshift(...checkLoadOrder());
    if (k.file === 'tsconfig.gateway-guest.json') messages.unshift(...checkGatewayScripts());
    if (k.file === 'tsconfig.server-strict.json') messages.unshift(...checkGatewayStrict());
    reports(k.title, messages, opt);
    result.sum += messages.length;
    result.files += new Set(messages.map((m) => m.file)).size;
    result.others.push(...rest);
    for (const m of rest) { const d = (result.state.files[m.file] ||= {}); d[k.measure] = (d[k.measure] || 0) + 1; }
  }
  return result;
}

/** State of the looser type rules (noImplicitAny outside the strict files, strictNullChecks): the sums must not rise. */
const TYPE_STATE = path.join(HERE, 'type-state.json');

/**
 * The places behind a risen sum: the messages of the files the risen line names.
 * @param {string[]} risen lines of stateCompare
 * @param {ReturnType<typeof split>} others messages that count against the state only
 * @returns {string[]} "file:line code text"
 */
export function risenPlaces(risen, others) {
  return others.filter((m) => risen.some((r) => r.includes(m.file))).map((m) => `${m.file}:${m.line} ${m.code} ${m.text}`);
}

/**
 * Compare the measurement with type-state.json or write it down with --lower-state / --create-state (only when running over everything).
 * @param {{ files: Record<string, Record<string, number>>, factories: Record<string, number> }} measured
 * @param {string[]} argv
 * @param {ReturnType<typeof split>} others messages that count against the state only
 * @returns {number} number of sums that rose (count as an error)
 */
function typeState(measured, argv, others) {
  argv = normalizeArgs(argv);
  const create = argv.includes('--create-state') && !fs.existsSync(TYPE_STATE);
  const old = stateRead(TYPE_STATE);
  if (create || argv.includes('--lower-state')) {
    const fresh = stateLower(measured, old, create);
    if (!fresh) { console.error('Type state not written: a sum has risen.'); return 1; }
    const lines = Object.entries(fresh.files).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
    const head = JSON.stringify(stateHint('Type messages per file', 'tools/type-check.mjs'));
    fs.writeFileSync(TYPE_STATE, `{\n "note": ${head},\n "files": {\n${lines}\n },\n "factories": {}\n}\n`);
    console.log(`Type state written: ${TYPE_STATE}`);
    console.log(stateNullText(measured, fresh));
  }
  const { risen, fallen } = stateCompare(measured, stateRead(TYPE_STATE));
  const sum = stateSums(measured.files);
  console.log(`Type state (must not rise): noImplicitAny ${sum.noImplicitAny || 0} · strictNullChecks ${sum.strictNullChecks || 0}`);
  risen.forEach((g) => console.log(`Risen: ${g}`));
  risenPlaces(risen, others).forEach((l) => console.log(l));
  if (fallen.length) console.log('Type state has fallen: write it down with "node tools/type-check.mjs --lower-state".');
  return risen.length;
}

/**
 * Call from the command line.
 * @param {string[]} argv
 * @returns {Promise<number>} exit code (0 fine, 1 error, 2 call or start error or TypeScript is missing)
 */
async function main(argv) {
  const opt = optionsRead(argv);
  if (opt.badArea) { console.error(`--only expects ${Object.keys(AREAS).join(' or ')}`); return 2; }
  const nm = tsFolder();
  if (!nm) return withoutTypeScript();
  const { sum, files, broken, state, others } = await allAreas(nm, opt);
  const stateError = opt.area || opt.filter.length ? 0 : typeState(state, argv, others);
  console.log(`Type check: ${sum} errors in ${files} file(s).`);
  if (broken) return 2;
  return sum || stateError ? 1 : 0;
}

/**
 * TypeScript is missing: no longer silently "passed" (check run 8, J8-02); skipped explicitly only with LAYERHOLM_NO_TS=1.
 * @returns {number} 0 with LAYERHOLM_NO_TS=1, otherwise 2
 */
function withoutTypeScript() {
  const allowed = envValue('LAYERHOLM_NO_TS') === '1';
  console.log(`Type check ${allowed ? 'explicitly skipped (LAYERHOLM_NO_TS=1)' : 'NOT possible'}: TypeScript is not set up on this machine`);
  console.log('  (expected under %LOCALAPPDATA%\\layerholm-dev\\ts\\node_modules (Windows), ~/.local/share/layerholm-dev/ts/node_modules (Linux/macOS) or in $LAYERHOLM_TS;');
  console.log('   searched: ' + tsCandidates().join(', ') + '; setup: docs/tests-and-checks.md §2).');
  return allowed ? 0 : 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
