// Sales channels and packaging in the offer and the invoice (lib/billing/offer-extras.js, function sales_channels):
// channel templates in the settings, packaging and fees as separate lines inside the total, totals match to the cent, invoice like offer.
// Run: node tests/offer-channels-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, invoiceSetup, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H, { strictMode: true });
/** Sum of the lines: net and gross. @param {any[]} lines @returns {{ net: number, total: number }} */
const sums = (lines) => ({ net: Math.round(lines.reduce((s, l) => s + l.net * 100, 0)) / 100, total: Math.round(lines.reduce((s, l) => s + l.total * 100, 0)) / 100 });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await call('PUT', 'settings', { biz_small: '0', biz_phone: '0123 456789' });
  const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort', email: 'anna@example.org' });
  const p = await call('POST', 'projects', { name: 'Ring' });
  await call('PUT', `projects/${p.id}`, { name: 'Ring', customer_id: customer.id, price_agreed: 119, stage: 'delivered' });

  // ---- Feature off (factory default): nothing changes, a request with it is an error ----
  const plain = await call('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19 });
  ok(plain.lines.length === 1, 'ohne Funktion: ein Angebot hat eine Zeile');
  const off = await call.plain('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, channel: 'Etsy' });
  ok(off.status === 400, `Funktion aus: Angebot mit Kanal → 400 (${off.status})`);
  await setFeatures(call, { sales_channels: true, invoicing: true, quotation: true });

  // ---- Settings: channel templates ----
  const saved = await call('PUT', 'settings', { sales_channels: [{ name: 'Etsy', pct: '6,5', fixed: '0,20' }, { name: 'Markt', pct: 0, fixed: 2 }] });
  ok(saved.sales_channels.length === 2 && saved.sales_channels[0].pct === 6.5 && saved.sales_channels[0].fixed === 0.2, 'Kanäle gespeichert: 6,5 % und 0,20 €');
  const bad = [[[{ name: '', pct: 1, fixed: 0 }], 'Name fehlt'], [[{ name: 'X', pct: 60, fixed: 0 }], 'Prozent über 50'], [[{ name: 'X', pct: 'abc', fixed: 0 }], 'Prozent Text'],
    [[{ name: 'X', pct: 1, fixed: 500 }], 'Betrag über 100'], [[{ name: 'A', pct: 1, fixed: 0 }, { name: 'a', pct: 2, fixed: 0 }], 'Name doppelt'], ['x', 'keine Liste']];
  for (const [value, why] of bad) ok((await call.plain('PUT', 'settings', { sales_channels: value })).status === 400, `ungültig → 400: ${why}`);
  ok((await call('GET', 'settings')).sales_channels.length === 2, 'ungültige Eingaben ändern nichts');

  // ---- Offer with channel and packaging: 119 € gross, 19 % ----
  const q = await call('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, channel: 'Etsy', packaging: '3,57' });
  const [goods, pack, fee] = q.lines;
  ok(q.lines.length === 3 && pack.text === 'Verpackung' && pack.total === 3.57 && pack.net === 3, `Angebot: Verpackung 3,57 € brutto, 3,00 € netto (${JSON.stringify(pack)})`);
  ok(fee.text === 'Gebühren Verkaufskanal Etsy' && fee.total === 7.94 && fee.sub === '6,5 % + 0,20 €',
    `Angebot: Gebühr 6,5 % von 119 + 0,20 = 7,94 € (${fee.total}, ${fee.sub})`);
  ok(goods.total === 107.49 && sums(q.lines).total === q.total && sums(q.lines).net === q.net,
    `Angebot: Ware ${goods.total} €, Zeilen ergeben die Summe ${q.total} € / netto ${q.net} €`);
  ok(q.total === 119 && q.net === 100, 'Angebot: Summe bleibt 119 € (netto 100 €)');
  const q2 = await call('POST', `invoices/quote/${p.id}`, { total: 100, vat: 19, channel: 'Markt', qty: 3 });
  ok(q2.lines.length === 2 && q2.lines[1].total === 2 && sums(q2.lines).total === q2.total, `fester Betrag ohne Prozent: Gebühr 2 € (${q2.lines[1].text}); Summe stimmt`);
  ok(q2.lines[0].qty === 1 || q2.lines[0].text.includes('3'), 'Stückzahl bleibt an der Ware');
  // other sums than the agreed 119 € only work while nothing is agreed
  const open = await call('POST', 'projects', { name: 'Offen' });
  await call('PUT', `projects/${open.id}`, { name: 'Offen', customer_id: customer.id });
  const onlyPack = await call('POST', `invoices/quote/${open.id}`, { total: 50, vat: 19, packaging: 2 });
  ok(onlyPack.lines.length === 2 && onlyPack.lines[1].total === 2 && sums(onlyPack.lines).total === 50, 'nur Verpackung: zwei Zeilen, Summe 50 €');

  // ---- limits ----
  ok((await call.plain('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, channel: 'Gibt es nicht' })).status === 400, 'unbekannter Kanal → 400');
  ok((await call.plain('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, packaging: -1 })).status === 400, 'negative Verpackung → 400');
  ok((await call.plain('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, packaging: 'abc' })).status === 400, 'Verpackung als Text → 400');
  ok((await call.plain('POST', `invoices/quote/${open.id}`, { total: 5, vat: 19, packaging: 5 })).status === 400, 'Verpackung so hoch wie der Preis → 400');

  // ---- Invoice: values from the project, lines as in the offer ----
  await call('PUT', `projects/${p.id}`, { name: 'Ring', customer_id: customer.id, price_agreed: 119, quote_channel: 'Etsy', quote_packaging: 3.57 });
  const inv = await call('POST', `invoices/project/${p.id}`, {});
  ok(inv.lines.length === 3 && inv.lines[2].total === 7.94 && sums(inv.lines).total === inv.total && sums(inv.lines).net === inv.net,
    'Rechnung: dieselben drei Zeilen, Summen stimmen');
  const stored = await call('GET', `invoices/${inv.id}`);
  ok((stored.data || stored).lines.length === 3, 'Rechnung eingefroren mit drei Zeilen');
  const xml = await call.plain('GET', `invoices/${inv.id}/xml`);
  const lineCount = (String(xml.body).match(/<cac:InvoiceLine>/g) || []).length;
  ok(xml.status === 200 && lineCount === 3, `XRechnung: drei Positionen (${lineCount})`);
  const blocks = String(xml.body).match(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/g) || [];
  const lineSum = blocks.reduce((sum, blk) => sum + Math.round(Number(blk.match(/<cbc:LineExtensionAmount[^>]*>([\d.]+)</)[1]) * 100), 0);
  ok(lineSum === Math.round(inv.net * 100), `XRechnung: Summe der Positionen = Nettosumme (${lineSum / 100})`);
  ok((await call.plain('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, channel: '' })).status === 200,
    'Angebot mit channel "" überschreibt den Kanal des Projekts: keine Gebühr');
  const free = await call('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19, channel: '', packaging: 0 });
  ok(free.lines.length === 1, 'ohne Kanal und Verpackung wieder eine Zeile');

  // ---- Channel deleted: old projects keep calculating ----
  const p2 = await call('POST', 'projects', { name: 'Kette' });
  await call('PUT', `projects/${p2.id}`, { name: 'Kette', customer_id: customer.id, price_agreed: 50, quote_channel: 'Markt' });
  await call('PUT', 'settings', { sales_channels: [] });
  const inv2 = await call.plain('POST', `invoices/project/${p2.id}`, {});
  ok(inv2.status === 200 || inv2.status === 201, `Kanal aus den Einstellungen gelöscht: die Rechnung geht trotzdem (${inv2.status})`);
  ok(inv2.body.lines.length === 1, 'gelöschter Kanal: eine Zeile');

  // ---- feature off again ----
  await setFeatures(call, { sales_channels: false });
  const stale = await call('POST', `invoices/quote/${p.id}`, { total: 119, vat: 19 });
  ok(stale.lines.length === 1, 'Funktion aus: Werte am Projekt werden nicht benutzt');
} catch (e) { ok(false, `Abbruch: ${e.stack}`); } finally { await S.stop(); }
