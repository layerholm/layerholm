// Unit tests: tiered retention (lib/core/retention.js). Run: node --test tests/unit/
// Calendar for checking by hand: 25.11.2026 = Wednesday, ISO week 48 = Mon 23.11. – Sun 29.11.; W47 = 16.–22.11., W46 = 9.–15.11.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateOfName, isoWeek, pickKeep, levelsFromCount, LEVELS_DEFAULT } from '../../layerholm/lib/core/retention.js';
import { OLD_COMPLETE_PACKAGE } from '../legacy/german-data-slice2.mjs';

const DAY_MS = 86400000;
/** n days before the date as YYYY-MM-DD. */
const minus = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
/** daily backups of the last n days up to and including `bis`. */
const daily = (until, n) => Array.from({ length: n }, (_, i) => minus(until, i)).map((date) => ({ name: `layerholm-${date}.tar`, date }));
const days = (names) => names.map((n) => dateOfName(n));

test('Datum aus dem Dateinamen', () => {
  assert.equal(dateOfName('layerholm-2026-11-25.tar'), '2026-11-25');
  assert.equal(dateOfName(OLD_COMPLETE_PACKAGE), '2026-11-25 0300');
  assert.equal(dateOfName('layerholm-2026-01-05.db'), '2026-01-05');
  assert.equal(dateOfName('notizen.txt'), null);
});

test('ISO-Kalenderwoche', () => {
  assert.equal(isoWeek('2026-11-25'), '2026-W48');
  assert.equal(isoWeek('2026-12-31'), '2026-W53');   // Thursday → week belongs to 2026
  assert.equal(isoWeek('2027-01-01'), '2026-W53');   // Friday of the same week
  assert.equal(isoWeek('2027-01-04'), '2027-W01');   // first Monday of 2027
  assert.equal(isoWeek('2024-12-30'), '2025-W01');   // Monday, Thursday of this week is 02.01.2025
});

test('Vorgabe der Stufen', () => {
  assert.deepEqual({ ...LEVELS_DEFAULT }, { daily: 7, weekly: 4, monthly: 12, yearly: 0 });
});

test('nur täglich: die neuesten N Tage', () => {
  const r = pickKeep(daily('2026-11-25', 10), { daily: 3, weekly: 0, monthly: 0, yearly: 0 });
  assert.deepEqual(days(r.keep), ['2026-11-25', '2026-11-24', '2026-11-23']);
  assert.equal(r.remove.length, 7);
});

test('Stufen bauen aufeinander auf (7 Tage + 2 Wochen)', () => {
  // daily: 25.–19.11. · weekly: W48 and W47 are already covered by the days (do not count),
  // so the last one each of W46 (Sun 15.11.) and W45 (Sun 08.11.) → reaches back 17 days, not just 14
  const r = pickKeep(daily('2026-11-25', 30), { daily: 7, weekly: 2, monthly: 0, yearly: 0 });
  assert.deepEqual(days(r.keep), ['2026-11-25', '2026-11-24', '2026-11-23', '2026-11-22', '2026-11-21', '2026-11-20', '2026-11-19',
    '2026-11-15', '2026-11-08']);
});

test('gezählt werden Zeiträume mit Sicherung, nicht der Kalender', () => {
  // break in October/November: three daily backups remain anyway
  const items = ['2026-11-25', '2026-11-24', '2026-10-01', '2026-09-30'].map((date) => ({ name: `layerholm-${date}.tar`, date }));
  assert.deepEqual(days(pickKeep(items, { daily: 3, weekly: 0, monthly: 0, yearly: 0 }).keep), ['2026-11-25', '2026-11-24', '2026-10-01']);
});

test('neueste bleibt immer, Dateien ohne Datum werden nie gelöscht', () => {
  const r = pickKeep([{ name: 'a-2026-01-01.tar', date: '2026-01-01' }, { name: 'odd.tar', date: '' }], { daily: 0, weekly: 0, monthly: 0, yearly: 0 });
  assert.deepEqual(r.keep, ['a-2026-01-01.tar', 'odd.tar']);
  assert.deepEqual(pickKeep([], LEVELS_DEFAULT), { keep: [], remove: [] });
});

test('„N Tage behalten“ in Stufen umrechnen', () => {
  assert.deepEqual(levelsFromCount(0), { daily: 1, weekly: 0, monthly: 0, yearly: 0 });   // at least 1
  assert.deepEqual(levelsFromCount(5), { daily: 5, weekly: 0, monthly: 0, yearly: 0 });
  assert.deepEqual(levelsFromCount(7), { daily: 7, weekly: 0, monthly: 0, yearly: 0 });
  // 10: weeks = ceil((10 − 7) / 7) + 1 = 2 · covered 14 ≥ 10 → no months
  assert.deepEqual(levelsFromCount(10), { daily: 7, weekly: 2, monthly: 0, yearly: 0 });
  // 30: weeks = min(4, ceil(23 / 7) + 1 = 5) = 4 · covered 28 < 30 → months from the end of the daily tier:
    //     ceil((30 − 7 + 1) / 30) + 1 = ceil(0.8) + 1 = 2
  assert.deepEqual(levelsFromCount(30), { daily: 7, weekly: 4, monthly: 2, yearly: 0 });
  // 58: ceil(52 / 30) + 1 = 3 (until 11/2026 it was 2 – that reached back only 56 days, e.g. on 25.11.2026)
  assert.deepEqual(levelsFromCount(58), { daily: 7, weekly: 4, monthly: 3, yearly: 0 });
  // 400: ceil(394 / 30) + 1 = 15
  assert.deepEqual(levelsFromCount(400), { daily: 7, weekly: 4, monthly: 15, yearly: 0 });
});

test('levelsFromCount(N) reicht bei täglichen Sicherungen mindestens N Tage zurück (jeder Wochentag als „heute“)', () => {
  for (let wd = 0; wd < 7; wd++) {
    const today = minus('2026-11-29', wd);                // Sun 29.11. back to Mon 23.11.
    const items = daily(today, 600);
    for (let n = 1; n <= 400; n++) {
      const keep = pickKeep(items, levelsFromCount(n)).keep.map((x) => dateOfName(x)).sort();
      const oldest = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${keep[0]}T12:00:00Z`)) / DAY_MS);
      // "N days" = today and the N − 1 days before
      assert.ok(oldest >= n - 1, `N = ${n}, heute ${today}: älteste behaltene Sicherung nur ${oldest} Tage alt`);
    }
  }
});
