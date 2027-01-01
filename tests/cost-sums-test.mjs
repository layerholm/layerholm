// j13-2, j13-14: every place that adds up prints.cost_total (and the cost columns), against values worked out by hand, plus the cost columns a capture
// and a changed duration store. The places are listed in docs/checklists.md, "Tracking down a bug in a calculation".
// Made-up test data only, own server with an empty temp data folder on 127.0.0.1.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { ok, setFeatures } from './helpers.mjs';
import { beforeMonths, serverWithData } from './period-data.mjs';

const MONTH = beforeMonths(1, 5).slice(0, 7), YEAR = MONTH.slice(0, 4);
let project = 0, other = 0, spool = 0;
const { S, printerId, get, send } = await serverWithData('lh-cost-sums-', (db, printer) => {
  const second = Number(db.prepare("INSERT INTO printers (name, price) VALUES ('Second', 0)").run().lastInsertRowid);
  project = Number(db.prepare("INSERT INTO projects (name) VALUES ('Alpha')").run().lastInsertRowid);
  other = Number(db.prepare("INSERT INTO projects (name) VALUES ('Beta')").run().lastInsertRowid);
  spool = Number(db.prepare("INSERT INTO spools (manufacturer, material, price, weight_g, remaining_g) VALUES ('M', 'PLA', 20, 1000, 1000)").run().lastInsertRowid);
  const insert = db.prepare(`INSERT INTO prints (printer_id, name, date, duration_s, grams, success, waste_pct, sale, person, project_id,
    cost_total, cost_material, cost_power) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insert.run(printer, 'a', `${MONTH}-05`, 3600, 100, 1, null, 1, 'Anna', project, 10.1, 4.04, 0.5);
  insert.run(printer, 'b', `${MONTH}-06`, 7200, 200, 0, 50, 0, 'Anna', project, 20.2, 8.08, 1);
  insert.run(second, 'c', `${MONTH}-07`, 1800, 0.4, 0, null, 1, '', other, 0.304, 0.12, 0.03); // a third decimal: the sums have to round
  insert.run(printer, 'd', `${MONTH}-08`, 900, 50, 1, null, 1, '', null, 5.55, 2.22, 0.25); // sold without a project: 7.215 € is the boundary of the rounding
  const weightless = Number(db.prepare("INSERT INTO spools (manufacturer, material, price, weight_g) VALUES ('M', 'ZERO', 30, 0)").run().lastInsertRowid);
  db.prepare('INSERT INTO usage_log (spool_id, date, delta_g) VALUES (?, ?, -100)').run(weightless, `${MONTH}-05`);
});
// all prints 36.154 € → 36.15 (material 14.46, power 1.78) · printer 1: 35.85 · project Alpha 30.30 · Beta 0.304
/** Equal within float noise. @param {unknown} value @param {number} expected @returns {boolean} */
const near = (value, expected) => Math.abs(Number(value) - expected) < 1e-9;
/** Report a value that has to be exactly this. @param {unknown} got @param {unknown} want @param {string} what @returns {void} */
const same = (got, want, what) => {
  const [is, should] = [JSON.stringify(got), JSON.stringify(want)];
  ok(is === should, `${what}: ${is}${is === should ? '' : ` statt ${should}`}`);
};

try {
  /** The admin's requests in the shape setFeatures expects. @param {string} m @param {string} p @param {unknown} [b] @returns {Promise<any>} */
  const plain = (m, p, b) => send(m, p, b).then((r) => ({ status: r.s, body: r.j }));
  await setFeatures(Object.assign(plain, { plain }), { monthly_report: true, prometheus: true, wishes: true, board: true, per_person: true, yearly_list: true });

  const unrated = new DatabaseSync(path.join(S.data, 'layerholm.db')); // the start fills in 100 % for failed prints; an older row can lack it
  unrated.exec("UPDATE prints SET waste_pct = NULL WHERE name = 'c'");
  unrated.exec("UPDATE prints SET cost_depreciation = 1, cost_consumables = 0.5, cost_parts = 0.2, cost_markup = 0.3 WHERE name = 'a'");
  unrated.close();

  const list = (await get('prints/stats')).j;
  same([list.cost, list.groups.map((g) => [g.project_id, g.cost]).sort((a, b) => a[0] - b[0])],
    [36.15, [[null, 5.55], [project, 30.299999999999997], [other, 0.304]].sort((a, b) => a[0] - b[0])], 'Druckliste: Summe und Projektgruppen');

  const insights = (await get('insights')).j;
  same([insights.prints.cost, insights.prints.failed_cost], [36.15, 10.4], 'Auswertungen: Kosten und Fehldruck-Kosten (20,2 × 50 % + 0,3 ganz)');
  same(insights.use_by_material.filter((m) => m.material === 'ZERO').map((m) => m.cost), [3], 'Verbrauch je Material: Rolle mit Gewicht 0 zählt als 1000 g');
  same(insights.top_projects.map((p) => [p.name, p.cost]), [['Alpha', 30.3], ['Beta', 0.3]], 'Auswertungen: teuerste Projekte');
  same(insights.by_printer.printers.filter((p) => p.prints).map((p) => [p.print_cost, p.material, p.power]), [[35.85, 14.34, 1.75], [0.3, 0.12, 0.03]],
    'Kosten je Drucker');

  const year = (await get(`review?year=${YEAR}`)).j;
  same([year.cost, year.material, year.power], [36.15, 14.46, 1.78], 'Jahresrückblick');
  const month = (await get(`monthreview?month=${MONTH}`)).j;
  same([month.cost, month.material, month.power], [36.15, 14.46, 1.78], 'Monatsrückblick');
  for (const [name, r] of [['Jahres', year], ['Monats', month]]) {
    same([r.depreciation, r.consumables, r.parts, r.markup], [1, 0.5, 0.2, 0.3], `${name}rückblick: alle Bestandteile der Druckkosten`);
  }
  const report = (await get(`comfort/report?month=${MONTH}`)).j;
  ok(near(report.data.cost, 36.154) && report.text.includes('36,15 €'), `Monatsbericht: ${report.data.cost}`);

  const people = (await get(`sales/people?year=${YEAR}`)).j;
  same(people.map((p) => [p.person, p.cost]), [['Anna', 30.3], ['(ohne Angabe)', 5.85]], 'Verbrauch je Person');
  const csv = String((await get(`sales/year.csv?year=${YEAR}`)).j);
  ok(csv.includes('7,22'), 'Jahresliste: Verkaufs-Druck ohne Projekt 5,55 × 1,30 = 7,215 → 7,22');
  const board = (await get('sales/board?full=all')).j;
  same(board.projects.map((p) => [p.name, p.cost]).sort(), [['Alpha', 30.3], ['Beta', 0.3]], 'Auftragsbrett');

  const summary = (await get('projectsummary')).j;
  const rows = (summary.items || summary).map((p) => [p.name, p.cost, p.price_suggestion]).sort();
  same(rows, [['Alpha', 30.3, 33.33], ['Beta', 0.3, 0.4]], 'Projektübersicht: 30,3 − 10,1 + 10,1 × 1,3 = 33,33');

  const overview = (await get('printplus/overview')).j;
  const bar = overview.months.find((m) => m.month === MONTH);
  same([bar.cost, overview.total.cost], [36.15, 36.15], 'Druckstatistik: Monatsbalken und Summe');
  const printers = (await get('printplus/stats')).j.printers.filter((p) => p.prints);
  // printer 1: 3.25 h, 350 g → 35.85 / 3.25 = 11.03 €/h · 35.85 / 0.35 = 102.43 €/kg
  same([printers[0].cost_per_h, printers[0].cost_per_kg], [11.03, 102.43], 'Statistik je Drucker');

  const token = (await send('POST', 'metrics/token')).j.token;
  const metrics = await (await fetch(`${S.H}/metrics`, { headers: { Authorization: `Bearer ${token}` } })).text();
  const series = metrics.split('\n').filter((l) => l.startsWith('layerholm_print_cost_euros_total{')).sort();
  same(series, ['failed"} 0.304', 'good"} 15.65', 'partial"} 20.2'].map((s) => `layerholm_print_cost_euros_total{result="${s}`), 'Prometheus je Ergebnis');

  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare("INSERT INTO wishes (user_id, title, status, project_id, created_at, updated_at) VALUES (1, 'W', 'new', ?, datetime('now'), datetime('now'))").run(project);
  db.close();
  same((await get('wishes')).j.items.map((w) => w.costs), [{ prints: 2, amount: 30.3 }], 'Druckwünsche: Kosten je Wunsch');

  // capture: 10 h on printer 1 (500 € / 5000 h = 0.10 €/h, 150 W × 0.35 = 0.0525 €/h), flat consumables 0.10, 7.5 % surcharge
  await send('PUT', 'settings', { failure_markup_pct: 7.5 });
  const added = await send('POST', 'prints', { name: 'fresh', printer_id: printerId, date: `${MONTH}-09`, duration_s: 36000,
    items: [{ spool_id: spool, grams: 123.4 }] });
  /** Stored cost columns of the new print. @returns {number[]} */
  const stored = () => {
    const handle = new DatabaseSync(path.join(S.data, 'layerholm.db'), { readOnly: true });
    const p = handle.prepare("SELECT * FROM prints WHERE name = 'fresh'").get();
    handle.close();
    return ['cost_material', 'cost_depreciation', 'cost_consumables', 'cost_power', 'cost_markup', 'cost_total'].map((c) => Number(p[c]));
  };
  ok(added.s === 200 || added.s === 201, `Druck erfasst (${added.s})`);
  same(stored(), [2.47, 1, 1, 0.53, 0.38, 5.38], 'gespeicherte Kosten beim Erfassen');
  const id = (added.j.print || added.j).id;
  const changed = await send('PUT', `prints/${id}`, { duration_s: 7200 });
  ok(changed.s === 200, `Dauer geändert (${changed.s})`);
  same(stored(), [2.47, 0.2, 0.2, 0.11, 0.22, 3.2], 'Kosten nach geänderter Dauer: 2,98 × 7,5 % = 0,2235 → 0,22');

  const line = String((await get('export/prints.csv')).j).split(/\r?\n/).find((l) => l.includes('fresh')) || '';
  ok(['2,47', '0,20', '0,11', '0,22', '3,20'].every((v) => line.includes(v)), `CSV-Export der Drucke: ${line}`);

  // one purchase of every kind: every place that adds up expenses shows the same sum
  const readable = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  readable.exec(`UPDATE spools SET purchase_date = NULL, price = 0; DELETE FROM hotends; DELETE FROM plates; DELETE FROM expenses; DELETE FROM purchases;
    INSERT INTO spools (manufacturer, material, price, weight_g, purchase_date) VALUES ('M', 'PLA', 20, 1000, '${MONTH}-10');
    INSERT INTO spools (manufacturer, material, price, weight_g, purchase_date, is_sample) VALUES ('M', 'PETG', 7, 50, '${MONTH}-10', 1);
    INSERT INTO hotends (name, size, price, purchase_date) VALUES ('Düse', 0.4, 11, '${MONTH}-10');
    INSERT INTO plates (name, price, purchase_date) VALUES ('Glatt', 33, '${MONTH}-10');
    INSERT INTO expenses (date, category, description, price) VALUES ('${MONTH}-10', 'Werkzeug', 'Zange', 5);
    INSERT INTO purchases (date, shop, shipping, shipping_distributed) VALUES ('${MONTH}-10', 'Laden', 4, 0)`);
  readable.close();
  /** Sum of the last amount of the matching lines of a CSV text. @param {string} text @param {RegExp} want @returns {number} */
  const amounts = (text, want) => text.split(/\r?\n/).filter((l) => want.test(l)).reduce((sum, l) => sum + Number((/-?\d+,\d\d/.exec(l) || ['0'])[0].replace(',', '.')), 0);
  same((await get('costs')).j.reduce((/** @type {number} */ sum, /** @type {any} */ e) => sum + e.amount, 0), 80, 'Ausgaben-Seite: 20 + 7 + 11 + 33 + 5 + 4');
  same((await get('stats')).j.total, 80, 'Auswertung: dieselbe Summe');
  same(amounts(String((await get('export/costs.csv')).j), /^\d/), 80, 'costs.csv: dieselbe Summe');
  same(amounts(String((await get(`sales/year.csv?year=${YEAR}`)).j), /;"?Ausgabe/), -80, 'Jahresliste: dieselbe Summe');
  // „Sonstige Ausgaben“ of the monthly report: the sources of the annual list without the filament (that has its own line)
  const again = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  again.exec(`INSERT INTO maint_log (printer_id, title, done_at, cost) VALUES (${printerId}, 'Riemen', '${MONTH}-11', 7);
    INSERT INTO purchases (date, shop, shipping, shipping_distributed) VALUES ('${MONTH}-11', 'Verteilt', 9, 1)`);
  again.close();
  await setFeatures(Object.assign(plain, { plain }), { costs: true });
  const spent = (await get(`comfort/report?month=${MONTH}`)).j;
  same([spent.data.expenses.v, spent.data.expenses.n], [60, 5], 'Monatsbericht: 5 + 11 + 33 + 4 Versand + 7 Wartung');
  ok(spent.text.includes('Sonstige Ausgaben 60,00 € (5 Posten)'), `Monatsbericht: Zeile ${spent.text}`);
  same([(await get('stats')).j.total, (await get('costs')).j.reduce((/** @type {number} */ sum, /** @type {any} */ e) => sum + e.amount, 0)], [87, 87],
    'Auswertung und Ausgaben-Seite zählen die Wartung beide');
  const list2 = String((await get(`sales/year.csv?year=${YEAR}`)).j);
  ok(list2.includes('Drucker und AMS stehen nicht in dieser Liste'), 'Jahresliste: Fußnote nennt, was fehlt');
} finally {
  await S.stop();
}
