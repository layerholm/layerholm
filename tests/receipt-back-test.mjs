// Check run 18 (p18e): "back to incoming" and booking again loses nothing (every column of spool, accessory, spare part and hotend goes
// there and back), used accessories stay booked, the piece count comes from pack_qty and not from the name, and cancelling one of two
// merged purchases leaves only the pieces of the other one.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
let db;

/** Columns that are new with every booking */
const FRESH = ['id', 'purchase_id', 'created_at'];
/** Book a goods receipt and return the answer. @param {object[]} items @param {object} [head] */
const book = async (items, head = {}) => {
  const answer = await call('POST', 'receipt', { date: '2026-03-02', shop: 'Laden', items, ...head });
  if (answer.status >= 300) throw new Error(`receipt ${answer.status} ${JSON.stringify(answer.body)}`);
  return answer.body;
};
/** Newest goods receipt. @returns {number} */
const lastPurchase = () => db.prepare('SELECT MAX(id) AS id FROM purchases').get().id;
/** Rows of a receipt. @param {string} table @param {number} purchase */
const rowsOf = (table, purchase) => db.prepare(`SELECT * FROM ${table} WHERE purchase_id = ? ORDER BY id`).all(purchase).map((r) => ({ ...r }));
/** Set columns directly, as if the app had filled them over time. @param {string} table @param {number} id @param {object} values */
const fill = (table, id, values) => {
  const columns = Object.keys(values);
  db.prepare(`UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...columns.map((c) => values[c]), id);
};
/** Book what "back to incoming" left in the list. @returns {Promise<number>} the new receipt */
async function rebook() {
  const entry = (await call('GET', 'incoming')).body[0];
  // what the window does with a line on the way: the warranty runs from the arrival
  const items = entry.draft.items.map(({ warranty_months: months, ...it }) => (months ? { ...it, warranty_until: monthsFromNow(months) } : it));
  const answer = await call('POST', 'receipt', { ...entry.draft, items, incoming_id: entry.id });
  ok(answer.status < 300, `aus dem Zulauf neu gebucht (${answer.status} ${answer.body?.error || ''})`);
  return lastPurchase();
}
/** Today plus months. @param {number} months */
function monthsFromNow(months) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}
/** Back to incoming: the whole receipt or a selection. @param {number} id @param {object} [sel] */
const back = (id, sel) => call('POST', `purchases/${id}/inflow`, sel && { sel });
/** The accessory entry with this expense id. @param {number} id */
const accessory = async (id) => (await call('GET', 'accessories')).body.items.find((i) => i.id === id);
/** Pieces per state of an accessory, "stock 4, in_use 4". @param {number} id */
const states = async (id) => {
  const sum = {};
  for (const l of (await accessory(id))?.rows || []) sum[l.state] = (sum[l.state] || 0) + l.qty;
  return ['stock', 'in_use', 'gone'].filter((s) => sum[s]).map((s) => `${s} ${sum[s]}`).join(', ');
};
/** A nozzle entry of 10 pieces, 4 at the printer and 2 used up. */
async function partlyUsed(description) {
  await book([{ kind: 'expense', description, category: 'Zubehör', qty: 10, price: 2 }]);
  const purchase = lastPurchase(), expense = rowsOf('expenses', purchase)[0];
  await accessory(expense.id);
  await call('POST', `accessories/${expense.id}/withdrawal`, { qty: 4, state: 'in_use' });
  await call('POST', `accessories/${expense.id}/withdrawal`, { qty: 2, state: 'gone' });
  return { purchase, id: expense.id };
}

/** M1: what was used stays booked, the window and the server say so. */
async function usedStaysBooked() {
  const { purchase, id } = await partlyUsed('Düse 0,4');
  const shown = (await call('GET', `purchases/${purchase}/items`)).body.expenses[0];
  ok(shown.qty === 10 && shown.used === 6 && shown.free === 4, `Fenster: 4 frei, 6 benutzt (${shown.free}/${shown.used})`);
  const whole = await back(purchase);
  ok(whole.status === 409 && /^6 Teile sind schon in Benutzung/.test(whole.body.error), `ganzer Eingang → 409 mit Zahl (${whole.status} ${whole.body.error})`);
  ok((await back(purchase, { expenses: { [id]: 5 } })).status === 409, 'mehr als frei ist → 409');
  ok((await back(purchase, { expenses: { [id]: 4 } })).status === 200, 'die freien 4 gehen zurück');
  ok(await states(id) === 'in_use 4, gone 2', `gebucht bleiben die benutzten 6 (${await states(id)})`);
  const fresh = rowsOf('expenses', await rebook())[0];
  ok(fresh.pack_qty === 4 && await states(fresh.id) === 'stock 4' && await states(id) === 'in_use 4, gone 2', `4 kommen wieder ins Lager (${await states(fresh.id)})`);
  ok(rowsOf('expenses', purchase)[0].price === 12, 'Preis der 6 benutzten bleibt am alten Eingang');
}

/** M1: untouched pieces keep the place they lay in. */
async function placeSurvives() {
  await book([{ kind: 'expense', description: 'Kleber', category: 'Zubehör', qty: 3, price: 4 }]);
  const purchase = lastPurchase(), id = rowsOf('expenses', purchase)[0].id;
  const line = (await accessory(id)).rows[0];
  await call('PUT', `accessories/${id}/stock/${line.id}`, { location: 'Schublade', note: 'blau' });
  ok((await back(purchase)).status === 200, 'ganz zurück');
  ok(!db.prepare('SELECT 1 FROM accessory_stock WHERE expense_id = ?').get(id), 'keine verwaisten Bestandszeilen');
  const fresh = rowsOf('expenses', await rebook())[0], again = (await accessory(fresh.id)).rows;
  ok(again.length === 1 && again[0].qty === 3 && again[0].location === 'Schublade' && again[0].note === 'blau', `Ort und Notiz wie vorher (${JSON.stringify(again)})`);
}

/** M4: the count is pack_qty, a name is only a name. */
async function countFromField() {
  await book([{ kind: 'expense', description: 'M3 Schrauben (100 Stück)', category: 'Zubehör', qty: 1, price: 12 }]);
  let purchase = lastPurchase(), row = rowsOf('expenses', purchase)[0];
  let shown = (await call('GET', `purchases/${purchase}/items`)).body.expenses[0];
  ok(shown.qty === 1 && shown.name === 'M3 Schrauben (100 Stück)', `eine Packung bleibt eine (${shown.qty} × ${shown.name})`);
  ok((await back(purchase, { expenses: { [row.id]: 1 } })).status === 200 && (await rebook()) && true, 'hin und zurück');
  row = rowsOf('expenses', lastPurchase())[0];
  ok(row.description === 'M3 Schrauben (100 Stück)' && row.pack_qty === 1 && row.price === 12, `unverändert (${row.description}, ${row.pack_qty}, ${row.price})`);
  await book([{ kind: 'expense', description: 'Muttern', category: 'Zubehör', qty: 10, price: 1 }]);
  purchase = lastPurchase(); row = rowsOf('expenses', purchase)[0];
  await accessory(row.id);
  await call('PUT', `accessories/${row.id}`, { description: 'Muttern M3' }); // renamed: no count in the name any more
  await back(purchase);
  row = rowsOf('expenses', await rebook())[0];
  ok(row.pack_qty === 10 && row.price === 10 && row.description === 'Muttern M3 (10 Stück)', `10 bleiben 10 (${row.description}, ${row.pack_qty}, ${row.price})`);
  await accessory(row.id);
  await call('PUT', `accessories/${row.id}`, { pack_qty: 12 });
  ok(rowsOf('expenses', lastPurchase())[0].description === 'Muttern M3 (12 Stück)', 'neuer Packungsinhalt steht auch im Namen');
}

/** N1: every column of the four kinds, there and back. A new column fails here until it is carried or listed as fresh. */
async function everyColumn() {
  const items = [{ kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', qty: 1, price: 20 },
    { kind: 'hotend', name: 'Hotend X', qty: 1, price: 30 }, { kind: 'expense', description: 'Riemen', category: 'Zubehör', qty: 1, price: 8 }];
  await book(items, { order_no: 'B-1' });
  const purchase = lastPurchase(), printer = (await call('POST', 'printers', { name: 'P1' })).body.id;
  const [spool, hotend, expense] = ['spools', 'hotends', 'expenses'].map((t) => rowsOf(t, purchase)[0]);
  fill('spools', spool.id, { color_hex: '#ff0000', weight_g: 750, purchase_date: '2026-02-01', shop: 'Anderswo', location: 'Regal', notes: 'n', sealed: 0,
    unpacked_at: '2026-03-03', airtight_since: '2026-03-04', airtight_days: 5, airtight_base: '2026-03-05', tare_g: 210, cap_no: 77, list_price: 25, dried_at: '2026-03-06',
    extra: '{"a":"b"}', lot: 'L-9', prev_location: 'Kiste', is_sample: 0, missing_at: '2026-03-07', missing_prev: 'Regal', refill: 1, weigh_g: 960, rfid: 'ABCD1234' });
  db.prepare("INSERT INTO dry_log (spool_id, date) VALUES (?, '2026-03-06')").run(spool.id);
  fill('hotends', hotend.id, { manufacturer: 'E3D', nozzle_type: 'Stahl', flow: 'High Flow', size: 0.6, purchase_date: '2026-02-02', shop: 'Anderswo', location: 'Fach',
    notes: 'h', printer_id: printer, tool_slot: 2, changer: 1, slot_compartment: 3, serial: 'SN1', missing: 1 });
  fill('expenses', expense.id, { date: '2026-02-03', shop: 'Anderswo', notes: 'e', counts_for_print: 1, warranty_until: '2028-03-02', order_no: 'B-2', printer_id: printer });
  const before = ['spools', 'hotends', 'expenses'].map((t) => rowsOf(t, purchase)[0]);
  ok((await back(purchase)).status === 200, 'alles zurück in den Zulauf');
  const fresh = await rebook();
  ['spools', 'hotends', 'expenses'].forEach((table, i) => {
    const after = rowsOf(table, fresh)[0] || {};
    const lost = Object.keys(before[i]).filter((c) => !FRESH.includes(c) && c !== 'warranty_until' && before[i][c] !== after[c]);
    ok(!lost.length, `${table}: jede Spalte wie vorher (${lost.map((c) => `${c}: ${before[i][c]} → ${after[c]}`).join(', ')})`);
  });
  ok(rowsOf('expenses', fresh)[0].warranty_until > '2027', 'Garantie läuft ab Ankunft, gleiche Dauer');
  ok(db.prepare('SELECT COUNT(*) AS n FROM dry_log WHERE spool_id = ?').get(rowsOf('spools', fresh)[0].id).n === 1, 'Trocknungen kommen mit');
}

/** N1: a lent spool stays, with its borrower; the reel of a sample goes back into the stock. */
async function lentAndReel() {
  await book([{ kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Blau', qty: 1, price: 20 }]);
  const purchase = lastPurchase(), spool = rowsOf('spools', purchase)[0];
  fill('spools', spool.id, { lent_to: 'Max', lent_at: '2026-03-03' });
  const answer = await back(purchase);
  ok(answer.status === 409 && (await call('GET', `purchases/${purchase}/items`)).body.spools[0].in_use === 'gerade verliehen', `verliehen → bleibt gebucht (${answer.status})`);
  for (const [price, remove] of [[9, (id) => back(id)], [10, (id) => call('DELETE', `purchases/${id}`)]]) {
    await book([{ kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Grün', qty: 1, price, weight_g: 200, is_sample: 1 }]);
    const reel = db.prepare("INSERT INTO empty_spools (manufacturer, name, count) VALUES ('Sunlu', 'Spule', 0)").run().lastInsertRowid;
    fill('spools', rowsOf('spools', lastPurchase())[0].id, { reel_id: reel, on_reel: 1 });
    await remove(lastPurchase());
    ok(db.prepare('SELECT count FROM empty_spools WHERE id = ?').get(reel).count === 1, 'Leerspule ist wieder frei');
    for (const entry of (await call('GET', 'incoming')).body) await call('DELETE', `incoming/${entry.id}`);
  }
}

/** Two purchases of 10, merged, 15 used. @returns {Promise<{ a: number, b: number, purchases: number[] }>} */
async function merged(name) {
  const ids = [], purchases = [];
  for (const i of [1, 2]) {
    await book([{ kind: 'expense', description: `${name} ${i}`, category: 'Zubehör', qty: 10, price: 1 }]);
    purchases.push(lastPurchase());
    ids.push(rowsOf('expenses', purchases.at(-1))[0].id);
    await accessory(ids.at(-1));
  }
  await call('POST', `accessories/${ids[1]}/merge`, { into: ids[0] });
  await call('POST', `accessories/${ids[0]}/withdrawal`, { qty: 15, state: 'gone' });
  ok(await states(ids[0]) === 'stock 5, gone 15', `zusammengelegt, 15 verbraucht (${await states(ids[0])})`);
  return { a: ids[0], b: ids[1], purchases };
}

/** N2: cancelling one purchase takes only its own pieces, the trash brings them back. */
async function mergedCancel() {
  for (const which of [0, 1]) {
    const m = await merged(`Zahnrad ${which}`), stays = which ? m.a : m.b;
    const gone = (await call('DELETE', `purchases/${m.purchases[which]}`)).body;
    ok(await states(stays) === 'stock 5, gone 5', `Eingang ${which + 1} storniert: 5 da, 5 verbraucht (${await states(stays)})`);
    const trashed = gone.trash_id ?? db.prepare('SELECT MAX(id) AS id FROM trash').get().id;
    ok((await call('POST', `trash/${trashed}/restore`)).status < 300, 'aus dem Papierkorb zurück');
    ok(await states(stays) === 'stock 5, gone 15', `wieder wie vorher (${await states(stays)})`);
  }
  const single = await merged('Lager');
  ok((await call('DELETE', `expenses/${single.a}`)).status < 300 && await states(single.b) === 'stock 5, gone 5', `Ausgabe gelöscht: ebenso (${await states(single.b)})`);
  const moved = await merged('Buchse');
  ok((await back(moved.purchases[1])).status === 409, 'zusammengelegt: erster Eingang hat noch 5 freie, mehr nicht');
  ok((await back(moved.purchases[1], { expenses: { [moved.b]: 5 } })).status === 200 && await states(moved.a) === 'gone 15',
    `5 freie zurück (${await states(moved.a)})`);
  const again = rowsOf('expenses', await rebook())[0];
  ok(await states(moved.a) === 'stock 5, gone 15' && !(await accessory(again.id)), `neu gebucht wieder im selben Posten (${await states(moved.a)})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { small_parts: true, samples: true, lent: true });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  for (const part of [usedStaysBooked, placeSurvives, countFromField, everyColumn, lentAndReel, mergedCancel]) {
    for (const entry of (await call('GET', 'incoming')).body) await call('DELETE', `incoming/${entry.id}`); // every part starts with an empty list
    await part().catch((e) => ok(false, `Fehler in ${part.name}: ${e.stack}`));
  }
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
} finally {
  db?.close();
  await S.stop();
}
