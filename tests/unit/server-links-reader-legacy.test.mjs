// german-all: allow legacy names (old words of data and old page names that the reader must still understand)
// Producer and reader together (R47): every address (#page?...) that the server writes into a notification, a status line, a mail or an answer
// leads to a page the interface knows, and a settings address carries a group and a field the settings page has. The test reads the code of the
// server (lib/, server.js, gateway/lib) for page addresses and the interface (public/) for the registered pages. It checks the new names only:
// the old names stay valid for printed QR codes and mails (tests/unit/api-aliases.test.mjs), but the server itself does not write them any more.
// Counterproof: an address with an old page name, an unknown group or a field id that no element carries is reported.
// Run: node --test tests/unit/server-links-reader-legacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadScripts, source } from './browser-source.mjs';
import { FEATURES } from '../../layerholm/lib/core/features.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');

/** Files whose `'#x'` strings are XML snippets of a parser, no addresses. */
const XML_PARSERS = new Set(['xml-reader.js', 'e-invoice.js']);

/** @returns {string[]} the .js files below a folder of the application */
function jsFiles(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.js') && !String(e.parentPath ?? e.path).includes('legacy') && !XML_PARSERS.has(e.name))
    .map((e) => path.join(String(e.parentPath ?? e.path), e.name));
}

