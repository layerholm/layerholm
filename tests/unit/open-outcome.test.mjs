// A print whose outcome is still open ("noch nicht bewertet") enters no rate as succeeded and none as failed; consumption, costs
// and print time count it. Once rated, every number agrees. The source scan finds code that judges success without the shared condition.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createMcp } from '../../layerholm/lib/ai/mcp.js';
import { client, setFeatures, startServer } from '../helpers.mjs';
import { mcpAnswer } from './names-step-helpers.mjs';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
let S, call, ids;

/** Run one statement on the server's database. @param {string} sql @returns {number} new row */
function add(sql, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return Number(db.prepare(sql).run(...args).lastInsertRowid); } finally { db.close(); }
}
/** Body of a GET. @param {string} url @returns {Promise<any>} */
const get = async (url) => (await call('GET', url)).body;

/** One good, one failed and one print of unknown outcome, same printer, plate, project and spool. */
function seed() {
  const printer = add("INSERT INTO printers (name, model, active, created_at) VALUES ('P1', '', 1, '2026-12-01')");
  const plate = add("INSERT INTO plates (name) VALUES ('Smooth')"), project = add("INSERT INTO projects (name, created_at) VALUES ('Crate', '2026-12-01')");
  const spool = add("INSERT INTO spools (manufacturer, material, color, weight_g, price, status) VALUES ('Test', 'PLA', 'Rot', 1000, 20, 'opened')");
  const today = new Date().toISOString().slice(0, 10);
  /** A booked print with its filament. @param {string} name @param {number} success @param {number} review @returns {number} */
  const print = (name, success, review) => {
    const id = add('INSERT INTO prints (printer_id, name, date, duration_s, planned_s, success, review, waste_pct, plate_id, project_id, grams, cost_total, photo) '
      + "VALUES (?, ?, ?, 3600, 3600, ?, ?, ?, ?, ?, 100, 2, 'x.jpg')", printer, name, today, success, review, success ? 0 : 100, plate, project);
    add("INSERT INTO print_items (print_id, spool_id, label, grams, cost) VALUES (?, ?, 'PLA Rot', 100, 2)", id, spool);
    return id;
  };
  const good = print('Part', 1, 0), bad = print('Part', 0, 0), open = print('Part', 1, 1);
  add("INSERT INTO printer_jobs (printer_id, task_key, name, started_at, ended_at, state, print_id) VALUES (?, 'k1', 'Part', ?, ?, 'UNKNOWN', ?)",
    printer, `${today}T08:00:00Z`, `${today}T09:00:00Z`, open);
  const model = add("INSERT INTO models (name, file, kind) VALUES ('Part', 'Part.stl', 'stl')");
  return { good, bad, open, plate, spool, project, today, model };
}

/** Archive, library, project groups, the failed filter and the variety comparison. @returns {Promise<Record<string, any>>} */
async function shelves() {
  const key = (await get('stockplus/sorts'))[0].key;
  const [sort] = await get(`stockplus/compare?a=${encodeURIComponent(key)}&b=`);
  return { archive: (await get('archive'))[0], library: (await get(`library/${ids.model}`)).stats, group: (await get('prints/stats')).groups[0],
    failed: (await get('prints?f=bad&limit=10')).map((p) => p.id), sort, ha: JSON.stringify(await get('homeassistant/preview')) };
}

/** Every number that judges success, gathered from the running app. @returns {Promise<Record<string, any>>} */
async function numbers() {
  const insights = await get('insights'), year = await get('review'), month = await get('monthreview'), report = await get(`comfort/report?month=${ids.today.slice(0, 7)}`);
  const stats = await get('printplus/stats'), models = await get('printplus/models'), list = await get('prints/stats'), usage = await get('usagestats');
  const metrics = await (await fetch(`${S.H}/metrics`, { headers: { authorization: `Bearer ${ids.token}` } })).text();
  const mcp = createMcp({ featOn: () => true, apiUser: () => ({ id: 1 }), call: async (me, method, url) => ({ status: 200, body: await get(url) }), allowed: () => true });
  const answer = await mcpAnswer(mcp, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'recent_prints', arguments: {} } });
  return { insights, year, month, report, stats, models: models.items || models, list, usage, metrics, mcp: answer.result.structuredContent.prints,
    trace: await get(`traceback/${ids.open}`), gallery: await get('printplus/gallery'), csv: String(await get('export/prints.csv')),
    glance: JSON.stringify(await get('glance')), spool: await get(`spoolusage/${ids.spool}`) };
}

