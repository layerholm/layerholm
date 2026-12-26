// German names under the hood: ONE counter for everything (replaces german-names.mjs and german-props.mjs).
// Usage: node tools/german-all.mjs [--list] [--category A] [--package 3] [--file text] [--json] [--lower-state] [--create-state] [--no-diff] [--root dir]
// Categories: A identifiers, B keys and properties, C stored values and SQL words, D wire/MCP/HA/firmware, E routes, F file names, G CSS classes, ids,
// data attributes, H environment variables and switches, I log fields, J A..I inside tests, K German comment lines (counted per line).
// No keep list. Comments are English everywhere. Allowed German names: `legacy/**` folders (old names as data for migration, rollback and aliases), alias tests that carry the line
// `// german-all: allow legacy names (<reason>)` and have `alias`, `rollback` or `legacy` in the file name, and tools/german-visible.tsv (visible text only).
// Two locks: (1) the state per package and category in tools/german-all-state.json may only fall; (2) diff lock: a line added since the base commit
// (tools/german-all-base.txt) that carries a German name or a German comment turns the chain red at once.
// Exit code: 0 = ok, 1 = state risen or diff lock hit, 2 = wrong call.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scanFile, scanPath, exempt, kindOf } from './german-all-scan.mjs';
import { loadOwnerMap, ownerOf } from './german-all-owner.mjs';
import { visibleAllowed, loadVisible } from './german-all-visible.mjs';
import { normalizeArgs } from './legacy-flags.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(TOOLS, '..');
export const CATEGORIES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
const STATE_FILE = path.join(TOOLS, 'german-all-state.json');
const BASE_FILE = path.join(TOOLS, 'german-all-base.txt');
const SKIP_PATH = /(?:^|\/)(?:vendor|node_modules)\/|package-lock\.json$/;
const MAX_SHOWN = Number(process.env.GERMAN_ALL_SHOWN || 15);
/** Largest accepted output of `git` (256 MiB). */
const GIT_BUFFER = 1 << 28;
/** Width of a table column in the summary. */
const COLUMN_WIDTH = 6;
/** Marker of a file header in `git diff`. */
const DIFF_FILE_MARK = '+++ b/';

/**
 * Versioned files of a root (`git ls-files`: files that git ignores or does not know, such as built booklets, never count),
 * or all files of a folder that is no repository (tests of the tool).
 * @param {string} root folder
 * @returns {string[]}
 */
export function filesOfRoot(root) {
  const git = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: GIT_BUFFER });
  if (git.status === 0 && git.stdout) return git.stdout.split('\0').filter(Boolean).filter((f) => fs.existsSync(path.join(root, f)));
  /**
   * All files below a folder of the root, relative paths.
   * @param {string} dir folder relative to the root
   * @returns {string[]}
   */
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    return e.isDirectory() ? (e.name === '.git' ? [] : walk(rel)) : [rel];
  });
  return walk('');
}

/**
 * Scan every file of a root.
 * @param {string} root folder
 * @param {ReturnType<typeof loadOwnerMap>} map owner map
 * @returns {{ rel: string, pkg: number, hits: object[], comments: { german: number[], total: number } }[]}
 */
export function scanRoot(root, map) {
  const visible = loadVisible();
  return filesOfRoot(root).filter((rel) => !SKIP_PATH.test(rel)).map((rel) => {
    const abs = path.join(root, rel);
    const text = kindOf(rel) ? fs.readFileSync(abs, 'utf8') : '';
    const scan = scanFile(rel, text);
    const hits = [...scan.hits, ...(text && exempt(rel, text) ? [] : scanPath(rel))].filter((h) => !visibleAllowed(visible, rel, h.name));
    return { rel, pkg: ownerOf(map, rel), hits, comments: scan.comments };
  });
}

/**
 * Sum up: sites and distinct names per package and category.
 * @param {ReturnType<typeof scanRoot>} files scanned files
 * @returns {Record<string, Record<string, { sites: number, names: Set<string> }>>}
 */
export function summarize(files) {
  const out = {};
  for (const f of files) {
    const row = (out[f.pkg] ||= Object.fromEntries(CATEGORIES.map((c) => [c, { sites: 0, names: new Set() }])));
    for (const h of f.hits) { row[h.cat].sites++; row[h.cat].names.add(h.name); }
    row.K.sites += f.comments.german.length;
  }
  return out;
}

