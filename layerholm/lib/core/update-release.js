// Update check, the pure part: compare version numbers and read a GitHub release (releases/latest). Everything in the answer is
// foreign text: sizes are limited, links count only if they lie on the project page, and the release notes are reduced to at most
// six plain list items (bold stays as **…**). The browser escapes the items before it shows them.
// Convention for release texts (docs/operations-and-packages.md): section „## Kurz gesagt“ with at most six list items.

import { cutText } from '../../shared/cut-text.js';
const TAG_MAX = 40;
const BODY_MAX_CHARS = 64 * 1024;
const LINE_MAX_CHARS = 600;
const ITEM_MAX_CHARS = 200;
/** Most list items the window shows */
export const NOTES_MAX = 6;
const PLACES = 2;
const MONTHS = 12, MONTH_DAYS = 31;
/** Groups of month, day and number of the day in TAG_PATTERN */
const TAG_MONTH = 3, TAG_DAY = 4;
/** Length of JJJJ-MM-TT */
const DATE_CHARS = 10;
/** Length of an HTML comment end */
const COMMENT_END = '-->';
/** A release tag: v2026.12.22 or 2026-12-22, a later release of the same day adds -2, -3 … Anything else (-rc1, -beta) is ignored */
const TAG_PATTERN = /^v?(\d{4})([.-])(\d{1,2})\2(\d{1,2})(?:-(\d{1,3}))?$/;
const VERSION_PATTERN = /(\d{4})[-.](\d{1,2})[-.](\d{1,2})(?:-(\d{1,3}))?/;
/** Version built from a clone or a source ZIP (lib/core/version.js); place of the number of the day in versionParts */
const FROM_SOURCE = /\((?:Git|Quelltext) /, DAY_NUMBER = 3;

/**
 * Parts of a version („2026-12-07-2 (abc1234)“) or release name („v2026.12.07“): year, month, day, number of that day (1 without).
 * @param {unknown} text
 * @returns {number[]|null} null = no date in the text
 */
export function versionParts(text) {
  const m = VERSION_PATTERN.exec(String(text || ''));
  if (!m) return null;
  const [, year, month, day, nr] = m;
  return [year, month, day, nr || 1].map(Number);
}

/** Date of a version as JJJJ-MM-TT (null without one). @param {unknown} text @returns {string|null} */
export function versionsDate(text) {
  const p = versionParts(text);
  if (!p) return null;
  const [year, month, day] = p;
  return `${year}-${String(month).padStart(PLACES, '0')}-${String(day).padStart(PLACES, '0')}`;
}

/**
 * Is the release newer than the running version? Only if both have a date (never a false alarm, e.g. „Entwicklung“). A version built from source
 * („(Git …“, „(Quelltext …“, lib/core/version.js) has no number of the day: there only a release of a later day counts.
 * @param {unknown} tag name of the release
 * @param {unknown} running running version
 * @returns {boolean}
 */
export function isNew(tag, running) {
  const a = versionParts(tag), b = versionParts(running);
  if (!a || !b) return false;
  if (FROM_SOURCE.test(String(running))) b[DAY_NUMBER] = a[DAY_NUMBER];
  const first = a.findIndex((n, i) => n !== b[i]);
  return first >= 0 && a[first] > b[first];
}

/** Is it a release tag with a possible date? @param {unknown} tag @returns {boolean} */
export function tagValid(tag) {
  const m = typeof tag === 'string' && tag.length <= TAG_MAX ? TAG_PATTERN.exec(tag) : null;
  if (!m) return false;
  const month = Number(m[TAG_MONTH]), day = Number(m[TAG_DAY]);
  return month >= 1 && month <= MONTHS && day >= 1 && day <= MONTH_DAYS;
}

/** Characters that never belong into a line: control characters, direction overrides, zero width. */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/**
 * One list item of the notes as plain text: no HTML, no images, links only as their words, no addresses; **bold** stays.
 * @param {string} line
 * @returns {string} '' if nothing is left
 */
export function noteClean(line) {
  let text = line.replace(INVISIBLE, ' ')
    .replace(/!\[[^\][]*\]\((?:[^()]|\([^()]*\))*\)/g, '')
    .replace(/\[([^\][]*)\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\][]*\])/g, '$1')
    .replace(/<[^<>]*>/g, '')
    .replace(/\b(?:(?:https?|ftp|file):\/\/|www\.|(?:mailto|javascript|data):)\S*/gi, '')
    .replace(/`/g, '').replace(/__/g, '**')
    .replace(/\s+/g, ' ').trim();
  if (text.length > ITEM_MAX_CHARS) text = `${cutText(text, ITEM_MAX_CHARS - 1).trimEnd()}…`;
  if ((text.split('**').length - 1) % 2) text = text.replaceAll('**', '');
  return /[\p{L}\p{N}]/u.test(text) ? text : '';
}

/**
 * The lines of the body without HTML comments and code blocks.
 * @param {string} body
 * @returns {string[]}
 */
function visibleLines(body) {
  const text = body.slice(0, BODY_MAX_CHARS).split('<!--')
    .map((part, i) => (i === 0 ? part : part.includes(COMMENT_END) ? part.slice(part.indexOf(COMMENT_END) + COMMENT_END.length) : '')).join('');
  let fenced = false;
  return text.split(/\r\n|\r|\n/).map((line) => cutText(line, LINE_MAX_CHARS)).filter((line) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return false; }
    return !fenced;
  });
}

/**
 * The list items of some lines (nested items and continuation lines join their item).
 * @param {string[]} lines
 * @returns {string[]} at most NOTES_MAX cleaned items
 */
function listItems(lines) {
  const items = [];
  let open = false;
  for (const line of lines) {
    const top = /^ {0,1}(?:[-*+]|\d{1,2}[.)])\s+(.*)$/.exec(line);
    if (top) items.push(top[1]);
    else if (open && /^\s{2,}(?![-*+]\s|\d{1,2}[.)]\s)\S/.test(line)) items[items.length - 1] += ` ${line.trim()}`;
    else if (!/^\s{2,}/.test(line)) { open = false; continue; }
    open = items.length > 0;
  }
  return items.map(noteClean).filter(Boolean).slice(0, NOTES_MAX);
}

/**
 * What is new according to the release text: the items of „## Kurz gesagt“ if there is such a section, else the first items.
 * @param {unknown} body text of the release
 * @returns {string[]} at most six items, possibly none
 */
export function notesExtract(body) {
  const lines = visibleLines(typeof body === 'string' ? body : '');
  const start = lines.findIndex((l) => /^#{1,6}\s*Kurz gesagt\s*:?\s*#*\s*$/i.test(l));
  if (start < 0) return listItems(lines);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,6}\s/.test(l));
  return listItems(end < 0 ? rest : rest.slice(0, end));
}

/**
 * A file of the release by name, only with its download address on the project page.
 * @param {any[]} files assets of the answer
 * @param {RegExp} name
 * @param {string} repo project page
 * @returns {any}
 */
function asset(files, name, repo) {
  return files.find((x) => x && name.test(String(x.name || '')) && typeof x.browser_download_url === 'string'
    && x.browser_download_url.startsWith(`${repo}/releases/download/`));
}

/**
 * Read what is needed from the GitHub answer (releases/latest). Drafts, pre-releases and unreadable answers give null.
 * @param {unknown} answer
 * @param {string} repo project page
 * @returns {{ tag: string, url: string, setup: string, setup_signed: boolean, package: boolean, signed: boolean, sha256: string, published: string, notes: string[] }|null}
 */
export function releaseRead(answer, repo) {
  const a = /** @type {Record<string, any>|null} */ (answer && typeof answer === 'object' ? answer : null);
  if (!a || a.draft || a.prerelease || !tagValid(a.tag_name)) return null;
  const tag = String(a.tag_name);
  const url = typeof a.html_url === 'string' && /^[\w./:%+-]+$/.test(a.html_url) && a.html_url.startsWith(`${repo}/releases/`)
    ? a.html_url : `${repo}/releases/latest`;
  const files = Array.isArray(a.assets) ? a.assets : [];
  const setup = asset(files, /Setup\.exe$/i, repo), pack = asset(files, /^layerholm\.tar\.gz$/, repo);
  // what the update helper needs to check the package, on Windows the setup
  const signed = !!(pack && asset(files, /^layerholm-release\.txt$/, repo) && asset(files, /^layerholm-release\.txt\.sig$/, repo));
  const setupSigned = !!(setup?.name === 'Layerholm-Setup.exe' && asset(files, /^layerholm-setup\.txt$/, repo) && asset(files, /^layerholm-setup\.txt\.sig$/, repo));
  const sha = /^sha256:([0-9a-f]{64})$/.exec(String((pack && pack.digest) || ''));
  return { tag, url, setup: setup ? setup.browser_download_url : '', setup_signed: setupSigned, package: !!pack, signed, sha256: sha ? sha[1] : '',
    published: versionsDate(String(a.published_at || '').slice(0, DATE_CHARS)) || '', notes: notesExtract(a.body) };
}
