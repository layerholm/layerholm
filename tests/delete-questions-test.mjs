// Every question before a deletion says truthfully what happens: "Papierkorb" only if the server keeps the entry in the trash, otherwise that
// it cannot be undone. The server side is measured with real deletions, the client side by reading the question of each deleting page.
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, APP, setFeatures } from './helpers.mjs';

const PW = 'admin-password-1234';
const PUBLIC = path.join(APP, 'public');
const GONE = /nicht rückgängig|endgültig/;
const TRASH = /(im|in den) Papierkorb/;
/** The words a question needs. @param {boolean} bin goes to the trash @returns {RegExp} */
const BIN_TEXT = (bin) => (bin ? TRASH : GONE);

/** Create a row and give the route that deletes it; body may need the printer or spool. */
const made = (route, body) => async (call, ids) => `${route}/${(await call('POST', route, typeof body === 'function' ? body(ids) : body)).body.id}`;
/** The users answer carries no id: read it from the list. @param {Function} call @returns {Promise<string>} */
async function madeUser(call) {
  await call('POST', 'users', { name: 'gone-user', password: PW, role: 'view' });
  return `users/${(await call('GET', 'users')).body.users.find((u) => u.name === 'gone-user').id}`;
}

/** One kind of deletion: whether the row goes to the trash, where the question stands (file, first words) and how to make a row. */
const CASES = [
  [true, 'forms.js', 'löschen? Der Eintrag', made('expenses', { date: '2026-12-01', category: 'x', description: 'x', price: 1 })],
  [true, 'forms.js', 'löschen? Der Eintrag', made('spools', { manufacturer: 'a', material: 'PLA', color: 'b', weight_g: 1000, price: 1 })],
  [true, 'forms.js', 'löschen? Der Eintrag', made('hotends', { name: 'h', size: 0.4 })],
  [true, 'plates.js', 'Platte löschen?', made('plates', (ids) => ({ name: 'p', printer_id: ids.printer }))],
  [true, 'projects.js', 'Projekt löschen?', made('projects', { name: 'p' })],
  [true, 'sales.js', 'Kunde „', made('customers', { name: 'k' })],
  [true, 'purchase-entry.js', 'Vom Einkaufszettel löschen?', made('shopping', { kind: 'spool', manufacturer: 'a', material: 'PLA', color: 'b', qty: 1 })],
  [true, 'shopping-list.js', 'Leeres Projekt „', made('shop_groups', { name: 'g' })],
  [true, 'stock-tools.js', 'Lagerort löschen?', made('locations', { name: 'Regal' })],
  [true, 'own-kinds.js', 'Art „${kind.name}“ löschen?', made('own_kinds', { name: 'Silk' })],
  [true, 'settings-printer.js', '„${u.name}“ löschen?', made('ams_units', (ids) => ({ name: 'u', slots: 4, printer_id: ids.printer }))],
  [true, 'prints.js', 'Druck „', made('prints', (ids) => ({ name: 'p', date: '2026-12-01', items: [{ spool_id: ids.spool, grams: 1 }] }))],
  [false, 'empty-spools.js', 'Diese Sorte löschen?', made('emptyspools', { manufacturer: 'm', name: 'n', size_g: 1000, count: 1 })],
  [true, 'small-parts.js', '„${p.name}“ löschen?', made('parts', { name: 'Schraube', qty: 3 })],
  [false, 'maintenance.js', '„${t.title}“ löschen?', made('maintenance', (ids) => ({ title: 'w', printer_id: ids.printer, every_hours: 5 }))],
  [false, 'repair.js', 'Vorgang löschen?', made('repairs', (ids) => ({ device_kind: 'printer', device_id: ids.printer, title: 'x' }))],
  [false, 'print-wishes.js', 'Wunsch löschen?', made('wishes', { title: 'w' })],
  [false, 'auth-ui.js', 'Benutzer „', madeUser],
];
/** Questions whose row cannot be made through the API alone: only the wording is read. */
const TEXT_ONLY = [
  ['shopping-list.js', 'vom ${shoppingListListName(wishTab)} nehmen?', true], ['shopping-list.js', 'samt Shop-Links', true], 
  ['purchase.js', 'Projekt „${g.name}“ löschen?', true],
  ['overhead-costs.js', 'Notiz löschen?', true], ['locations-list.js', 'löschen?${small}', true],
  ['locations-list.js', '${finished} Der Lagerort', true], ['inflow.js', 'aus „Unterwegs“ löschen?', true],
  ['goods-receipt.js', 'Das löscht ${p.spool_count}', true], ['calibration.js', 'Diesen Eintrag löschen?', false], ['drying.js', 'Eintrag löschen?', false],
  ['maintenance.js', 'Eintrag aus dem Protokoll löschen?', false], ['nfc.js', 'Zuordnung löschen?', false], ['quote-photos.js', 'Dieses Foto löschen?', false],
  ['spool-photo.js', 'Foto dieser Rolle löschen?', false], ['interface.js', 'Schlüssel löschen?', false], ['interface.js', 'Webhook löschen?', false],
  ['market.js', 'auspacken und löschen?', true], ['passkeys.js', 'Passkey „', false], ['assistant-connect.js', 'Diesen Assistenten trennen?', false],
  ['demo.js', 'Schlüssel löschen?', false], ['queue.js', 'Aus der Warteschlange nehmen?', false], ['appearance.js', 'Eigene Grafik entfernen?', false], 
  ['appearance.js', 'Hintergrundbild für alle Geräte', false],
  ['sales.js', 'Stand-Link löschen?', false], ['stock-tools.js', 'Steckbrief „', false], ['printer.js', 'aus dem Druckordner löschen?', false],
  ['printer.js', 'nicht erfassen?', false], ['library.js', 'mit Datei löschen?', false], ['more.js', 'Endgültig löschen?', false],
  ['purchase-receipt-devices.js', 'Datei des Belegs löschen?', false], ['gateway-catalog.js', 'auf die Vorgabe zurücksetzen?', false],
  ['gateway-guests.js', 'Gast löschen?', false], ['job-slip.js', 'Schritt „${step.name}“ endgültig', false],
  ['product-dialogs.js', 'Produkt „${p.name}“ löschen?', true], ['product-dialogs.js', 'Buchung endgültig löschen?', false],
  ['product-project.js', 'Buchung endgültig zurücknehmen?', false],
];

