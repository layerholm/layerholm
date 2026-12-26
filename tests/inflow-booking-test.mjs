// The way of an order through "incoming" to the stock, judged by stock and sums: fields can be cleared, a shortened line stays open,
// two devices never count a delivery twice, a part delivery asks nothing about its number. Also the neighbouring finds of the same run:
// deleting for good, drying entry, lent rolls, airtight undo and the CSV import of costs, printers and prints.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
/** Incoming entry by shop, or undefined. @param {string} shop @returns {Promise<any>} */
const entry = async (shop) => (await call('GET', 'incoming')).body.find((x) => x.shop === shop);
/** Spools of a material. @param {string} material @returns {Promise<any[]>} */
const spoolsOfMaterial = async (material) => (await call('GET', 'spools')).body.filter((s) => s.material === material);
/** New incoming entry. @param {string} shop @param {any[]} items @param {Record<string, any>} [more] @returns {Promise<any>} */
const order = async (shop, items, more = {}) => {
  await call('POST', 'incoming', { draft: { shop, items, ...more } });
  return entry(shop);
};
/** Book like the app: the loaded draft with the reference to its entry. @param {any} x @param {Record<string, any>} [change] @returns {Promise<any>} */
const book = (x, change = {}) => call('POST', 'receipt', { ...x.draft, incoming_id: x.id, ...change });
/** A spool line. @param {string} material @param {Record<string, any>} [more] @returns {Record<string, any>} */
const spool = (material, more = {}) => ({ kind: 'spool', manufacturer: 'Test', material, color: 'Rot', weight_g: 1000, price: '20', qty: 1, ...more });

/** B1: expected date and note can be cleared, a missing field stays. */
async function clearing() {
  const x = await order('Leer', [spool('PLA')]);
  await call('PUT', `incoming/${x.id}`, { draft: x.draft, expected: '2026-12-28', note: 'DHL' });
  await call('PUT', `incoming/${x.id}`, { draft: x.draft });
  let now = await entry('Leer');
  ok(now.expected === '2026-12-28' && now.note === 'DHL', 'a request without the fields keeps date and note');
  await call('PUT', `incoming/${x.id}`, { draft: x.draft, expected: null, note: '' });
  now = await entry('Leer');
  ok(now.expected === null && now.note === null, `null and empty clear date and note (${now.expected}, ${now.note})`);
}

/** B2: a shortened or removed line leaves the rest open, with sums. */
async function shortened() {
  const x = await order('Kurz', [spool('KURZ-A', { qty: 5, price: '100', price_mode: 'total' }), spool('KURZ-B')], { shipping: '5' });
  const [a] = x.draft.items;
  const r = await book(x, { items: [{ ...a, qty: 3, price: '60' }] });
  const left = await entry('Kurz');
  ok(r.status === 201 && r.body.incoming?.rest === 3, `3 pieces are reported open (${JSON.stringify(r.body.incoming)})`);
  ok((await spoolsOfMaterial('KURZ-A')).length === 3 && left.draft.items.map((i) => i.qty).join() === '2,1', 'stock 3, open 2 + 1');
  ok(left.draft.items[0].price === '40' && left.total === 60 && left.draft.shipping === '', `open sum without shipping (${left.total})`);
  await book(left);
  ok(!(await entry('Kurz')) && (await spoolsOfMaterial('KURZ-A')).length === 5 && (await spoolsOfMaterial('KURZ-B')).length === 1, 'the rest booked: all there, entry gone');
}

/** B5: booked on another device, partly booked, and two bookings at once. */
async function twice() {
  const stale = await order('Zwei', [spool('ZWEI', { qty: 3 })], { order_no: 'Z-1' });
  await book(stale);
  const again = await book(stale);
  ok(again.status === 409 && !again.body.duplicate && /schon gebucht/.test(again.body.error), `second booking is refused (${again.status} ${again.body.error})`);
  ok((await spoolsOfMaterial('ZWEI')).length === 3, 'stock stays 3');
  const whole = await order('Teil', [spool('TEIL', { qty: 3 })]);
  await book(whole, { items: [{ ...whole.draft.items[0], qty: 2 }] });
  const over = await book(whole);
  ok(over.status === 409 && over.body.duplicate && /noch 1 Stück offen, du buchst 3/.test(over.body.error), `more than open asks (${over.body.error})`);
  ok((await spoolsOfMaterial('TEIL')).length === 2, 'nothing booked without the answer');
  const raced = await order('Gleich', [spool('GLEICH', { qty: 2 })]);
  const both = await Promise.all([book(raced, { notes: 'Handy' }), book(raced, { notes: 'PC' })]);
  ok(both.map((r) => r.status).sort().join() === '201,409' && (await spoolsOfMaterial('GLEICH')).length === 2, `at the same time: ${both.map((r) => r.status)}`);
  await book(await entry('Teil'), { allow_duplicate: true, items: [{ ...whole.draft.items[0], qty: 2 }] });
  ok((await spoolsOfMaterial('TEIL')).length === 4 && !(await entry('Teil')), 'after "yes" the extra piece is booked, the entry is gone');
}

