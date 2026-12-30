// p18f N1: the three CSV files of the app, read into an empty installation in every order, give the costs of the source once.
// A cost line for rolls of the stock is left out of the cost import, because the stock file carries the price of each roll.
import { ok } from './helpers.mjs';
import { freshInstall, previewFile } from './fresh-install.mjs';
import { readTable } from '../layerholm/lib/util/importer.js';

const servers = [];
/** A fresh installation, stopped at the end. */
const fresh = () => freshInstall(servers);
/** Import a file, extra fields go to the run. Returns preview and answer. */
async function load(at, kind, text, extra = {}) {
  const p = await previewFile(at, kind, text);
  const done = p.count ? await at.call('POST', 'import/run', { token: p.token, mapping: p.mapping, ...extra }) : { created: 0 };
  return { p, done };
}
/** Sum of all costs of an installation in cents, as its cost export lists them. */
const total = async (at) => readTable(Buffer.from(String(await at.call('GET', 'export/costs.csv'))), 'x.csv').slice(1)
  .reduce((sum, r) => sum + Math.round(Number(r[4].replace(',', '.')) * 100), 0);

/** The source: a purchase of three rolls with shipping, a single roll, a hotend, an own expense and a print. */
async function source() {
  const A = await fresh();
  A.db("INSERT INTO purchases (date, shop, shipping, shipping_distributed) VALUES ('2026-02-01', 'Shop', 4.9, 0)");
  const bought = A.db('SELECT id FROM purchases')[0].id;
  for (const color of ['Rot', 'Blau', 'Grün']) {
    A.db("INSERT INTO spools (manufacturer, material, color, weight_g, price, purchase_date, shop, status, purchase_id) VALUES ('A', 'PLA', ?, 1000, 20, ?, 'Shop', 'new', ?)",
      color, '2026-02-01', bought);
  }
  A.db("INSERT INTO spools (manufacturer, material, color, weight_g, price, purchase_date, shop, status) VALUES ('B', 'PETG', 'Rot', 1000, 24.5, '2026-03-01', 'Store', 'new')");
  A.db("INSERT INTO hotends (name, size, price, purchase_date, shop) VALUES ('Spare', 0.4, 12, '2026-03-02', 'Store')");
  A.db("INSERT INTO expenses (date, category, description, price) VALUES ('2026-03-03', 'Test', 'Kleber', 3.5)");
  A.db("INSERT INTO prints (name, date, duration_s, grams, cost_material, cost_total) VALUES ('Hook', '2026-03-04', 3600, 10, 0.2, 0.2)");
  const files = {};
  for (const kind of ['stock', 'costs', 'prints']) files[kind] = String(await A.call('GET', `export/${kind}.csv`));
  return { files, sum: await total(A) };
}

const ORDERS = [['stock', 'costs', 'prints'], ['stock', 'prints', 'costs'], ['costs', 'stock', 'prints'], ['costs', 'prints', 'stock'], ['prints', 'stock', 'costs'],
  ['prints', 'costs', 'stock']];
/** Every order into an empty installation, then everything a second time. */
async function everyOrder({ files, sum }) {
  for (const order of ORDERS) {
    const B = await fresh();
    for (const kind of order) await load(B, kind, files[kind]);
    ok(await total(B) === sum, `${order.join(' → ')}: ${await total(B)} = ${sum} cent`);
    for (const kind of order) await load(B, kind, files[kind]);
    ok(await total(B) === sum, `${order.join(' → ')}, read twice: ${await total(B)} = ${sum} cent`);
  }
}

/** The preview names what is left out; with the box unticked the lines come, and the stock preview warns with the amount. */
async function leftOutAndBack({ files, sum }) {
  const B = await fresh();
  const p = await previewFile(B, 'costs', files.costs);
  ok(p.spool_lines === 2 && p.count === 3 && p.notes.some((n) => /^2 Zeilen über 84,50 € stehen für Rollen aus dem Lager/.test(n)), `left out (${p.count}, ${p.notes})`);
  const dry = await B.call('POST', 'import/run', { token: p.token, mapping: p.mapping, dry: true, skip_spool_lines: false });
  ok(dry.count === 5 && dry.spool_lines === 2 && dry.notes.some((n) => /zählt ihr Preis doppelt/.test(n) && /96,50 €/.test(n)), `box unticked (${dry.count}, ${dry.notes})`);
  const done = await B.call('POST', 'import/run', { token: p.token, mapping: p.mapping, skip_spool_lines: false });
  ok(done.created === 5 && done.left_out === 0 && await total(B) === sum - 6000 - 2450 + 8450, `costs alone keep every amount (${done.created}, ${await total(B)} of ${sum})`);
  const stock = await previewFile(B, 'stock', files.stock);
  ok(stock.notes.some((n) => /Deine Ausgaben enthalten schon 2 Zeilen über 84,50 € für Rollen/.test(n)), `stock preview warns (${stock.notes})`);
  const again = await B.call('POST', 'import/run', { token: stock.token, mapping: stock.mapping, dry: true });
  ok(again.notes.join() === stock.notes.join(), 'also after a change of the columns');
  const C = await fresh();
  ok(!(await previewFile(C, 'stock', files.stock)).notes.length, 'no warning without such cost lines');
  const only = await previewFile(C, 'costs', files.costs.split('\r\n').filter((l, i) => !i || / Rollen?;/.test(l)).join('\r\n'));
  const refused = await C.call('POST', 'import/run', { token: only.token, mapping: only.mapping }).then(() => '', (e) => e.message);
  ok(/lässt die Zeilen für Rollen aus dem Lager aus \(2\)/.test(refused), `only roll lines: the message says why (${refused})`);
}

try {
  const A = await source();
  await everyOrder(A);
  await leftOutAndBack(A);
} catch (e) { ok(false, e.stack); } finally { for (const S of servers) await S.stop(); }
