// The same amount and the same time read the same everywhere: grams with one decimal, print time below one hour in minutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { formatGramsText } from '../../layerholm/lib/util/util.js';

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);
/** Source text of a browser script. @param {string} name */
const publicSource = (name) => fs.readFileSync(new URL(name, PUBLIC), 'utf8');
/** One top-level const arrow function out of a browser script. @param {string} file @param {string} name @returns {Function} */
function pick(file, name) {
  const code = publicSource(file).match(new RegExp(`^const ${name} = [\\s\\S]*?;$(?=\\n(?:const|/|function))|^const ${name} = [\\s\\S]*?\\n\\};`, 'm'))[0];
  /** Number as the app writes it. @param {number} n @param {number} [d] */
  const fmtNum = (n, d = 1) => (Number(n) || 0).toLocaleString('de-DE', { maximumFractionDigits: d });
  return vm.runInNewContext(`${code}\n${name}`, { fmtNum, BELOW_KG_G: 999.5, KG_G: 1000, PAGES_MIN_PER_H: 60 });
}

test('12,5 g stays 12,5 g in the app and in messages', () => {
  assert.equal(pick('basics.js', 'fmtWeight')(12.5), '12,5\u00a0g');
  assert.equal(formatGramsText(12.5), '12,5 g');
});

test('twelve minutes read as minutes, from one hour on as hours', () => {
  const duration = pick('pages.js', 'pagesFmtDur');
  assert.equal(duration(12 * 60), '12\u00a0min');
  assert.equal(duration(125 * 60), '2\u00a0h\u00a005\u00a0min');
});

test('no page writes a print time or a printed amount with its own rounding', () => {
  const pages = ['analysis.js', 'prints.js', 'print-statistics.js', 'month-review.js', 'year-review.js', 'basics.js', 'glance.js', 'wish-day-load.js',
    'projects.js', 'print-archive.js', 'library.js'];
  const hours = /fmtNum\((?:p|pr|r|d|i|t|stats|it|check|u|q\.printed|q\.planned|progress)\.(?:left_)?hours, \d\)\}? h|fmtNum\(sum\('hours'\), 0\)\}? h/;
  const grams = /fmtNum\((?:p\.failed_grams|p\.grams|m\.grams|gr\.grams|h\.grams|g\.avg_g|st\.avg_g|r\.heaviest\.grams), 0\)\} g/;
  for (const name of pages) {
    // source guard: forbidden pattern over the listed pages, a second rounding of print hours
    assert.doesNotMatch(publicSource(name), hours, `${name}: print time`);
    // source guard: forbidden pattern over the listed pages, a second rounding of grams
    assert.doesNotMatch(publicSource(name), grams, `${name}: grams`);
  }
});

test('no hours are written through the plain number format', () => {
  for (const name of fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js'))) {
    // source guard: forbidden pattern over all page files, hours through the plain number format
    assert.doesNotMatch(publicSource(name), /fmtNum\(\s*p\.hours(\s*\* 3600)?\)\}/, name);
  }
});