/** N6 and part deliveries of hotends and accessories: the rest keeps its number without a question. */
async function parts() {
  const items = [{ kind: 'hotend', name: 'Düse 0,4', qty: 2, price: '30' }, { kind: 'expense', description: 'Kleber', qty: 3, price: '9', price_mode: 'total' }];
  const x = await order('Teile', items, { order_no: 'T-9' });
  await book(x, { items: x.draft.items.map((i) => ({ ...i, qty: 1, price: i.kind === 'hotend' ? '30' : '3' })) });
  const left = await entry('Teile');
  ok(left.draft.items.map((i) => `${i.kind}:${i.qty}:${i.price}`).join() === 'hotend:1:30,expense:2:6', `hotend and accessory stay open ${JSON.stringify(left.draft.items)}`);
  const r = await book(left);
  ok(r.status === 201, `the rest books without "booked before?" (${r.status} ${r.body.error || ''})`);
  const hotends = (await call('GET', 'hotends')).body.filter((h) => h.name === 'Düse 0,4');
  const spent = (await call('GET', 'expenses')).body.filter((e) => /^Kleber/.test(e.description)).reduce((sum, e) => sum + e.price, 0);
  ok(hotends.length === 2 && spent === 9, `2 hotends, accessories for 9 € (${hotends.length}, ${spent})`);
}

/** The page from before the update: after booking it shortens or deletes the entry it booked from (?booked=1). The open rest survives. */
async function oldPage() {
  const x = await order('Alt', [spool('ALT-A', { qty: 3 }), spool('ALT-B')]);
  await book(x, { items: [{ ...x.draft.items[0], qty: 1 }] });
  const gone = await call('DELETE', `incoming/${x.id}?booked=1`);
  const edited = await call('PUT', `incoming/${x.id}`, { draft: x.draft });
  const left = await entry('Alt');
  ok(gone.status === 404 && edited.status === 404 && left?.draft.items.map((i) => i.qty).join() === '2,1', `rest stays (${gone.status}, ${edited.status})`);
  const stale = await order('Alt ohne Nummern', [spool('ALT-C', { qty: 2 })]);
  await book(stale, { items: [{ ...spool('ALT-C'), qty: 1 }] });
  await call('DELETE', `incoming/${stale.id}?booked=1`);
  const binned = (await call('GET', 'trash')).body.filter((t) => t.kind === 'incoming' && /Alt ohne Nummern/.test(t.label));
  ok(!(await entry('Alt ohne Nummern')) && binned.length === 1, 'a booking the server cannot settle goes to the bin, not away');
}

/** A queue entry of 3 copies with 2 magnets each, 20 in stock. @returns {Promise<{ id: number, stock: () => Promise<number> }>} */
async function plannedBox() {
  const part = (await call('POST', 'parts', { name: 'Magnet', stock: 20 })).body.id;
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const id = Number(db.prepare("INSERT INTO planned_prints (name, qty, created_at) VALUES ('Box print', 3, '2026-12-01')").run().lastInsertRowid);
  db.close();
  await call('PUT', `planned/${id}/parts`, { items: [{ part_id: part, qty: 2 }] });
  /** Magnets in stock. @returns {Promise<number>} */
  const stock = () => call('GET', 'parts').then((r) => r.body.items.find((p) => p.id === part).stock);
  return { id, stock };
}
/** Material: the number covers the ticked copies too, and booking twice needs a yes and its own number. */
async function material() {
  const { id, stock } = await plannedBox();
  await call('PUT', `planned/${id}`, { tick: 1 });
  await call('PUT', `planned/${id}`, { tick: 1 });
  const before = (await call('GET', `planned/${id}/parts`)).body;
  ok(before.times === 3 && before.printed === 2 && before.open === 1 && !before.used_at, `2 printed + 1 open = 3 (${before.printed} + ${before.open} = ${before.times})`);
  await call('POST', `planned/${id}/parts-use`, {});
  ok(await stock() === 14, `3 prints × 2 magnets booked (${await stock()})`);
  const twice = await call('POST', `planned/${id}/parts-use`, { times: 1 });
  ok(twice.status === 409 && await stock() === 14, 'a second booking asks first');
  await call('POST', `planned/${id}/parts-use`, { again: true, times: 1 });
  ok(await stock() === 12, `then only the number entered (${await stock()})`);
  const bad = await call('POST', `planned/${id}/parts-use`, { again: true, times: 0 });
  ok(bad.status === 400 && await stock() === 12, `no booking for 0 prints (${bad.status})`);
  await call('PUT', `planned/${id}`, { done: true });
  const done = (await call('GET', `planned/${id}/parts`)).body;
  await call('PUT', `planned/${id}`, { done: false });
  const undone = (await call('GET', `planned/${id}/parts`)).body;
  ok(done.times === 3 && done.open === 0 && undone.times === 3 && undone.open === 1, `last tick and its undo keep the sum (${done.times}, ${done.open}, ${undone.open})`);
}

