// Comments and developer docs name identifiers and sync paths that exist. A comment that still says BELEG_ZEILEN_MAX or /sync/wunsch after a
// rename sends the reader to a search with no hit. Part of the unit tests (tests/unit/comment-names-legacy.test.mjs); by hand: node tools/comment-names.mjs
// What counts: camelCase, UPPER_SNAKE and lower_snake words in comments (all tracked code) and in backticks (all tracked *.md but the
// changelog), and paths /sync/… . A name counts as existing when it stands anywhere in the code outside comments, or starts such a name (the
// prefixes of the browser files). Left out: files about old names (legacy, rollback, real previous version), third-party code, type
// descriptions ("name: Type", "<placeholder>") and lines that say something is gone.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODE_FILE = /\.(js|mjs|sh|ps1|py|iss|cmd|css|html|tsv|json|ya?ml|cpp|h|ino)$|Dockerfile|Caddyfile/;
const SLASH_COMMENTS = /\.(js|mjs|css|cpp|h|ino)$/;
const HASH_COMMENTS = /\.(sh|ps1|py|ya?ml)$|Dockerfile|Caddyfile/;
/** Files whose subject are old names, plans and third-party code: not asked (their code still counts) */
const NOT_ASKED = /legacy|real-old|rollback-.*test|\/vendor\/|CHANGELOG|tools\/german|comment-names|doc-identifiers|code-check/;
/** The line says that the name is gone */
const GONE = /\b(gone|dropped|removed|replaces?|no longer|former)\b/i;

/** Names that are deliberately not in the code, each with the reason */
export const EXCEPTIONS = new Map(Object.entries({
  BUILD_FROM: 'build argument of the Home Assistant builder', NODE_EXTRA_CA_CERTS: 'variable of Node', NT_STATUS: 'error codes of smbclient',
  PT_SYSTIME: 'field type of Outlook files', HMS_0300: 'error code of the printer maker', XXXX_XXXX: 'form of an error code',
  XXXX_XXXX_XXXX_XXXX: 'form of an error code', CREALITY_CFS_K2_INTERNALS: 'title of an outside document', UPPER_SNAKE: 'name of a spelling',
  lower_snake: 'name of a spelling', snake_case: 'name of a spelling', COOKIE_RE: 'example of a pattern name', uni20AC: 'glyph name in PDF fonts',
  u1F600: 'glyph name in PDF fonts', x89PNG: 'file header', iTXt: 'PNG chunk', zTXt: 'PNG chunk', zTo: 'mail header of the Z-Push form',
  mW: 'unit', nSHA: 'newline and SHA in the signed text', veraPDF: 'outside checker', docs_src: 'folder of an outside project',
  clip_multipart_objects: 'field of Orca Slicer', fdm_filament_pla: 'profile of Orca Slicer', last_changed: 'field of Home Assistant',
  printer_2: 'example of a plug name', printer_outlet: 'example of a plug name', proxy_set_header: 'directive of Nginx',
  roll_keep_for: 'directive of Caddy', root_squash: 'NFS option', s_line_algorithm: 'term of the QR standard', share_target: 'web app manifest',
  sync_rate: 'ESPHome option', web_server: 'ESPHome component', question_id: 'shape of an object', answer_id: 'shape of an object',
  forwardedHeaders: 'option of Traefik', checkSumAdjustment: 'field of TrueType fonts', LAYERHOLM_X: 'placeholder for a variable',
  jsonText: 'parameter name in a description', spoolRoll: 'example of a name', xEsc: 'placeholder for an escape function',
}));

/**
 * Split one file into code and comments, line by line.
 * @param {string} file tracked file
 * @param {string} text content
 * @returns {{ code: string[], comments: { line: number, text: string }[] }}
 */
export function split(file, text) {
  const slash = SLASH_COMMENTS.test(file), hash = HASH_COMMENTS.test(file);
  const code = [], comments = [];
  let open = false;
  for (const [i, line] of text.replace(/\r/g, '').split('\n').entries()) {
    const part = slash ? slashParts(line, open) : hash ? hashParts(line) : { code: line, comment: '', open: false };
    open = part.open;
    code.push(part.code);
    if (part.comment.trim()) comments.push({ line: i + 1, text: part.comment });
  }
  return { code, comments };
}

/**
 * Code and comment of a line of a file with hash comments.
 * @param {string} line
 * @returns {{ code: string, comment: string, open: boolean }}
 */
