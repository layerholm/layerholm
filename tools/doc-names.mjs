// j13-3, j13-6, j13-7, j13-10: the names the developer docs write in backticks have to exist in the code. Checked are identifiers, routes, command
// options and the old German route names of lib/http/api-aliases.tsv. File names and links: tools/doc-links.mjs.
//   node tools/doc-names.mjs          checks the repository, exit code 1 on a finding
// The test tests/unit/doc-names.test.mjs calls checkDocNames with the repository and with broken examples (counterproof).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from './doc-links.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Docs for developers and Claude; the handbook and the install guides speak German to users */
const CHECKED = /^(CONTRIBUTING\.md|CLAUDE\.md|docs\/(architecture|tests-and-checks|checklists|code-rules|glossary|operations-and-packages)\.md)$/;
/** Where a name counts as existing: the code and its data, not the converters of old states */
const CODE = /\.(js|mjs|sh|py|ps1|iss|cmd|ino|h|yml|yaml|json|tsv|html|css|service|txt)$|(^|\/)Dockerfile$/;
const NOT_CODE = /(^|\/)(legacy|fixtures|vendor)\/|^tools\/(doc-names\.mjs|[\w-]*state\.json)$|^tests\/unit\/doc-/;
/** A German name of its own kind: files that deliberately keep old names */
const KEEPS_OLD = /api-aliases\.tsv$/;
/** A JSDoc type is declared in a comment: `@typedef {x} Name`, or `}} Name` at the end of a long one */
/** Also the name part of a browser file, declared as `// Prefix: name` */
const PREFIX = /^\/\/ Prefix: (\w+)/gm;
const TYPE_NAME = /@typedef\s[^\n]*?\b(\w+)\s*(?:\*\/)?$|^\s*\*.*\}\s+([A-Z]\w+)\s*(?:\*\/)?$/gm;
const WORD = /[\p{L}_][\p{L}\p{N}_]*/gu;
/** The list of removed things names what no longer exists, on purpose */
const HISTORY_LINE = /^- \*\*Removed:\*\*/;
/** Names that are deliberately not in the code, each with the reason */
const EXCEPTIONS = new Map([
  ['POST /api/dateien', 'guest route of the gateway: its own names, not in the alias table of the app'],
  ['z_pos', 'field of the Klipper status report of a third-party printer, quoted in architecture.md'],
  ['LAYERHOLM_NAME', 'placeholder in checklists.md for "LAYERHOLM_ plus the name of the new variable"'],
]);
const ROUTE = /^(?:(?:GET|POST|PUT|DELETE|PATCH) )?\/?(?:api\/)?[\w<>…-]+(?:\/[\w<>….-]*)+(?:\?\S*)?$/;

/**
 * Source without comments, so that a name only a comment still mentions does not count.
 * @param {string} file
 * @param {string} text
 * @returns {string}
 */