/** Every kind of trash entry that occurs here can be deleted for good. */
async function forGood() {
  const x = await order('Weg', [spool('WEG')]);
  await call('DELETE', `incoming/${x.id}`);
  const made = await call('POST', 'spools', { manufacturer: 'T', material: 'WEG2' });
  await call('DELETE', `spools/${made.body.id}`);
  const list = (await call('GET', 'trash')).body;
  const answers = [];
  for (const t of list) answers.push((await call('DELETE', `trash/${t.id}`)).status);
  ok(list.length >= 2 && answers.every((s) => s === 200) && !(await call('GET', 'trash')).body.length, `deleted for good: ${list.map((t) => t.kind)}`);
}

/** N2: deleting a drying entry takes the date with it. */
async function drying() {
  const id = (await call('POST', 'spools', { manufacturer: 'T', material: 'TROCKEN', status: 'opened' })).body.id;
  await call('POST', 'drylog', { spool_id: id, date: '2026-12-01' });
  await call('POST', 'drylog', { spool_id: id, date: '2026-12-10' });
  /** Stored "last dried" and newest entry. @returns {Promise<any>} */
  const state = async () => ({ at: (await call('GET', `spools/${id}`)).body.dried_at, log: (await call('GET', `drylog?spool=${id}`)).body });
  await call('DELETE', `drylog/${(await state()).log[0].id}`);
  ok((await state()).at === '2026-12-01', `falls back to the entry before (${(await state()).at})`);
  await call('DELETE', `drylog/${(await state()).log[0].id}`);
  ok((await state()).at === null, 'no entry left: never dried');
}

/** N5: a lent roll is neither offered nor taken for merging. */
async function lent() {
  /** Create a roll of this sort. @param {Record<string, any>} more @returns {Promise<number>} */
  const make = async (more) => (await call('POST', 'spools', { manufacturer: 'T', material: 'VERLEIH', color: 'Blau', status: 'opened', remaining_g: 300, ...more })).body.id;
  const home = await make({}), away = await make({ lent_to: 'Alex' }), other = await make({});
  const groups = (await call('GET', 'partial-spools')).body.filter((g) => g.spools.some((s) => s.id === home));
  ok(groups.length === 1 && groups[0].spools.map((s) => s.id).sort().join() === [home, other].sort().join(), 'the lent roll is not offered');
  for (const [target, source] of [[home, away], [away, home]]) {
    const r = await call('POST', 'partial-spools', { target_id: target, source_ids: [source] });
    ok(r.status === 400 && /ist verliehen/.test(r.body.error), `merging with a lent roll is refused with the reason (${r.body.error})`);
  }
}

/** N3: the values "undo" writes back bring the airtight packing back, without counting days twice. */
async function airtight() {
  const made = await call('POST', 'spools', { manufacturer: 'T', material: 'DICHT', status: 'opened', opened_at: '2026-01-01', airtight_since: '2026-01-02' });
  const before = (await call('GET', `spools/${made.body.id}`)).body;
  await call('PUT', `spools/${before.id}`, { status: 'empty' });
  const fields = ['status', 'opened_at', 'emptied_at', 'remaining_g', 'location', 'sealed', 'airtight_since', 'airtight_days', 'airtight_base'];
  const r = await call('PUT', `spools/${before.id}`, Object.fromEntries(fields.map((f) => [f, before[f] ?? null])));
  const after = (await call('GET', `spools/${before.id}`)).body;
  ok(r.status === 200 && fields.every((f) => (after[f] ?? null) === (before[f] ?? null)), `undo restores ${fields.map((f) => `${f}=${after[f]}`)}`);
}

