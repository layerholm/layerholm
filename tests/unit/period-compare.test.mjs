// The stretch before a period and the key figures of both (lib/billing/period-compare.js): month end, leap year, year change, running periods.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL } from '../helpers.mjs';

const { periodBefore, monthsBefore, compareFigures } = await import(`${APP_URL}/lib/billing/period-compare.js`);
const { periodCompute, today, setTimeZone } = await import(`${APP_URL}/lib/util/period.js`).then(async (p) => ({ ...p, ...await import(`${APP_URL}/lib/util/util.js`) }));
const { setupSchema } = await import(`${APP_URL}/lib/db/schema.js`);

/** "from until" of the stretch before. @param {string} key @param {string} day @returns {string} */
const before = (key, day) => {
  const b = periodBefore(periodCompute(key, day, '2023-01-01'), day);
  return b ? `${b.from} ${b.until}` : 'none';
};

test('a day the month does not have becomes its last day', () => {
  assert.equal(monthsBefore('2026-03-31', 1), '2026-02-28');
  assert.equal(monthsBefore('2024-03-31', 1), '2024-02-29');
  assert.equal(monthsBefore('2024-02-29', 12), '2023-02-28');
  assert.equal(monthsBefore('2027-01-15', 1), '2026-12-15');
});

test('a running period is compared with the same part of the one before', () => {
  assert.equal(before('month', '2026-12-12'), '2026-11-01 2026-11-13');
  assert.equal(before('month', '2026-03-31'), '2026-02-01 2026-03-01', '31 March against all of February');
  assert.equal(before('month', '2026-02-28'), '2026-01-01 2026-01-29');
  assert.equal(before('month', '2027-01-05'), '2026-12-01 2026-12-06', 'over the turn of the year');
  assert.equal(before('2026', '2026-02-10'), '2025-01-01 2025-02-11', 'this year against the same weeks of last year');
  assert.equal(before('2028', '2028-02-29'), '2027-01-01 2027-03-01', 'leap day');
  assert.equal(before('12m', '2027-01-01'), '2025-02-01 2026-01-02');
});

test('a finished period is compared with the whole stretch before; "all" with nothing', () => {
  assert.equal(before('last_month', '2027-01-05'), '2026-11-01 2026-12-01');
  assert.equal(before('2024-02', '2026-12-30'), '2024-01-01 2024-02-01');
  assert.equal(before('2024', '2026-12-30'), '2023-01-01 2024-01-01');
  assert.equal(before('all', '2026-12-30'), 'none');
});

test('figures: only the same days count, open prints enter no rate, lost rolls no count; no data before, no comparison', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  /** The figures of December as of the 10th. */
  const compare = () => compareFigures(db, periodCompute('month', '2026-12-10', null), '2026-12-10');
  const print = db.prepare('INSERT INTO prints (name, date, duration_s, grams, cost_total, success, review, open_outcome) VALUES (?, ?, 3600, 100, 2, ?, ?, ?)');
  print.run('now', '2026-12-01', 1, 0, 0);
  print.run('open', '2026-12-10', 0, 1, 1);
  assert.equal(compare().before, null, 'nothing from before yet');
  assert.equal(compare().previous, null);
  print.run('same days', '2026-11-10', 0, 0, 0);
  print.run('later in November', '2026-11-11', 1, 0, 0);
  assert.equal(compare().before, null, 'data only from the 10th on: no comparison with a part of the month');
  print.run('covers all of November', '2026-10-31', 1, 0, 0);
  const spool = db.prepare("INSERT INTO spools (manufacturer, material, status, emptied_at, notes) VALUES ('Testmarke', 'PLA', 'empty', ?, ?)");
  spool.run('2026-12-03', '');
  spool.run('2026-12-03', 'bei Inventur 2026 nicht gefunden');
  const { now, before: earlier, previous, weeks } = compare();
  assert.deepEqual([now.prints, now.rated, now.ok, now.emptied, now.hours], [2, 1, 1, 1, 2]);
  assert.deepEqual([earlier.prints, earlier.ok], [1, 0]);
  assert.deepEqual(previous, { from: '2026-11-01', last: '2026-11-10' });
  assert.equal(weeks, 10 / 7);
});

test('today is the day of the set time zone, also over the turn of the year', () => {
  const real = Date;
  globalThis.Date = class extends real { constructor(...a) { super(...(a.length ? a : ['2026-12-31T23:30:00Z'])); } };
  try {
    setTimeZone('Europe/Berlin');
    assert.equal(before('month', today()), '2026-12-01 2026-12-02', '1 January there');
    setTimeZone('America/New_York');
    assert.equal(before('month', today()), '2026-11-01 2026-12-01', 'still 31 December');
  } finally { globalThis.Date = real; setTimeZone('Europe/Berlin'); }
});
