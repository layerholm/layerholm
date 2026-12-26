// Renames an identifier (field, property, variable) word for word in a list of JavaScript files, and only where it is code.
// Usage: node tools/rename-field.mjs <old> <new> --files <file>... [--dry-run] [--comments] [--force] [--strict] [--root <dir>]
// Replaced: the word in code, also in `${...}` expressions of templates (object keys, `.old`, variables, shorthand properties).
// Not replaced, but reported with file, line and kind: strings, SQL texts, template text, regular expressions and (without --comments)
// comments. Reported too: every other file under the root (default: the repository) that contains the word, because those files are not in
// the list and may need the same change by hand (HTML, docs, JSON, tests). Dry run shows the same and writes nothing.
// Refused (exit 2): a new name that is already used as a word in the code of a listed file (--force overrides).
// Exit code: 0 done (or dry run), 2 wrong call or name clash, 3 with --strict when something was only reported.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { segments } from './js-segments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Private owner folder of the repository (name in tools/legacy/flags.json) */
const PRIVATE_DIR = JSON.parse(fs.readFileSync(new URL('./legacy/flags.json', import.meta.url), 'utf8')).folders.private;
const SKIP_DIRS = new Set(['.git', 'node_modules', PRIVATE_DIR, 'vendor']);
const TEXT_FILES = /\.(m?js|json|html|md|sh|ps1|cmd|iss|tsv|css|py|ya?ml|txt)$/;
const SQL_WORDS = /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|WHERE|VALUES|FROM)\b/;
const MAX_SHOWN = 60;
const EXIT_REPORTED = 3;
const MAX_LINE = 100;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** Path relative to the repository with forward slashes. */
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');

/**
 * Regular expression for the word with identifier boundaries.
 * @param {string} word identifier
 * @returns {RegExp}
 */
