// Audit run 9, F9-06: The tiles of the print statistics (hours, kg, costs) added up the already rounded monthly bars –
// with many small months filament was missing (3 × 0.4 g = 1.2 g, 0.000 kg per bar → tile 0 kg). The server now
// delivers the sums added up unrounded ('summe'), and the tiles show these.
// The loss per type counts the scrap share of a partly failed print, not all its filament.
// Made-up test data only, own server with an empty temp data folder on 127.0.0.1.
import { ok } from './helpers.mjs';
import { beforeMonths, serverWithData } from './period-data.mjs';

const { S, get } = await serverWithData('lh-sums-', (db, printer) => {
  const insertPrint = db.prepare(`INSERT INTO prints (printer_id, name, date, duration_s, grams, cost_total, cost_material, success)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)`);
  for (const n of [0, 1, 2]) insertPrint.run(printer, `Klein ${n}`, beforeMonths(n, 5), 10, 0.4, 0.004, 0.004);
  partlyFailed(db, printer);
});
try {
  const sorts = (await get('printplus/stats')).j.sorts;
  ok(sorts[0]?.failed_g === 60, `loss: 10 % of 100 g and all 50 g of a failed print (${sorts[0]?.failed_g})`);
  const r = await get('printplus/overview');
  const barPeriod = r.j.months.reduce((s, m) => s + m.kg, 0);
  ok(r.s === 200 && barPeriod === 0, `Balken je 0,000 kg (Summe der Balken ${barPeriod})`);
  ok(!!r.j.total && r.j.total.kg === 0.001, `Summe 1,2 g = 0,001 kg statt 0 (${JSON.stringify(r.j.total)})`);
  ok(!!r.j.total && r.j.total.cost === 0.01 && r.j.total.hours === 0.01, `Kosten 0,012 € → 0,01, 30 s → 0,01 h (${JSON.stringify(r.j.total)})`);
  ok(/^\d{4}-\d{2}-01$/.test(r.j.period.from || ''), `F9-07: Zeitraum mit erstem Tag vom Server (${r.j.period.from})`);
} finally {
  await S.stop();
}

/** Two prints of one type, two years back: 100 g with a tenth as scrap, 50 g failed before the share existed. @param {any} db @param {number} printer */
function partlyFailed(db, printer) {
  const spool = db.prepare("INSERT INTO spools (manufacturer, material, color, weight_g) VALUES ('Probe', 'PETG', 'Rot', 1000)").run().lastInsertRowid;
  const insert = db.prepare('INSERT INTO prints (printer_id, name, date, grams, success, waste_pct) VALUES (?, ?, ?, ?, 0, ?)');
  for (const [name, grams, waste] of [['Teilweise', 100, 10], ['Fehldruck', 50, null]]) {
    const print = insert.run(printer, name, beforeMonths(24, 5), grams, waste).lastInsertRowid;
    db.prepare('INSERT INTO print_items (print_id, spool_id, grams) VALUES (?, ?, ?)').run(print, spool, grams);
  }
}
