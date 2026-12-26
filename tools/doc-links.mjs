// Checks the documentation for dead references (R9): Markdown links with anchors, section references (`docs/architecture.md §5.6`) and
// file names in backticks that must exist in the repository. Also file references with a folder in code comments (m12-5).
// Old references to `CONTRIBUTING.md` with a section number are an error.
//   node tools/doc-links.mjs          checks the repository, exit code 1 on a finding
// The test tests/unit/doc-links.test.mjs calls checkDocLinks with the repository and with broken examples (counterproof).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { headings } from './markdown.mjs';

/** Old names that may still stand in the docs (data: tools/legacy/flags.json) */
const OLD_NAMES = JSON.parse(fs.readFileSync(new URL('./legacy/flags.json', import.meta.url), 'utf8'));
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'data', '__pycache__']);
/** Foreign code and test data: count as existing files, but are not checked for references */
const NOT_SCANNED = /(^|\/)(vendor|data|fixtures)\/|^tests\/unit\/doc-links\.test\.mjs$/;
const TEXT_EXT = /\.(md|js|mjs|sh|py|html|ps1|iss|cmd|ino|h|yml|yaml|txt)$/;
const NAME_EXT = 'js|mjs|md|json|html|css|sh|tsv|py|ps1|iss|yml|yaml|cmd|ino|service|pdf';
/** Files that only come into being at run time or only exist on a target machine: they may be named in the docs without being in the repository */
export const GENERATED = new Set(['tools/global-names.md', 'global-names.md', 'layerholm.env', 'result.json', ...OLD_NAMES.docNames,
  'proxmox-install.sh', 'layerholm.service', 'start.cmd', 'config.json', 'options.json',
  'layerholm-migration.json', 'sync-key.json', 'VERSION', 'CLAUDE.local.md']);
/** this many characters after "§ 14" show whether a law follows */
const LEGAL_SPAN = 12;
/** numbered sections are in headings up to level 3 */
const MAX_LEVEL = 3;
const LEGAL = /^\s*(Abs\b|UStG|BGB|AO\b|UStDV|HGB|DSGVO|GoBD|Nr\b|StGB|GG\b)/;

/**
 * All text files below a folder (recursive, without data and foreign folders).
 * @param {string} root
 * @returns {string[]} paths relative to root with "/"
 */
export function listFiles(root) {
  const out = [];
  /** @param {string} rel folder relative to the root */
  function walk(rel) {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory() && !(SKIP_DIRS.has(e.name) && r !== 'tests/data')) walk(r);
      else if (e.isFile()) out.push(r);
    }
  }
  walk('');
  return out;
}

/**
 * Numbered headings (`## 5.` or `### 5.6`) of a documentation file.
 * @param {string} text
 * @returns {Set<string>} numbers like "5" and "5.6"
 */
export function sectionNumbers(text) {
  const set = new Set();
  for (const h of headings(text)) { const m = /^(\d+(?:\.\d+)?)[. ]/.exec(h.text + ' '); if (m && h.level <= MAX_LEVEL) set.add(m[1]); }
  return set;
}

/**
 * Text without code blocks (lines stay, so the places found are right).
 * @param {string} text
 * @returns {string}
 */
