// Purchase prices with and without VAT on the running app: off changes nothing, on keeps the typed amount beside the paid one through
// entry, change, goods receipt, incoming and back, the change of old entries, and finished print costs never move.
// Run: node tests/vat-prices-test.mjs
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const PW = 'Konto-Passwort-fuer-Preise';
await call('POST', 'auth/setup', { name: 'chef', password: PW });
/** One record by id. @param {string} table @param {number} id @returns {Promise<any>} */
const row = async (table, id) => (await call('GET', table)).body.find((r) => r.id === id);
/** New roll. @param {Record<string, any>} more @returns {Promise<any>} */
const spool = async (more) => (await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: 'Rot', weight_g: 1000, ...more })).body;
/** The amounts of a row, without the names. @param {any} r */
const vat = (r) => [r.price, r.price_net, r.vat_mode, r.vat_pct];
/** Compare two values and say what came out */
const same = (got, want, label) => ok(JSON.stringify(got) === JSON.stringify(want), `${label}: ${JSON.stringify(got)}`);

// ---- off: the fields are ignored ----
const before = await spool({ price: '20', vat_mode: 'net', vat_pct: '19' });
same(vat(before), [20, null, null, null], 'off: the price is taken as paid, nothing beside it');
ok((await call('GET', 'vat-prices')).status === 404, 'off: no bulk change');
const oldSpool = await spool({ price: '23,80' });
const print = (await call('POST', 'prints', { name: 'Teil', date: '2026-12-01', duration_s: 3600, success: 1, items: [{ spool_id: oldSpool.id, grams: 100 }] })).body;
/** The first print as the server holds it now */
const cost = async () => (await call('GET', 'prints')).body.find((p) => p.id === print.id);
const frozen = JSON.stringify(await cost());

// ---- on: create and change ----
await setFeatures(call, { purchase_vat: true });
const net = await spool({ price: '20', vat_mode: 'net', vat_pct: '19' });
same(vat(net), [23.8, 20, 'net', 19], 'typed without VAT: paid 23.80');
const gross = await spool({ price: '10,70', vat_mode: 'gross', vat_pct: '7' });
same(vat(gross), [10.7, 10, 'gross', 7], 'typed with VAT: net 10.00');
const quiet = await spool({ price: '5' });
same(vat(quiet), [5, null, null, null], 'without the choice: as before');
await call('PUT', `spools/${net.id}`, { price: '30', vat_mode: 'net', vat_pct: '19' });
same(vat(await row('spools', net.id)), [35.7, 30, 'net', 19], 'changed price');
await call('PUT', `spools/${net.id}`, { notes: 'x' });
same(vat(await row('spools', net.id)), [35.7, 30, 'net', 19], 'another field leaves the amounts');
// someone who knows nothing of the columns writes the paid price
await call('PUT', `spools/${gross.id}`, { price: '12' });
same(vat(await row('spools', gross.id)), [12, null, 'gross', 7], 'a price written without the choice is the amount paid');
ok(JSON.stringify(await cost()) === frozen, 'switching on leaves the finished print as it was');

// ---- shopping list: a second entry of the same kind merges and keeps the amounts ----
const wish = { kind: 'spool', manufacturer: 'Demo', material: 'PETG', color: 'Blau', qty: 1 };
const first = (await call('POST', 'shopping', { ...wish, price: '10', vat_mode: 'net', vat_pct: '19' })).body;
await call('POST', 'shopping', { ...wish, price: '20', vat_mode: 'net', vat_pct: '19' });
const merged = (await call('GET', 'shopping')).body.find((i) => i.id === first.id);
same(vat(merged), [23.8, 20, 'net', 19], 'merged entry');

// ---- goods receipt: lines and shipping ----
const booked = await call('POST', 'receipt', { date: '2026-12-02', shop: 'Netto-Shop', shipping: '4,90', shipping_vat_mode: 'net', shipping_vat_pct: '19',
  distribute_shipping: true, items: [{ kind: 'spool', manufacturer: 'Demo', material: 'ASA', color: 'Grau', qty: 3, price: '10', price_mode: 'total',
  vat_mode: 'net', vat_pct: '19' }] });
