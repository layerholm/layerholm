// Quiet hours and PV windows on the two days the clocks change: the window starts and ends at the wall time that is set, in a zone with and
// without daylight saving; the same calculation reads the hour of old Shelly Cloud data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSchedule } from '../../layerholm/lib/core/schedule.js';
import { setTimeZone } from '../../layerholm/lib/util/util.js';
import { zoneParts } from '../../layerholm/lib/util/local-time.js';

const core = { db: null, late: {} };
createSchedule(core);

/** Wall time of an instant in a zone, "DD.MM HH:MM". @param {string} zone @param {number} ms @returns {string} */
const wall = (zone, ms) => {
  const p = zoneParts(zone, new Date(ms)), two = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${two(p.day)}.${two(p.month)} ${two(p.hour)}:${two(p.minute)}`;
};
/** Start and end of the window that begins on this day. @param {string} zone @param {string} spec @param {string} ymd @returns {string[]} */
function windowOn(zone, spec, ymd) {
  setTimeZone(zone);
  const day = `${ymd.slice(8)}.${ymd.slice(5, 7)}`;
  const [from, to] = core.windowsOf(spec, Date.parse(`${ymd}T12:00:00Z`)).find(([a]) => wall(zone, a).startsWith(day));
  return [wall(zone, from), wall(zone, to)];
}

test('Europe/Berlin, clocks go forward and back: the set wall time', () => {
  assert.deepEqual(windowOn('Europe/Berlin', '01:00-07:00', '2027-03-28'), ['28.03 01:00', '28.03 07:00']);
  assert.deepEqual(windowOn('Europe/Berlin', '01:30-06:00', '2027-10-31'), ['31.10 01:30', '31.10 06:00']);
  assert.deepEqual(windowOn('Europe/Berlin', '22:00-07:00', '2027-03-27'), ['27.03 22:00', '28.03 07:00']);
  assert.deepEqual(windowOn('Europe/Berlin', '22:00-07:00', '2027-10-30'), ['30.10 22:00', '31.10 07:00']);
});

test('America/New_York and a zone without daylight saving', () => {
  assert.deepEqual(windowOn('America/New_York', '06:00-08:00', '2027-03-14'), ['14.03 06:00', '14.03 08:00']);
  for (const day of ['2027-03-28', '2027-10-31']) {
    const [from, to] = windowOn('Asia/Tokyo', '01:00-07:00', day);
    assert.deepEqual([from.slice(6), to.slice(6)], ['01:00', '07:00'], day);
  }
});