/**
 * Counts for the state file: sites per package and category.
 * @param {ReturnType<typeof summarize>} sum summary
 * @param {string[]} packages package numbers
 * @returns {Record<string, Record<string, number>>}
 */
export function countsOf(sum, packages) {
  return Object.fromEntries(packages.map((p) => [p, Object.fromEntries(CATEGORIES.map((c) => [c, sum[p]?.[c].sites ?? 0]))]));
}

/**
 * Compare the counts with the state: every value that rose.
 * @param {Record<string, Record<string, number>>} counts current counts
 * @param {Record<string, Record<string, number>>} state allowed counts
 * @returns {string[]}
 */
export function risen(counts, state) {
  const out = [];
  for (const [p, row] of Object.entries(counts)) {
    for (const [c, n] of Object.entries(row)) if (n > (state[p]?.[c] ?? 0)) out.push(`package ${p} category ${c}: ${state[p]?.[c] ?? 0} -> ${n}`);
  }
  return out;
}

/**
 * Added line numbers per file between a base commit and the working tree (new files: every line).
 * @param {string} root repository
 * @param {string} base commit
 * @returns {Map<string, Set<number> | 'all'>}
 */
export function addedLines(root, base) {
  const diff = spawnSync('git', ['diff', '-U0', '--no-color', base, '--'], { cwd: root, encoding: 'utf8', maxBuffer: GIT_BUFFER });
  if (diff.status !== 0) return new Map();
  const out = new Map();
  let file = '';
  for (const line of diff.stdout.split('\n')) {
    if (line.startsWith(DIFF_FILE_MARK)) { file = line.slice(DIFF_FILE_MARK.length); out.set(file, new Set()); }
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m && file) for (let i = 0; i < (m[2] === undefined ? 1 : Number(m[2])); i++) out.get(file).add(Number(m[1]) + i);
  }
  const untracked = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  for (const f of untracked) out.set(f, 'all');
  return out;
}

/**
 * Diff lock: hits on lines added since the base.
 * @param {ReturnType<typeof scanRoot>} files scanned files
 * @param {Map<string, Set<number> | 'all'>} added added lines
 * @param {string[]} newFiles files that do not exist in the base
 * @returns {string[]}
 */
export function diffViolations(files, added, newFiles = []) {
  const out = [];
  for (const f of files) {
    const lines = added.get(f.rel);
    if (!lines) continue;
    const isNew = lines === 'all' || newFiles.includes(f.rel);
    for (const h of f.hits) if (isNew || (h.line > 0 && lines.has(h.line))) out.push(`${f.rel}:${h.line} ${h.cat} ${h.name}`);
    for (const l of f.comments.german) if (isNew || lines.has(l)) out.push(`${f.rel}:${l} K German comment`);
  }
  return out;
}

/**
 * Files that are not in the base commit.
 * @param {string} root repository
 * @param {string} base commit
 * @returns {string[]}
 */