function hashParts(line) {
  const m = line.match(/(^|\s)#(?!!).*$/);
  return m ? { code: line.slice(0, m.index), comment: m[0], open: false } : { code: line, comment: '', open: false };
}

/**
 * Code and comment of a line of a file with slash comments.
 * @param {string} line
 * @param {boolean} open inside a block comment
 * @returns {{ code: string, comment: string, open: boolean }}
 */
function slashParts(line, open) {
  if (open) {
    const end = line.indexOf('*/');
    if (end < 0) return { code: '', comment: line, open: true };
    const rest = slashParts(line.slice(end + 2), false);
    return { code: rest.code, comment: `${line.slice(0, end)} ${rest.comment}`, open: rest.open };
  }
  const start = line.match(/(^|[\s;{}(),=])(\/\/|\/\*)/);
  if (!start) return { code: line, comment: '', open: false };
  const at = start.index + start[1].length;
  if (start[2] === '//') return { code: line.slice(0, at), comment: line.slice(at), open: false };
  const rest = slashParts(line.slice(at + 2), true);
  return { code: line.slice(0, at) + rest.code, comment: rest.comment, open: rest.open };
}

/**
 * Names in one comment that look like identifiers.
 * @param {string} text comment
 * @returns {string[]}
 */
export function namesIn(text) {
  const out = [];
  for (const m of text.matchAll(/(?<![\w$./<-])([A-Za-z_$][\w$]*)(?![\w$>])/g)) {
    const word = m[1];
    if (!/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$|^[a-z][a-z0-9]*[A-Z]\w*$|^[a-z]+(_[a-z0-9]+)+$/.test(word)) continue;
    // "name: Type" and "name?: Type" in a type description name a parameter
    if (/^\??:/.test(text.slice(m.index + word.length))) continue;
    out.push(word);
  }
  return out;
}

/**
 * Names and sync paths of the comments that the code does not have.
 * @param {{ place: string, text: string }[]} comments
 * @param {string} code all code without comments
 * @returns {string[]} "name (place)"
 */
export function unknownNames(comments, code) {
  const words = new Set(code.match(/[A-Za-z_$][\w$]*/g));
  const sorted = [...words].sort();
  /** @param {string} name @returns {boolean} does a name of the code start with it? */
  function startsOne(name) {
    return sorted.some((w) => w.startsWith(name) && /^[A-Z_]/.test(w.slice(name.length)));
  }
  // LAYERHOLM_X is read as environment('X') (lib/core/environment.js): the short name counts
  /** @param {string} name @returns {boolean} */
  function known(name) {
    return words.has(name) || words.has(name.replace(/^LAYERHOLM_/, '')) || EXCEPTIONS.has(name) || startsOne(name);
  }
  const out = [];
  for (const { place, text } of comments) {
    if (GONE.test(text)) continue;
    for (const name of namesIn(text)) if (!known(name)) out.push(`${name} (${place})`);
    for (const m of text.matchAll(/\/sync\/[a-z][a-z-]*/g)) if (!code.includes(m[0])) out.push(`${m[0]} (${place})`);
  }
  return [...new Set(out)];
}

/**
 * Add what one tracked file holds: the comments that are asked and the code that counts.
 * @param {string} root
 * @param {string} file
 * @param {{ place: string, text: string }[]} comments
 * @param {string[]} code
 * @returns {void}
 */
function fileRead(root, file, comments, code) {
  const markdown = file.endsWith('.md');
  if (!markdown && !CODE_FILE.test(file)) return;
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  if (markdown) {
    if (!NOT_ASKED.test(file)) comments.push(...backticked(file, text));
    return;
  }
  const parts = split(file, text);
  code.push(...parts.code);
  if (!NOT_ASKED.test(file)) comments.push(...parts.comments.map((c) => ({ place: `${file}:${c.line}`, text: c.text })));
}

/**
 * Comments and code of all tracked files.
 * @param {string} [root] repository
 * @returns {{ comments: { place: string, text: string }[], code: string }|null} null without a git clone
 */
export function repository(root = ROOT) {
  let listed;
  try {
    listed = execFileSync('git', ['-c', 'safe.directory=*', 'ls-files'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; /* copy without .git: the caller skips */ }
  const comments = [], code = [];
  for (const file of listed.split('\n').filter((f) => f && fs.existsSync(path.join(root, f)))) fileRead(root, file, comments, code);
  return { comments, code: code.join('\n') };
}

/**
 * What stands in backticks, with its place. Also used by tools/doc-names.mjs.
 * @param {string} file
 * @param {string} text Markdown
 * @param {RegExp|null} [skip] lines that are not asked
 * @returns {{ place: string, text: string }[]}
 */
export function backticked(file, text, skip = GONE) {
  return text.split('\n').flatMap((line, i) => (skip?.test(line) ? [] : [...line.matchAll(/`([^`\n]+)`/g)].map((m) => ({ place: `${file}:${i + 1}`, text: m[1] }))));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = repository();
  const unknown = found ? unknownNames(found.comments, found.code) : [];
  console.log(unknown.length ? `Not in the code:\n  ${unknown.join('\n  ')}` : 'Comment names: all exist');
  process.exitCode = unknown.length ? 1 : 0;
}
