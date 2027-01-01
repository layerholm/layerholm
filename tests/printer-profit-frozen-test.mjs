// „Gewinn“ of old sales stays: channel fee and packaging count as they were invoiced or paid, not with today's settings (lib/printing/printer-profit.js).
// Worked out by hand, all data made up. Run: node tests/printer-profit-frozen-test.mjs
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, invoiceSetup } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
/** Run SQL on the database of the server. @param {string} sql @param {...any} args */
const sql = (sql, ...args) => {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return db.prepare(sql).run(...args); } finally { db.close(); }
};
/** Settings with these sales channels. @param {[string, number][]} list name and percent */
const channels = (...list) => call('PUT', 'settings', { sales_channels: list.map(([name, pct]) => ({ name, pct, fixed: 0 })) });
/** A project over 119 € with one print of 2,15 € per cost on its own printer. @param {string} name @param {object} [more] @param {number[]} [costs] */
async function project(name, more = {}, costs = [2.15]) {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, price_agreed: 119, quote_channel: 'Etsy', ...more });
  for (const [i, cost] of costs.entries()) {
    const printer = await call('POST', 'printers', { name: `${name} ${i + 1}` });
    sql(`INSERT INTO prints (name, date, printer_id, project_id, cost_total, cost_markup, grams, duration_s, success)
      VALUES ('x', '2027-01-05', ?, ?, ?, 0, 10, 3600, 1)`, printer.id, p.id, cost);
  }
  return p.id;
}
/** Issue the invoice of a project. @param {number} id */
const invoice = (id) => call('POST', `invoices/project/${id}`, {});
/** Pay an amount on an invoice. @param {{ id: number }} inv @param {number} amount */
const pay = (inv, amount) => call('POST', `invoices/${inv.id}/payment`, { amount });
/** Profit per printer name. @returns {Promise<Record<string, number>>} */
const profits = async () => Object.fromEntries((await call('GET', 'printplus/stats')).printers.map((p) => [p.name, p.profit]));

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await setFeatures(call, { quotation: true, sales_channels: true });
  await channels(['Etsy', 10], ['Markt', 20]);

  // invoiced: 119 gross = 100 net, fee 11,90 = 10 net
  await pay(await invoice(await project('Voll')), 119);
  const part = await invoice(await project('Teil'));
  await pay(part, 50);
  await pay(part, 69);
  const again = await project('Storno');
  const first = await invoice(again);
  await call('POST', `invoices/${first.id}/cancel`, { reason: 'error' });
  await call('PUT', `projects/${again}`, { name: 'Storno', quote_channel: 'Markt' });
  await pay(await invoice(again), 119);
  const credited = await invoice(await project('Gutschrift'));
  await pay(credited, 119);
  await call('POST', `invoices/${credited.id}/credit-note`, { amount: 11.9, reason: 'Nachlass' });
  await pay(await invoice(await project('Anteil', {}, [6, 3])), 119);
  await pay(await invoice(await project('Paket', { quote_packaging: 5.95 })), 119);
  await call('PUT', 'settings', { biz_small: '1' });
  await pay(await invoice(await project('Klein')), 119);
  await call('PUT', 'settings', { biz_small: '0', quote_vat_pct: 19 });
  // paid without an invoice: ticked later, or created as paid
  const loose = await project('Lose');
  await call('PUT', `projects/${loose}`, { name: 'Lose', paid: 1 });
  const born = (await call('POST', 'projects', { name: 'Gleich bezahlt', price_agreed: 119, quote_channel: 'etsy', paid: 1 })).id;
  const bornPrinter = await call('POST', 'printers', { name: 'Gleich 1' });
  sql(`INSERT INTO prints (name, date, printer_id, project_id, cost_total, cost_markup, grams, duration_s, success)
    VALUES ('x', '2027-01-05', ?, ?, 2.15, 0, 10, 3600, 1)`, bornPrinter.id, born);

  const expected = { 'Voll 1': 87.85, 'Teil 1': 87.85, 'Storno 1': 77.85, 'Gutschrift 1': 77.85, 'Anteil 1': 54, 'Anteil 2': 27, 'Paket 1': 82.85,
    'Klein 1': 104.95, 'Lose 1': 87.85, 'Gleich 1': 87.85 };
  /** Compare all profits. @param {string} when */
  const same = async (when) => {
    const got = await profits();
    for (const [name, value] of Object.entries(expected)) ok(got[name] === value, `${when}: ${name} = ${value} (ist ${got[name]})`);
  };
  await same('wie verkauft');
  await channels(['Etsy', 20], ['Markt', 30]);
  await same('Sätze geändert');
  await channels(['Etsy neu', 25]);
  await same('Kanal umbenannt oder gelöscht');
  await setFeatures(call, { sales_channels: false });
  await same('Funktion aus');

  // the rates of a payment follow the order: unticked and ticked again, or another channel chosen
  await setFeatures(call, { sales_channels: true });
  await channels(['Etsy', 20], ['Markt', 30]);
  await call('PUT', `projects/${loose}`, { name: 'Lose', paid: 0 });
  await call('PUT', `projects/${loose}`, { name: 'Lose', paid: 1 });
  ok((await profits())['Lose 1'] === 77.85, `neu abgehakt: Satz von jetzt (${(await profits())['Lose 1']})`);
  await call('PUT', `projects/${loose}`, { name: 'Lose', quote_channel: 'Markt' });
  ok((await profits())['Lose 1'] === 67.85, `anderer Kanal gewählt (${(await profits())['Lose 1']})`);
  // deleted and restored: the kept rates come back, not those of now
  await channels(['Markt', 10]);
  const trashed = await call('DELETE', `projects/${loose}`);
  await call('POST', `trash/${trashed.trash_id}/restore`);
  ok((await profits())['Lose 1'] === 67.85, `wiederhergestellt (${(await profits())['Lose 1']})`);
  await call('POST', 'users', { name: 'nurlesen', password: 'Nur-lesen-12345', role: 'view' });
  await call.plain('POST', 'auth/login', { name: 'nurlesen', password: 'Nur-lesen-12345' }, 'b');
  ok(!JSON.stringify((await call.plain('GET', 'projects', undefined, 'b')).body).includes('paid_channel'), '„Nur ansehen“ liest keine Gebührensätze');
  // data from before: no rate kept, so today's counts as it did
  sql('UPDATE projects SET paid_channel = NULL WHERE id = ?', loose);
  await channels(['Markt', 10]);
  ok((await profits())['Lose 1'] === 87.85, `Bestand ohne festgehaltenen Satz rechnet wie bisher (${(await profits())['Lose 1']})`);
} finally {
  await S.stop();
}
