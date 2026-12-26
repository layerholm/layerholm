// Classes, ids and data attributes that are used also exist

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkSource } from '../../tools/source-walk.mjs';
import { unknownClasses, classesSet } from '../../tools/css-classes.mjs';
import { source } from './browser-source.mjs';

// ---------- booklet classes ----------
// Every layout class a booklet source uses must be styled in its template: an unknown class fails silently and
// prints a phone picture over the whole page (happened after the classes were renamed in the template only).

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} file */
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Classes named in `<!--{div .a .b}-->` comments and in class="" attributes. @param {string} md */
function usedClasses(md) {
  const used = new Set();
  for (const m of md.matchAll(/<!--\{(?:div)?\s*((?:\.[\w-]+\s*)+)/g)) for (const c of m[1].matchAll(/\.([\w-]+)/g)) used.add(c[1]);
  for (const m of md.matchAll(/class="([^"]+)"/g)) for (const c of m[1].split(/\s+/)) used.add(c);
  return [...used];
}

// source guard: two hand-written files (booklet source and template) must agree on the class names; an unknown class fails silently in print
for (const [source, template] of [['introduction.md', 'template-introduction.html'], ['handbook.md', 'template-booklet.html'],
  ['setup.md', 'template-booklet.html'], ['quickstart.md', 'template-booklet.html']]) {
  test(`${source} uses only classes its template styles`, () => {
    const styles = read(`booklets/${template}`).split('</style>')[0];
    const styled = new Set([...styles.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
    const used = usedClasses(read(`docs/${source}`));
    assert.ok(used.length > 3, 'classes were found');
    assert.deepEqual(used.filter((c) => !styled.has(c)), []);
  });
}

// ---------- css classes ----------
// Unit test: every CSS class that the browser code sets is known to a stylesheet or used as a selector.
// A class that JS spells differently from style.css ("opend" in JS, "opened" in CSS) loses its style without any error.

/**
 * Browser code, stylesheets and test texts of one public folder.
 * @param {string} rel folder below the repository root
 */
function load(rel) {
  const files = walkSource(path.join(ROOT, rel));
  const code = {}, css = [];
  for (const f of files.filter((x) => /\.(js|html)$/.test(x))) {
    const text = fs.readFileSync(f, 'utf8');
    code[path.relative(ROOT, f)] = text;
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) css.push(m[1]);
  }
  for (const f of files.filter((x) => x.endsWith('.css'))) css.push(fs.readFileSync(f, 'utf8'));
  const selectors = walkSource(path.join(ROOT, 'tests')).filter((f) => /\.m?js$/.test(f)).map((f) => fs.readFileSync(f, 'utf8'));
  return { code, css, selectors };
}

// source guard: class names set by the browser code against the stylesheets: a consistency rule over the source
for (const folder of ['layerholm/public', 'layerholm/gateway/public']) {
  test(`${folder}: every class set in browser code is styled or selected`, () => {
    const unknown = unknownClasses(load(folder));
    assert.deepEqual([...unknown].map(([name, files]) => `${name} (${files.join(', ')})`), []);
  });
}

test('counterproof: a class spelled differently in JS and CSS is found', () => {
  const css = ['.pill.opened { color: red }'];
  const bad = unknownClasses({ code: { 'a.js': 'x = `<span class="pill opend">`' }, css, selectors: [] });
  assert.deepEqual([...bad.keys()], ['opend']);
  const good = unknownClasses({ code: { 'a.js': 'x = `<span class="pill opened">`' }, css, selectors: [] });
  assert.equal(good.size, 0);
});

test('counterproof: ternaries, glued prefixes, classList and selectors', () => {
  const code = { 'a.js': "h = `<b class=\"chip${on ? ' sel' : ''} amp-${c ? 'red' : 'none'}\">`; el.classList.add('gone'); el.classList.toggle('flip', x === 'nope');" };
  const bad = unknownClasses({ code, css: ['.chip{}', '.amp-red{}'], selectors: [] });
  assert.deepEqual([...bad.keys()].sort(), ['amp-none', 'flip', 'gone', 'sel']);
  const hooks = { ...code, 'b.js': "$('.sel'); q('div.gone'); root.classList.contains('flip');" };
  const hooked = unknownClasses({ code: hooks, css: ['.chip{}', '.amp-red{}', '.amp-none{}'], selectors: [] });
  assert.equal(hooked.size, 0);
});

test('counterproof: a compared literal is not a class, a tested marker is allowed', () => {
  assert.deepEqual([...classesSet("`<i class=\"a ${s === 'b' ? 'c' : ''}\">`")].sort(), ['a', 'c']);
  const marker = unknownClasses({ code: { 'a.js': '`<i class="job-card">`' }, css: [], selectors: ['assert.match(html, /class="job-card"/)'] });
  assert.equal(marker.size, 0);
});

// ---------- css pill collision ----------
// A state class of a pill (`.pill.empty`, `.pill.new` ...) must not also be styled by a global rule of the same name (`.empty { padding: 30px }`):
// otherwise the pill gets the layout of the other rule (found in the mail jobs: a pill with the class `empty` was centered with 30 px padding).
// Rule: a selector that starts with the bare class `.name` (no other class, tag or `:not(.pill)` on it) that is also used as `.pill.name` is a collision.
// Counterproof: the checker finds a collision in a made-up style sheet.

/** Selector that starts with one bare class: the class is group 1. */
const BARE_START = /^\s*(?:html |body |\.view )?\.([a-z][\w-]*)(?![\w.#[-])(?!:not\(\.pill\))/;

/**
 * Pill state classes that a bare global rule also styles.
 * @param {string} css style sheet
 * @returns {string[]} class names
 */
export function pillCollisions(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const states = new Set([...clean.matchAll(/\.pill\.([a-z][\w-]*)/g)].map((m) => m[1]));
  const selectors = [...clean.matchAll(/([^{}]+)\{/g)].flatMap((rule) => rule[1].split(','));
  const bare = new Set(selectors.map((selector) => (/\.pill\b/.test(selector) ? null : BARE_START.exec(selector)?.[1])).filter(Boolean));
  return [...states].filter((s) => bare.has(s)).sort();
}

// source guard: forbidden pattern over the whole style sheet: a bare global rule with the name of a pill state
test('no state class of a pill is styled by a bare global rule of the same name', () => {
  assert.deepEqual(pillCollisions(source('style.css')), []);
});

test('counterproof: the checker finds a collision', () => {
  assert.deepEqual(pillCollisions('.pill.empty { color: red; } .empty { padding: 30px; }'), ['empty']);
  assert.deepEqual(pillCollisions('.pill.empty { color: red; } .empty:not(.pill) { padding: 30px; }'), []);
});

// ---------- data attributes ----------
// Unit test: every data attribute the browser code reads is also written somewhere (markup, setAttribute or dataset assignment), and every
// attribute selector has a matching attribute. Renaming attributes in markup but not in the code that reads them (or the reverse) breaks buttons
// without any error message; this test catches it.

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');

/**
 * Dataset keys that are read but never written, and attribute selectors without an attribute.
 * @param {string[]} sources text of the browser files
 * @returns {string[]} findings
 */
function findings(sources) {
  const text = sources.join('\n');
  /** @param {string} s camelCase @returns {string} kebab-case */
  function kebab(s) { return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`); }
  /** @param {string} s kebab-case @returns {string} camelCase */
  function camel(s) { return s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()); }
  const keys = new Set();
  for (const t of sources) {
    for (const m of t.matchAll(/\.dataset\.([A-Za-z0-9]+)/g)) keys.add(m[1]);
    for (const m of t.matchAll(/'([A-Za-z0-9]+)' in [\w.]*dataset/g)) keys.add(m[1]);
  }
  /** Written: as markup `data-x`, as setAttribute/toggleAttribute, or as an assignment to dataset.x. */
  /** @param {string} key dataset key @returns {boolean} */
  function written(key) { return text.includes(`data-${kebab(key)}`) || new RegExp(`dataset\\.${key}\\s*(?:\\?\\?|\\|\\|)?=(?!=)`).test(text); }
  const out = [...keys].filter((k) => !written(k)).map((k) => `dataset.${k} is read, data-${kebab(k)} is never written`);
  // selectors and getAttribute only read: with them taken out, what is left has to write the name (a name ending in „-“ is built at run time)
  const reading = /\[(data-[a-z0-9-]+)(?=[\]=~^$*|])|(?:get|has|remove)Attribute\(\s*'(data-[a-z0-9-]+)'/g;
  const rest = text.replace(reading, '');
  for (const a of new Set([...text.matchAll(reading)].map((m) => m[1] || m[2]))) {
    const written = new RegExp(`${a}(?![a-z0-9-])`).test(rest) || new RegExp(`dataset\\.${camel(a.slice(5))}\\s*=(?!=)`).test(text);
    if (!written && !a.endsWith('-')) out.push(`selector [${a}] has no matching attribute`);
  }
  return out;
}

// source guard: forbidden pattern over all page files: a data attribute that is read but never written
test('data attributes: every one that is read or selected is written somewhere', () => {
  const sources = fs.readdirSync(PUBLIC).filter((f) => /\.(js|html|css)$/.test(f)).map((f) => fs.readFileSync(path.join(PUBLIC, f), 'utf8'));
  assert.deepEqual(findings(sources), []);
});

test('data attributes: counter-proof, a renamed attribute and a stale selector are found', () => {
  const stale = [
    "html = '<button data-save>Save</button>'; if ('saveNow' in target.dataset) run();",
    "document.querySelectorAll('[data-gone]').forEach(go);"];
  assert.deepEqual(findings(stale), ['dataset.saveNow is read, data-save-now is never written', 'selector [data-gone] has no matching attribute']);
  // read twice under one name (selector and getAttribute), written under another: counting occurrences would pass this
  const renamed = ["x = '<div data-place=\"a\"></div>'; all('[data-spot]').forEach((r) => use(r.getAttribute('data-spot')));"];
  assert.deepEqual(findings(renamed), ['selector [data-spot] has no matching attribute']);
  assert.deepEqual(findings(["x = '<i data-save-now></i>'; if ('saveNow' in t.dataset) run(); el.dataset.later = '1'; ' [data-later]'"]), []);
});

// ---------- markup readers ----------
// Unit test (R47): what the browser code looks up in the page is also written by the code that builds the page: ids, classes, form field names,
// fields read from a submitted form, areas and jump targets of the settings. A rename that reaches only one side gives no error message - the button
// or switch just does nothing ("Gäste sind auch Kunden" was such a case). Data attributes: tests/unit/markup-css.test.mjs.

const ROOT_READERS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** A call whose first argument is a selector (the text of it does not count as "written"). */
const SELECTOR_CALL = new RegExp(String.raw`((?:\$\$?|\b(?:inputEl|formEl|inputValue|buttonEl|selectEl)|\.querySelector(?:All)?|\.closest|\.matches|getElementById)`
  + String.raw`(?:<[^>]*>)?\(\s*)(['"\`])((?:\\.|(?!\2)[^\\\n])*)\2`, 'g');

/** Comments removed (a mention in a comment does not write anything). @param {string} code @returns {string} */
const noComments = (code) => code.replace(/(^|[\s;{}(])\/\*[\s\S]*?\*\//g, '$1 ')
  .replace(/(^|[\s;{}])\/\/[^\n]*/g, '$1').replace(/<!--[\s\S]*?-->/g, ' ');

/**
 * Selectors the code looks up, and the rest of the code (where things are written).
 * @param {string} code all browser files
 * @returns {{ ids: string[], classes: string[], names: string[], rest: string }}
 */
function lookups(code) {
  const selectors = [];
  const rest = code.replace(SELECTOR_CALL, (all, call, q, sel) => { selectors.push(call.startsWith('getElementById') ? `#${sel}` : sel); return `${call}${q}${q}`; });
  /** Names found by the pattern in the selectors. @param {RegExp} re */
  const found = (re) => [...new Set(selectors.flatMap((s) => [...s.replace(/\$\{[^}]*\}/g, '§').matchAll(re)].map((m) => m[1])))];
  /** A selector with its run-time parts marked and without attribute parts. @param {string} s @returns {string} */
  const bare = (s) => s.replace(/\$\{[^}]*\}/g, '§').replace(/\[[^\]]*\]/g, '');
  /** Ids or classes of all selectors; a name that goes on at run time (`'#dl-' + key`) is left out. @param {string} mark `#` or `\.` */
  const marked = (mark) => selectors.flatMap((s) => [...bare(s).matchAll(new RegExp(`${mark}([A-Za-z][\\w-]*)(?![\\w§-])`, 'g'))].map((m) => m[1]));
  const ids = [...new Set(marked('#').filter((i) => !i.endsWith('-')))];
  const classes = [...new Set(marked('\\.').concat([...code.matchAll(/classList\.contains\(\s*'([\w-]+)'/g)].map((m) => m[1])))];
  const names = [...new Set(found(/\[name=["']?([A-Za-z_][\w-]*)/g).concat([...code.matchAll(/\.elements\.(?!namedItem)([A-Za-z_]\w*)/g)].map((m) => m[1])))];
  return { ids, classes, names, rest };
}

/** Fields a submit handler reads from `Object.fromEntries(new FormData(…))` (`d.x`, within the same block). @param {string} code @returns {string[]} */
function formReads(code) {
  const out = [];
  for (const m of code.matchAll(/^([ \t]*)const (\w+) = [^\n]*Object\.fromEntries\(new FormData\([^\n]*\n/gm)) {
    const after = code.slice(m.index + m[0].length), end = after.search(new RegExp(`^${m[1].slice(2)}}`, 'm'));
    const block = after.slice(0, end < 0 ? 0 : end);
    out.push(...[...block.matchAll(new RegExp(`(?<![\\w.$])${m[2]}\\.([a-z_]\\w*)(?!\\w|\\s*(?:=(?!=)|\\())`, 'g'))].map((r) => r[1]));
  }
  return [...new Set(out)];
}

/**
 * Everything that is looked up and never written.
 * @param {string[]} sources browser files
 * @returns {string[]} findings
 */
function findingsReaders(sources) {
  const code = noComments(sources.join('\n'));
  const { ids, classes, names, rest } = lookups(code);
  /** Is the field written? The last form: built from a table of labels (`k: [label]` becomes a name). @param {string} s @returns {boolean} */
  const hasName = (s) => new RegExp(`name=\\\\?["']?${s}(?![\\w-])|\\.name\\s*=\\s*['"]${s}['"]|'${s}'|[{,]\\s*${s}: \\['`).test(rest);
  return [
    ...ids.filter((i) => !new RegExp(`\\bid=\\\\?["']?${i}(?![\\w-])|\\.id\\s*=\\s*['"\`]${i}['"\`]|['"\`]${i}['"\`]`).test(rest)).map((i) => `#${i}`),
    ...classes.filter((c) => !new RegExp(`(?<![\\w.#$-])${c}(?![\\w-])(?=[^\\n]*['"\`])`).test(rest)).map((c) => `.${c}`),
    ...names.filter((n) => !hasName(n)).map((n) => `[name=${n}]`),
    ...formReads(code).filter((n) => !hasName(n)).map((n) => `form field ${n}`),
  ];
}

/** Browser files of one folder. @param {string[]} dirs below layerholm/ @returns {string[]} */
function sourcesOf(...dirs) {
  const files = dirs.flatMap((d) => walkSource(path.join(ROOT_READERS, d)));
  return files.filter((f) => /\.(js|html)$/.test(f) && !/[\\/](vendor|legacy)[\\/]/.test(f)).map((f) => fs.readFileSync(f, 'utf8'));
}

test('page of the app: every id, class and field name that is looked up is written somewhere', () => {
  assert.deepEqual(findingsReaders(sourcesOf('public', 'shared')), []);
});

test('pages of the gateway: every id, class and field name that is looked up is written somewhere', () => {
  assert.deepEqual(findingsReaders(sourcesOf('gateway/public')), []);
});

/** Does the settings page have a target of this name? A feature switch has the id `f_<key>`. @param {string} page @param {string} field @param {string[]} features */
function jumpTarget(page, field, features) {
  if (field.startsWith('f_')) return features.includes(field.slice(2));
  return new RegExp(`(?:\\b(?:id|name|data-jump)=\\\\?["']|['"\`])${field}(?![\\w-])`).test(page);
}

/**
 * Links `#settings?g=…&f=…` (app and server) that lead nowhere.
 * @param {string} page browser code
 * @param {string} all browser and server code
 * @param {string[]} features keys of the feature switches
 * @returns {string[]}
 */
function deadJumps(page, all, features) {
  const groups = new Set([...page.matchAll(/grpOpen\(\s*'([\w-]+)'/g)].map((m) => m[1]));
  const links = [...all.matchAll(/#settings\?g=([\w-]+)(?:&(?:amp;)?f=([\w-]+))?(?![\w$-])/g)];
  return [...new Set(links.filter(([, group, field]) => !groups.has(group) || (field && !jumpTarget(page, field, features))).map((m) => m[0]))];
}

// source guard: link contract between texts and server code and the areas and fields the pages build
test('links into the settings lead to an area and a field that exist', async () => {
  const { FEATURES } = await import('../../layerholm/lib/core/features.js');
  const page = noComments(sourcesOf('public', 'shared').join('\n'));
  const all = page + noComments(sourcesOf('lib').concat(fs.readFileSync(path.join(ROOT_READERS, 'server.js'), 'utf8')).join('\n'));
  assert.deepEqual(deadJumps(page, all, FEATURES.map((f) => f.key)), []);
});

test('counterproof: a renamed id, class, field and link are found', () => {
  const stale = ["$('#usage-customers')?.addEventListener('change', go); h = '<input id=\"legal-customers\" class=\"row\">';",
    "document.querySelector('.line-old'); form.elements.wanted;",
    "async function save(ev) {\n  const d = Object.fromEntries(new FormData(ev.target));\n  send(d.snapshot);\n}"];
  assert.deepEqual(findingsReaders(stale), ['#usage-customers', '.line-old', '[name=wanted]', 'form field snapshot']);
  assert.deepEqual(deadJumps("grpOpen('pv', x)", "a('#settings?g=pv&f=gone') b('#settings?g=old')", []), ['#settings?g=pv&f=gone', '#settings?g=old']);
});

// ---------- long text wrap ----------
// word-break:break-all tears every word at the line end. It belongs on the long string itself (path, key, link), never on a box that also holds sentences
// or numbers: on a phone "855,5 GB frei" broke inside the number (free space of the library folder, 23.12.).

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const FOLDERS = ['public', 'gateway/public'];
/** Opening tags that carry break-all */
const TAG = /<([a-z]+)\b[^<>]*(?:\$\{[^}]*\}[^<>]*)*word-break:\s*break-all[^<>]*>/g;

/** Every tag with break-all in one folder. @param {string} folder @returns {{ file: string, tag: string }[]} */
const tagsIn = (folder) => fs.readdirSync(path.join(APP, folder)).filter((n) => /\.(js|html)$/.test(n))
  .flatMap((n) => [...fs.readFileSync(path.join(APP, folder, n), 'utf8').matchAll(TAG)].map((hit) => ({ file: `${folder}/${n}`, tag: hit[1] })));

test('break-all sits only on <code> or <b> around the long string', () => {
  const found = FOLDERS.flatMap(tagsIn);
  const wrong = found.filter((h) => !['code', 'b'].includes(h.tag)).map((h) => `${h.file}: <${h.tag}>`);
  assert.ok(found.length >= 5, `the search finds the places (${found.length})`);
  assert.deepEqual(wrong, []);
});
