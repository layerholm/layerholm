// Time zone, today, summer time and reporting periods

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  chooseZone, isZoneName, zoneSqlRegister, zoneApply, offsetWrite, storedZone, DEFAULT_ZONE, OFFSET_SETTING,
} from '../../layerholm/lib/core/time-zone.js';
import { environmentZone, TZ, setTimeZone, today, hourInTimeZone } from '../../layerholm/lib/util/util.js';
import { zonedNow, zoneOffsetMinutes, zoneModifier } from '../../layerholm/lib/util/local-time.js';
import { completeLastSlot, stamp } from '../../layerholm/lib/backup/backup.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { periodValid, periodCompute, periodCondition, periodOutRequest, earliestDate } from '../../layerholm/lib/util/period.js';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { source, cut } from './browser-source.mjs';

// ---------- time zone ----------
// Time zone as a setting (lib/core/time-zone.js): order of precedence (app setting, TZ_DISPLAY, default), day and hour per zone with a
// fixed clock, the SQL function local_offset() instead of the SQLite modifier 'localtime' (which follows the operating system, never
// the setting), the two "paid on" triggers that an older version must still be able to run, and the plan time of the full backup.
// Counter-check: with the old code (TZ fixed at start, 'localtime' in SQL) the day, the hour and the SQL dates stay on one zone: red.

const BERLIN = 'Europe/Berlin', NEW_YORK = 'America/New_York', TOKYO = 'Asia/Tokyo';
/** 23:30 UTC on 17 Dec 2026: Berlin 00:30 on the 18th, New York 18:30 and UTC 23:30 on the 17th, Tokyo 08:30 on the 18th */
const LATE = Date.UTC(2026, 11, 17, 23, 30, 0);
const START_ZONE = TZ, START_ENV = process.env.TZ;

/**
 * Run a function in a zone with the fixed clock, then put everything back.
 * @param {string} zone
 * @param {number} at UTC instant
 * @param {() => void} fn
 */
function inZone(zone, at, fn) {
  mock.timers.enable({ apis: ['Date'], now: at });
  try { setTimeZone(zone); fn(); } finally { mock.timers.reset(); setTimeZone(START_ZONE); if (START_ENV === undefined) delete process.env.TZ; else process.env.TZ = START_ENV; }
}

test('environment zone: the supervisor zone counts in the add-on only, TZ_DISPLAY comes first', () => {
  const ny = 'America/New_York';
  assert.deepEqual(environmentZone({}, ny, true), { zone: ny, supervisor: true }, 'add-on: zone of the supervisor');
  assert.deepEqual(environmentZone({ TZ_DISPLAY: 'Asia/Tokyo' }, ny, true), { zone: 'Asia/Tokyo', supervisor: false }, 'TZ_DISPLAY first');
  assert.equal(environmentZone({}, ny, false).zone, '', 'Docker and Linux: TZ does not count');
  assert.equal(environmentZone({}, 'Not/AZone', true).zone, '', 'unusable TZ is skipped');
  assert.equal(chooseZone('', environmentZone({}, ny, true).zone).zone, ny);
  assert.equal(chooseZone('UTC', environmentZone({}, ny, true).zone).source, 'app', 'the setting in the app still wins');
});

test('precedence: setting in the app, then TZ_DISPLAY, then Europe/Berlin; unusable values are skipped', () => {
  assert.deepEqual(chooseZone(NEW_YORK, TOKYO), { zone: NEW_YORK, source: 'app' });
  assert.deepEqual(chooseZone('', TOKYO), { zone: TOKYO, source: 'env' });
  assert.deepEqual(chooseZone(undefined, undefined), { zone: DEFAULT_ZONE, source: 'default' });
  assert.deepEqual(chooseZone('Mars/Base', 'Nowhere/City'), { zone: DEFAULT_ZONE, source: 'default' });
  assert.deepEqual(chooseZone('Mars/Base', TOKYO), { zone: TOKYO, source: 'env' });
  assert.equal(isZoneName('UTC'), true);
  assert.equal(isZoneName('+01:00'), false, 'an offset is no zone name');
  assert.equal(isZoneName('Europe/Berlin; DROP'), false);
  assert.equal(isZoneName(42), false);
});

