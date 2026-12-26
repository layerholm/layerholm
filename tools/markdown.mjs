// Small Markdown converter for the booklets (G8), without npm packages. The sources of the booklets are in docs/*.md; tools/build-booklets.mjs
// turns them into HTML and PDF. On GitHub the same files read as Markdown.
//
// What it can do:
//   headings (#, ##, ###; "## 4. Title" and "## Anhang. Title" become <h2><span class="nr">4</span>Title</h2>), paragraphs, lists (- and 1., nested
//   with two spaces), tables with |, code blocks with ```, **bold**, *italic*, `code`, [text](target), ![alt](image),
//   raw HTML for everything Markdown does not know (images with a caption, drawings): a line that starts with a block tag
//   runs unchanged up to the next empty line.
// Marks for structure and classes are in HTML comments, so GitHub does not show them:
//   <!--{section .kap #k4}-->  ...  <!--{/section}-->   container with class and anchor (also div, figure)
//   <!--{.lead}-->                                    class or anchor for the next block (paragraph, list, table, heading)
//   <!--{div .tip tight}-->                           "tight": paragraphs inside without <p>, the text stands directly in the container
//   Values with quotation marks: <!--{div .pair style="--qh:85mm"}-->
// Headings get an anchor by the same pattern as on GitHub (slugify), so links in Markdown and in HTML are the same.

/**
 * Anchor of a heading as on GitHub: lower case, without special characters, spaces to hyphens.
 * @param {string} heading text of the heading without leading hash signs
 * @returns {string}
 */