function withoutComments(file, text) {
  if (/\.(js|mjs|ino|h|css)$/.test(file)) return text.replace(/^\s*\/\*[\s\S]*?\*\//gm, ' ').replace(/(^|[\s;{}),])\/\/[^\n]*/g, '$1');
  return /\.(sh|py|ps1|yml|yaml)$/.test(file) ? text.replace(/^\s*#[^\n]*/gm, ' ') : text;
}

/**
 * Old route names and what they are called now, from the alias table (renamed ones only).
 * @param {string} table content of api-aliases.tsv
 * @returns {Map<string, string>}
 */
export function oldNames(table) {
  const rows = table.split('\n').filter((line) => line.trim() && !line.startsWith('#')).map((line) => line.split('\t'));
  const pairs = rows.flatMap(([from, to, subs = '']) => [[from, to], ...subs.trim().split(';').filter(Boolean).map((s) => s.split('='))]);
  const old = new Map(pairs.filter(([was, is]) => was !== is).map(([was, is]) => [was, is]));
  for (const [, name] of pairs) old.delete(name);
  return old;
}

/**
 * Words that a backtick span claims to be names of the code.
 * @param {string} span
 * @returns {string[]}
 */
function claimed(span) {
  const plain = span.replace(/<[^>]*>|…|'[^']*'|"[^"]*"/g, ' ').replace(/_n\b/g, ''); // `FOLDER_n`: a numbered placeholder
  const words = [...plain.matchAll(WORD)].map((m) => m[0]).filter((w) => w.length > 2);
  // a single name, a dotted chain or a call: every part; prose and examples: only words that look like code
  if (/^[\p{L}\p{N}_.]+(\(\))?$/u.test(span)) return words;
  return words.filter((w) => /_|\p{Ll}\p{Lu}/u.test(w));
}

/**
 * Findings of one backtick span.
 * @param {string} span
 * @param {{ words: Set<string>, old: Map<string, string>, tool: (file: string) => string|null }} known
 * @returns {string[]}
 */
function judge(span, { words, old, tool }) {
  if (EXCEPTIONS.has(span)) return [];
  if (/^(grep|git|sudo|docker|curl|pct|qm|systemctl|npm|bash) /.test(span)) return []; // shell commands: their options are not names of the code
  if (ROUTE.test(span)) {
    return span.split(/[/ ?&=]/).filter((part) => old.has(part)).map((part) => `old route name "${part}" in \`${span}\`, now "${old.get(part)}"`);
  }
  const command = /^(?:node )?(tools\/[\w-]+\.mjs|tests\/[\w/-]+\.mjs)((?: +\S+)+)$/.exec(span);
  if (command) {
    const source = tool(command[1]);
    return (command[2].match(/--[\w-]+/g) || []).filter((flag) => source !== null && !source.includes(flag.slice(2)))
      .map((flag) => `${command[1]} knows no option ${flag}`);
  }
  if (/\.(js|mjs|md|json|html|css|sh|tsv|py|ps1|iss|yml|yaml|cmd|ino|txt|db|log|gz|zip|exe|apk|3mf|csv)$/.test(span)) return [];
  /** A leading underscore stands for a common prefix (`…_total`): a longer name may end like that. */
  const exists = (/** @type {string} */ w) => words.has(w) || EXCEPTIONS.has(w) || (/^_|_$/.test(w) && [...words].some((x) => x.endsWith(w) || x.startsWith(w)));
  return claimed(span).filter((w) => !exists(w)).map((w) => `"${w}" in \`${span}\` is no name in the code`);
}

/**
 * Checks the names in the developer docs below a root.
 * @param {string} [root] root of the repository
 * @returns {string[]} findings, empty = fine
 */
export function checkDocNames(root = ROOT) {
  const paths = listFiles(root);
  /** @param {string} rel @returns {string} */
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
  const words = new Set();
  for (const file of paths.filter((p) => CODE.test(p) && !NOT_CODE.test(p) && !KEEPS_OLD.test(p))) {
    for (const part of file.split(/[/.]/)) words.add(part);
    const text = read(file);
    for (const m of withoutComments(file, text).matchAll(WORD)) words.add(m[0]);
    for (const m of text.matchAll(TYPE_NAME)) words.add(m[1] || m[2]);
    for (const m of text.matchAll(PREFIX)) words.add(m[1]);
  }
  const table = paths.find((p) => p.endsWith('lib/http/api-aliases.tsv'));
  const known = { words, old: oldNames(table ? read(table) : ''), tool: (file) => (paths.includes(file) ? read(file) : null) };
  return paths.filter((p) => CHECKED.test(p)).flatMap((file) => {
    let fenced = false;
    return read(file).split('\n').flatMap((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return []; }
      return fenced || HISTORY_LINE.test(line) ? [] : [...line.matchAll(/`([^`]+)`/g)].flatMap((m) => judge(m[1].trim(), known)).map((f) => `${file}:${i + 1}: ${f}`);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkDocNames();
  problems.forEach((p) => console.log(p));
  console.log(problems.length ? `${problems.length} findings` : 'Names in the developer docs are fine');
  process.exit(problems.length ? 1 : 0);
}