test('day and hour follow the zone at once (live binding, no restart)', () => {
  const day = { [BERLIN]: '2026-12-18', [NEW_YORK]: '2026-12-17', UTC: '2026-12-17', [TOKYO]: '2026-12-18' };
  const hour = { [BERLIN]: 0, [NEW_YORK]: 18, UTC: 23, [TOKYO]: 8 };
  for (const zone of Object.keys(day)) {
    inZone(zone, LATE, () => {
      assert.equal(TZ, zone);
      assert.equal(today(), day[zone], `today() in ${zone}`);
      assert.equal(zonedNow().ymd, day[zone], `zonedNow in ${zone}`);
      assert.equal(hourInTimeZone(TZ), hour[zone], `hour in ${zone}`);
      assert.equal(new Date().getHours(), hour[zone], `getHours of the process follows the zone: ${zone}`);
      assert.equal(stamp(new Date()), `${day[zone]}-${String(hour[zone]).padStart(2, '0')}30`, `name stamp in ${zone}`);
    });
  }
});

test('plan time of the full backup (02:00) is wall-clock time of the chosen zone', () => {
  const plan = { enabled: true, mode: 'daily', time: '02:00', day: 0, mday: 1 };
  // last slot up to 23:30 UTC on the 17th: Berlin is at 00:30 on the 18th, before 02:00, so the slot is 02:00 on the 17th = 01:00 UTC;
  // New York is at 18:30 on the 17th: 02:00 on the 17th = 07:00 UTC; Tokyo is at 08:30 on the 18th: 02:00 on the 18th = 17:00 UTC on the 17th
  const slot = { [BERLIN]: '2026-12-17T01:00:00.000Z', [NEW_YORK]: '2026-12-17T07:00:00.000Z', [TOKYO]: '2026-12-17T17:00:00.000Z' };
  for (const zone of Object.keys(slot)) inZone(zone, LATE, () => assert.equal(completeLastSlot(plan, new Date()).toISOString(), slot[zone], zone));
});

test('the night backup starts from 03:00 in the chosen zone', () => {
  const FROM = 3;
  const at = Date.UTC(2026, 11, 17, 7, 40, 0); // Berlin 08:40, New York 02:40
  inZone(BERLIN, at, () => assert.ok(hourInTimeZone(TZ) >= FROM, 'Berlin: allowed'));
  inZone(NEW_YORK, at, () => assert.ok(hourInTimeZone(TZ) < FROM, 'New York: too early'));
});

test('offset of a zone as SQLite modifier, also across daylight saving time', () => {
  assert.equal(zoneOffsetMinutes(BERLIN, new Date(Date.UTC(2026, 0, 15, 12))), 60);
  assert.equal(zoneOffsetMinutes(BERLIN, new Date(Date.UTC(2026, 6, 15, 12))), 120);
  assert.equal(zoneModifier(NEW_YORK, new Date(Date.UTC(2026, 0, 15, 12))), '-300 minutes');
  assert.equal(zoneModifier('Asia/Kolkata', new Date(Date.UTC(2026, 0, 15, 12))), '+330 minutes');
  assert.equal(zoneModifier('UTC'), '+0 minutes');
});

/** @returns {DatabaseSync} database in memory with the SQL function */
function memoryDb() {
  const db = new DatabaseSync(':memory:');
  zoneSqlRegister(/** @type {any} */ (db));
  return db;
}

// SQLite 'now' is the real clock (the fixed clock only moves Date), so the checks of 'now' use two zones that are 25 hours apart: their calendar
// dates always differ, and the system zone can match at most one of them. Stored text (not 'now') is checked with the fixed instant.
const EAST = 'Pacific/Kiritimati', WEST = 'Pacific/Pago_Pago';
/** Calendar day of the real now in a zone. @param {string} zone @returns {string} */
const dayNow = (zone) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test('SQL: local_offset() gives the date of the chosen zone, not of the operating system', () => {
  const db = memoryDb();
  assert.notEqual(dayNow(EAST), dayNow(WEST));
  for (const zone of [EAST, WEST]) {
    setTimeZone(zone);
    try {
      assert.equal(/** @type {any} */ (db.prepare("SELECT date('now', local_offset()) AS d").get()).d, dayNow(zone), `date of today in ${zone}`);
    } finally { setTimeZone(START_ZONE); }
  }
});