/** The statement that asks the question: from its first words to the end of the next lines. @param {string} file @param {string} start @returns {string} */
function questionOf(file, start) {
  const src = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
  const at = src.indexOf(start);
  if (at < 0) return '';
  const rest = src.slice(at, at + 1200);
  const end = rest.search(/\)\s*\)?\s*(return|\{|;)|\]\.join/);
  return rest.slice(0, end < 0 ? rest.length : end + 1);
}

/** Every file that deletes through the API is named in one of the two lists above. @returns {void} */
function everyDeletingFile() {
  const known = new Set([...CASES.map((c) => c[1]), ...TEXT_ONLY.map((c) => c[0])]);
  // no question there: removing a mark, a link or an AI job, not data the person entered
  const free = new Set(['basics.js', 'offline.js', 'gateway-pickup.js', 'gateway-reset.js', 'mail.js', 'library-settings.js', 'profile.js', 'settings-list.js',
    'scan.js',
    'stocktaking.js', 'printer-lock.js', 'qr-print.js', 'purchase.js', 'projects.js', 'settings-events.js', 'goods-receipt.js',
    'waste.js']); // stops the look-up of older prints, deletes nothing
  const deleting = fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js') && /api\('DELETE'/.test(fs.readFileSync(path.join(PUBLIC, n), 'utf8')));
  const missing = deleting.filter((n) => !known.has(n) && !free.has(n));
  // source guard: every deleting page is listed
  ok(!missing.length, `jede löschende Seite ist geprüft ${missing.join(', ')}`);
}

everyDeletingFile();
for (const [file, start, bin] of TEXT_ONLY) {
  const q = questionOf(file, start);
  // source guard: texts of the questions
  ok(BIN_TEXT(bin).test(q) && (bin || !TRASH.test(q)), `${file}: „${start}“ sagt ${bin ? 'Papierkorb' : 'endgültig'}: ${q.slice(0, 160).replace(/\s+/g, ' ')}`);
}

const S = await startServer({});
try {
  const call = client(S.H);
  ok((await call('POST', 'auth/setup', { name: 'chef', password: PW })).status === 200, 'Admin angelegt');
  await setFeatures(call, { customers: true, wishes: true, humidity: true });
  const printer = (await call('POST', 'printers', { name: 'P', model: 'X' })).body.id;
  const spool = (await call('POST', 'spools', { manufacturer: 'a', material: 'PLA', color: 'z', weight_g: 1000, price: 1 })).body.id;
  /** Entries in the trash. @returns {Promise<number>} */
  const trashed = async () => (await call('GET', 'trash')).body.length;
  for (const [bin, file, question, create] of CASES) {
    const route = await create(call, { printer, spool });
    const before = await trashed();
    const gone = await call('DELETE', route);
    const kept = (await trashed()) > before;
    ok(gone.status < 300 && kept === bin, `${route}: ${bin ? 'liegt danach im' : 'kommt nicht in den'} Papierkorb (${gone.status})`);
    const q = questionOf(file, question);
    // source guard: texts of the questions
    ok(BIN_TEXT(bin).test(q) && (bin || !TRASH.test(q)), `${file}: „${question}“ sagt das auch: ${q.slice(0, 160).replace(/\s+/g, ' ')}`);
  }
} finally {
  await S.stop();
}