before(async () => {
  S = await startServer({ env: { BAMBU_PLAIN: '9' } });
  call = client(S.H);
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { prometheus: true, part_traceback: true, gallery: true, print_stats: true, model_history: true, monthly_report: true, month_review: true,
    year_review: true, insights: true, plates: true, mcp: true, library: true,
    print_archive: true, variety_compare: true, home_assistant: true });
  ids = seed();
  ids.token = (await call('POST', 'metrics/token', {})).body.token;
});
after(() => S.stop());

test('open outcome: every rate leaves it out, consumption and costs count it', async () => {
  const n = await numbers();
  assert.deepEqual([n.insights.prints.count, n.insights.prints.failed, n.insights.prints.unrated, n.insights.prints.grams], [3, 1, 1, 300]);
  assert.deepEqual(n.insights.fail_by_plate.map((p) => [p.n, p.bad]), [[2, 1]]);
  assert.deepEqual(n.insights.fail_by_material.map((m) => [m.grams, m.rated_g, m.failed]), [[300, 200, 100]]);
  assert.deepEqual([n.year.prints, n.year.ok, n.year.unrated, n.year.printers[0].ok, n.year.printers[0].unrated], [3, 1, 1, 1, 1]);
  assert.deepEqual([n.month.prints, n.month.ok, n.month.unrated], [3, 1, 1]);
  assert.match(n.report.text, /3 Drucke \(1 Fehldruck, 1 noch nicht bewertet\)/);
  assert.equal(n.stats.printers.find((p) => p.prints === 3).fail_pct, 50);
  assert.deepEqual(n.stats.sorts.map((s) => [s.prints, s.failed, s.fail_pct]), [[2, 1, 50]]);
  assert.deepEqual([n.models[0].times, n.models[0].ok, n.models[0].unrated], [3, 1, 1]);
  assert.deepEqual([n.list.ok, n.list.bad, n.list.unrated], [1, 1, 1]);
  assert.deepEqual([n.usage.plates[ids.plate].prints, n.usage.plates[ids.plate].failed, n.usage.plates[ids.plate].unrated], [3, 1, 1]);
  assert.match(n.metrics, /layerholm_prints_total\{result="unrated"\} 1/);
  assert.match(n.metrics, /layerholm_prints_total\{result="good"\} 1/);
  assert.equal(n.mcp.filter((p) => p.result === 'noch nicht bewertet').length, 1);
  assert.equal(n.trace.print.result, 'unrated');
  assert.equal(n.gallery.filter((p) => p.unrated).length, 1);
  assert.match(n.csv, /noch nicht bewertet/);
  assert.match(n.glance, /"unrated":1/);
  assert.equal(n.spool.rows.filter((r) => r.unrated).length, 1);
});

test('open outcome: archive, library, project groups, filter and comparison keep it apart', async () => {
  const s = await shelves();
  for (const stats of [s.archive, s.library]) assert.deepEqual([stats.count, stats.ok, stats.unrated], [3, 1, 1]);
  assert.deepEqual([s.group.n, s.group.bad], [3, 1]);
  assert.deepEqual(s.failed, [ids.bad]);
  assert.deepEqual([s.sort.prints, s.sort.fails, s.sort.unrated, s.sort.fail_pct], [2, 1, 1, 50]);
  assert.deepEqual([(await get('printplus/stats')).sorts[0].unrated, (await get('printplus/stats')).printers.find((p) => p.prints === 3).unrated], [1, 1]);
  assert.doesNotMatch(s.ha, /Fehldruck|success|fail/);
});

test('an open print that says failed (changed while it ran) counts as unrated, not as failed as well', async () => {
  add('UPDATE prints SET success = 0, waste_pct = 100 WHERE id = ?', ids.open);
  try {
    const n = await numbers(), s = await shelves();
    assert.deepEqual([n.insights.prints.failed, n.insights.prints.partial, n.insights.prints.failed_grams, n.insights.prints.unrated], [1, 0, 100, 1]);
    assert.deepEqual(n.insights.fail_by_material.map((m) => [m.rated_g, m.failed]), [[200, 100]]);
    assert.deepEqual(n.insights.fail_reasons.map((r) => r.n), [1]);
    assert.equal(n.stats.printers.find((p) => p.prints === 3).fail_pct, 50);
    assert.deepEqual(n.stats.sorts.map((x) => [x.prints, x.failed, x.failed_g, x.unrated]), [[2, 1, 100, 1]]);
    const trend = (await get('printplus/overview')).months;
    assert.equal(trend.reduce((sum, m) => sum + m.failed, 0), 1);
    assert.deepEqual([n.list.bad, n.list.groups[0].bad, s.failed, s.sort.fails], [1, 1, [ids.bad], 1]);
    assert.match(n.report.text, /3 Drucke \(1 Fehldruck, 1 noch nicht bewertet\)/);
  } finally { add('UPDATE prints SET success = 1, waste_pct = 0 WHERE id = ?', ids.open); }
});

