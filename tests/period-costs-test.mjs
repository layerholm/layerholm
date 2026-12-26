// Test of the period filter rework (owner's request 01.12.2026 after trying it out):
//  1. Quick choices for the current month and the previous month in print statistics, overview and expenses
//  2. Costs tab (/api/costs) with the same period: without a value the whole list as before, with a period { items, period object }
//  3. same validation as the other reports: invalid values → 400
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import { ok } from './helpers.mjs';
import { beforeMonths, TODAY, serverWithData, invalidRejected } from './period-data.mjs';

const PREVIOUS_MONTH = beforeMonths(1, 12);

const { S, printerId, get } = await serverWithData('lh-period-costs-', (db, printer) => {
  const insertPrint = db.prepare('INSERT INTO prints (printer_id, name, date, duration_s, grams, cost_total) VALUES (?, ?, ?, ?, ?, ?)');
  insertPrint.run(printer, 'Druck heute', TODAY, 3600, 10, 1);
  insertPrint.run(printer, 'Druck letzter Monat', PREVIOUS_MONTH, 1800, 5, 0.5);
  insertPrint.run(printer, 'Druck vor 3 Monaten', beforeMonths(3, 3), 900, 5, 0.5);
  const output = db.prepare('INSERT INTO expenses (date, category, description, price, printer_id) VALUES (?, ?, ?, ?, ?)');
  output.run(TODAY, 'Werkzeug', 'Spachtel', 7, null);
  output.run(PREVIOUS_MONTH, 'Ersatzteile', 'Lüfter', 3, printer);
  output.run('2024-05-01', 'Zubehör', 'Düsenset', 10, printer);
  db.prepare("INSERT INTO hotends (name, size, price, purchase_date) VALUES ('Hotend', 0.4, 15, ?)").run(PREVIOUS_MONTH);
  db.prepare("INSERT INTO spools (manufacturer, material, price, purchase_date) VALUES ('Testmarke', 'PLA', 20, '2024-03-01')").run();
});
/**
 * Sum of the amounts of a cost list.
 * @param {any[]} list
 * @returns {number}
 */
const amount = (list) => Math.round(list.reduce((s, e) => s + e.amount, 0) * 100) / 100;
/**
 * Print hours across all bars of a print statistics response.
 * @param {{ months: { hours: number }[] }} j
 * @returns {number}
 */
const hours = (j) => Math.round(j.months.reduce((s, m) => s + m.hours, 0) * 100) / 100;

try {
  // ---------- 1. Quick choice: current and previous month ----------
  let r = await get('printplus/overview?period=month');
  ok(r.s === 200 && r.j.period.key === 'month' && r.j.period.unit === 'day' && r.j.months[0].month === `${TODAY.slice(0, 7)}-01` && hours(r.j) === 1,
    `Print statistics current month: daily bars, only today's print (${r.s}, ${r.j.months?.length} bars)`);
  r = await get('printplus/overview?period=last_month');
  ok(r.s === 200 && r.j.period.key === 'last_month' && r.j.months[0].month === `${PREVIOUS_MONTH.slice(0, 7)}-01` && hours(r.j) === 0.5,
    'Print statistics previous month: only the print of the previous month');
  const ins = (await get('insights?period=last_month')).j;
  ok(ins.prints?.count === 1 && ins.by_printer.printers.find((p) => p.id === printerId).extras === 3, 'Overview previous month: one print, fan on the printer');
  const st = (await get('stats?period=last_month')).j;
  ok(st.total === 18, `Expenses previous month: fan + hotend = 18 € (${st.total})`);

  // ---------- 2. Costs tab ----------
  const without = (await get('costs')).j;
  ok(Array.isArray(without) && without.length === 5 && amount(without) === 55, `Costs without a value as before: whole list (${without.length} items)`);
  const all = (await get('costs?period=all')).j;
  ok(all.period?.key === 'all' && all.items?.length === 5 && amount(all.items) === 55, 'Costs for all time: same items with a period');
  const before = (await get('costs?period=last_month')).j;
  ok(before.items?.length === 2 && amount(before.items) === 18 && before.items.every((e) => e.date === PREVIOUS_MONTH),
    `Costs previous month: fan and hotend (${before.items?.length})`);
  const action = (await get('costs?period=month')).j;
  ok(action.items?.length === 1 && action.items[0].description === 'Spachtel', 'Costs current month: only the spatula');
  const j2024 = (await get('costs?period=2024')).j;
  ok(j2024.items?.length === 2 && amount(j2024.items) === 30 && j2024.period.years.includes('2024'), 'Costs 2024: nozzle set and PLA spool, year selectable');
  const may = (await get('costs?period=2024-05')).j;
  ok(may.items?.length === 1 && may.items[0].description === 'Düsenset', 'Costs May 2024: only the nozzle set');

  // ---------- 3. invalid values ----------
  await invalidRejected(get, ['Month', 'last_month2', '1999', '2024-13', "month' OR 1=1", '3m'], ['costs', 'printplus/overview', 'insights', 'stats']);
} finally {
  await S.stop();
}