function newFilesOf(root, base) {
  const r = spawnSync('git', ['diff', '--name-only', '--diff-filter=A', base, '--'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split('\n').filter(Boolean) : [];
}

/**
 * Table text: rows = packages, columns = categories.
 * @param {ReturnType<typeof summarize>} sum summary
 * @param {string[]} packages package numbers
 * @returns {string}
 */
export function tableText(sum, packages) {
  const head = ['pkg', ...CATEGORIES, 'total'].map((s) => s.padStart(COLUMN_WIDTH)).join('');
  const rows = packages.map((p) => {
    const cells = CATEGORIES.map((c) => sum[p]?.[c].sites ?? 0);
    return [p, ...cells, cells.reduce((a, b) => a + b, 0)].map((n) => String(n).padStart(COLUMN_WIDTH)).join('');
  });
  return [head, ...rows].join('\n');
}

/**
 * Read the command line.
 * @param {string[]} argv arguments
 * @returns {Record<string, string | boolean>}
 */
function options(argv) {
  const o = {};
  argv = normalizeArgs(argv);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unknown argument ${a}`);
    o[a.slice(2)] = ['category', 'package', 'file', 'root', 'base'].includes(a.slice(2)) ? argv[++i] : true;
  }
  return o;
}

/**
 * List the hits (filtered).
 * @param {ReturnType<typeof scanRoot>} files scanned files
 * @param {Record<string, string | boolean>} o options
 * @returns {string[]}
 */
function listLines(files, o) {
  const out = [];
  for (const f of files) {
    if (o.package && String(f.pkg) !== o.package) continue;
    if (o.file && !f.rel.includes(o.file)) continue;
    for (const h of f.hits) if (!o.category || h.cat === o.category) out.push(`${f.rel}:${h.line} ${h.cat} ${h.name}${h.suspect ? ' (suspect)' : ''}`);
    if ((!o.category || o.category === 'K')) for (const l of f.comments.german) out.push(`${f.rel}:${l} K comment`);
  }
  return out;
}

/**
 * Read the base commit, if the file is there and the commit exists.
 * @param {string} root repository
 * @param {string} [given] commit from the command line
 * @returns {string}
 */
function baseOf(root, given) {
  const sha = given || (fs.existsSync(BASE_FILE) ? fs.readFileSync(BASE_FILE, 'utf8').trim() : '');
  if (!sha) return '';
  return spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: root }).status === 0 ? sha : '';
}

/**
 * Run the tool.
 * @param {string[]} argv arguments
 * @returns {number} exit code
 */
export function main(argv) {
  let o;
  try { o = options(argv); } catch (e) { console.error(e.message); return 2; }
  const root = o.root ? path.resolve(String(o.root)) : REPO;
  const map = loadOwnerMap();
  const packages = Object.keys(map.packages);
  const files = scanRoot(root, map);
  const sum = summarize(files), counts = countsOf(sum, packages);
  if (o.json) { console.log(JSON.stringify({ counts }, null, 1)); return 0; }
  if (o.list) { console.log(listLines(files, o).join('\n')); return 0; }
  if (o['create-state'] || o['lower-state']) return stateWrite(counts, Boolean(o['create-state']));
  return check(root, files, sum, counts, packages, o);
}

/**
 * Write the state: create it, or lower values (never raise).
 * @param {Record<string, Record<string, number>>} counts current counts
 * @param {boolean} create write even when the values rise
 * @returns {number}
 */
function stateWrite(counts, create) {
  const old = readState();
  /**
   * The value to write: a lower one, never a higher one (unless the state is created).
   * @param {string} p package
   * @param {string} c category
   * @param {number} n current count
   * @returns {number}
   */
  const keep = (p, c, n) => (create ? n : Math.min(n, old[p]?.[c] ?? n));
  const next = Object.fromEntries(Object.entries(counts).map(([p, row]) => [p, Object.fromEntries(Object.entries(row).map(([c, n]) => [c, keep(p, c, n)]))]));
  const note = 'Upper limit of German names per package and category (tools/german-all.mjs). Values may only fall.';
  fs.writeFileSync(STATE_FILE, `${JSON.stringify({ note, counts: next }, null, 1)}\n`);
  console.log('state written');
  return 0;
}

/**
 * Read the state file.
 * @returns {Record<string, Record<string, number>>}
 */
export function readState() {
  return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).counts : {};
}

/**
 * The normal run: table, state compare, diff lock.
 * @param {string} root repository
 * @param {ReturnType<typeof scanRoot>} files scanned files
 * @param {ReturnType<typeof summarize>} sum summary
 * @param {Record<string, Record<string, number>>} counts counts
 * @param {string[]} packages package numbers
 * @param {Record<string, string | boolean>} o options
 * @returns {number}
 */
function check(root, files, sum, counts, packages, o) {
  console.log(tableText(sum, packages));
  const problems = risen(counts, readState());
  const base = o['no-diff'] ? '' : baseOf(root, o.base ? String(o.base) : '');
  if (base) problems.push(...diffViolations(files, addedLines(root, base), newFilesOf(root, base)).map((v) => `new line with a German name: ${v}`));
  else console.log('diff lock skipped (no base commit)');
  for (const p of problems.slice(0, MAX_SHOWN)) console.error(p);
  if (problems.length > MAX_SHOWN) console.error(`... and ${problems.length - MAX_SHOWN} more`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
