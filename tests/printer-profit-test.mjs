// „Gewinn“ in „Drucker im Vergleich“ (lib/printing/printer-profit.js), worked out by hand. All data made up. Run: node tests/printer-profit-test.mjs
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const one = await call('POST', 'printers', { name: 'Eins' }), two = await call('POST', 'printers', { name: 'Zwei' });
  const paid = await call('POST', 'projects', { name: 'Bezahlt' }), bare = await call('POST', 'projects', { name: 'Ohne Druck' });
  const open = await call('POST', 'projects', { name: 'Offen' });
  /** The comparison as the chef sees it. */
  const stats = () => call('GET', 'printplus/stats');
  ok((await stats()).printers.every((p) => !('profit' in p)), 'ohne bezahlte Projekte: keine Spalte „Gewinn“');
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const add = db.prepare(`INSERT INTO prints (name, date, printer_id, project_id, cost_total, cost_markup, grams, duration_s, success)
    VALUES ('x', '2027-01-05', ?, ?, ?, ?, 10, 3600, 1)`);
  // paid project: costs without surcharge 6 € on one, 3 € on two, 1 € without a printer -> shares of 100 €: 60, 30, 10
  add.run(one.id, paid.id, 7, 1);
  add.run(two.id, paid.id, 3, 0);
  add.run(null, paid.id, 1, 0);
  add.run(one.id, open.id, 50, 0); // unpaid project: neither revenue nor cost
  db.prepare('UPDATE projects SET price_agreed = 100, paid = 1 WHERE id = ?').run(paid.id);
  db.prepare('UPDATE projects SET price_agreed = 25, paid = 1 WHERE id = ?').run(bare.id); // no print: nobody gets it
  db.prepare('UPDATE projects SET price_agreed = 999 WHERE id = ?').run(open.id);
  db.close();
  await call('PUT', 'settings', { biz_small: '1' });
  let got = await stats();
  /** Profit of the printer of this name. @param {string} name */
  const profit = (name) => got.printers.find((p) => p.name === name).profit;
  ok(profit('Eins') === 54 && profit('Zwei') === 27, `Kleinunternehmer: 60 − 6 = 54 und 30 − 3 = 27 (ist ${profit('Eins')} / ${profit('Zwei')})`);
  ok(got.profit_unassigned === 35, `ohne Drucker: 10 + 25 = 35 € (ist ${got.profit_unassigned})`);
  await call('PUT', 'settings', { biz_small: '0', quote_vat_pct: '25' });
  got = await stats();
  ok(profit('Eins') === 42 && profit('Zwei') === 21 && got.profit_unassigned === 28,
    `mit 25 % MwSt.: netto 80 € und 20 € → 42 / 21 / 28 (ist ${profit('Eins')} / ${profit('Zwei')} / ${got.profit_unassigned})`);
  // parts from stock and the fees of a sales channel: both leave the printers' share
  await setFeatures(call, { product_stock: true, quotation: true, sales_channels: true });
  await call('PUT', 'settings', { biz_small: '1', sales_channels: [{ name: 'Shop', pct: 10, fixed: 1 }] });
  const mixed = await call('POST', 'projects', { name: 'Gemischt' }), channel = await call('POST', 'projects', { name: 'Kanal' });
  const unknown = await call('POST', 'projects', { name: 'Lager ohne Preis' });
  const more = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const print = more.prepare(`INSERT INTO prints (name, date, printer_id, project_id, cost_total, cost_markup, grams, duration_s, success)
    VALUES ('x', '2027-01-05', ?, ?, 10, 0, 10, 3600, 1)`);
  print.run(one.id, mixed.id);
  print.run(two.id, channel.id);
  print.run(one.id, unknown.id);
  more.prepare("INSERT INTO products (id, name, created_at) VALUES (1, 'P', '2027-01-01')").run();
  more.prepare("INSERT INTO product_variants (id, product_id, name) VALUES (1, 1, 'V')").run();
  const take = more.prepare(`INSERT INTO product_moves (variant_id, kind, qty, date, project_id, created_at, unit_cost)
    VALUES (1, 'sold', ?, '2027-01-06', ?, '2027-01-06', ?)`);
  take.run(6, mixed.id, 5); // 30 € from stock beside 10 € of prints: a quarter of the revenue is for the printer
  take.run(1, unknown.id, null); // no cost known: nothing to share by, so no printer gets this project
  more.prepare('UPDATE projects SET price_agreed = 100, paid = 1 WHERE id IN (?, ?)').run(mixed.id, channel.id);
  more.prepare("UPDATE projects SET quote_channel = 'Shop', quote_packaging = 4 WHERE id = ?").run(channel.id);
  more.prepare('UPDATE projects SET price_agreed = 50, paid = 1 WHERE id = ?').run(unknown.id);
  more.close();
  got = await stats();
  // first printer 54 + (25 − 10) = 69, second 27 + (100 − 11 fee − 4 packaging − 10) = 102, nobody 35 + 75 from stock + 50 = 160
  ok(profit('Eins') === 69 && profit('Zwei') === 102, `Lageranteil, Gebühr und Verpackung zählen nicht für die Drucker: ${profit('Eins')} / ${profit('Zwei')}`);
  ok(got.profit_unassigned === 160, `ohne Drucker mit Lageranteil: ${got.profit_unassigned}`);
  await call('PUT', 'settings', { biz_small: '0' });
  got = await stats();
  // 25 % VAT, 80 € net: first printer 42 + (20 − 10) = 52, second 21 + (80 − 15 / 1.25 − 10) = 79
  ok(profit('Eins') === 52 && profit('Zwei') === 79, `dasselbe netto: ${profit('Eins')} / ${profit('Zwei')}`);
  await call('POST', 'users', { name: 'nurlesen', password: 'Nur-lesen-12345', role: 'view' });
  await call.plain('POST', 'auth/login', { name: 'nurlesen', password: 'Nur-lesen-12345' }, 'b');
  const blind = (await call.plain('GET', 'printplus/stats', undefined, 'b')).body;
  ok(!JSON.stringify(blind).includes('profit'), 'ohne Recht „Preise“: kein Gewinn in der Antwort');
} finally {
  await S.stop();
}
