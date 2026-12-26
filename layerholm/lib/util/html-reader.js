// Read foreign HTML (shop pages, search results) without crafted pages stalling the app (audit run 5, A2-03):
// patterns like /<meta[^>]+…[^>]+content=…/ or /<script[\s\S]*?<\/script>/ run quadratically
// or cubically with many open tags – a 27 KB page took 6 s, every 30 minutes during the price fetch. Here we only search with indexOf,
// each position at most once; a tag without ">" or a block without an end tag ends the search.

/** maximum length of a single tag (longer ones are read truncated) */
const TAG_MAX = 4000;
/** a search returns at most this many tags */
const TAGS_MAX = 20000;

/**
 * Lower case for A–Z only: same length as the original so positions match (toLowerCase can lengthen characters).
 * @param {string} s
 * @returns {string}
 */
const small = (s) => s.replace(/[A-Z]+/g, (t) => t.toLowerCase());

/**
 * All opening tags "<name …>" (empty name = all tags) as text, in order.
 * @param {string} html
 * @param {string} name tag name in lower case, e.g. 'meta'
 * @returns {string[]}
 */
export function tagsFrom(html, name) {
  const lower = small(html), on = `<${name}`, out = [];
  let i = 0;
  while (out.length < TAGS_MAX) {
    const a = lower.indexOf(on, i);
    if (a < 0) break;
    // "<metadata" is not "<meta" – check before searching for ">", otherwise the search would run to the end again and again with many such places
    if (name && !/[\s/>]/.test(lower[a + on.length] || '')) { i = a + on.length; continue; }
    const e = lower.indexOf('>', a);
    if (e < 0) break;
    out.push(html.slice(a, Math.min(e + 1, a + TAG_MAX)));
    i = e + 1;
  }
  return out;
}

/**
 * Value of an attribute in a tag (in "…" or '…').
 * @param {string} tag text of a tag from tagsFrom
 * @param {string} name attribute name
 * @returns {string|null}
 */
export function attrFrom(tag, name) {
  const m = new RegExp(`[\\s<]${name.replace(/[^\w:-]/g, '')}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[1] ?? m[2]) : null;
}

/**
 * All blocks <name ...>...</name>: tag and content. A block without a closing tag ends the search.
 * @param {string} html
 * @param {string} name tag name in lower case
 * @returns {Array<{ tag: string, content: string, start: number, end: number }>} end = position after the closing tag
 */
export function blocksFrom(html, name) {
  const lower = small(html), on = `<${name}`, closeTag = `</${name}`, out = [];
  let i = 0;
  while (out.length < TAGS_MAX) {
    const a = lower.indexOf(on, i);
    if (a < 0) break;
    if (!/[\s/>]/.test(lower[a + on.length] || '')) { i = a + on.length; continue; }
    const tagEnd = lower.indexOf('>', a), z = tagEnd < 0 ? -1 : lower.indexOf(closeTag, tagEnd);
    const zEnd = z < 0 ? -1 : lower.indexOf('>', z);
    if (zEnd < 0) break;
    out.push({ tag: html.slice(a, tagEnd + 1), content: html.slice(tagEnd + 1, z), start: a, end: zEnd + 1 });
    i = zEnd + 1;
  }
  return out;
}

/**
 * Replace blocks (e.g. script, style) with a space.
 * @param {string} html
 * @param {string[]} names tag names in lower case
 * @returns {string}
 */
export function withoutBlocks(html, names) {
  let s = html;
  for (const name of names) {
    let out = '', i = 0;
    for (const b of blocksFrom(s, name)) { out += `${s.slice(i, b.start)} `; i = b.end; }
    s = out + s.slice(i);
  }
  return s;
}

/**
 * Remove all tags (replaces /<[^<>]+>/g, which ran quadratically with many "<" without ">"). A "<" without a following ">" stays.
 * @param {string} html
 * @param {string} [replacement] instead of each tag
 * @returns {string}
 */
export function withoutTags(html, replacement = ' ') {
  let out = '', i = 0;
  for (;;) {
    const a = html.indexOf('<', i), e = a < 0 ? -1 : html.indexOf('>', a + 1);
    if (e < 0) return out + html.slice(i);
    out += html.slice(i, a) + (e > a + 1 ? replacement : '<>');
    i = e + 1;
  }
}