function withoutFences(text) {
  let fenced = false;
  return text.split('\n').map((l) => { if (/^\s*(```|~~~)/.test(l)) { fenced = !fenced; return ''; } return fenced ? '' : l; }).join('\n');
}

/**
 * Markdown links: the file must exist, an anchor on Markdown files must hit a heading.
 * @param {{ file: string, text: string, root: string, anchors: (rel: string) => Set<string>|null }} ctx
 * @returns {string[]}
 */
function checkLinks({ file, text, root, anchors }) {
  const problems = [];
  const body = withoutFences(text).replace(/`[^`\n]*`/g, '');
  for (const m of body.matchAll(/\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = m[1];
    if (/^([a-z]+:|\/\/)/i.test(target) || /^\.\.\/\.\.\/(issues|releases)$/.test(target)) continue;
    const [pathPart, anchor] = target.split('#');
    const rel = pathPart ? path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(pathPart))) : file;
    if (pathPart && (rel.startsWith('..') || !fs.existsSync(path.join(root, rel)))) { problems.push(`${file}: link to missing file ${target}`); continue; }
    const set = anchor && /\.md$/.test(rel) ? anchors(rel) : null;
    if (set && !set.has(decodeURIComponent(anchor))) problems.push(`${file}: link to missing anchor ${target}`);
  }
  return problems;
}

/**
 * Images and links written as HTML in Markdown (`<img src="...">`): the file must exist.
 * @param {{ file: string, text: string, root: string }} ctx
 * @returns {string[]}
 */
function checkHtmlTargets({ file, text, root }) {
  const problems = [];
  for (const m of withoutFences(text).replace(/`[^`\n]*`/g, '').matchAll(/<(?:img|a)\b[^>]*?\s(?:src|href)="([^"#]+)(?:#[^"]*)?"/g)) {
    if (/^([a-z]+:|\/|\{)/i.test(m[1])) continue;
    const rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(m[1])));
    if (rel.startsWith('..') || !fs.existsSync(path.join(root, rel))) problems.push(`${file}: HTML reference to missing file ${m[1]}`);
  }
  return problems;
}

/**
 * Links of a packed package (a folder as it is installed): every Markdown link and HTML target must lead to a file inside the package, anchors included.
 * @param {string} root folder of the package
 * @returns {string[]} findings
 */
export function checkPackageLinks(root) {
  /** @param {string} rel @returns {string} */
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
  /** Anchors of the headings of a file. */
  const anchors = (/** @type {string} */ rel) => new Set(headings(read(rel)).map((h) => h.anchor));
  return listFiles(root).filter((p) => p.endsWith('.md')).flatMap((file) => {
    const text = read(file);
    return [...checkLinks({ file, text, root, anchors }), ...checkHtmlTargets({ file, text, root }), ...checkRepoNames(file, text)];
  });
}

/** A file of the repository named in backticks does not exist in a package. The change log is history and names what was. */
function checkRepoNames(/** @type {string} */ file, /** @type {string} */ text) {
  if (/CHANGELOG/.test(file)) return [];
  return [...text.matchAll(/(?<!\[)`((?:docs|tests|tools)\/[\w./-]+\.\w+)`/g)].map((m) => `${file}: names ${m[1]}, which no package holds`);
}

/**
 * Section references: `docs/<file> §N` must hit a section N in that file; `CONTRIBUTING.md` with a number is outdated.
 * @param {{ file: string, text: string, root: string, numbers: (rel: string) => Set<string>|null }} ctx
 * @returns {string[]}
 */
function checkSections({ file, text, root, numbers }) {
  const problems = [];
  for (const m of text.matchAll(/(docs\/[\w-]+\.md)\s*§\s*(\d+(?:\.\d+)?)/g)) {
    const set = fs.existsSync(path.join(root, m[1])) ? numbers(m[1]) : null;
    if (!set) problems.push(`${file}: ${m[0]}: file is missing`);
    else if (!set.has(m[2])) problems.push(`${file}: ${m[0]}: section ${m[2]} does not exist`);
  }
  for (const m of text.matchAll(/(?:ENTWICKLER|CONTRIBUTING)(?:\.md)?`?[ ,]*(§|Abschnitt|Kapitel|\d+\.\d)/g)) {
    problems.push(`${file}: old reference "${m[0]}": CONTRIBUTING.md is only the table of contents now, name the file in docs/`);
  }
  return problems;
}

/**
 * In the developer docs, references "§N" and "Abschnitt N" must hit an existing section.
 * @param {{ file: string, text: string, all: Set<string> }} ctx all = all section numbers of the docs
 * @returns {string[]}
 */
function checkBareSections({ file, text, all }) {
  const problems = [];
  const body = withoutFences(text).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  for (const m of body.matchAll(/(?:§\s*|Abschnitt\s+)(\d+(?:\.\d+)?)(?!\d)(?!\.\d)/g)) {
    const after = body.slice(m.index + m[0].length, m.index + m[0].length + LEGAL_SPAN);
    if (!LEGAL.test(after) && !all.has(m[1])) problems.push(`${file}: reference "${m[0]}" matches no section`);
  }
  return problems;
}

/**
 * File names in backticks must exist in the repository (with a path: as the end of a path, without a path: as a file name).
 * A run time file (data folder) counts as present when the code names it.
 * @param {{ file: string, text: string, names: Set<string>, paths: string[], code: string }} ctx
 * @returns {string[]}
 */
function checkNames({ file, text, names, paths, code }) {
  const problems = [];
  const re = new RegExp(`^[\\w@./+-]+\\.(?:${NAME_EXT})$`);
  for (const m of withoutFences(text).matchAll(/`([^`\n]+)`/g)) {
    if (m[1].startsWith('/')) continue; // absolute paths on the target machine
    const t = m[1].replace(/^\.\//, '').replace(/^\//, '');
    if (!re.test(t) || /^\.\.|\.\.\.|^\w+\.\w+\.\w+\.\w+$/.test(t) || GENERATED.has(t) || GENERATED.has(path.posix.basename(t))) continue;
    const found = t.includes('/') ? paths.some((p) => p === t || p.endsWith(`/${t}`)) : names.has(t);
    if (!found && !code.includes(t)) problems.push(`${file}: file "${t}" does not exist in the repository`);
  }
  return problems;
}

/** Reference with a folder at the start (lib/..., gateway/lib/..., tests/...) and a file extension, as it stands in code comments */
const COMMENT_ROOTS = '(?:layerholm/|gateway/|shared/)?(?:lib|public|gateway|shared|tests|tools|ai|docs|homeassistant)';
const COMMENT_PATH = new RegExp(`(?<![\\w/.-])(${COMMENT_ROOTS}/(?:[\\w.-]+/)*[\\w-]+\\.(?:${NAME_EXT}))(?![\\w/])`, 'g');
/** Comment line by language: // and /* in JavaScript, # in shell, Python and PowerShell */
/**
 * Is the line a comment?
 * @param {string} file
 * @param {string} line
 * @returns {boolean}
 */
function isComment(file, line) {
  return /\.(sh|py|ps1)$/.test(file) ? line.trim().startsWith('#') : /^(\/\/|\*|\/\*)/.test(line.trim());
}

/**
 * File references with a folder in code comments must point to a file in the repository (m12-5): a comment that points to a
 * renamed or deleted file misleads when searching.
 * @param {{ file: string, text: string, paths: string[] }} ctx
 * @returns {string[]}
 */
function checkCommentFiles({ file, text, paths }) {
  const problems = [];
  text.split('\n').forEach((line, i) => {
    if (!isComment(file, line)) return;
    for (const m of line.matchAll(COMMENT_PATH)) {
      const t = m[1];
      if (GENERATED.has(t) || GENERATED.has(path.posix.basename(t)) || t.includes('...')) continue;
      if (!paths.some((p) => p === t || p.endsWith(`/${t}`))) problems.push(`${file}:${i + 1}: file "${t}" does not exist in the repository (reference in a comment)`);
    }
  });
  return problems;
}

/** Plan and histories: they describe earlier states, old names and references may stand there */
const HISTORY = /^(docs\/refactor\.md|docs\/CHECK-CHANGELOG\.md|CHECK-CHANGELOG\.md|layerholm\/CHANGELOG\.md)$/;
/** Files whose backtick names are checked (docs, not reports about other times) */
const NAME_CHECKED = /^(CONTRIBUTING\.md|README\.md|CLAUDE\.md|SECURITY\.md|docs\/[^/]+\.md|layerholm\/INSTALLATION\.md|homeassistant\/layerholm\/DOCS\.md)$/;
/** Files where "§N" without a file name points to the developer docs */
const DEV_DOCS = /^docs\/(architecture|tests-and-checks|checklists|code-rules|glossary|operations-and-packages)\.md$/;

/**
 * Checks references and file names of the docs below a root.
 * @param {string} [root] root of the repository
 * @returns {string[]} findings, empty = fine
 */
export function checkDocLinks(root = ROOT) {
  const paths = listFiles(root), cache = new Map();
  const names = new Set(paths.map((p) => path.posix.basename(p)));
  /** @param {string} rel @returns {string} */
  function read(rel) {
    if (!cache.has(rel)) cache.set(rel, fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n'));
    return cache.get(rel);
  }
  /** @param {string} rel @returns {Set<string>} */
  function anchors(rel) { return new Set(headings(read(rel)).map((h) => h.anchor)); }
  /** @param {string} rel @returns {Set<string>} */
  function numbers(rel) { return sectionNumbers(read(rel)); }
  const all = new Set(paths.filter((p) => DEV_DOCS.test(p)).flatMap((p) => [...numbers(p)]));
  const code = paths.filter((p) => /\.(js|mjs|sh|py|ps1|iss|ino|h|yml)$/.test(p) || /\/legacy\/.*\.(json|tsv)$/.test(p)).map(read).join('\n');
  const problems = [];
  for (const file of paths.filter((p) => TEXT_EXT.test(p) && !NOT_SCANNED.test(p))) {
    const text = read(file);
    if (/\.md$/.test(file)) problems.push(...checkLinks({ file, text, root, anchors }), ...checkHtmlTargets({ file, text, root }));
    if (!HISTORY.test(file)) problems.push(...checkSections({ file, text, root, numbers }));
    if (DEV_DOCS.test(file)) problems.push(...checkBareSections({ file, text, all }));
    if (NAME_CHECKED.test(file) && !HISTORY.test(file)) problems.push(...checkNames({ file, text, names, paths, code }));
    if (/\.(js|mjs|sh|py|ps1)$/.test(file)) problems.push(...checkCommentFiles({ file, text, paths }));
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkDocLinks();
  problems.forEach((p) => console.log(p));
  console.log(problems.length ? `${problems.length} findings` : 'Documentation references are fine');
  process.exit(problems.length ? 1 : 0);
}
