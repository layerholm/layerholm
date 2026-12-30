// Every CSV download that carries sums adds up (p16a-4): in the print list the single columns of each row give „Gesamt €“ (small parts
// included), in the annual list the rows give the totals at the foot. A print CSV without the small parts column can still be imported.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);
/** A decimal-comma amount of the CSV in cents. @param {string} text @returns {number} */
const cents = (text) => Math.round(Number(String(text || '0').replace(',', '.')) * 100);
/** Rows of a CSV download as columns. @param {string} route @returns {Promise<string[][]>} */
async function csv(route) {
  const answer = await fetch(`${app.H}/api/${route}`, { headers: { cookie: call.jar.a } });
  return (await answer.text()).replace(/^\ufeff/, '').split('\r\n').map((line) => line.split(';'));
}
/** The print list: every row adds up. */
async function prints() {
  const [head, ...rows] = await csv('export/prints.csv');
  const columns = ['Material €', 'Anteil Druckerpreis €', 'Verbrauchsmaterial €', 'Strom €', 'Kleinteile €', 'Aufschlag €'];
  ok(columns.every((c) => head.includes(c)) && head.indexOf('Kleinteile €') === head.indexOf('Aufschlag €') - 1, `columns (${head.join(' | ')})`);
  ok(head.includes('Drucker'), 'the printer has its column, so the list can be read back with it');
  ok(rows.length === 3, `three prints (${rows.length})`);
  for (const row of rows) {
    const sum = columns.reduce((total, c) => total + cents(row[head.indexOf(c)]), 0);
    if (row[1] === 'Halter') ok(cents(row[head.indexOf('Kleinteile €')]) > 0, `Halter: small parts in their column (${row[head.indexOf('Kleinteile €')]})`);
    ok(sum === cents(row[head.indexOf('Gesamt €')]), `${row[1]}: ${sum} = ${cents(row[head.indexOf('Gesamt €')])} cent`);
  }
}
/** The annual list: the rows give the totals. */
async function year() {
  const rows = await csv(`sales/year.csv?year=${new Date().getFullYear()}`);
  const data = rows.slice(1).filter((r) => /^\d{2}\.\d{2}\.\d{4}$/.test(r[0]));
  /** Total at the foot, in cents. @param {string} word @returns {number} */
  const total = (word) => cents(rows.find((r) => r[3] === word)?.[4]);
  /** Rows of one kind added up, in cents. @param {string} kind @returns {number} */
  const sumOf = (kind) => data.filter((r) => r[1].startsWith(kind)).reduce((s, r) => s + cents(r[4]), 0);
  ok(data.length >= 2 && sumOf('Ausgabe') === total('Summe Ausgaben') && sumOf('Einnahme') === total('Summe Einnahmen')
    && total('Summe Einnahmen') + total('Summe Ausgaben') === total('Ergebnis'), `annual list adds up (${data.length} rows)`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { small_parts: true, export: true, yearly_list: true, import: true });
  await call('PUT', 'settings', { markup_pct: 13, depreciation_per_h: 0.07, consumables_per_h: 0.11 });
  const spool = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, price: 19.99, status: 'opened' })).body;
  const part = (await call('POST', 'parts', { name: 'Magnet', unit: 'Stk', price: 0.085, qty: 100 })).body;
  for (const [name, grams, qty] of [['Halter', 297, 4], ['Deckel', 33.3, 3], ['Ohne Teile', 12.7, 0]]) {
    await call('POST', 'prints', { name, date: new Date().toLocaleDateString('sv'), duration_s: 5000, items: [{ spool_id: spool.id, grams }],
      parts: qty ? [{ part_id: part.id, qty }] : [] });
  }
  await call('POST', 'expenses', { date: new Date().toLocaleDateString('sv'), category: 'Zubehör', description: 'Kleber', price: 3.335 });
  await call('POST', 'expenses', { date: new Date().toLocaleDateString('sv'), category: 'Zubehör', description: 'Band', price: 2.225 });
  await prints();
  await year();
  const old = 'Datum;Name;Dauer h;Gramm;Gelungen;Material €;Aufschlag €;Gesamt €\r\n2026-01-05;Alt;1,0;20;ja;0,40;0,00;0,40';
  const upload = (await call('POST', 'import/file?name=prints.csv&kind=prints', old, 'a', 'text/csv')).body;
  const done = await call('POST', 'import/run', { token: upload.token, mapping: upload.mapping });
  ok(upload.kind === 'prints' && done.body.created === 1, `an old print list without the column is imported (${upload.kind}, ${JSON.stringify(done.body)})`);
} catch (err) {
  ok(false, `stopped: ${err.stack}`);
} finally {
  await app.stop();
}
