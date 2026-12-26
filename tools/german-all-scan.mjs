// Extraction engine of tools/german-all.mjs: finds German names in one file and sorts them into the categories of the inventory.
//   A identifiers   B object keys, `.name` accesses, JSON keys   C stored values (one-word strings, SQL words)   D wire, MCP, Home Assistant, firmware
//   E routes   F file names (scanPath)   G CSS classes, ids, data attributes   H environment variables, config keys, script switches
//   I log fields   J = A..I inside test files   K German comment lines (counted per line, not per name)
// One position in the file is counted once, in the category with the highest priority.
import { segments } from './js-segments.mjs';
import { xmlComments, psBlockComments, docstrings, batchComments, issComments } from './german-all-comments.mjs';
import { germanKind, germanLine, nameParts } from './german-all-words.mjs';
import { affixHits } from './german-all-affix.mjs';

/** Priority of a category when two rules claim the same position. */
const PRIORITY = { A: 1, B: 2, C: 3, E: 4, H: 5, G: 6, I: 7 };
const IDENT = /[A-Za-z_$äöüÄÖÜ][\w$äöüßÄÖÜ]*/g;
const SQL_WORD = /\b(?:select|insert|update|delete|create|alter|drop|pragma)\b[\s\S]*\b(?:from|into|table|set|values|where|index|trigger|view)\b/i;
const FILE_EXTENSION = /\.(?:m?js|json|css|html|png|svg|jpg|tsv|csv|md|pdf|txt|sh|ps1|py|db|pem|ya?ml)$/;
/** Files that carry the wire, MCP tools, Home Assistant options or the firmware: their names count as category D. */
const WIRE_FILE = /(?:^|\/)(?:gateway-client|gateway-sync|sync-[^/]*|[^/]*wire[^/]*|mcp)\.m?js$|^scale\/firmware\/|^homeassistant\/.*config\.ya?ml$/;
const TEST_FILE = /^tests\/|\.test\.m?js$/;
const LEGACY_FILE = /(?:^|\/)legacy\//;
const LEGACY_TEST = /(?:alias|rollback|legacy)[^/]*(?:\.test\.m?js|-test\.m?js)$/;
const LEGACY_MARK = /^\/\/ german-all: allow legacy names\b/m;
/** Source files that are legacy data in code form (the table of old German stored values); they count only with the marker line. */
const LEGACY_SOURCE = new Set(['layerholm/lib/db/values-migration.js']);
/** Markdown files for users: they stay German. */
const USER_DOC = new RegExp(String.raw`(?:^|\/)(?:handbook|setup|introduction|quickstart|INSTALLATION|CHANGELOG|DOCS|BUILD|README`
  + String.raw`|SECURITY|THIRD-PARTY|HTTPS-GUIDE|LICENSE)\.md$|^docs\/legal\/|^booklets\/`);

/**
 * Line number (from 1) of a position.
 * @param {number[]} starts line start offsets
 * @param {number} pos position
 * @returns {number}
 */
function lineOf(starts, pos) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

/**
 * Start offsets of all lines of a text.
 * @param {string} text file text
 * @returns {number[]}
 */
function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

/** Groups of the alternative patterns that can hold a name. */
const NAME_GROUPS = [1, 2, 3];

/**
 * First group of a regex match that took part (the name of an alternative pattern).
 * @param {RegExpMatchArray} m match
 * @returns {string}
 */
function firstGroup(m) {
  return NAME_GROUPS.map((i) => m[i]).find((g) => g !== undefined);
}