test('open outcome: the project group counts it apart, a broken-off one is no failure', async () => {
  assert.deepEqual((await get('prints/stats')).groups.map((g) => [g.n, g.bad, g.unrated]), [[3, 1, 1]]);
  add('UPDATE prints SET success = 0 WHERE id = ?', ids.open); // broken off, how far nobody saw
  const aborted = await get('prints/stats');
  add('UPDATE prints SET success = 1 WHERE id = ?', ids.open);
  assert.deepEqual([aborted.bad, aborted.groups[0].bad], [1, 1]);
});

test('after the rating every number counts the print like any good one', async () => {
  assert.equal((await call('PUT', `prints/${ids.open}`, { result: 'good' })).status, 200);
  const n = await numbers();
  assert.deepEqual([n.insights.prints.unrated, n.year.ok, n.year.unrated, n.month.ok, n.month.unrated], [0, 2, 0, 2, 0]);
  assert.deepEqual(n.insights.fail_by_plate.map((p) => [p.n, p.bad]), [[3, 1]]);
  assert.equal(n.stats.printers.find((p) => p.prints === 3).fail_pct, 33);
  assert.deepEqual([n.models[0].ok, n.list.ok, n.list.unrated], [2, 2, 0]);
  assert.match(n.metrics, /layerholm_prints_total\{result="good"\} 2/);
  assert.doesNotMatch(n.metrics + n.csv + JSON.stringify(n.mcp), /unrated"|noch nicht bewertet/);
});

test('badges: a print of unknown outcome neither breaks nor extends the clean streak', async () => {
  add('DELETE FROM prints');
  /** A booked good print on a day of the year. @param {string} date @param {number} review @returns {number} */
  const print = (date, review) => add("INSERT INTO prints (name, date, duration_s, success, review, grams) VALUES ('Series', ?, 60, 1, ?, 1)", date, review);
  for (let day = 1; day <= 10; day++) print(`2025-01-0${day}`.replace('-010', '-10'), 0);
  print('2025-02-05', 0);
  const open = print('2025-06-01', 1);
  add("INSERT INTO printer_jobs (printer_id, task_key, name, started_at, state, print_id) VALUES (1, 'k2', 'Series', '2025-06-01', 'UNKNOWN', ?)", open);
  assert.equal((await get('badges')).stats.streak_days, 35);
});

/** Code that judges success or failure (an open print changed while it ran may say failed, so failures need the condition too). */
const JUDGES = /\.success\b|SUM\((CASE WHEN )?(\w+\.)?success\b|(?<!\.)\bsuccess, 0\) = 0|(?<!\.)\bsuccess (= [01]|AND)\b/;
const SHARED = /unrated|open_outcome|openOutcomeSql|succeededSql|ratedSql|failedSql/;
/** Lines that may read success without the condition, with the reason. */
const ALLOWED = [
  [/throttle|keyThrottle|answer\?\.success|result\.then/, 'sign-in and lamp answers, no prints'],
  [/\.success !== undefined|body\.success/, 'what the form sends'],
  [/if \(r\.success === 0\)|!p\.success \|\| p\.flawed/, 'badges and hotend problems: the query already leaves open prints out'],
  [/ok = prints\.filter\(\(p\) => p\.success && !p\.mark\)/, 'archive averages: consumption and costs count open prints, the ok count filters them'],
  [/prev\.success \?|rf\.success/, 'capture and rebooking write a result, they count none'],
  [/SET waste_pct = 100 WHERE success = 0/, 'database step: fills the column when it is new, no print is open then'],
  [/const printsPrintResult|p\.review === 1\)/, 'result preset of the form; a print to be rated shows the pill "bewerten" first'],
  [/Number\(row\.success\)|p\.review, p\.success/, 'finished stock: review is checked first, so an open print waits and counts nowhere'],
  [/const ratedWhileRunning|const label = print\.success/, 'reads a rating a person saved, to keep it or to name it; counts nothing'],
  [/!print\.success/, 'the file of a print: print time and share of a broken-off print; counts nothing'],
];
/** Source files of server and pages. @returns {string[]} */
const sources = () => ['lib', 'public'].flatMap((dir) => fs.readdirSync(path.join(APP, dir), { recursive: true }).map(String)
  .filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f).replaceAll('\\', '/')));

test('no place judges success without the shared condition', () => {
  const found = [];
  for (const file of sources()) {
    const lines = fs.readFileSync(path.join(APP, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!JUDGES.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line) || ALLOWED.some(([pattern]) => pattern.test(line))) return;
      if (!SHARED.test(lines.slice(Math.max(0, i - 6), i + 7).join('\n'))) found.push(`${file}:${i + 1} ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(found, [], 'use lib/db/open-print.js (or the field unrated on the page)');
});