test('SQL: a stored UTC time and a bad text', () => {
  const db = memoryDb();
  const at = "'2026-12-17 23:30:00'";
  const stored = `SELECT date(${at}, local_offset(${at})) AS stored, date('now', local_offset(), '-1 day') AS yesterday, date('x', local_offset('x')) AS bad`;
  /** @type {Record<string, string>} */
  const wanted = { [BERLIN]: '2026-12-18', [NEW_YORK]: '2026-12-17', UTC: '2026-12-17' };
  for (const zone of Object.keys(wanted)) {
    inZone(zone, LATE, () => {
      const row = /** @type {any} */ (db.prepare(stored).get());
      assert.equal(row.stored, wanted[zone], `date of a stored UTC time in ${zone}`);
      assert.equal(row.bad, null, 'unusable text gives NULL');
    });
  }
});

test('SQL: the modifier localtime depends on the operating system, which is why the code must not use it', () => {
  const db = memoryDb();
  /** Date by the modifier localtime while the app zone is another one. @param {string} zone @returns {string} */
  const system = (zone) => {
    setTimeZone(zone);
    try { return /** @type {any} */ (db.prepare("SELECT date('now', 'localtime') AS d").get()).d; } finally { setTimeZone(START_ZONE); }
  };
  if (process.platform === 'win32') assert.equal(system(EAST), system(WEST), 'Windows: localtime ignores TZ, so it stays on the zone of the system');
  else for (const zone of [EAST, WEST]) assert.equal(system(zone), dayNow(zone), `${process.platform}: localtime follows TZ, which setTimeZone sets (${zone})`);
});