/** JSDoc tags that can carry a type in braces; the ones in group 2 also name a parameter, property or type. */
const DOC_TAG = /@(?:(typedef|callback|param|property|prop|template)|returns?|type|this|throws|augments)\b[ \t]*/g;
/** The name behind a tag or its type, also in the form `[name=default]`. */
const DOC_NAME = /^[ \t]*\[?[A-Za-z_$][\w$.]*/;

/**
 * A JSDoc comment without type braces and declared names (both are counted as identifiers, they are no prose). Line breaks stay.
 * @param {string} text comment text
 * @returns {string}
 */
function withoutDocNames(text) {
  if (!text.startsWith('/**')) return text;
  const out = [...text];
  /** Blank a range, line breaks stay. @param {number} from @param {number} to @returns {void} */
  const blank = (from, to) => { for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' '; };
  for (const tag of text.matchAll(DOC_TAG)) {
    let at = tag.index + tag[0].length;
    if (text[at] === '{') {
      const end = Math.min(braceEnd(text, at) + 1, text.length);
      blank(at, end);
      at = end;
    }
    const name = tag[1] && DOC_NAME.exec(text.slice(at, at + JSDOC_NAME_LOOKAHEAD));
    if (name) blank(at, at + name[0].length);
  }
  return out.join('');
}

/**
 * Count the lines of a comment and remember the German ones by line number.
 * @param {number[]} starts line start offsets
 * @param {Set<number>} german line numbers of German comment lines
 * @param {string} body comment text
 * @param {number} pos position of the comment
 * @returns {number} number of non-empty comment lines
 */
function countComment(starts, german, body, pos) {
  let count = 0;
  withoutDocNames(body).split('\n').forEach((l, i) => {
    const clean = l.replace(/^\s*(?:\/\*+|\*+\/?|\/\/+|<?#+|<!--|-->)\s?/, '').replace(/\*\/\s*$/, '').trim();
    if (!clean) return;
    count++;
    if (germanLine(clean)) german.add(lineOf(starts, pos) + i);
  });
  return count;
}

/**
 * Records a German piece of a name (affix rules); a hit of the word rules at the same place wins.
 * @param {Map<number, object>} found hits by position
 * @param {number[]} starts line start offsets
 * @returns {(name: string, pos: number) => void}
 */
const pieceInto = (found, starts) => (name, pos) => { if (!found.has(pos)) found.set(pos, { cat: 'F', name, line: lineOf(starts, pos), suspect: false }); };

/**
 * Collector of hits: one position, one hit, highest priority wins.
 * @param {string} text file text
 * @returns {{ add: (name: string, pos: number, cat: string) => void, hits: () => object[], comment: (text: string, pos: number) => void, comments: () => object }}
 */
function collector(text) {
  const starts = lineStarts(text), found = new Map(), german = new Set();
  let total = 0;
  /**
   * Record a hit when the name is German and no rule of higher priority claimed the position.
   * @param {string} name name found
   * @param {number} pos position in the file
   * @param {string} cat category
   * @returns {void}
   */
  const add = (name, pos, cat) => {
    const kind = germanKind(name);
    if (!kind) return;
    const old = found.get(pos);
    if (!old || PRIORITY[cat] > PRIORITY[old.cat]) found.set(pos, { cat, name, line: lineOf(starts, pos), suspect: kind === 'suspect' });
  };
  /**
   * Count the lines of a comment: German lines are remembered by line number.
   * @param {string} body comment text
   * @param {number} pos position of the comment
   * @returns {void}
   */
  const comment = (body, pos) => { total += countComment(starts, german, body, pos); };
  return { add, piece: pieceInto(found, starts), hits: () => [...found.values()], comment, comments: () => ({ german: [...german], total }) };
}

/**
 * Add the German parts of a space separated list of names (class lists) at their positions.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} list names separated by spaces
 * @param {number} base position of the list start
 * @param {string} cat category
 * @returns {void}
 */
function addList(c, list, base, cat) {
  for (const m of list.matchAll(/[^\s'"`${}]+/g)) if (!/[$(){}]/.test(m[0])) c.add(m[0], base + m.index, cat);
}

/**
 * Names inside a CSS selector text (classes, ids, data attributes).
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} sel selector text
 * @param {number} base position of the text start
 * @returns {void}
 */
function addSelector(c, sel, base) {
  for (const m of sel.matchAll(/\[data-[\w-]+[~|^$*]?=["']?([a-z_][\w-]*)/g)) c.add(m[1], base + m.index + m[0].lastIndexOf(m[1]), 'C');
  for (const m of sel.matchAll(/[.#]([A-Za-z_][\w-]*)|\[data-([\w-]+)|\[(?:class|id)[~|^$*]?=["']?([\w-]+)/g)) {
    const g = firstGroup(m);
    c.add(g, base + m.index + m[0].indexOf(g), 'G');
  }
}

/** Attribute rules for markup text (HTML files, HTML strings and templates in scripts): [regex, how to read group 1]. */
const MARKUP = [[/\sclass(?:Name)?=\\?["']([^"'\\]*)/g, 'list'], [/\sid=\\?["']([\w\-${}.]+)/g, 'list'], [/\sdata-([a-z][\w-]*)/g, 'name'],
  [/\sfor=\\?["']([\w-]+)/g, 'list'], [/\sname=\\?["']([\w\-.]+)\\?["']/g, 'list'], [/\s(?:value|data-[a-z][\w-]*)=\\?["']([a-z_][a-z0-9_\-]*)\\?["']/g, 'value']];

/**
 * Class, id and data attributes inside markup text.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text markup text
 * @param {number} base position of the text start
 * @returns {void}
 */
function addMarkup(c, text, base) {
  const found = MARKUP.flatMap(([re, how]) => [...text.matchAll(new RegExp(re.source, 'gd'))].map((m) => ({ m, how })));
  for (const { m, how } of found) {
    const from = base + m.indices[1][0];
    if (how === 'list') addList(c, m[1], from, 'G'); else c.add(m[1], from, how === 'value' ? 'C' : 'G');
  }
}

/**
 * Names that scripts use for the page: classList, getElementById, querySelector, dataset, process.env and log fields.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} src script text
 * @param {number} base position of the script in the file
 * @returns {void}
 */
function addScriptContexts(c, src, base) {
  const rules = [
    [/\.dataset\.([A-Za-z]\w*)/gd, 1, 'G'], [/\bdataset\[\s*['"]([\w-]+)/gd, 1, 'G'], [/getElementById\(\s*['"`]([\w-]+)/gd, 1, 'G'],
    [/\benv\.([A-Za-z_]\w*)/gd, 1, 'H'], [/\benv\[\s*['"]([A-Za-z_]\w*)/gd, 1, 'H'],
    [/classList\.(?:add|remove|toggle|contains|replace)\(([^)]*)\)/gd, 1, 'list'], [/\.className\s*[+]?=\s*['"`]([^'"`]*)/gd, 1, 'list'],
    [/(?:querySelector(?:All)?|closest|matches)\(\s*['"`]([^'"`]*)/gd, 1, 'selector'], [/(?<![\w$])\$\$?\(\s*['"`]([^'"`]*)/gd, 1, 'selector'],
    [/\blog\w*\(\s*['"`][^'"`]*['"`]\s*,\s*\{([^{}]*)\}/gd, 1, 'logfields'],
  ];
  for (const [re, group, how] of rules) for (const m of src.matchAll(re)) contextHit(c, m, group, how, base);
}

/**
 * One match of a script context rule.
 * @param {ReturnType<typeof collector>} c collector
 * @param {RegExpMatchArray} m match (with indices)
 * @param {number} group group that holds the names
 * @param {string} how how to read the group
 * @param {number} base position of the script in the file
 * @returns {void}
 */
function contextHit(c, m, group, how, base) {
  const from = base + m.indices[group][0], text = m[group];
  if (how === 'selector') addSelector(c, text, from);
  else if (how === 'list') addList(c, text.replace(/['"`,]/g, ' '), from, 'G');
  else if (how === 'logfields') for (const f of text.matchAll(IDENT)) c.add(f[0], from + f.index, 'I');
  else c.add(text, from, how);
}

/** What follows the SQL keyword ALTER. */
const SQL_AFTER_KEYWORD = /^\s+TABLE\b/;

/**
 * Names in a SQL text: every word that is not a quoted free text.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} sql SQL text
 * @param {number} base position of the text start
 * @returns {void}
 */
function addSql(c, sql, base) {
  for (const m of sql.matchAll(IDENT)) {
    if (m[0] === 'ALTER' && SQL_AFTER_KEYWORD.test(sql.slice(m.index + m[0].length))) continue; // the SQL keyword, not the German word
    c.add(m[0], base + m.index, 'C');
  }
}

/** A path, hash address or query without a leading slash ("wishes/", "#settings?g=ki", "api/stats?period="): no whitespace, no file name. */
const ADDRESS = /^(?:#|\?|&)?[a-z][\w-]*(?:[/?&=][\w\-.]*)+$|^[?&][a-z][\w-]*=?$/;
/** Media types look like paths. */
const MEDIA_TYPE = /^(?:text|application|image|audio|video|multipart|font|model|message)\//;
/** Is the string an address? @param {string} body text of a string @returns {boolean} */
const isAddress = (body) => ADDRESS.test(body) && !FILE_EXTENSION.test(body) && !MEDIA_TYPE.test(body);

/**
 * The words of an address, category E. Addresses of other sites ("https://…") are not ours: their path words are not checked.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} body address text
 * @param {number} base position of the text start
 * @returns {void}
 */
function addAddress(c, body, base) {
  for (const m of body.matchAll(/[A-Za-z][\w-]*/g)) c.add(m[0], base + m.index, 'E');
}

/**
 * The static parts of a template literal that are addresses (`wishes/${id}/question`); markup and text are not looked at here.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text template segment as written
 * @param {number} base position of the segment
 * @returns {void}
 */
function addTemplateAddress(c, text, base) {
  const lead = /^[`}]/.test(text) ? 1 : 0;
  const inner = text.slice(lead).replace(/(?:`|\$\{)$/, '');
  if (inner && !/[\s<>"']|:\/\//.test(inner) && /[/?&=]/.test(inner) && !MEDIA_TYPE.test(inner)) addAddress(c, inner, base + lead);
}

/**
 * Judge the text of one string literal: route, SQL, switch or one-word value. Free text (spaces, capitals) is visible text and not looked at.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} body text between the quotes
 * @param {number} base position of the text start
 * @param {boolean} isKey true when a colon follows the string (an object key)
 * @returns {void}
 */
function addString(c, body, base, isKey) {
  if (SQL_WORD.test(body) && body.length > MIN_SQL_LENGTH) return addSql(c, body, base);
  if (/^\/[a-z][\w-]*(?:\/|$)/i.test(body) && !/\s/.test(body) && !FILE_EXTENSION.test(body)) {
    for (const m of body.matchAll(/[A-Za-z][\w-]*/g)) c.add(m[0], base + m.index, 'E');
    return;
  }
  if (isAddress(body)) return addAddress(c, body, base);
  if (/^--[a-z][\w-]*$/.test(body)) return c.add(body.slice(2), base + 2, 'H');
  if (/^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(body)) return c.add(body, base, isKey ? 'B' : 'C'); // camelCase key or value ("setSubOpen")
  if (/^[a-z_][a-z0-9_.\-:]*$/.test(body) && !/^node:/.test(body)) c.add(body, base, isKey ? 'B' : 'C');
  else if (/^X(?:-[A-Z][A-Za-z0-9]*)+$/.test(body)) c.add(body, base, 'B'); // custom HTTP header names such as "X-Druckbar"
}

/** `listen(` or `listen = (…)`: the English verb (a method or a function), never the German word for lists, which is not callable. */
const CALLED_AFTER = /^\s*(?:\(|=\s*(?:async\b|\(|function\b|\w+\s*=>))/;
/** A PowerShell argument: `Get-NetTCPConnection -State listen`. */
const PS_STATE_BEFORE = /-State\s+$/;

/**
 * Identifiers of a code segment: `.name` and `name:` count as keys (B), the rest as identifiers (A).
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} code code text
 * @param {number} base position of the text start
 * @returns {void}
 */
function addCode(c, code, base) {
  for (const m of code.matchAll(IDENT)) {
    const before = code[m.index - 1] === '.' && code[m.index - DOT_LOOKBACK] !== '.';
    const end = m.index + m[0].length, after = /^\s*:(?!:)/.test(code.slice(end, end + COLON_LOOKAHEAD));
    if (/^listen$/.test(m[0]) && (CALLED_AFTER.test(code.slice(end)) || PS_STATE_BEFORE.test(code.slice(0, m.index)))) continue;
    c.add(m[0], base + m.index, before || after ? 'B' : 'A');
  }
}

/**
 * Scan JavaScript text (also the script blocks of HTML pages).
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} src script text
 * @param {number} [offset] position of the script in the file
 * @returns {void}
 */
function scanScript(c, src, offset = 0) {
  const segs = segments(src);
  for (const [i, g] of segs.entries()) {
    const text = src.slice(g.from, g.to), pos = offset + g.from;
    if (g.kind === 'code') addCode(c, text, pos);
    else if (g.kind === 'comment') { c.comment(text, pos); addJsDoc(c, text, pos); }
    else if (g.kind === 'template') { addMarkup(c, text, pos); addTemplateAddress(c, text, pos); }
    else if (g.kind === 'string') scanString(c, src, segs, i, offset);
  }
  addScriptContexts(c, src, offset);
}

/**
 * JSDoc comment: names in the type braces (`{import('./x.js').HaEntityState}`, `{{ lage: string }}`), typedef and callback names, parameter and property names
 * (`lage.kind`). Comments of other kinds are not looked at here.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text comment text
 * @param {number} pos position of the comment
 * @returns {void}
 */
function addJsDoc(c, text, pos) {
  if (!text.startsWith('/**')) return;
  for (const tag of text.matchAll(/@(typedef|callback|param|property|prop|returns?|type|template|this|throws|augments)\b[ \t]*/g)) {
    let at = tag.index + tag[0].length;
    if (text[at] === '{') {
      const end = braceEnd(text, at);
      const inner = text.slice(at + 1, end).replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, (q) => ' '.repeat(q.length));
      addCode(c, inner, pos + at + 1);
      at = end + 1;
    }
    const name = /^\s*\[?([A-Za-z_$][\w$.]*)/.exec(text.slice(at, at + JSDOC_NAME_LOOKAHEAD));
    if (name && /^(?:typedef|callback|param|property|prop|template)$/.test(tag[1])) c.add(name[1], pos + at + name[0].lastIndexOf(name[1]), 'A');
  }
}

/** How far after a JSDoc type to look for the name that follows it. */
const JSDOC_NAME_LOOKAHEAD = 80;

/**
 * Position of the closing brace that belongs to the opening one.
 * @param {string} text text
 * @param {number} open position of the `{`
 * @returns {number} position of the `}` (end of the text when it is missing)
 */
function braceEnd(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return text.length;
}

/** How far before a string to look for `from`, `import` or `require` (the string is then a module path). */
const IMPORT_LOOKBACK = 14;
/** Shortest string that can hold an SQL statement. */
const MIN_SQL_LENGTH = 12;
/** Characters after a key that are enough to see its colon. */
const COLON_LOOKAHEAD = 3;
/** Characters before a position that show a `.` access. */
const DOT_LOOKBACK = 2;

/** Strings that are English only at one place: [pattern of the value, what stands before it, what follows it]. */
const ENGLISH_STRINGS = [
  [/^der$/, /\bformat\s*:\s*$/, /(?!)/], // certificate and key encoding DER of node:crypto
  [/^listen$/, /\baction\s*===\s*$|\.(?:on|once|emit)\(\s*$/, /(?!)/], // the API action and the event "listen"
];

/**
 * One string literal of a script: its value (unless it is an import path) and the markup inside.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} src script text
 * @param {ReturnType<typeof segments>} segs segments of the script
 * @param {number} i index of the string segment
 * @param {number} offset position of the script in the file
 * @returns {void}
 */
function scanString(c, src, segs, i, offset) {
  const g = segs[i], text = src.slice(g.from, g.to), after = segs[i + 1];
  const next = after && after.kind === 'code' ? src.slice(after.from, after.to) : '';
  const prev = src.slice(Math.max(0, g.from - IMPORT_LOOKBACK), g.from);
  const known = ENGLISH_STRINGS.some(([value, before, follows]) => value.test(text.slice(1, -1)) && (before.test(src.slice(0, g.from)) || follows.test(next)));
  if (!known && !/\b(?:from|import|require)\s*\(?\s*$/.test(prev)) addString(c, text.slice(1, -1), offset + g.from + 1, /^\s*:/.test(next));
  addMarkup(c, text, offset + g.from);
}

/**
 * Scan CSS text.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} css CSS text
 * @param {number} [offset] position in the file
 * @returns {void}
 */
function scanCss(c, css, offset = 0) {
  for (const m of css.matchAll(/\/\*[\s\S]*?\*\//g)) c.comment(m[0], offset + m.index);
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, ' ')).replace(/url\([^)]*\)/g, (s) => ' '.repeat(s.length));
  addSelector(c, clean, offset);
  for (const m of clean.matchAll(/--([A-Za-z_][\w-]*)|@keyframes\s+([\w-]+)|animation(?:-name)?\s*:\s*([\w-]+)/g)) {
    const g = firstGroup(m);
    c.add(g, offset + m.index + m[0].indexOf(g), 'G');
  }
}

/**
 * Scan an HTML page: attributes, script blocks, style blocks, comments.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} html page text
 * @returns {void}
 */
function scanHtml(c, html) {
  addMarkup(c, html, 0);
  for (const m of html.matchAll(/<!--([\s\S]*?)-->/g)) c.comment(m[1], m.index);
  for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) scanScript(c, m[1], m.index + m[0].indexOf(m[1]));
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) scanCss(c, m[1], m.index + m[0].indexOf(m[1]));
}

/**
 * Replace quoted strings by spaces (same length) so that a `#` inside a string does not start a comment.
 * @param {string} line one line
 * @returns {string}
 */
const blankStrings = (line) => line.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (s) => ' '.repeat(s.length));

/**
 * Scan one line of a hash-comment file: comment text, YAML keys, code names and shell variables.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} line the line
 * @param {number} pos offset of the line in the file
 * @param {string} rel path relative to the repository
 * @returns {void}
 */
function hashLine(c, line, pos, rel) {
  const blank = blankStrings(line), at = blank.search(/(?:^|\s)#(?!!)/), cut = at < 0 ? line.length : blank.indexOf('#', at);
  // a text file has whole comment lines only: "#1007" in a mail is text
  if (at >= 0 && !(/\.txt$/.test(rel) && line.slice(0, cut).trim()) && !/\$\{?#/.test(blank.slice(Math.max(0, cut - DOT_LOOKBACK), cut + 1))) c.comment(line.slice(cut), pos + cut);
  const code = blank.slice(0, cut), yamlKey = /^\s*-?\s*([A-Za-z_][\w-]*):/g;
  if (/\.ya?ml$/.test(rel)) for (const m of code.matchAll(yamlKey)) c.add(m[1], pos + m.index + m[0].indexOf(m[1]), /config\.ya?ml$/.test(rel) ? 'H' : 'B');
  else addCode(c, code, pos);
  if (!/\.(?:sh|ps1|cmd)$|\.service$|Dockerfile/.test(rel)) return;
  // variables used inside strings: "$count files", "${folder}/data" (their definition may sit in a here document or another file)
  for (const m of line.slice(0, cut).matchAll(/\$\{?([a-z_][A-Za-z0-9_]*)/g)) c.add(m[1], pos + m.index + m[0].indexOf(m[1]), 'A');
  for (const m of line.slice(0, cut).matchAll(/\$\{?([A-Z][A-Z0-9_]*)|^\s*([A-Z][A-Z0-9_]*)=|(?<=\s)--([a-z][\w-]*)/gm)) {
    const g = firstGroup(m);
    c.add(g, pos + m.index + m[0].indexOf(g), 'H');
  }
}

/** A comment line inside a here document: the text becomes a configuration file, its `#` lines are comments there. */
const HEREDOC_COMMENT = /^\s*#(?!!)/;
/** A here document with `##` headings is a Markdown text: its `#` lines are headings, visible text. */
const MARKDOWN_HEADING = /^## /;

/**
 * The comment lines of one here document (none when it is a Markdown text).
 * @param {ReturnType<typeof collector>} c collector
 * @param {{ line: string, pos: number }[]} body lines of the here document
 * @returns {void}
 */
function heredocComments(c, body) {
  if (body.some((b) => MARKDOWN_HEADING.test(b.line))) return;
  for (const b of body) if (HEREDOC_COMMENT.test(b.line)) c.comment(b.line.trim(), b.pos);
}

/**
 * Scan a script or config file with `#` comments (shell, PowerShell, Python, YAML, Dockerfile).
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text file text
 * @param {string} rel path relative to the repository
 * @returns {void}
 */
function scanHash(c, text, rel) {
  let pos = 0, heredoc = '', body = [];
  for (const line of text.split('\n')) {
    if (heredoc) { // text of a here document is output text, not names; its comment lines are comments
      body.push({ line, pos });
      heredoc = line.trim() === heredoc ? '' : heredoc;
    } else {
      heredocComments(c, body);
      body = [];
      heredoc = /<<-?\s*['"]?(\w+)['"]?\s*$/.exec(line.replace(/<<</g, ''))?.[1] ?? '';
      hashLine(c, line, pos, rel);
    }
    pos += line.length + 1;
  }
  heredocComments(c, body);
  const blocks = /\.ps1$/.test(rel) ? psBlockComments(text) : /\.py$/.test(rel) ? docstrings(text) : /\.cmd$/.test(rel) ? batchComments(text) : [];
  for (const b of blocks) c.comment(b.body, b.pos);
}

/**
 * Scan a file of which only the comments count (no name categories): Inno Setup, XML, Caddyfile and ignore files.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text file text
 * @param {string} kind file kind
 * @returns {void}
 */
function scanCommentsOnly(c, text, kind) {
  if (kind === 'iss') scanIssNames(c, text);
  const found = kind === 'iss' ? issComments(text) : kind === 'xml' ? xmlComments(text) : [];
  if (kind === 'config') for (const m of text.matchAll(/(?<=^[ \t]*)#.*$/gm)) found.push({ body: m[0], pos: m.index });
  for (const b of found) c.comment(b.body, b.pos);
}

/**
 * Names of an Inno Setup script: the identifiers of the [Code] section and the #define names. Strings and comments are blanked.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text file text
 * @returns {void}
 */
function scanIssNames(c, text) {
  for (const m of text.matchAll(/^#define\s+([A-Za-z_]\w*)/gm)) c.add(m[1], m.index + m[0].indexOf(m[1]), 'A');
  const start = text.search(/^\[Code\]/m);
  if (start < 0) return;
  /** Text replaced by spaces, line breaks kept. @param {string} s @returns {string} */
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  addCode(c, text.slice(start).replace(/'(?:[^'\n]|'')*'|\{[^}]*\}|\/\/.*$|^\s*;.*$/gm, blank), start);
}

/** Kinds that only have comments to check. */
const COMMENT_ONLY = new Set(['iss', 'xml', 'config']);

/**
 * Scan a JSON file: the keys.
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text file text
 * @returns {void}
 */
function scanJson(c, text) {
  for (const m of text.matchAll(/"([^"\\\n]+)"\s*:/g)) c.add(m[1], m.index + 1, 'B');
}

/**
 * A Markdown line without inline code, quoted and italic texts and link targets: quoted German texts are visible text of the app and stay German.
 * @param {string} line one line
 * @returns {string}
 */
const withoutQuotes = (line) => line.replace(/`[^`]*`/g, ' ')
  .replace(/\*\*/g, ' ') // bold marks first, they would pair up with italic ones
  .replace(/„[^“]*“/g, ' ').replace(/"[^"]*"/g, ' ').replace(/\*[^*]+\*/g, ' ').replace(/\]\([^)]*\)/g, ']');

/**
 * German comment lines of a Markdown file for developers (code blocks do not count).
 * @param {ReturnType<typeof collector>} c collector
 * @param {string} text file text
 * @returns {void}
 */
function scanMarkdown(c, text) {
  let pos = 0, fence = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    else if (!fence && line.trim() && !/^\s*\|?[-: |]+\|?\s*$/.test(line)) c.comment(withoutQuotes(line), pos);
    pos += line.length + 1;
  }
}

/** Does this file count as a text file of a kind we know? */
const KIND = [[/\.(?:m?js|cjs|h|cpp|ino|ts)$/, 'script'], [/\.css$/, 'css'], [/\.html$/, 'html'], [/\.json$/, 'json'], [/\.md$/, 'markdown'],
  [/\.(?:py|sh|ps1|ya?ml|service)$|(?:^|\/)Dockerfile$/, 'hash'], [/\.cmd$/, 'hash'], [/\.txt$/, 'hash'], [/\.iss$/, 'iss'], [/\.xml$/, 'xml'],
  [/(?:^|\/)(?:Caddyfile[^/]*|\.gitignore|\.gitattributes|\.dockerignore)$/, 'config']];

/**
 * Kind of a file, '' when the tool does not know it.
 * @param {string} rel path relative to the repository
 * @returns {string}
 */
export const kindOf = (rel) => (KIND.find(([re]) => re.test(rel)) || [])[1] || '';

/**
 * Is the file exempt (legacy folder, marked alias test, marked legacy source file)?
 * @param {string} rel path relative to the repository
 * @param {string} text file text
 * @returns {boolean}
 */
export function exempt(rel, text) {
  return LEGACY_FILE.test(rel) || ((LEGACY_TEST.test(rel) || LEGACY_SOURCE.has(rel)) && LEGACY_MARK.test(text));
}

/**
 * Final category of a hit: wire files turn A..C into D, test files turn A..I into J.
 * @param {string} rel path
 * @param {string} cat category found
 * @returns {string}
 */
function finalCategory(rel, cat) {
  if (TEST_FILE.test(rel)) return 'J';
  return WIRE_FILE.test(rel) && 'ABC'.includes(cat) ? 'D' : cat;
}

/** A script with its comments as spaces (positions stay): pieces of names in comments are prose. @param {string} src script text @returns {string} */
const withoutComments = (src) => segments(src).map((g) => {
  const part = src.slice(g.from, g.to);
  return g.kind === 'comment' ? part.replace(/[^\n]/g, ' ') : part;
}).join('');

/**
 * Scan one file.
 * @param {string} rel path relative to the repository
 * @param {string} text file text
 * @returns {{ hits: { cat: string, name: string, line: number, suspect: boolean }[], comments: { german: number[], total: number } }}
 */
export function scanFile(rel, text) {
  const none = { hits: [], comments: { german: [], total: 0 } };
  const kind = kindOf(rel);
  if (!kind || rel === 'tools/name-owner-map.json') return none;
  if (kind === 'markdown' && (USER_DOC.test(rel) || !/^(?:docs|CONTRIBUTING|CLAUDE)/.test(rel))) return none;
  const c = collector(text);
  if (kind === 'script') scanScript(c, text);
  else if (kind === 'css') scanCss(c, text);
  else if (kind === 'html') scanHtml(c, text);
  else if (kind === 'json') scanJson(c, text);
  else if (kind === 'markdown') scanMarkdown(c, text);
  else if (COMMENT_ONLY.has(kind)) scanCommentsOnly(c, text, kind);
  else scanHash(c, text, rel);
  for (const h of affixHits(rel, kind === 'script' ? withoutComments(text) : text)) c.piece(h.name, h.pos);
  // exempt files may keep old German names as data; their comments are English like everywhere else
  return { hits: kind === 'markdown' || exempt(rel, text) ? [] : c.hits().map((h) => ({ ...h, cat: finalCategory(rel, h.cat) })), comments: c.comments() };
}

/**
 * Category F: German segments of a path (folders and file names).
 * @param {string} rel path relative to the repository
 * @returns {{ cat: string, name: string, line: number, suspect: boolean }[]}
 */
export function scanPath(rel) {
  if (LEGACY_FILE.test(rel)) return [];
  return rel.split('/').map((seg) => seg.replace(/\.[a-z0-9]+$/i, '')).filter((seg) => nameParts(seg).length && germanKind(seg))
    .map((name) => ({ cat: 'F', name, line: 0, suspect: germanKind(name) === 'suspect' }));
}
