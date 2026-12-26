// The stock line says that opened rolls count with their full purchase price, and the question before cancelling a goods receipt names
// the opened rolls (p16a, questions 2 and 3).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ok, startServer, client, APP } from './helpers.mjs';

const server = await startServer(), call = client(server.H);
/** The source of one app script. @param {string} name @returns {string} */
const source = (name) => fs.readFileSync(path.join(APP, 'public', name), 'utf8');
/** The text of the stock line for given numbers. @param {object} stock @returns {string} */
function stockLine(stock) {
  const code = source('analysis.js').match(/const analysisStockText = [^;]+;/)[0];
  const context = { counted: (n, one, many) => `${n} ${n === 1 ? one : many}`, fmtEur: (v) => `${v} €` };
  return vm.runInNewContext(`${code}; analysisStockText(${JSON.stringify({ stock, used: { count: 0, value: 0 } })})`, context);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const spool = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 })).body;
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Blau', weight_g: 1000, price: 20 });
  const booked = await call('POST', 'receipt', { date: '2026-12-01', shop: 'Laden',
    items: [{ kind: 'spool', manufacturer: 'Sunlu', material: 'PETG', color: 'Grau', weight_g: 1000, price: '20', qty: 2 }] });
  const received = (await call('GET', 'spools')).body.filter((s) => s.purchase_id);
  await call('PUT', `spools/${received[0].id}`, { status: 'opened' });
  const list = (await call('GET', 'purchases')).body;
  ok(booked.status < 300 && list[0].spool_count === 2 && list[0].opened_count === 1, `the receipt knows its opened rolls (${booked.status}, ${list[0]?.opened_count})`);
  // source guard: the text of a confirm() question, which no request shows
  ok(source('goods-receipt.js').includes('(davon ${p.opened_count} angebrochen)'), 'the question before cancelling names them');
  await call('PUT', `spools/${spool.id}`, { status: 'opened' });
  const stats = (await call('GET', 'stats')).body;
  ok(stockLine(stats.stock).includes('angebrochene Rollen mit vollem Kaufpreis'), `the stock line says it (${stockLine(stats.stock)})`);
  ok(!stockLine({ count: 1, value: 20, opened: 0 }).includes('Kaufpreis'), 'without an opened roll it stays short');
} catch (e) {
  ok(false, String(e.stack || e));
} finally {
  await server.stop();
}
