// Lean XML reader for small files from users (Cura material profiles .xml.fdm_material).
// Deliberately without a DTD: files with <!DOCTYPE …> or <!ENTITY …> are rejected – no external entities (XXE), no
// inflated entities ("Billion Laughs"). Only the five fixed entities and character references (&#…;) are known;
// others stay as text. Elements, attributes, text and CDATA are read, comments and <?…?> skipped,
// namespace prefixes stripped ("cura:setting" → "setting"). No eval, no library.

const MAX_DEPTH = 64;          // nothing nested deeper is a material profile
const MAX_NODES = 50000;      // elements per file
const MAX_CHARS = 0x10ffff;  // highest Unicode code point
const FIXED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// comment | <?…?> | CDATA (1) | end tag (2) | start tag (3, attributes 4, "/" 5) | text (6) | other "<…" (7)
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w.:-]+)\s*>|<([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/y;
const ATTRIBUTE = /(?<![\w.:-])([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** @typedef {{ name: string, attrs: Record<string, string>, children: XmlNode[], text: string }} XmlNode */

/** Error while reading an XML file (the text is meant for users). */
export class XmlError extends Error {}

/**
 * Convert a character reference to a character; invalid ones stay as they are.
 * @param {string} ref e.g. "#x41" or "#65"
 * @param {string} original whole expression "&…;"
 * @returns {string}
 */
function charsOut(ref, original) {
  const code = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
  return Number.isInteger(code) && code > 0 && code <= MAX_CHARS ? String.fromCodePoint(code) : original;
}

/** Resolve fixed entities and character references (no custom entities). @param {string} s @returns {string} */
const entitiesResolve = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
  (m, e) => (e[0] === '#' ? charsOut(e, m) : FIXED_ENTITIES[e] ?? m));

/** Name without namespace prefix. @param {string} name @returns {string} */
const withoutPrefix = (name) => name.replace(/^.*:/, '');

/**
 * Attributes of a start tag.
 * @param {string} text attribute part of the tag
 * @returns {Record<string, string>}
 */
function attributeOut(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of text.matchAll(ATTRIBUTE)) out[withoutPrefix(m[1])] = entitiesResolve(m[2] ?? m[3] ?? '');
  return out;
}

/**
 * Start tag: append a new element to the open one (close it right away for "/>").
 * @param {RegExpExecArray} m match of TOKEN
 * @param {XmlNode[]} stack open elements
 * @returns {void}
 */
function openTag(m, stack) {
  if (stack.length > MAX_DEPTH) throw new XmlError('Die XML-Datei ist zu tief verschachtelt.');
  /** @type {XmlNode} */
  const node = { name: withoutPrefix(m[3]), attrs: attributeOut(m[4] || ''), children: [], text: '' };
  stack[stack.length - 1].children.push(node);
  if (!m[5]) stack.push(node);
}

/**
 * End tag: must match the most recently opened element.
 * @param {string} name name in the end tag
 * @param {XmlNode[]} stack open elements
 * @returns {void}
 */
function closeTag(name, stack) {
  const openNode = stack[stack.length - 1];
  if (stack.length < 2 || openNode.name !== withoutPrefix(name)) throw new XmlError(`Die XML-Datei ist beschädigt (</${name}> passt nicht).`);
  stack.pop();
}

/**
 * Process one match of the tokenizer.
 * @param {RegExpExecArray} m match of TOKEN
 * @param {XmlNode[]} stack open elements
 * @returns {boolean} true = an element was created
 */
function handleTag(m, stack) {
  const openNode = stack[stack.length - 1];
  if (m[7]) throw new XmlError('Die XML-Datei ist beschädigt (unerwartetes „<“).');
  if (m[1] !== undefined) openNode.text += m[1];
  if (m[6] !== undefined) openNode.text += entitiesResolve(m[6]);
  if (m[2]) closeTag(m[2], stack);
  if (!m[3]) return false;
  openTag(m, stack);
  return true;
}

/**
 * Read XML text and return the root element.
 * @param {string} text file content
 * @returns {XmlNode} root element
 * @throws {XmlError} on DOCTYPE/ENTITY, broken structure or files that are too large
 */
export function parseXml(text) {
  const src = String(text).replace(/^﻿/, '');
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(src)) throw new XmlError('Die XML-Datei enthält eine DOCTYPE- oder ENTITY-Angabe. Layerholm liest sie aus Sicherheitsgründen nicht.');
  /** @type {XmlNode} */
  const doc = { name: '#dokument', attrs: {}, children: [], text: '' };
  const stack = [doc];
  const splitter = new RegExp(TOKEN.source, 'y');
  let node = 0;
  while (splitter.lastIndex < src.length) {
    if (handleTag(/** @type {RegExpExecArray} */ (splitter.exec(src)), stack)) node++;
    if (node > MAX_NODES) throw new XmlError('Die XML-Datei hat zu viele Elemente.');
  }
  if (stack.length !== 1) throw new XmlError(`Die XML-Datei ist unvollständig (<${stack[stack.length - 1].name}> nicht geschlossen).`);
  if (doc.children.length !== 1) throw new XmlError('Die Datei ist keine XML-Datei mit genau einem Wurzelelement.');
  return doc.children[0];
}

/**
 * First child element with this name.
 * @param {XmlNode|null|undefined} node
 * @param {string} name without prefix
 * @returns {XmlNode|null}
 */
export const xmlKind = (node, name) => (node ? node.children.find((c) => c.name === name) || null : null);

/**
 * All child elements with this name.
 * @param {XmlNode|null|undefined} node
 * @param {string} name without prefix
 * @returns {XmlNode[]}
 */
export const xmlChildren = (node, name) => (node ? node.children.filter((c) => c.name === name) : []);

/** Trimmed text of an element ('' if it is missing). @param {XmlNode|null|undefined} node @returns {string} */
export const xmlText = (node) => (node ? node.text.trim() : '');
