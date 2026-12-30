// Prints and the stock of finished products: assigning (idempotent), every state of a print (not rated, good, partly good, failed, rated again,
// deleted, restored), parts, "count this file every time", undo of an import keeps the pieces, sample prints take theirs along, no money changes.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { previewFile } from './fresh-install.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Run one statement on the database of the server. @param {string} sql @param {...any} args @returns {any[]} */
function sqlRun(sql, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}
/** The product with this name. @param {string} name @returns {Promise<any>} */
const product = async (name) => (await api('GET', 'products')).body.products.find((p) => p.name === name);
/** Numbers of the first variant. @param {string} name @returns {Promise<any>} */
const stock = async (name) => (await product(name)).variants[0];
let recorded = 0;
/** Record a print (each with its own name: the same one twice in a row counts as a double tap). @param {Record<string, any>} [over] @returns {Promise<number>} */
const print = async (over = {}) => (await api('POST', 'prints', { name: `Dose ${++recorded}`, date: '2026-12-01', result: 'good', items: [], ...over })).body.id;
/** Assign a print. @param {number} id @param {any[]} rows @param {string} [who] */
const assign = (id, rows, who) => api('PUT', `products/print/${id}`, { rows }, who);
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { product_stock: true });
  await api('POST', 'products', { name: 'Haken' });
  await api('POST', 'products', { name: 'Kiste', parts: [{ name: 'Unten', per_product: 1 }, { name: 'Klappe', per_product: 2 }] });
  const hook = (await stock('Haken')).id;
  const box = await product('Kiste'), [under, flap] = box.parts, boxVariant = box.variants[0].id;

  // ---------- assigning and every state ----------
  const first = await print({ file_name: 'hook.3mf' });
  ok((await assign(first, [{ variant_id: hook, qty: 4 }])).status === 200, 'Druck zuordnen');
  await assign(first, [{ variant_id: hook, qty: 4 }]);
  ok((await stock('Haken')).printed === 4, 'zweimal speichern zählt einmal');
  const seen = (await api('GET', `products/print/${first}`)).body;
  ok(seen.counted === 4 && seen.rows[0].qty === 4 && seen.products.length === 2 && !('note' in seen.products[0]), 'Fenster des Drucks bekommt Zeilen und Auswahl');
  for (const [rows, why] of [[[{ variant_id: hook, qty: 0 }], '0 Stück'], [[{ variant_id: hook, qty: -2 }], 'unter null'], [[{ variant_id: hook, qty: 2.5 }], 'Komma'],
    [[{ variant_id: hook, qty: 100001 }], 'viel zu viel'], [[{ variant_id: hook, qty: 2, good: 3 }], 'mehr gut als gedruckt'], [[{ variant_id: 999, qty: 1 }], 'fremde Ausführung'],
    [[{ variant_id: boxVariant, qty: 1 }], 'Produkt mit Teilen ohne Teil'], [[{ variant_id: hook, product_part_id: under.id, qty: 1 }], 'Teil eines anderen Produkts'],
    [[{ variant_id: hook, qty: 1 }, { variant_id: hook, qty: 2 }], 'zweimal dasselbe'], ['x', 'keine Liste']]) {
    ok([400, 404].includes((await assign(first, /** @type {any} */ (rows))).status), `abgelehnt: ${why}`);
  }
  ok((await stock('Haken')).printed === 4, 'abgelehnte Zuordnungen ändern nichts');
  ok((await assign(99999, [])).status === 404 && (await api('GET', 'products/print/99999')).status === 404, 'unbekannter Druck → 404');

  sqlRun('UPDATE prints SET review = 1 WHERE id = ?', first);
  let v = await stock('Haken');
  ok(v.printed === 0 && v.waiting === 4, 'unbewertet: zählt nicht, „wartet“ 4');
  ok((await api('PUT', `prints/${first}`, { result: 'good' })).status === 200, 'bewerten');
  v = await stock('Haken');
  ok(v.printed === 4 && v.waiting === 0, 'bewertet: zählt');
  await api('PUT', `prints/${first}`, { result: 'partial', parts_ok: 3, parts_total: 4 });
  ok((await stock('Haken')).printed === 3, 'teilweise 3 von 4');
  await api('PUT', `prints/${first}`, { result: 'failed' });
  ok((await stock('Haken')).printed === 0, 'Fehldruck: 0');
  await api('PUT', `prints/${first}`, { result: 'flawed' });
  ok((await stock('Haken')).printed === 4, 'mit Mängeln: alle');

  const removed = await api('DELETE', `prints/${first}`);
  ok(removed.status === 200 && (await stock('Haken')).printed === 0, 'Druck löschen senkt den Bestand');
  await api('POST', `trash/${removed.body.trash_id}/restore`);
  ok((await stock('Haken')).printed === 4, 'aus dem Papierkorb zurück: zählt wieder');

  // ---------- parts ----------
  const plate = await print({ file_name: 'box.3mf', result: 'partial', parts_ok: 5, parts_total: 6 });
  await assign(plate, [{ variant_id: boxVariant, product_part_id: under.id, qty: 2 }, { variant_id: boxVariant, product_part_id: flap.id, qty: 4 }]);
  v = await stock('Kiste');
  ok(v.printed === 0 && v.waiting === 6, 'teilweise mit zwei Zeilen ohne „davon gut“: wartet');
  const page = fs.readFileSync(new URL('../layerholm/public/product-stock.js', import.meta.url), 'utf8');
  const from = page.indexOf('function prodsNotesHtml'), notesCode = page.slice(from, page.indexOf('\n}', from) + 2);
  const notes = new Function('counted', 'esc', 'prodsCostHtml', 'prodlPlacesHtml', 'prodsShortHtml', `${notesCode}; return prodsNotesHtml;`)(
    (n, one, many) => `${n} ${n === 1 ? one : many}`, String, () => '', () => '', () => '');
  ok(notes(v).includes('6 Teile warten auf Bewertung'), `parts that wait are named parts: ${notes(v)}`);
  await assign(plate, [{ variant_id: boxVariant, product_part_id: under.id, qty: 2, good: 2 }, { variant_id: boxVariant, product_part_id: flap.id, qty: 4, good: 3 }]);
  v = await stock('Kiste');
  ok(v.printed === 1 && v.waiting === 0, `ungleiche Teile: 2 Unterteile und 3 Klappen ergeben 1 (${v.printed})`);
  ok((await api('DELETE', `products/parts/${flap.id}`)).status === 409, 'Teil mit Drucken bleibt');
  const plateWindow = (await api('GET', `products/print/${plate}`)).body;
  ok(plateWindow.counted === 0 && plateWindow.counted_parts === 5, `parts are no products: ${plateWindow.counted} and ${plateWindow.counted_parts}`);
  const source = fs.readFileSync(new URL('../layerholm/public/product-assign.js', import.meta.url), 'utf8');
  const hintCode = source.slice(source.indexOf('function prodaDeleteHint'));
  const hint = new Function('counted', `${hintCode}; return prodaDeleteHint;`)((n, one, many) => `${n} ${n === 1 ? one : many}`);
  const text = hint({ dataset: { counted: String(plateWindow.counted), countedParts: String(plateWindow.counted_parts) } });
  ok(text === ' Er zählt 5 Teile im Bestand. Das fällt dann weg.', `the question names parts: ${text}`);

  // ---------- suggestion and "count this file every time" ----------
  const pick = (await api('GET', 'products/pick?file=box.3mf')).body;
  ok(pick.rows.length === 2 && pick.rows[0].good === null && pick.counted === 0, 'Vorschlag: wie beim letzten Druck dieser Datei');
  ok((await api('GET', 'products/pick?file=fresh.3mf')).body.rows.length === 0, 'unbekannte Datei: kein Vorschlag');
  ok((await product('Haken')).has_file, 'zugeordneter Druck mit Datei: der Schalter hat etwas zu zählen');
  const before = (await stock('Haken')).printed;
  await print({ file_name: 'hook.3mf' });
  ok((await stock('Haken')).printed === before, 'ohne Schalter zählt nichts von selbst');
  await api('PUT', `products/${(await product('Haken')).id}`, { name: 'Haken', auto_file: true });
  const own = await print({ file_name: 'hook.3mf' });
  ok((await stock('Haken')).printed === before + 4, 'mit Schalter zählt der nächste Druck derselben Datei');
  await assign(own, []);
  ok((await stock('Haken')).printed === before, 'im Druck abgewählt: zählt nicht');
  await print({ file_name: 'other.3mf' });
  await print();
  ok((await stock('Haken')).printed === before, 'andere Datei oder ohne Datei: nichts');
  await setFeatures(api, { product_stock: false });
  await print({ file_name: 'hook.3mf' });
  ok((await api('GET', `products/print/${first}`)).status === 404, 'Funktion aus: 404');
  await setFeatures(api, { product_stock: true });
  ok((await stock('Haken')).printed === before, 'Funktion aus: nichts von selbst gezählt');

  // ---------- a file of several plates ----------
  await api('POST', 'products', { name: 'Dose', parts: [{ name: 'Unterteil', per_product: 1 }, { name: 'Deckel', per_product: 1 }] });
  const tin = await product('Dose'), [base, lid] = tin.parts, tinVariant = tin.variants[0].id;
  /** Pieces of a part in the stock. @param {string} name */
  const pieces = async (name) => (await stock('Dose')).parts.find((p) => p.name === name).pieces;
  const one = await print({ file_name: 'tin.3mf', plate_index: 1 });
  await assign(one, [{ variant_id: tinVariant, product_part_id: base.id, qty: 4 }]);
  await api('PUT', `products/${tin.id}`, { name: 'Dose', auto_file: true });
  const two = await print({ file_name: 'tin.3mf', plate_index: 2 });
  ok(await pieces('Unterteil') === 4 && await pieces('Deckel') === 0, 'another plate with no assignment yet counts nothing');
  await assign(two, [{ variant_id: tinVariant, product_part_id: lid.id, qty: 6 }]);
  await print({ file_name: 'tin.3mf', plate_index: 1 });
  ok(await pieces('Unterteil') === 8 && await pieces('Deckel') === 6, `plate 1 counts the base, not the lid (${await pieces('Unterteil')}/${await pieces('Deckel')})`);
  await print({ file_name: 'tin.3mf' });
  ok(await pieces('Unterteil') === 8 && await pieces('Deckel') === 6, 'plate unknown: the print stays without an assignment');
  sqlRun("INSERT INTO printer_jobs (task_key, name, plate, state, started_at, ended_at, file_name) VALUES ('t2', 'tin', 2, 'FINISH', 'x', 'x', 'tin.3mf')");
  await print({ file_name: 'tin.3mf', job_id: Number(sqlRun("SELECT id FROM printer_jobs WHERE task_key = 't2'")[0].id) });
  ok(await pieces('Deckel') === 12 && await pieces('Unterteil') === 8, 'the plate of the job counts');
  const suggested = (await api('GET', 'products/pick?file=tin.3mf&plate=1')).body.rows;
  ok(suggested.length === 1 && suggested[0].product_part_id === base.id, 'suggestion for plate 1 is the base');
  ok((await api('GET', 'products/pick?file=tin.3mf')).body.rows.length === 0, 'no suggestion without the plate');

  // ---------- roles ----------
  await api('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await api('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  ok((await assign(first, [], 'v')).status === 403, '„Nur ansehen“: Zuordnen → 403');

  // ---------- money and undo of an import ----------
  /** Money of all prints and projects. */
  const money = () => JSON.stringify([sqlRun('SELECT id, cost_total, cost_material, grams, project_id FROM prints ORDER BY id'), sqlRun('SELECT * FROM projects')]);
  const unchanged = money();
  await assign(plate, [{ variant_id: boxVariant, product_part_id: under.id, qty: 1 }]);
  await assign(plate, [{ variant_id: boxVariant, product_part_id: under.id, qty: 2, good: 2 }, { variant_id: boxVariant, product_part_id: flap.id, qty: 4, good: 4 }]);
  ok(money() === unchanged, 'Zuordnen ändert keine Beträge');

  const preview = await previewFile({ call: async (...a) => (await api(...a)).body }, 'prints', 'Datum;Name;Material €\r\n02.02.2026;Import-Item;0,90\r\n');
  await api('POST', 'import/run', { token: preview.token, mapping: preview.mapping });
  const imported = Number(sqlRun("SELECT id FROM prints WHERE name = 'Import-Item'")[0].id);
  await assign(imported, [{ variant_id: hook, qty: 7 }]);
  const held = (await stock('Haken')).stored;
  await api('POST', 'import/undo');
  v = await stock('Haken');
  ok(!sqlRun('SELECT 1 FROM prints WHERE id = ?', imported).length, 'Import zurückgenommen');
  ok(v.stored === held && v.opening === 7, `Bestand bleibt als Anfangsbestand (${v.stored}/${held}, ${v.opening})`);
  const note = (await api('GET', `products/${(await product('Haken')).id}/moves`)).body.moves[0];
  ok(note.note === 'Aus gelöschtem Druck übernommen' && note.date === '2026-02-02', 'Buchung mit Datum des Drucks und Hinweis');

  // ---------- a part whose print is gone for good can be deleted ----------
  const boxId = (await product('Kiste')).id;
  await api('PUT', `products/${boxId}`, { name: 'Kiste', parts: [...(await product('Kiste')).parts, { name: 'Griff', per_product: 1 }] });
  const grip = (await product('Kiste')).parts.find((p) => p.name === 'Griff').id;
  const lost = await print();
  await assign(lost, [{ variant_id: boxVariant, product_part_id: grip, qty: 1 }]);
  const bin = (await api('DELETE', `prints/${lost}`)).body.trash_id;
  ok((await api('DELETE', `products/parts/${grip}`)).status === 409, 'Druck im Papierkorb: Teil bleibt');
  await api('DELETE', `trash/${bin}`);
  ok((await api('DELETE', `products/parts/${grip}`)).status === 200, 'Druck endgültig weg: Teil lässt sich löschen');

  // ---------- sample prints take their pieces along ----------
  await api('POST', 'demo/seed', { mixed: true });
  const sample = Number(sqlRun("SELECT p.id FROM prints p JOIN demo_rows d ON d.tbl = 'prints' AND d.rid = p.id WHERE p.success = 1 AND p.review = 0 LIMIT 1")[0].id);
  await assign(sample, [{ variant_id: boxVariant, product_part_id: flap.id, qty: 4 }]);
  /** Lids in the stock. */
  const flaps = async () => (await stock('Kiste')).parts.find((p) => p.name === 'Klappe').pieces;
  const withSample = await flaps();
  ok((await api('POST', 'demo/remove', {})).status === 200, 'Beispieldaten entfernen');
  ok(!sqlRun('SELECT 1 FROM prints WHERE id = ?', sample).length && await flaps() === withSample - 4, 'Teile aus Beispieldrucken sind weg');
  ok(!sqlRun('SELECT 1 FROM print_products WHERE print_id = ?', sample).length, 'keine Zuordnung bleibt zurück');
} finally {
  S.stop();
}
