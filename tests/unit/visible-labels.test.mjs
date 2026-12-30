// E1b3 renamed stored values to English. A bulk rename must not reach the German labels users see
// (mail.js showed "finished", nozzles.js "installed", printer.js the raw status). This scans the label maps in public/*.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
// browser code and the Telegram bot: both put these words in front of people
const DIRS = ['public', path.join('lib', 'bot')];
// stored English values (values-migration.js) that must never be a visible label
const STORED = ['new', 'finished', 'opened', 'empty', 'stock', 'installed', 'retired', 'defective', 'workshop', 'guest', 'query', 'accepted',
  'printed', 'rejected', 'collected', 'withdrawn', 'blocked', 'invited', 'expired', 'delivered', 'printing', 'planned', 'in_use',
  'checking', 'waiting_part', 'in_repair', 'credit_note', 'cancellation'];
// keys whose value is a stored value or a form field name, not a label
const VALUE_KEYS = new Set(['status', 'state', 'stage', 'role', 'source', 'type', 'kind', 'k']);
VALUE_KEYS.add('capMode'); // which part of the QR window is shown
VALUE_KEYS.add('icon'); // name of a drawing (public/icons.js)
VALUE_KEYS.add('_if_status'); // API parameter: the status the server must still find
// keys of page names, help topics and settings groups: their value may be 'stock' (the page) and is no stored value
const PAGE_KEYS = new Set(['id', 'tab', 'group']);

/**
 * Label-map entries `key: 'value'` whose value is a stored English value under a different key.
 * @param {string} text JavaScript source
 * @returns {string[]} `line: key -> value`
 */
export function englishLabels(text) {
  const found = [];
  const triple = new RegExp(`\\[ *'[a-z_]+', *'(${STORED.join('|')})', *\\(`, 'g');
  const rawStatus = /\? '[^']*' : [a-z]+\.(status|state|stage|role)\]|\\n\$\{[a-z]+\.(status|state|stage|role)\}/;
  const echo = new RegExp(`=== '(${STORED.join('|')})' \\? '\\1'`, 'g');
  const lastArg = new RegExp(`\\.length, '(${STORED.join('|')})'\\)`, 'g');
  const entry = new RegExp(`([A-Za-z_äöü]+): *'(${STORED.join('|')})'`, 'g');
  // maps from a key to the name of a drawing (public/icons.js) hold no label: blank them, the line numbers stay
  const labels = text.replace(/const \w+_(ICONS?|DRAWING) = \{[^;]*\};/g, (map) => map.replace(/[^\n]/g, ''));
  labels.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    for (const [, key, value] of line.matchAll(entry)) if (key !== value && !VALUE_KEYS.has(key) && !PAGE_KEYS.has(key)) found.push(`${i + 1}: ${key} -> ${value}`);
    // [key, label, test] lists: the label is the second entry
    for (const [, value] of line.matchAll(triple)) found.push(`${i + 1}: label ${value}`);
    // a stored value printed as text: `cond ? 'Text' : x.status`
    if (rawStatus.test(line)) found.push(`${i + 1}: raw stored value as text`);
    // `x === 'new' ? 'new'`: the label repeats the compared value
    for (const [, value] of line.matchAll(echo)) found.push(`${i + 1}: label ${value}`);
    // tile(key, count, label) and similar: an English value as the last argument
    for (const [, value] of line.matchAll(lastArg)) found.push(`${i + 1}: label ${value}`);
  });
  return found;
}

// source guard: texts. No label on a page or in the bot may show a stored English word; the finder is proved in the counter-check below
test('labels in public/*.js and lib/bot show German words, not stored English values', () => {
  const hits = DIRS.flatMap((d) => fs.readdirSync(path.join(APP, d)).filter((f) => f.endsWith('.js'))
    .flatMap((f) => englishLabels(fs.readFileSync(path.join(APP, d, f), 'utf8')).map((h) => `${d}/${f}:${h}`)));
  assert.deepEqual(hits, []);
});

test('counter-check: the old mail.js line is found, the fixed one is not', () => {
  assert.deepEqual(englishLabels("const MAIL_JOB_STATUS = { queued: 'wartet', running: 'KI liest …', done: 'finished', error: 'Fehler' };"), ['1: done -> finished']);
  assert.deepEqual(englishLabels("const MAIL_JOB_STATUS = { queued: 'wartet', done: 'fertig' };"), []);
  assert.deepEqual(englishLabels("  return { status: 'empty' };"), [], 'a stored value under its own key is fine');
  assert.deepEqual(englishLabels("  ['installed', 'installed', (h) => h.status === 'installed'],"), ['1: label installed']);
  assert.deepEqual(englishLabels("  ['installed', 'verbaut', (h) => h.status === 'installed'],"), []);
  assert.deepEqual(englishLabels("const fill = s.status === 'new' ? 'new' : rest;"), ['1: label new']);
  assert.deepEqual(englishLabels("${tile('new', active.filter((s) => s.status === 'new').length, 'new')}"), ['1: label new']);
  assert.deepEqual(englishLabels("return `<b>Deckel</b>\\n${s.status}${rest}`;"), ['1: raw stored value as text']);
  assert.deepEqual(englishLabels("esc([h.name, h.status === 'stock' ? 'im Lager' : h.status].join())"), ['1: raw stored value as text']);
});