/** Preview and import of a file in Windows-1252 (Excel "CSV"). @param {string} kind @param {string} text @returns {Promise<{ p: any, r: any }>} */
async function upload(kind, text) {
  const p = (await call('POST', `import/file?name=a.csv&kind=${kind}`, Buffer.from(text, 'latin1'), 'a', 'application/octet-stream')).body;
  const r = await call('POST', 'import/run', { token: p.token, mapping: p.mapping });
  return { p, r };
}
/** Sum of one number over records. @param {any[]} list @param {string} key @returns {number} */
const total = (list, key) => list.reduce((sum, x) => sum + x[key], 0);
/** B7/B8 for costs: a required date that cannot be read leaves the row out, so no sum goes missing without a word. */
async function importingCosts() {
  const rows = ['Datum;Beschreibung;Betrag', '31.02.2026;Düse für Müller;5', '05.03.2026;Leim;7', ';Öl;11', ...Array.from({ length: 9 }, (_x, k) => `bald;Ding ${k};1`),
    'irgendwann;Letztes;2'];
  const file = `${rows.join('\r\n')}\r\n`;
  const { p, r } = await upload('costs', file);
  const why = 'Datum 31.02.2026 gibt es nicht. Berichtige es in der Datei und lies sie noch einmal ein.';
  ok(p.skipped === 11 && p.skipped_lines.length === 11 && p.skipped_lines[0].line === 2 && p.skipped_lines[0].why === why,
    `the preview names every row with line, value and reason (${p.skipped_lines?.length} ${p.skipped_lines?.[0]?.why})`);
  ok(p.today_dates === 1 && p.count === 2, `one row without a date gets today (${p.today_dates}, ${p.count})`);
  ok(r.body.created === 2 && r.body.skipped_lines?.length === 11 && r.body.skipped_lines.at(-1).line === 14, `the result names them too (${r.body.skipped_lines?.length})`);
  /** This file's expenses in the year view. @returns {Promise<any[]>} */
  const year = () => call('GET', 'expenses').then((a) => a.body.filter((e) => /^2026-/.test(e.date) && /Düse|Leim|Öl|Ding|Letztes/.test(e.description)));
  const skippedSum = 5 + 9 * 1 + 2;
  ok(total(await year(), 'price') + skippedSum === 5 + 7 + 11 + 9 + 2, `file = year + skipped (${total(await year(), 'price')} + ${skippedSum})`);
  const again = await upload('costs', file.replaceAll('31.02.2026', '28.02.2026').replace(/bald|irgendwann/g, '01.03.2026'));
  ok(again.r.body.created === 11 && again.r.body.duplicates === 2, `the corrected file adds only the missing rows (${again.r.body.created}, ${again.r.body.duplicates})`);
  ok(total(await year(), 'price') === 34 && (await year()).some((e) => e.description === 'Düse für Müller'), `all in the year once (${total(await year(), 'price')})`);
}
/** An empty date got today on an earlier day: the same file read again later adds nothing. */
async function importingLater() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare("UPDATE expenses SET date = '2026-01-15' WHERE price = 11").run();
  db.close();
  const { r } = await upload('costs', 'Datum;Beschreibung;Betrag\r\n;Öl;11\r\n');
  ok(r.status === 400 && /Dublette|gibt es schon|schon/.test(r.body.error), `not a second time (${r.status} ${r.body.error})`);
}
/** Prints need a date too; printers keep an empty purchase date. */
async function importingPrints() {
  const prints = await upload('prints', 'Datum;Name;Gramm\r\n03.04.2026;Gehäuse;100\r\nbald;Deckel;40\r\n');
  ok(prints.r.body.created === 1 && prints.r.body.skipped_lines?.[0]?.why.startsWith('„bald“ ist kein Datum.'), JSON.stringify(prints.r.body.skipped_lines));
  const review = (await call('GET', 'review?year=2026')).body;
  ok(review.prints === 1 && review.kg + 0.04 === 0.14, `year review: ${review.prints} print, ${review.kg} kg + 40 g skipped = 140 g`);
  const printers = await upload('printers', 'Name;Kaufdatum\r\nWerkstatt Süd;soon\r\n');
  const printer = (await call('GET', 'printers')).body.find((x) => x.name === 'Werkstatt Süd');
  ok(printers.p.bad_dates?.[0]?.value === 'soon' && printer && !printer.purchase_date, 'printers: named, the field stays empty');
  const spools = await upload('spools', 'Hersteller;Material;Kaufdatum\r\nIMP;PLA;31.02.2026\r\nIMP;PETG;\r\n');
  const bought = (await call('GET', 'spools')).body.filter((x) => x.manufacturer === 'IMP');
  ok(spools.p.today_dates === 1 && bought.length === 2 && bought.some((x) => !x.purchase_date), `spools: empty date today, unreadable stays empty (${spools.p.today_dates})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'chef-incoming-1234' });
  await setFeatures(call, { merge_partial: true, lent: true, drying_log: true, airtight: true, import: true, queue: true, small_parts: true });
  for (const part of [clearing, shortened, twice, parts, oldPage, material, forGood, drying, lent, airtight, importingCosts, importingLater, importingPrints]) await part();
} catch (err) {
  ok(false, `Fehler: ${err.stack}`);
} finally {
  await S.stop();
}