test('no SQL in the app uses the modifier localtime any more (except the fallback of the triggers)', () => {
  /** @type {string[]} */
  const hits = [];
  /** Walk the folder and note every line with the modifier. @param {string} dir @returns {void} */
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (file.endsWith('.js') && !/db[\\/]schema\.js$|core[\\/]time-zone\.js$/.test(file)) {
        fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => { if (/['"]localtime['"]/.test(line) && !/^\s*(\/\/|\*)/.test(line)) hits.push(`${file}:${i + 1}`); });
      }
    }
  };
  for (const folder of ['lib', 'gateway/lib']) walk(fileURLToPath(new URL(`../../layerholm/${folder}/`, import.meta.url)));
  assert.deepEqual(hits, []);
});

/** Insert a paid project and read its date. @param {DatabaseSync} db @returns {string} */
function paidDate(db) {
  db.exec("INSERT INTO projects (name, paid) VALUES ('p', 1)");
  return String(/** @type {any} */ (db.prepare('SELECT paid_at FROM projects ORDER BY id DESC LIMIT 1').get()).paid_at);
}

test('trigger "paid on": date of the chosen zone through the offset row; falls back to the system without it', () => {
  const db = /** @type {any} */ (memoryDb());
  setupSchema(db);
  for (const zone of [EAST, WEST]) {
    setTimeZone(zone);
    try { offsetWrite(db); assert.equal(paidDate(db), dayNow(zone), `paid_at in ${zone}`); } finally { setTimeZone(START_ZONE); }
  }
  const update = /** @type {any} */ (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'projects_paid_at_update'").get()).sql;
  assert.ok(update.includes('time_zone_offset'), 'the trigger reads the offset row');
  assert.ok(!/local_offset/.test(update), 'the trigger calls no function of the app: an older version could not run it');
  db.prepare('DELETE FROM settings WHERE key = ?').run(OFFSET_SETTING);
  assert.match(paidDate(db), /^\d{4}-\d{2}-\d{2}$/, 'without the row the system date is used');
  // an older version's trigger (modifier localtime) is replaced at the next start
  db.exec(`DROP TRIGGER projects_paid_at_update; CREATE TRIGGER projects_paid_at_update AFTER UPDATE OF paid ON projects
    WHEN NEW.paid = 1 AND COALESCE(OLD.paid, 0) = 0 AND NEW.paid_at IS NULL BEGIN UPDATE projects SET paid_at = date('now', 'localtime') WHERE id = NEW.id; END`);
  setupSchema(db);
  assert.ok(/** @type {any} */ (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'projects_paid_at_update'").get()).sql.includes('time_zone_offset'), 'old trigger replaced');
});

test('way back: an older version, which does not know the function, runs the new triggers and ignores the new rows', () => {
  const source = /** @type {any} */ (memoryDb());
  setupSchema(source);
  setTimeZone(EAST);
  try { zoneApply(source, undefined); } finally { setTimeZone(START_ZONE); }
  const older = /** @type {any} */ (new DatabaseSync(':memory:')); // no local_offset(): like the older version
  older.exec(source.prepare("SELECT group_concat(sql, ';') AS s FROM sqlite_master WHERE type IN ('table','trigger') AND name NOT LIKE 'sqlite_%'").get().s);
  older.exec("INSERT INTO settings (key, value) VALUES ('time_zone', '\"Pacific/Kiritimati\"'), ('time_zone_offset', '+840 minutes')");
  assert.equal(paidDate(older), dayNow(EAST), 'the trigger works in the older version and keeps the date of the zone');
  older.exec("INSERT INTO projects (name, paid) VALUES ('q', 0)");
  older.exec("UPDATE projects SET paid = 1 WHERE name = 'q'");
  assert.equal(older.prepare("SELECT paid_at FROM projects WHERE name = 'q'").get().paid_at, dayNow(EAST));
});

// ---------- period ----------
// Reporting period of the evaluations (lib/util/period.js): check values and turn them into first/last days and bars.
// Owner request (2026-12-01): filter print statistics and overview by year and month, periods longer than 6 months selectable.

const TODAY = '2026-12-01';

test('valid and invalid values', () => {
  for (const w of ['6m', '12m', 'all', '2000', '2026', '2026-01', '2026-12', '2024-02']) assert.ok(periodValid(w, TODAY), w);
  for (const w of ['', '3m', '24m', 'ALLES', '1999', '2027', '9999', '2026-13', '2026-00', '2026-1', '26', '2026-01-01', "6m' OR 1=1", '2026 ', ' 2026', '+2026']) {
    assert.equal(periodValid(w, TODAY), false, JSON.stringify(w));
  }
});

test('quick choice current and last month (rework 2026-12-01): daily bars, also across the turn of the year', () => {
  for (const w of ['month', 'last_month']) assert.ok(periodValid(w, TODAY), w);
  for (const w of ['Month', 'last_month2', 'months', 'latest']) assert.equal(periodValid(w, TODAY), false, w);
  const before = periodCompute('last_month', '2026-01-15', null);
  assert.equal(before.key, 'last_month');
  assert.equal(before.unit, 'day');
  assert.equal(before.from, '2025-12-01');
  assert.equal(before.until, '2026-01-01');
  assert.equal(before.buckets.length, 31);
  assert.equal(before.all, false);
  const current = periodCompute('month', '2024-02-10', null);
  assert.equal(current.from, '2024-02-01');
  assert.equal(current.until, '2024-03-01');
  assert.equal(current.buckets.length, 29);
  assert.deepEqual(periodCondition(current, 'date').args, ['2024-02-01', '2024-03-01']);
});

test('last 6 and 12 months, also across the turn of the year', () => {
  const six = periodCompute('6m', TODAY, '2024-03-15');
  assert.deepEqual(six.buckets, ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(six.from, '2026-07-01');
  assert.equal(six.until, '2026-12-02');
  assert.equal(six.unit, 'month');
  assert.equal(six.all, false);
  const twelve = periodCompute('12m', '2026-03-31', null);
  assert.equal(twelve.buckets.length, 12);
  assert.equal(twelve.buckets[0], '2025-04');
  assert.equal(twelve.buckets[11], '2026-03');
  assert.equal(twelve.from, '2025-04-01');
  assert.equal(twelve.until, '2026-04-01');
});

test('year: twelve months, end exclusive on 1 January of the next year', () => {
  const year = periodCompute('2024', TODAY, '2024-03-15');
  assert.equal(year.from, '2024-01-01');
  assert.equal(year.until, '2025-01-01');
  assert.equal(year.buckets.length, 12);
  assert.equal(year.buckets[0], '2024-01');
  assert.equal(year.dateChars, 7);
  assert.deepEqual(year.years, ['2026', '2025', '2024']);
});

test('month: one bar per day (leap year, December)', () => {
  const feb = periodCompute('2024-02', TODAY, null);
  assert.equal(feb.unit, 'day');
  assert.equal(feb.dateChars, 10);
  assert.equal(feb.buckets.length, 29);
  assert.equal(feb.from, '2024-02-01');
  assert.equal(feb.until, '2024-03-01');
  const december = periodCompute('2025-12', TODAY, null);
  assert.equal(december.buckets.length, 31);
  assert.equal(december.until, '2026-01-01');
});

test('all-time value: no limit for sums; one bar per month up to 24 months, otherwise per year', () => {
  const short = periodCompute('all', TODAY, '2025-06-03');
  assert.equal(short.unit, 'month');
  assert.equal(short.buckets[0], '2025-06');
  assert.equal(short.buckets.length, 19);
  const long = periodCompute('all', TODAY, '2019-07-01');
  assert.equal(long.unit, 'year');
  assert.deepEqual(long.buckets, ['2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  assert.deepEqual(periodCondition(long, 'date'), { sql: '1 = 1', args: [] });
  // nonsense early data (before 2000) or no data: bars only for today
  assert.deepEqual(periodCompute('all', TODAY, '1970-01-01').buckets, ['2026-12']);
  assert.deepEqual(periodCompute('all', TODAY, null).years, ['2026']);
});

test('SQL condition with placeholders, never with the value in the text', () => {
  const b = periodCondition(periodCompute('2025', TODAY, null), 'p.date');
  assert.equal(b.sql, 'p.date >= ? AND p.date < ?');
  assert.deepEqual(b.args, ['2025-01-01', '2026-01-01']);
  assert.deepEqual(periodCondition(null, 'date'), { sql: '1 = 1', args: [] });
});

test('from the request: default, invalid gives 400, earliest date from the database', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE prints (date TEXT); CREATE TABLE usage_log (date TEXT); CREATE TABLE spools (purchase_date TEXT); CREATE TABLE expenses (date TEXT);
    INSERT INTO prints VALUES ('2025-04-02'), ('broken'), ('1970-01-01'); INSERT INTO spools VALUES ('2024-11-30'), (NULL);`);
  assert.equal(earliestDate(db), '2024-11-30'); // hotends is missing: does not count, no crash
  /**
   * Request address with a query part.
   * @param {string} q e.g. "?period=2024"
   * @returns {URL}
   */
  const url = (q) => new URL(`http://x/api/insights${q}`);
  assert.equal(periodOutRequest(url(''), db, null), null);
  assert.equal(periodOutRequest(url(''), db, '6m').key, '6m');
  const yearToday = new Date().getFullYear(); // periodOutRequest uses the real today (since 11/2024 more than 24 months, so one bar per year)
  assert.deepEqual(periodOutRequest(url('?period=all'), db, '6m').buckets, Array.from({ length: yearToday - 2023 }, (_, i) => String(2024 + i)));
  for (const wrong of ['1999', '2024-13', 'whatever', '9999']) {
    assert.throws(() => periodOutRequest(url(`?period=${wrong}`), db, null), (e) => e.status === 400 && /Ungültiger Zeitraum/.test(e.message), wrong);
  }
});

test('period object (API answer): English field names only, no old ones', () => {
  const answer = periodCompute('all', TODAY, '2019-07-01');
  assert.deepEqual(Object.keys(answer).sort(), ['all', 'buckets', 'dateChars', 'from', 'key', 'unit', 'until', 'years']);
  assert.equal(answer.all, true);
  assert.equal(periodCompute('2025', TODAY, null).all, false);
});

// ---------- today is local ----------
// "Today" is the day where the user is. new Date().toISOString() gives the day in UTC: between midnight and 02:00 in Germany that is yesterday.
// The date field of the overhead contribution did that. Runs the real dialog at such a moment and looks for siblings in the whole app.

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** The UTC day of this very moment taken as today */
const UTC_TODAY = /new Date\(\)\.toISOString\(\)\.(?:slice|substring)\(0, ?(?:10|7|4)\)/;

/** The app's today() from basics.js. */
const TODAY_TODAY_IS_LOCAL = /const localIsoDate[\s\S]*?\nconst today = .*\n/;

test('overhead contribution shortly after midnight: the date field shows the new day', () => {
  mock.timers.enable({ apis: ['Date'], now: new Date(2027, 5, 10, 0, 30) }); // half past midnight on the local clock
  try {
    const seen = mock.fn();
    const box = vm.createContext({ ROUTES: {}, USAGE_OVERHEAD_HINT: '', USAGE_OVERHEAD_LEAD: '', Date, document: {},
      esc: String, $: mock.fn(), store: { get: mock.fn(), set: mock.fn() }, formOpenModal: seen, dateAttrs: () => '' });
    const read = [fs.readFileSync(path.join(APP, 'public', 'basics.js'), 'utf8').match(TODAY_TODAY_IS_LOCAL)?.[0],
      fs.readFileSync(path.join(APP, 'public', 'overhead-costs.js'), 'utf8')];
    vm.runInContext(`${read.join('\n')}\n;overheadDialog();`, box);
    const { body } = seen.mock.calls[0].arguments[0];
    assert.match(body, /name="date" value="2027-06-10"/);
  } finally { mock.timers.reset(); }
});

test('no file of the app takes the UTC day as today', () => {
  const files = ['lib', 'public', 'gateway'].flatMap((d) => fs.readdirSync(path.join(APP, d), { recursive: true }).map((f) => path.join(d, String(f))))
    .filter((f) => f.endsWith('.js') && !f.includes('node_modules'));
  // source guard: the pattern is the defect itself, wherever it stands
  assert.deepEqual(files.filter((f) => UTC_TODAY.test(fs.readFileSync(path.join(APP, f), 'utf8'))), []);
});

// ---------- airtight summer time ----------
// Unit test: airtight days across the daylight-saving change (audit run 9, F9d-05). With local-noon timestamps the change day in March
// has 23 hours, and Math.floor counted one day too few (27.03.→29.03.2027 = 1 instead of 2), so the spool counted as exposed to air one day longer than
// it should. Runs in a child process with TZ=Europe/Berlin so the time zone reliably applies; server and browser
// (public/stock.js) calculate the same way. Control check (4358371): 1 and 6 instead of 2 and 7.

const MODULE = new URL('../../layerholm/lib/inventory/airtight.js', import.meta.url).href;
/**
 * Calculate airtightDays in Berlin time.
 * @param {string} since airtight since
 * @param {string} today today
 * @returns {number}
 */
function daysBerlin(since, today) {
  const code = `import(${JSON.stringify(MODULE)}).then((m) => console.log(m.airtightDays({ opened_at: '2027-03-01', airtight_since: '${since}' }, '${today}')))`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 300000, env: { ...process.env, TZ: 'Europe/Berlin' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return Number(r.stdout.trim());
}

test('F9d-05: über die Sommerzeit-Umstellung (März) volle Tage', () => {
  assert.equal(daysBerlin('2027-03-27', '2027-03-29'), 2);
  assert.equal(daysBerlin('2027-03-27', '2027-04-03'), 7);
  assert.equal(daysBerlin('2027-10-30', '2027-11-01'), 2); // autumn
  assert.equal(daysBerlin('2027-03-10', '2027-03-12'), 2); // without a time change
});

test('F9d-05: Browser rechnet über die Umstellung genauso viele Tage wie der Server', () => {
  const page = cut(source('stock.js'), 'function stockAirtightDays');
  /** stockAirtightDays of the stock page in Berlin time. @param {string} since @param {string} today @returns {number} */
  const days = (since, today) => {
    const code = `const MS_PER_DAY = 86400000; const today = () => '${today}';
${page}
console.log(stockAirtightDays({ airtight_since: '${since}' }, '2027-03-01'));`;
    const r = spawnSync(process.execPath, ['-e', code], { timeout: 300000, env: { ...process.env, TZ: 'Europe/Berlin' }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return Number(r.stdout.trim());
  };
  for (const [since, until, n] of [['2027-03-27', '2027-03-29', 2], ['2027-03-27', '2027-04-03', 7], ['2027-10-30', '2027-11-01', 2]]) {
    assert.equal(days(since, until), n, `${since} to ${until}`);
  }
});
