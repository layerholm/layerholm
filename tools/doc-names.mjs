// j13-3, j13-6, j13-7, j13-10: the names the developer docs write in backticks have to exist in the code. Checked are identifiers, routes, command
// options and the old German route names of lib/http/api-aliases.tsv. In the code blocks (diagrams) of architecture.md: names that look like code
// (dotted chain, camelCase, snake_case) and old route names. File names and links: tools/doc-links.mjs.
//   node tools/doc-names.mjs          checks the repository, exit code 1 on a finding
// The test tests/unit/doc-names.test.mjs calls checkDocNames with the repository and with broken examples (counterproof).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from './doc-links.mjs';
import { split, backticked } from './source-text.mjs';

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
/** The docs whose code blocks are diagrams with names of the code (the others hold shell commands and examples) */
const DIAGRAMS = /^docs\/architecture\.md$/;
/** A name in a diagram, alone or as a dotted chain */
const CHAIN = /[\p{L}_][\p{L}\p{N}_-]*(?:\.[\p{L}_][\p{L}\p{N}_-]*)*/gu;
const FILE_END = /\.(js|mjs|md|json|html|css|sh|tsv|py|ps1|iss|db|log)$/;
/** Names that are deliberately not in the code, each with the reason */
const EXCEPTIONS = new Map([
  ['POST /api/dateien', 'guest route of the gateway: its own names, not in the alias table of the app'],
  ['z_pos', 'field of the Klipper status report of a third-party printer, quoted in architecture.md'],
  ['LAYERHOLM_NAME', 'placeholder in checklists.md for "LAYERHOLM_ plus the name of the new variable"'],
]);
const ROUTE = /^(?:(?:GET|POST|PUT|DELETE|PATCH) )?\/?(?:api\/)?[\w<>…-]+(?:\/[\w<>….-]*)+(?:\?\S*)?$/;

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
 * Findings of one line of a diagram. A dotted chain and a camelCase or snake_case word claim to be code; so does a word that was a route name.
 * @param {string} line
 * @param {{ words: Set<string>, old: Map<string, string> }} known
 * @returns {string[]}
 */
function judgeDiagram(line, { words, old }) {
  return [...line.matchAll(CHAIN)].map((m) => m[0]).filter((name) => !FILE_END.test(name)).flatMap((name) => {
    const parts = name.split('.');
    return parts.flatMap((part) => {
      if (old.has(part)) return [`old route name "${part}" in the diagram, now "${old.get(part)}"`];
      const looksLikeCode = parts.length > 1 ? !part.includes('-') : /_|\p{Ll}\p{Lu}/u.test(part);
      return looksLikeCode && !words.has(part) && !EXCEPTIONS.has(part) ? [`"${part}" in the diagram is no name in the code`] : [];
    });
  });
}

/**
 * The findings of one document: names in backticks, and in the diagrams of the documents listed in DIAGRAMS.
 * @param {string} file path of the document
 * @param {string} content its text
 * @param {any} known names of the code, as judge expects them
 * @returns {string[]}
 */
function checkDoc(file, content, known) {
  let fenced = false;
  const diagram = [];
  const asked = content.split('\n').map((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return ''; }
    if (fenced && DIAGRAMS.test(file)) diagram.push(...judgeDiagram(line, known).map((f) => `${file}:${i + 1}: ${f}`));
    return fenced || HISTORY_LINE.test(line) ? '' : line;
  });
  return [...backticked(file, asked.join('\n'), null).flatMap(({ place, text }) => judge(text.trim(), known).map((f) => `${place}: ${f}`)), ...diagram];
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
    for (const m of split(file, text).code.join('\n').matchAll(WORD)) words.add(m[0]);
    for (const m of text.matchAll(TYPE_NAME)) words.add(m[1] || m[2]);
    for (const m of text.matchAll(PREFIX)) words.add(m[1]);
  }
  const table = paths.find((p) => p.endsWith('lib/http/api-aliases.tsv'));
  const known = { words, old: oldNames(table ? read(table) : ''), tool: (file) => (paths.includes(file) ? read(file) : null) };
  return paths.filter((p) => CHECKED.test(p)).flatMap((file) => checkDoc(file, read(file), known));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkDocNames();
  problems.forEach((p) => console.log(p));
  console.log(problems.length ? `${problems.length} findings` : 'Names in the developer docs are fine');
  process.exit(problems.length ? 1 : 0);
}