/** The old names (permanent aliases) and the registered page names of the interface. */
const ctx = loadScripts(['legacy/old-names.js']);
const OLD_PAGES = new Set(Object.keys(vm.runInContext('LEGACY_ROUTES', ctx)));
const OLD_GROUPS = new Set(Object.keys(vm.runInContext('LEGACY_VALUES.settingsGroup', ctx)));
const PAGES = new Set();
for (const name of fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.js'))) {
  const text = source(name);
  for (const m of text.matchAll(/ROUTES(?:\.(\w+)|\['([\w-]+)'\])\s*=/g)) PAGES.add(m[1] || m[2]);
  for (const m of text.matchAll(/Object\.assign\(ROUTES, \{([\s\S]*?)\}\);/g)) {
    for (const k of m[1].matchAll(/(?:^|[\s,{])'?([a-z][\w-]*)'?\s*:\s*(?:render|\(|\w)/g)) PAGES.add(k[1]);
  }
}
for (const m of (source('router.js').match(/const ROUTES = \{([\s\S]*?)\};/) ?? ['', ''])[1].matchAll(/'?([a-z][\w-]*)'?\s*:/g)) PAGES.add(m[1]);
/** Ids and names of elements the settings page and the other pages write (for the field part f=). */
const ELEMENT_IDS = new Set();
for (const name of fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.js'))) {
  for (const m of source(name).matchAll(/\b(?:id|name|data-jump)="([\w-]+)"/g)) ELEMENT_IDS.add(m[1]);
}
// the switches of the settings get their ids from the feature list (grpSwitchHtml, `f_<key>`)
for (const f of FEATURES) ELEMENT_IDS.add(`f_${f.key}`);
/** Groups of the settings page: every `grpOpen('<key>', …)` of the interface. */
const GROUP_KEYS = new Set(fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.js'))
  .flatMap((name) => [...source(name).matchAll(/grpOpen\('([\w-]+)'/g)].map((m) => m[1])));

/**
 * Page addresses in a text of code: `#page`, `#page?query`.
 * @param {string} text file content
 * @returns {Array<{ page: string, query: string }>}
 */
function addressesIn(text) {
  const found = [];
  for (const m of text.matchAll(/['"`(]#([a-z][a-z-]*)((?:\?[^'"`\s)]*)?)/g)) {
    if (/^[0-9a-f]{1,8}$/.test(m[1]) || ['rrggbb', 'rrggbbaa', 'route'].includes(m[1])) continue; // a color or a pattern in a comment, no address
    found.push({ page: m[1], query: m[2].slice(1) });
  }
  return found;
}

/**
 * Problems of one address.
 * @param {{ page: string, query: string }} a address
 * @returns {string[]}
 */
function problemsOf(a) {
  const out = [];
  if (OLD_PAGES.has(a.page) && !PAGES.has(a.page)) out.push(`old page name #${a.page}`);
  else if (!PAGES.has(a.page)) out.push(`unknown page #${a.page}`);
  const params = paramsOf(a.query);
  const group = params.get('g');
  if (a.page === 'settings' && group && !GROUP_KEYS.has(group) && !OLD_GROUPS.has(group)) out.push(`unknown settings group g=${group}`);
  if (a.page === 'settings' && group && OLD_GROUPS.has(group) && !GROUP_KEYS.has(group)) out.push(`old settings group g=${group}`);
  if (params.has('drucker')) out.push('old parameter drucker=');
  return out;
}

/**
 * All page addresses of the server code with the file they stand in.
 * @returns {Array<{ file: string, page: string, query: string }>}
 */
function serverAddresses() {
  const files = [...jsFiles('lib'), ...jsFiles('gateway/lib'), path.join(ROOT, 'server.js')];
  return files.flatMap((file) => addressesIn(fs.readFileSync(file, 'utf8')).map((a) => ({ file: path.relative(ROOT, file), ...a })));
}

/**
 * Parameters of an address query (template parts become a placeholder).
 * @param {string} query query without the question mark
 * @returns {URLSearchParams}
 */
const paramsOf = (query) => new URLSearchParams(query.replace(/&amp;/g, '&').replace(/\$\{[^}]*\}/g, '1'));

test('every page address the server writes leads to a registered page (new names only)', () => {
  const bad = serverAddresses().flatMap((a) => problemsOf(a).map((p) => `${a.file}: ${p} (${a.page}?${a.query})`));
  assert.deepEqual(bad, []);
});

test('the field of a settings address exists as an element id or name in the interface', () => {
  const bad = serverAddresses().filter((a) => a.page === 'settings' && a.file.startsWith('lib'))
    .map((a) => ({ ...a, f: paramsOf(a.query).get('f') }))
    .filter((a) => a.f && !/^\w+-p1$|^fetch/.test(a.f) && !ELEMENT_IDS.has(a.f))
    .map((a) => `${a.file}: f=${a.f} is no element`);
  assert.deepEqual(bad, []);
});

/** @returns {Array<{ file: string, page: string, query: string }>} all page addresses of the help of the app */
function helpAddresses() {
  return fs.readdirSync(path.join(ROOT, 'public')).filter((f) => /^help.*\.js$/.test(f))
    .flatMap((file) => addressesIn(source(file)).filter((a) => !ELEMENT_IDS.has(a.page)).map((a) => ({ file, ...a })));
}

// source guard: contract between the addresses written in the help texts and the pages, groups and fields that exist
test('every page and settings address in the help of the app leads to a page, group and field that exist', () => {
  const all = helpAddresses();
  assert.ok(all.length > 20, `the help addresses are read: ${all.length}`);
  const bad = all.flatMap((a) => {
    const field = a.page === 'settings' ? paramsOf(a.query).get('f') : null;
    const missing = field && !/^\w+-p1$|^fetch/.test(field) && !ELEMENT_IDS.has(field) ? [`f=${field} is no element`] : [];
    return [...problemsOf(a), ...missing].map((p) => `${a.file}: ${p} (${a.page}?${a.query})`);
  });
  assert.deepEqual(bad, []);
});

test('counterproof: old page names, old groups and unknown fields are reported', () => {
  assert.deepEqual(problemsOf({ page: 'lager', query: '' }), ['old page name #lager']);
  assert.deepEqual(problemsOf({ page: 'settings', query: 'g=drucker&drucker=3' }), ['old settings group g=drucker', 'old parameter drucker=']);
  assert.deepEqual(problemsOf({ page: 'nowhere', query: '' }), ['unknown page #nowhere']);
  assert.deepEqual(problemsOf({ page: 'stock', query: '' }), []);
});
