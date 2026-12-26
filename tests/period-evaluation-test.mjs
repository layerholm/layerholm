// Test of the period filter of the evaluations (request of the owner 01.12.2026): print statistics and overview by year and month,
// print statistics also over 12 months or everything.
//  1. printplus/overview: without a value as before 6 months; 12m, year (12 month bars), month (day bars), all (year bars)
//  2. insights and stats: without a value as before (all), with a period only the prints, expenses, purchases and consumption in it;
//     costs per printer count purchase, items and prints only within the period
//  3. invalid values (year before 2000 or in the future, month 13, text, SQL) → 400 on all three routes
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import { ok } from './helpers.mjs';
import { beforeMonths, TODAY, serverWithData, invalidRejected } from './period-data.mjs';

const YEAR = new Date().getFullYear();

// ---------- data folder with prints, purchases and consumption in different periods ----------
const { S, printerId, get } = await serverWithData('lh-period-', (db, printer) => {
  const project = Number(db.prepare("INSERT INTO projects (name) VALUES ('Project 2024')").run().lastInsertRowid);
  const insertPrint = db.prepare(`INSERT INTO prints (printer_id, name, date, duration_s, grams, cost_total, cost_material, success, project_id, fail_reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insertPrint.run(printer, 'Druck A 2024', '2024-03-15', 7200, 100, 5, 4, 1, project, null);
  insertPrint.run(printer, 'Druck B vor 8 Monaten', beforeMonths(8, 10), 3600, 40, 2, 1.5, 1, null, null);
  insertPrint.run(printer, 'Druck C vor 2 Monaten', beforeMonths(2, 5), 1800, 20, 1, 0.5, 0, null, 'Haftung');
  insertPrint.run(printer, 'Druck D heute', TODAY, 3600, 10, 1, 0.5, 1, null, null);
  const spool = db.prepare('INSERT INTO spools (manufacturer, material, price, purchase_date) VALUES (?, ?, ?, ?)');
  const pla = Number(spool.run('Testmarke', 'PLA', 20, '2024-03-01').lastInsertRowid);
  const petg = Number(spool.run('Testmarke', 'PETG', 25, TODAY).lastInsertRowid);
  db.prepare("INSERT INTO expenses (date, category, description, price, printer_id) VALUES ('2024-03-20', 'Accessories', 'Nozzle set', 10, ?)").run(printer);
  db.prepare("INSERT INTO expenses (date, category, description, price) VALUES (?, 'Tools', 'Spatula', 7)").run(TODAY);
  const consumption = db.prepare('INSERT INTO usage_log (spool_id, date, delta_g, source) VALUES (?, ?, ?, ?)');
  consumption.run(pla, '2024-03-15', -100, 'print');
  consumption.run(petg, TODAY, -10, 'print');
});
/**
 * Sum of a value over the bars.
 * @param {any[]} bars
 * @param {string} key
 * @returns {number}
 */
const sum = (bars, key) => Math.round(bars.reduce((s, m) => s + m[key], 0) * 100) / 100;

try {
  // ---------- 1. Print statistics ----------
  let r = await get('printplus/overview');
  ok(r.s === 200 && r.j.months.length === 6 && sum(r.j.months, 'hours') === 1.5,
    `without a value 6 months as before (C + D = 1.5 h): ${r.j.months?.length} / ${sum(r.j.months || [], 'hours')}`);
  r = await get('printplus/overview?period=12m');
  ok(r.j.months.length === 12 && sum(r.j.months, 'hours') === 2.5, `12 months: 12 bars, B + C + D = 2.5 h (${r.j.months.length} / ${sum(r.j.months, 'hours')})`);
  r = await get('printplus/overview?period=2024');
  ok(r.j.months.length === 12 && r.j.months[2].month === '2024-03' && r.j.months[2].hours === 2 && sum(r.j.months, 'hours') === 2,
    'Year 2024: twelve month bars, only print A in March');
  r = await get('printplus/overview?period=2024-03');
  const tag15 = r.j.months.find((m) => m.month === '2024-03-15');
  ok(r.j.months.length === 31 && r.j.period.unit === 'day' && tag15 && tag15.hours === 2 && tag15.kg === 0.1, 'Month March 2024: 31 day bars, print A on the 15th');
  r = await get('printplus/overview?period=all');
  ok(r.j.period.unit === 'year' && r.j.months[0].month === '2024' && r.j.months.at(-1).month === String(YEAR) && sum(r.j.months, 'hours') === 4.5,
    `all: year bars from 2024, all prints 4.5 h (${r.j.months.map((m) => m.month).join(',')})`);
  ok(r.j.period.years[0] === String(YEAR) && r.j.period.years.at(-1) === '2024', 'selectable years from the current one to the first with data');
  r = await get(`printplus/overview?period=2024&printer=${printerId + 1}`);
  ok(r.s === 200 && sum(r.j.months, 'hours') === 0, 'period and another printer together: nothing');

  // ---------- 2. Overview ----------
  const without = (await get('insights')).j, all = (await get('insights?period=all')).j;
  ok(without.prints.count === 4 && all.prints.count === 4 && all.prints.cost === without.prints.cost, 'insights without a value and with all: all 4 prints');
  ok(without.period === null && all.period.key === 'all', 'period is returned as well (without a value: null)');
  const j2024 = (await get('insights?period=2024')).j;
  const costs2024 = j2024.by_printer.printers.find((p) => p.id === printerId);
  ok(j2024.prints.count === 1 && j2024.prints.failed === 0, `Year 2024: only print A (${j2024.prints.count})`);
  ok(costs2024.prints === 1 && costs2024.price === 500 && costs2024.extras === 10 && costs2024.material === 4,
    `Costs per printer 2024: purchase, nozzle set and filament of A (${JSON.stringify({ p: costs2024.prints, price: costs2024.price, x: costs2024.extras })})`);
  ok(j2024.top_projects.length === 1 && j2024.top_projects[0].cost === 5, 'Projects by cost 2024: project with print A');
  ok(j2024.use_by_material.length === 1 && j2024.use_by_material[0].material === 'PLA' && j2024.use_by_material[0].kg === 0.1, 'Consumption 2024: only PLA');
  ok(j2024.months.length === 1 && j2024.months[0].month === '2024-03', 'Consumption per month 2024: March');
  const j6 = (await get('insights?period=6m')).j;
  const costs6 = j6.by_printer.printers.find((p) => p.id === printerId);
  ok(j6.prints.count === 2 && j6.prints.failed === 1 && j6.fail_reasons.length === 1 && j6.fail_reasons[0].reason === 'Haftung',
    'last 6 months: C and D, failed print C with reason');
  ok(costs6.price === 0 && costs6.extras === 0 && costs6.prints === 2, 'Costs per printer 6 months: purchase and nozzle set lie before it');
  ok(j6.top_projects.length === 0 && j6.by_printer.unassigned_expenses === 7, 'no projects in the period, spatula without printer');
  ok(j6.reach !== undefined && j6.warranties !== undefined, 'range and warranties remain');
  const jMonth = (await get('insights?period=2024-03')).j;
  ok(jMonth.prints.count === 1 && jMonth.months[0].month === '2024-03-15', 'Month March 2024: consumption per day');

  const sWithout = (await get('stats')).j, s2024 = (await get('stats?period=2024')).j, s6 = (await get('stats?period=6m')).j;
  ok(sWithout.total === 62 && (await get('stats?period=all')).j.total === 62, `Expenses without a value and with all: 62 € (${sWithout.total})`);
  ok(s2024.total === 30 && s2024.byYear.every((y) => y.year === '2024'), `Expenses 2024: PLA spool + nozzle set = 30 € (${s2024.total})`);
  ok(s2024.byMaterial.length === 1 && s2024.byMaterial[0].material === 'PLA' && s2024.byManufacturer[0].bought === 1, 'Filament bought 2024: only PLA');
  ok(s6.total === 32 && s6.byMonth.length === 1 && s6.byMonth[0].amount === 32, `Expenses 6 months: PETG + spatula = 32 € (${s6.total})`);
  ok(s6.stock.count === sWithout.stock.count, 'stock always applies as of today');

  // ---------- 3. invalid values ----------
  await invalidRejected(get, ['1999', String(YEAR + 1), '2024-13', '2024-00', 'abc', "6m' OR '1'='1", '24m'], ['printplus/overview', 'insights', 'stats']);
} finally {
  await S.stop();
}