ok(booked.status === 201, `booked (${booked.status} ${booked.text})`);
const asa = (await call('GET', 'spools')).body.filter((s) => s.material === 'ASA');
/** Sum in cents. @param {number[]} list */
const cents = (list) => Math.round(list.reduce((a, b) => a + b, 0) * 100);
ok(cents(asa.map((s) => s.price)) === 1773, `paid: 11.90 + 5.83 = 17.73 (${asa.map((s) => s.price)})`);
ok(cents(asa.map((s) => s.price_net)) === 1490, `without VAT: 10.00 + 4.90 (${asa.map((s) => s.price_net)})`);
const receipt = (await call('GET', 'purchases')).body.find((p) => p.shop === 'Netto-Shop');
same([receipt.shipping, receipt.shipping_net, receipt.shipping_vat_mode, receipt.total], [5.83, 4.9, 'net', 17.73], 'the receipt');

// ---- incoming: sum paid, book, back to incoming, book again ----
await call('POST', 'incoming', { draft: { shop: 'Weg', shipping: '2', shipping_vat_mode: 'net', shipping_vat_pct: '19', items: [
  { kind: 'spool', manufacturer: 'Demo', material: 'TPU', color: 'Rot', qty: 2, price: '10', vat_mode: 'net', vat_pct: '19' },
  { kind: 'expense', description: 'Kleber', qty: 4, price: '2,00', price_mode: 'total', vat_mode: 'gross', vat_pct: '7' }] } });
const entry = (await call('GET', 'incoming')).body.find((x) => x.shop === 'Weg');
ok(entry.total === 28.18, `incoming sum is the amount paid: 23.80 + 2.00 + 2.38 (${entry.total})`);
await call('POST', 'receipt', { ...entry.draft, incoming_id: entry.id });
const way = (await call('GET', 'purchases')).body.find((p) => p.shop === 'Weg');
const moved = (await call('POST', `purchases/${way.id}/inflow`)).body && (await call('GET', 'incoming')).body.find((x) => x.shop === 'Weg');
const lines = moved.draft.items.map((i) => [i.kind, i.price, i.vat_mode, i.vat_pct]);
same(lines, [['spool', '10', 'net', 19], ['expense', '2', 'gross', 7]], 'back: as typed');
same([moved.draft.shipping, moved.draft.shipping_vat_mode], ['2', 'net'], 'back: shipping as typed');
await call('POST', 'receipt', { ...moved.draft, incoming_id: moved.id });
const again = (await call('GET', 'purchases')).body.find((p) => p.shop === 'Weg');
ok(again.total === 28.18, `booked again: the same money (${again.total})`);

// ---- calculation basis ----
/** Value of the stock. */
const stockValue = async () => (await call('GET', 'stock-summary')).body.value;
const paidValue = await stockValue();
ok((await call('PUT', 'settings', { price_vat_basis: 'net' })).status === 200, 'setting saved');
ok(await stockValue() < paidValue, `without VAT the stock is worth less (${await stockValue()} < ${paidValue})`);
ok(JSON.stringify(await cost()) === frozen, 'the finished print keeps its costs');
const later = (await call('POST', 'prints', { name: 'Netz', date: '2026-12-03', duration_s: 3600, success: 1, items: [{ spool_id: net.id, grams: 100 }] })).body;
const laterRow = (await call('GET', 'prints')).body.find((p) => p.id === later.id);
ok(Math.abs(laterRow.cost_material - 3) < 0.001, `a new print takes 30 € without VAT per kg (${laterRow.cost_material})`);
await call('PUT', 'settings', { price_vat_basis: 'gross' });

