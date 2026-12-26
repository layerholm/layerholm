// german-all: allow legacy names (this test hands old saved words to the readers and checks what they answer)
// R47: what one part of the interface (or the server) produces, the other part must understand. Every case below broke silently when names moved to
// English: buttons without effect, a hint that was emptied on saving, a source text that showed nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { printerDefaults } from '../../layerholm/lib/core/what-costs.js';
import { REJECTED } from '../../layerholm/lib/gateway/gateway-photo-send.js';

const PUBLIC = path.resolve(import.meta.dirname, '..', '..', 'layerholm', 'public');
/** Text of a page file. @param {string} rel path below public/ @returns {string} */
const read = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const SCRIPTS = fs.readdirSync(PUBLIC).filter((n) => /\.(js|html)$/.test(n));
/** All page code without comments. */
const CODE = SCRIPTS.map(read).join('\n').replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');

/** Source text of one `const NAME = …;` statement of a page script. */
function constant(file, name) {
  const found = new RegExp(`^const ${name} = [\\s\\S]*?;$`, 'm').exec(read(file));
  // source guard: false hit. The cut-out statement is run in vm by the tests below; this only reports a failed cut
  assert.ok(found, `${file}: ${name}`);
  return found[0];
}

/** Is a data attribute written somewhere (markup, setAttribute, dataset)? A selector "[data-x" does not count. */
function produced(attribute) {
  const property = attribute.replace(/-(\w)/g, (_m, c) => c.toUpperCase());
  return new RegExp(`(?<!\\[)data-${attribute}(?![\\w-])|['"\`]data-${attribute}['"\`]|dataset\\.${property}\\s*=[^=]`).test(CODE);
}

test('every data attribute a selector or dataset reads is written by some markup', () => {
  const wanted = new Set();
  for (const m of CODE.matchAll(/\[data-([a-zA-Z0-9-]*[a-zA-Z0-9])(?=[\]=~^$*|])/g)) wanted.add(m[1]);
  for (const m of CODE.matchAll(/dataset\.([A-Za-z0-9]+)/g)) wanted.add(m[1].replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
  assert.ok(wanted.size > 100, 'the search finds the selectors');
  assert.deepEqual([...wanted].filter((a) => !produced(a)), []);
});

// source guard: contract inside the page. Every action of the run table needs its button in the markup (read as template text) and a known word
test('guest actions: every action has its button and sends a word the server knows', () => {
  const ctx = vm.createContext({ GUEST_ADMIN_ACCOUNT_DAYS_DEFAULT: 90, GUEST_ADMIN_EXTEND_DAYS: 30 });
  const actions = vm.runInContext(`${constant('gateway-guests.js', 'GUEST_ADMIN_ACTIONS').replace('const ', 'var ')} GUEST_ADMIN_ACTIONS`, ctx);
  const markup = read('gateway-guests.js');
  for (const [name, body] of Object.entries(actions)) {
    assert.match(markup, new RegExp(`data-guest-admin-${name}="`), `button data-guest-admin-${name}`);
    assert.ok(['block', 'release', 'permanent', 'limit', 'extend'].includes(body.action), `action ${body.action}`);
  }
  assert.equal(Object.keys(actions).length, 5);
});

// source guard: contract between the buttons that read a field and the template that writes it
test('pickup fields: every value the buttons read has its input', () => {
  const source = read('gateway-pickup.js');
  const readNames = [...source.matchAll(/pickupValue\(root, '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(readNames.sort(), ['day', 'hint', 'time']);
  for (const name of readNames) assert.match(source, new RegExp(`data-pickup-${name}="\\$\\{w\\.id\\}"`), `input data-pickup-${name}`);
});

test('pickup photo: the rejection the server notes is shown', () => {
  const source = read('gateway-pickup.js');
  const body = source.slice(source.indexOf('function pickupPhotoHtml'), source.indexOf('/**', source.indexOf('function pickupPhotoHtml')));
  const ctx = vm.createContext({ encodeURIComponent });
  vm.runInContext(body, ctx);
  assert.match(ctx.pickupPhotoHtml({ id: 1, finished_photo_sent: `${REJECTED}abc` }), /abgelehnt/);
  assert.doesNotMatch(ctx.pickupPhotoHtml({ id: 1, finished_photo_sent: 'abc' }), /abgelehnt/);
});

test('cost calculator: every source of printer values has a text', () => {
  const ctx = vm.createContext({});
  const texts = vm.runInContext(`${constant('what-costs.js', 'WHAT_COSTS_SOURCE').replace('const ', 'var ')} WHAT_COSTS_SOURCE`, ctx);
  const sources = [printerDefaults(null), printerDefaults({ model: 'X1C' }), printerDefaults({ power_w: 77 })].map((d) => d.source);
  assert.deepEqual(sources, ['general', 'model', 'own']);
  for (const source of sources) assert.ok(texts[source], `text for ${source}`);
});

// source guard: contract between server and page. The answer words are taken from the server code, the page function is run for each
test('parts of a wish: every answer of the server about the project has a sentence', () => {
  const ctx = vm.createContext({});
  vm.runInContext(constant('wish-material.js', 'wmMessage').replace('const ', 'var '), ctx);
  const server = fs.readFileSync(path.join(PUBLIC, '..', 'lib', 'guests', 'wish-material.js'), 'utf8');
  const answers = [...server.matchAll(/return '(updated|already_printed)';/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(answers)].sort(), ['already_printed', 'updated']);
  for (const answer of answers) assert.notEqual(ctx.wmMessage(answer), ctx.wmMessage(null), answer);
});

test('saved appearance of the previous version is read with the current words', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('legacy/old-prefs.js'), ctx);
  const saved = { style: 'werkstatt', accent: 'eigene', theme: 'zeit', aurora: 'graphit', lhGlas: true, accentOwn: '#112233' };
  assert.deepEqual({ ...ctx.legacyUiPref(saved) }, { style: 'workshop', accent: 'own', theme: 'time', aurora: 'graphite', lhGlass: true, accentOwn: '#112233' });
});

test('every old style word leads to a style the early script and the settings offer', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('legacy/old-prefs.js'), ctx);
  const styles = vm.runInContext(`${/^var EARLY_STYLES = .*;$/m.exec(read('early.js'))[0]} EARLY_STYLES`, ctx);
  for (const word of Object.values({ ...ctx.LEGACY_PREF_VALUES.style })) assert.ok(styles.includes(word), word);
  assert.ok(Object.keys(ctx.LEGACY_PREF_VALUES.style).length >= 6);
});
