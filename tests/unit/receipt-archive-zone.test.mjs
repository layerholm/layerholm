// The receipt archive plans in the time zone of the app (default Europe/Berlin), not in the zone of the process.
// Checked with the process in UTC and in New York.
// Usage: node --test tests/unit/receipt-archive-zone.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ_DISPLAY = 'Europe/Berlin';
const { lastSlot, nextSlot } = await import('../../layerholm/lib/billing/receipt-archive.js');

/** @param {Date|null} d @returns {string|undefined} */
const iso = (d) => d?.toISOString();

for (const [zone, offset] of [['UTC', 0], ['America/New_York', 300]]) { // a container without a zone, a computer far from the app zone
  /** A test that runs with this zone as the zone of the process. @param {string} name @param {() => void} body */
  const inZone = (name, body) => test(`${zone}: ${name}`, () => {
    process.env.TZ = zone;
    assert.equal(new Date('2026-11-25T12:00:00Z').getTimezoneOffset(), offset, 'the process really runs in this zone');
    body();
  });
  inZone('daily 02:30 means 02:30 in the app zone, also across the change to summer time', () => {
    const daily = { mode: 'daily', time: '02:30', day: 0 };
    assert.equal(iso(lastSlot(daily, new Date('2026-11-25T10:00:00Z'))), '2026-11-25T01:30:00.000Z');
    assert.equal(iso(nextSlot(daily, new Date('2026-11-25T10:00:00Z'))), '2026-11-26T01:30:00.000Z');
    assert.equal(iso(nextSlot(daily, new Date('2027-03-27T10:00:00Z'))), '2027-03-28T01:30:00.000Z'); // 02:30 does not exist that night
    assert.equal(iso(lastSlot(daily, new Date('2027-03-29T10:00:00Z'))), '2027-03-29T00:30:00.000Z');
  });

  inZone('weekly: the weekday counts in the app zone', () => {
    const weekly = { mode: 'weekly', time: '00:30', day: 0 }; // Sunday 00:30 Berlin is still Saturday in UTC
    assert.equal(iso(lastSlot(weekly, new Date('2026-11-25T10:00:00Z'))), '2026-11-21T23:30:00.000Z');
    assert.equal(iso(nextSlot(weekly, new Date('2026-11-25T10:00:00Z'))), '2026-11-28T23:30:00.000Z');
  });
}