// ---- old entries: count, preview, apply, undo ----
const open = (await call('GET', 'vat-prices')).body;
ok(open.counts.spools === 3 && open.total >= 3, `entries without details are counted (${JSON.stringify(open.counts)})`);
const preview = (await call('POST', 'vat-prices/preview', { mode: 'net', pct: '19' })).body;
ok(preview.rows === open.total && preview.paid_after > preview.paid_before, `preview (${preview.rows}, ${preview.paid_before} to ${preview.paid_after})`);
same(vat(await row('spools', oldSpool.id)), [23.8, null, null, null], 'a preview changes nothing');
ok((await call('POST', 'vat-prices/apply', { mode: 'gross', pct: '19', rows: 1 })).status === 409, 'another number than shown: refused');
ok((await call('POST', 'vat-prices/apply', { mode: 'gross', pct: '19', rows: open.total })).body.changed === open.total, 'applied');
same(vat(await row('spools', oldSpool.id)), [23.8, 20, 'gross', 19], 'paid stays, net beside it');
await call('PUT', `spools/${before.id}`, { price: '99' }); // changed since the run
const undone = (await call('POST', 'vat-prices/undo', {})).body;
ok(undone.restored === open.total - 1 && undone.skipped === 1, `undo leaves what was changed since (${JSON.stringify(undone)})`);
same(vat(await row('spools', oldSpool.id)), [23.8, null, null, null], 'undone');
ok(JSON.stringify(await cost()) === frozen, 'finished print unchanged by the bulk change');

// ---- roles ----
await call('POST', 'users', { name: 'maker', password: PW, role: 'workshop' });
await call('POST', 'users', { name: 'guest', password: PW, role: 'view' });
await call('POST', 'auth/login', { name: 'maker', password: PW }, 'w');
await call('POST', 'auth/login', { name: 'guest', password: PW }, 'v');
ok((await call('POST', 'vat-prices/apply', { mode: 'gross', pct: '19' }, 'w')).status === 403, 'workshop cannot change all prices');
ok((await call('POST', 'vat-prices/apply', { mode: 'gross', pct: '19' }, 'v')).status === 403, '"view only" changes nothing');
const paid = (await call('GET', 'purchases', undefined, 'v')).body.find((p) => p.shop === 'Netto-Shop');
ok(paid && paid.shipping === undefined && paid.shipping_net === undefined, `"view only" gets no receipt amounts (${JSON.stringify(paid)})`);
await call('POST', 'users', { name: 'blind', password: PW, role: 'workshop', areas: { prices: false } });
await call('POST', 'auth/login', { name: 'blind', password: PW }, 'b');
const seen = (await call('GET', 'spools', undefined, 'b')).body.find((s) => s.id === net.id);
ok(seen && seen.price === undefined && seen.price_net === undefined, `without "prices" no amount (${seen?.price}, ${seen?.price_net})`);
ok((await call('GET', 'vat-prices', undefined, 'b')).status === 403, 'without "prices" no count of old entries');

// ---- CSV: out and back in ----
const file = String((await call('GET', 'export/stock.csv')).text);
ok(/MwSt\.-Art;MwSt\. %;Netto €/.test(file), 'the export names kind, rate and net amount');
const lastId = Math.max(...(await call('GET', 'spools')).body.map((s) => s.id));
const csvPreview = (await call('POST', 'import/file?name=spools.csv&kind=spools', Buffer.from(file.replaceAll('Demo', 'Kopie'), 'utf8'), 'a', 'application/octet-stream')).body;
ok(csvPreview.mapping?.vat_mode !== undefined && csvPreview.mapping?.price_net !== undefined, 'the import finds the columns');
await call('POST', 'import/run', { token: csvPreview.token, mapping: csvPreview.mapping });
const added = (await call('GET', 'spools')).body.filter((s) => s.id > lastId);
ok(added.some((s) => s.vat_mode === 'net' && s.price_net > 0), `imported with kind and net amount (${added.length} new)`);

// ---- off again: figures as before ----
await setFeatures(call, { purchase_vat: false });
await call('PUT', 'settings', { price_vat_basis: 'net' });
ok(await stockValue() > 0 && JSON.stringify(await cost()) === frozen, 'off: nothing converts');
same(vat((await call('PUT', `spools/${net.id}`, { price: '31' })).body), [31, null, 'gross', 19], 'off: a new price is the amount paid');
await S.stop();
