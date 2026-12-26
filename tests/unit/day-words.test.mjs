// "today", "yesterday", "n days ago" count calendar days (not 24-hour blocks or UTC midnight), and a lost connection is said in German.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** Stand-ins for the helpers of the app: today is the 24th. */
/** Today. @returns {string} */
const today = () => '2026-12-24';
/** Calendar day of a date. @param {Date} d @returns {string} */
const localIsoDate = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
/** Date whose now() is fixed. @param {number} ms @returns {DateConstructor} */
const frozen = (ms) => {
  const Frozen = class extends Date {};
  Frozen.now = () => ms;
  return Frozen;
};
/** Time of day. @returns {string} */
const pagesTimeHhmm = () => '00:05';
const globals = { today, localIsoDate, pagesTimeHhmm, MS_PER_DAY: 86400000 };

test('an order of today is from today, however late in the day', () => {
  const line = /^const inflowDaysAgo = .*$/m.exec(source('inflow.js'))[0];
  const ago = vm.runInNewContext(`${line}\ninflowDaysAgo`, { ...globals, Date: frozen(Date.parse('2026-12-24T18:00:00Z')) });
  assert.deepEqual(['2026-12-24', '2026-12-23T23:00:00', '2026-12-17'].map(ago), [0, 1, 7]);
});

test('the bin says "yesterday" for something deleted late yesterday evening', () => {
  const ago = vm.runInNewContext(`${cut(source('more.js'), 'function moreTrashAgo')} moreTrashAgo`, { ...globals, Date: frozen(new Date(2026, 11, 24, 0, 30).getTime()) });
  assert.match(ago(new Date(2026, 11, 23, 23, 50).toISOString()), /^gestern$/);
  assert.equal(ago(new Date(2026, 11, 24, 0, 5).toISOString()), 'heute 00:05');
  assert.equal(ago(new Date(2026, 11, 20, 12, 0).toISOString()), 'vor 4 Tagen');
});

test('"Failed to fetch" of the browser becomes a German sentence', () => {
  const errorText = vm.runInNewContext(`${source('basics.js').match(/^const API_NO_CONNECTION = .*$/m)[0]}
${cut(source('basics.js'), 'function errorText')} errorText`);
  for (const own of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
    assert.match(errorText(own), /^Keine Verbindung zu Layerholm\./);
  }
  assert.equal(errorText('Name fehlt'), 'Name fehlt');
});