export function slugify(heading) {
  return heading.toLowerCase().replace(/[`*_]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
}

/**
 * Headings of a Markdown text with anchor; duplicate anchors get -1, -2 ... as on GitHub; code blocks do not count.
 * @param {string} text
 * @returns {{ level: number, text: string, anchor: string }[]}
 */
export function headings(text) {
  const seen = new Map();
  let fenced = false;
  const out = [];
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    const m = !fenced && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = slugify(m[2]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ level: m[1].length, text: m[2], anchor: n ? `${base}-${n}` : base });
  }
  return out;
}

/**
 * Mask text for the content of a code area.
 * @param {string} s
 * @returns {string}
 */
export function escapeCode(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Placeholder character for places already converted (code, escapes, images) */
const HOLD = '\u0000';

/**
 * Turn inline Markdown into HTML: code, escapes, images, links, bold and italic. Raw HTML stays.
 * @param {string} text
 * @returns {string}
 */
export function inline(text) {
  const stash = [];
  /** Remember a converted place and replace it by a placeholder. @param {string} html @returns {string} */
  function hold(html) { return `${HOLD}${stash.push(html) - 1}${HOLD}`; }
  let t = text.replace(/`([^`]+)`/g, (m, c) => hold(`<code>${escapeCode(c)}</code>`));
  t = t.replace(/\\([\\`*[\]])/g, (m, c) => hold(c));
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => hold(`<img src="${src}" alt="${alt}">`));
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => `<a href="${href}">${label}</a>`);
  t = t.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<b>$1</b>').replace(/(?<![*\w])\*(?=\S)(.+?)(?<=\S)\*(?![*\w])/g, '<i>$1</i>');
  return t.replace(new RegExp(`${HOLD}(\\d+)${HOLD}`, 'g'), (m, n) => stash[Number(n)]);
}

/**
 * Turn attributes from a specification like `.kap #k4 style="x:1"` into an HTML attribute piece.
 * @param {string} spec
 * @returns {string} e.g. ` class="kap" id="k4" style="x:1"` (empty when there is nothing)
 */
function attributes(spec) {
  const classes = [], extra = [];
  let id = '';
  for (const [, cls, anchor, key, value] of spec.matchAll(/\.([\w-]+)|#([^\s"]+)|([\w-]+)="([^"]*)"/g)) {
    if (cls) classes.push(cls);
    else if (anchor) id = anchor;
    else extra.push(`${key}="${value}"`);
  }
  return [classes.length ? `class="${classes.join(' ')}"` : '', id ? `id="${id}"` : '', ...extra].filter(Boolean).map((a) => ` ${a}`).join('');
}

/**
 * @typedef {{ lines: string[], i: number, pending: string, stack: boolean[], slugs: Map<string, number> }} Reader (stack: per open container, whether it is "tight")
 */

/** Block tags where a line counts as raw HTML (up to the next empty line) */
const RAW_TAGS = 'div|section|figure|figcaption|table|thead|tbody|tr|td|th|svg|ul|ol|li|pre|style|hr|nav|header|footer|small|p|h[1-6]|img|dl|details|summary';
const RAW_START = new RegExp(`^</?(${RAW_TAGS})\\b`, 'i');
/** A comment that is not a mark counts as raw HTML as well */
const RAW_COMMENT = /^<!--(?!\{)/;
/** Start of a list item */
const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;

/**
 * Mark `<!--{...}-->`: open or close a container or remember attributes for the next block.
 * @param {Reader} st
 * @returns {string|null} HTML or null when the line is not a mark
 */
function marker(st) {
  const m = /^<!--\{(\/?)(?:([a-z][\w-]*)(?![\w-]*=))?\s*([^}]*)\}-->\s*$/.exec(st.lines[st.i]);
  if (!m) return null;
  const [, closing, tag, spec] = m;
  st.i++;
  if (closing) { st.stack.pop(); return `</${tag}>`; }
  if (!tag) { st.pending = `${st.pending} ${spec}`; return ''; }
  st.stack.push(/(^|\s)tight(\s|$)/.test(spec));
  return `<${tag}${attributes(spec)}>`;
}

/**
 * Raw HTML: lines unchanged up to the next empty line.
 * @param {Reader} st
 * @returns {string|null}
 */
function rawHtml(st) {
  const first = st.lines[st.i].trim();
  if (!RAW_START.test(first) && !RAW_COMMENT.test(first)) return null;
  const out = [];
  while (st.i < st.lines.length && st.lines[st.i].trim()) out.push(st.lines[st.i++]);
  return out.join('\n');
}

/**
 * Heading. "## 4. Title" carries the number in <span class="nr">; every heading gets an anchor.
 * @param {Reader} st
 * @returns {string|null}
 */
function heading(st) {
  const m = /^(#{1,6})\s+(.*?)\s*$/.exec(st.lines[st.i]);
  if (!m) return null;
  st.i++;
  const number = /^(\d+|Anhang)\.\s+(.*)$/.exec(m[2]);
  const base = slugify(m[2]);
  const n = st.slugs.get(base) ?? 0;
  st.slugs.set(base, n + 1);
  const spec = `#${n ? `${base}-${n}` : base} ${st.pending}`;
  st.pending = '';
  const level = m[1].length;
  const body = number ? `<span class="nr">${number[1]}</span>${inline(number[2])}` : inline(m[2]);
  return `<h${level}${attributes(spec)}>${body}</h${level}>`;
}

/**
 * Code block with ```: the content is masked and taken over unchanged.
 * @param {Reader} st
 * @returns {string|null}
 */
function fence(st) {
  if (!/^```/.test(st.lines[st.i])) return null;
  st.i++;
  const out = [];
  while (st.i < st.lines.length && !/^```/.test(st.lines[st.i])) out.push(st.lines[st.i++]);
  st.i++;
  const spec = attributes(st.pending);
  st.pending = '';
  return `<pre${spec}>${escapeCode(out.join('\n'))}</pre>`;
}

/**
 * Put the first line of only head cells into <thead> (also in tables that stand as HTML in the text): only then does the print repeat it on every page.
 * @param {string} html
 * @returns {string}
 */
export function headRows(html) {
  const cell = '\\s*<th\\b[^>]*>(?:(?!<\\/tr>)[\\s\\S])*?<\\/th>';
  return html.replace(new RegExp(`(<table\\b[^>]*>\\s*)(<tr>(?:${cell})+\\s*<\\/tr>)`, 'g'), '$1<thead>\n$2\n</thead>');
}

/**
 * Cells of a table row `| a | b |` (escaped | stay in the text).
 * @param {string} line
 * @returns {string[]}
 */
function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/**
 * One table row as HTML.
 * @param {string} line
 * @param {boolean} header header row (th instead of td)
 * @returns {string}
 */
function tableRow(line, header) {
  const tag = header ? 'th' : 'td';
  return `<tr>${cells(line).map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
}

/**
 * Table: first line is the head when `|---|---|` stands below.
 * @param {Reader} st
 * @returns {string|null}
 */
function table(st) {
  if (!st.lines[st.i].startsWith('|')) return null;
  const rows = [];
  while (st.i < st.lines.length && st.lines[st.i].startsWith('|')) rows.push(st.lines[st.i++]);
  const head = rows.length > 1 && /^\|[\s|:-]+\|?$/.test(rows[1]);
  const html = rows.filter((r, k) => !(head && k === 1)).map((r, k) => tableRow(r, head && !k));
  const spec = attributes(st.pending);
  st.pending = '';
  // head line in <thead>: only then does the print repeat it on every page of a long table (ad12-2)
  const body = head ? `<thead>\n${html[0]}\n</thead>\n<tbody>\n${html.slice(1).join('\n')}\n</tbody>` : html.join('\n');
  return `<table${spec}>\n${body}\n</table>`;
}

/**
 * List from the current line, nested by indentation.
 * @param {Reader} st
 * @param {number} indent indentation of the list
 * @returns {string}
 */
function listAt(st, indent) {
  const tag = /^\s*\d/.test(st.lines[st.i]) ? 'ol' : 'ul';
  const spec = indent ? '' : attributes(st.pending);
  if (!indent) st.pending = '';
  const items = [];
  while (st.i < st.lines.length) {
    const m = ITEM.exec(st.lines[st.i]);
    if (!m || m[1].length !== indent) break;
    items.push(listItem(st, indent, m[m.length - 1]));
  }
  return `<${tag}${spec}>\n${items.join('\n')}\n</${tag}>`;
}

/**
 * One list item with following lines and a nested list.
 * @param {Reader} st
 * @param {number} indent
 * @param {string} first text of the first line
 * @returns {string}
 */
function listItem(st, indent, first) {
  st.i++;
  let text = first, nested = '';
  while (st.i < st.lines.length && st.lines[st.i].trim()) {
    const m = ITEM.exec(st.lines[st.i]);
    if (m && m[1].length > indent) nested += listAt(st, m[1].length);
    else if (m || /^\S/.test(st.lines[st.i])) break;
    else text += ` ${st.lines[st.i++].trim()}`;
  }
  return `<li>${inline(text)}${nested ? `\n${nested}\n` : ''}</li>`;
}

/**
 * Paragraph: lines up to the next empty line or the next block.
 * @param {Reader} st
 * @returns {string}
 */
function paragraph(st) {
  const out = [];
  while (st.i < st.lines.length && st.lines[st.i].trim() && !/^(#{1,6}\s|```|\||<!--\{)/.test(st.lines[st.i]) && !(out.length && ITEM.test(st.lines[st.i]))) {
    out.push(st.lines[st.i++].trim());
  }
  const spec = attributes(st.pending);
  st.pending = '';
  const text = inline(out.join(' '));
  return st.stack[st.stack.length - 1] && !spec ? text : `<p${spec}>${text}</p>`;
}

/**
 * List when the line is a list item.
 * @param {Reader} st
 * @returns {string|null}
 */
function list(st) {
  const m = ITEM.exec(st.lines[st.i]);
  return m ? listAt(st, m[1].length) : null;
}

/**
 * Read the next block and return it as HTML.
 * @param {Reader} st
 * @returns {string}
 */
function nextBlock(st) {
  for (const read of [marker, rawHtml, heading, fence, table, list]) {
    const html = read(st);
    if (html !== null) return html;
  }
  return paragraph(st);
}

/**
 * Convert the Markdown of the booklets into HTML (only the content, without <html> and <head>).
 * @param {string} md
 * @returns {string}
 */
export function renderMarkdown(md) {
  /** @type {Reader} */
  const st = { lines: md.replace(/\r\n/g, '\n').split('\n'), i: 0, pending: '', stack: [], slugs: new Map() };
  const out = [];
  while (st.i < st.lines.length) {
    if (!st.lines[st.i].trim()) { st.i++; continue; }
    const html = nextBlock(st);
    if (html !== '') out.push(html);
  }
  return `${headRows(out.join('\n'))}\n`;
}