const wordRe = (word) => new RegExp(`(?<![\\w$])${word.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');

/**
 * Kind of a place that is not replaced, in words for the report.
 * @param {{ kind: string }} seg segment
 * @param {string} text segment text
 * @returns {string}
 */
function reportKind(seg, text) {
  if ((seg.kind === 'string' || seg.kind === 'template') && SQL_WORDS.test(text)) return 'SQL';
  return { string: 'Zeichenkette', template: 'Template-Text', regex: 'Regex', comment: 'Kommentar' }[seg.kind] || seg.kind;
}

/**
 * Rename in one source text.
 * @param {string} src source text
 * @param {string} from old name
 * @param {string} to new name
 * @param {boolean} comments also replace in comments
 * @returns {{ text: string, replaced: number, reports: { line: number, kind: string, text: string }[], clash: boolean }}
 */
export function renameInSource(src, from, to, comments = false) {
  const re = wordRe(from), reTo = wordRe(to), reports = [];
  let replaced = 0, clash = false;
  const text = segments(src).map((g) => {
    const part = src.slice(g.from, g.to);
    if (g.kind === 'code' && reTo.test(part)) clash = true;
    if (g.kind === 'code' || (comments && g.kind === 'comment')) return part.replace(re, () => { replaced++; return to; });
    for (const m of part.matchAll(re)) reports.push(place(src, g.from + m.index, reportKind(g, part)));
    return part;
  }).join('');
  return { text, replaced, reports, clash };
}

/**
 * Line number and the trimmed line of a position.
 * @param {string} src source text
 * @param {number} pos position
 * @param {string} kind kind of place
 * @returns {{ line: number, kind: string, text: string }}
 */
function place(src, pos, kind) {
  const start = src.lastIndexOf('\n', pos - 1) + 1, end = src.indexOf('\n', pos);
  return { line: src.slice(0, pos).split('\n').length, kind, text: src.slice(start, end < 0 ? src.length : end).trim().slice(0, MAX_LINE) };
}

/**
 * All text files under a root that may contain the word, without the skipped folders.
 * @param {string} dir folder
 * @returns {string[]} absolute paths
 */
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : walk(full);
    return TEXT_FILES.test(e.name) ? [full] : [];
  });
}

/**
 * Files under the root that are not in the list but contain the word.
 * @param {string} root search root
 * @param {string} word word
 * @param {Set<string>} listed absolute paths of the listed files
 * @returns {{ file: string, count: number }[]}
 */
export function outsideFiles(root, word, listed) {
  const re = wordRe(word);
  return walk(root).filter((f) => !listed.has(f)).map((f) => ({ file: path.relative(root, f).split(path.sep).join('/'),
    count: (fs.readFileSync(f, 'utf8').match(re) || []).length })).filter((r) => r.count > 0);
}

/**
 * Plan the rename for a list of files (nothing is written).
 * @param {string} from old name
 * @param {string} to new name
 * @param {string[]} files absolute paths
 * @param {{ comments?: boolean, root?: string }} [opt] options
 * @returns {{ changes: Map<string, string>, replaced: number, reports: { file: string, line: number, kind: string, text: string }[],
 *   clashes: string[], outside: { file: string, count: number }[] }}
 */
export function renamePlan(from, to, files, opt = {}) {
  const changes = new Map(), reports = [], clashes = [];
  let replaced = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8'), r = renameInSource(src, from, to, opt.comments);
    if (r.clash) clashes.push(file);
    if (r.text !== src) changes.set(file, r.text);
    replaced += r.replaced;
    reports.push(...r.reports.map((x) => ({ file, ...x })));
  }
  const outside = outsideFiles(opt.root || ROOT, from, new Set(files));
  return { changes, replaced, reports, clashes, outside };
}

/**
 * Command line options.
 * @param {string[]} argv arguments
 * @returns {{ from?: string, to?: string, files: string[], flags: Set<string>, root?: string }}
 */
function parseArgs(argv) {
  const out = { files: [], flags: new Set(), from: undefined, to: undefined, root: undefined };
  const plain = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--files') while (argv[i + 1] && !argv[i + 1].startsWith('--')) out.files.push(path.resolve(argv[++i]));
    else if (argv[i] === '--root') out.root = path.resolve(argv[++i] || '.');
    else if (argv[i].startsWith('--')) out.flags.add(argv[i]);
    else plain.push(argv[i]);
  }
  [out.from, out.to] = plain;
  return out;
}

/**
 * Print the report of a plan.
 * @param {string} from old name
 * @param {string} to new name
 * @param {ReturnType<typeof renamePlan>} plan plan
 * @param {boolean} dry dry run
 * @returns {void}
 */
function printPlan(from, to, plan, dry) {
  console.log(`${dry ? 'Probelauf: ' : ''}${from} → ${to}: ${plan.replaced} Ersetzungen in ${plan.changes.size} Dateien.`);
  for (const r of plan.reports.slice(0, MAX_SHOWN)) console.log(`  nicht ersetzt (${r.kind}) ${rel(r.file)}:${r.line}  ${r.text}`);
  if (plan.reports.length > MAX_SHOWN) console.log(`  … und ${plan.reports.length - MAX_SHOWN} weitere Fundstellen`);
  for (const o of plan.outside.slice(0, MAX_SHOWN)) console.log(`  außerhalb der Liste: ${o.file} (${o.count}×)`);
  if (plan.outside.length > MAX_SHOWN) console.log(`  … und ${plan.outside.length - MAX_SHOWN} weitere Dateien`);
  console.log(`Nur gemeldet: ${plan.reports.length} Fundstellen in Dateien der Liste, ${plan.outside.length} Dateien außerhalb der Liste.`);
}

/**
 * Command line.
 * @param {string[]} argv arguments
 * @returns {number} exit code
 */
export function main(argv) {
  const a = parseArgs(argv);
  if (!a.from || !a.to || !IDENTIFIER.test(a.from) || !IDENTIFIER.test(a.to) || a.from === a.to || !a.files.length) {
    console.error('Aufruf: node tools/rename-field.mjs <alt> <neu> --files <datei>... [--dry-run] [--comments] [--force] [--strict] [--root <ordner>]');
    return 2;
  }
  const plan = renamePlan(a.from, a.to, a.files, { comments: a.flags.has('--comments'), root: a.root });
  if (plan.clashes.length && !a.flags.has('--force')) {
    console.error(`Abbruch: „${a.to}“ kommt schon als Name im Code vor (${plan.clashes.map((f) => rel(f)).join(', ')}). Mit --force trotzdem.`);
    return 2;
  }
  const dry = a.flags.has('--dry-run');
  if (!dry) for (const [file, text] of plan.changes) fs.writeFileSync(file, text);
  printPlan(a.from, a.to, plan, dry);
  return a.flags.has('--strict') && (plan.reports.length || plan.outside.length) ? EXIT_REPORTED : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
