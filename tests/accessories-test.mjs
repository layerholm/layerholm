// Accessories stock (lib/inventory/accessories.js, page '#zubehoer'): taking over existing expense items from an old database ("in stock,
// count 1"), creating with the same check as expenses, unit price for packs (rounded to the cent), taking out into use
// at a printer, correcting stock, changing pack contents, merging, goods receipt with quantity, expenses do not count anything
// twice, feature off → 404, "view only" may read but not write.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir } from './helpers.mjs';

const { unitPrice, valueFrom: valueFrom, isAccessoriesCategory } = await import('../layerholm/lib/inventory/accessories.js');

// ---------- pure calculations ----------
ok(unitPrice(9.99, 10) === 1, 'Stückpreis 9,99 € ÷ 10 = 1,00 € (auf den Cent)');
ok(unitPrice(99.9, 10) === 9.99, 'Stückpreis 99,90 € ÷ 10 = 9,99 €');
ok(unitPrice(12.5, 4) === 3.13, 'Stückpreis 12,50 € ÷ 4 = 3,125 → 3,13 €');
ok(valueFrom(10, 9.99, 10) === 9.99, 'Wert 10 von 10 Stück à 0,999 € = 9,99 € (gerundet erst am Ende, nicht 10,00 €)');
ok(valueFrom(3, 10, 3) === 10 && valueFrom(1, 10, 3) === 3.33, 'Wert 1 von 3 Stück à 10 € = 3,33 €, alle drei = 10,00 €');
ok(unitPrice(5, 0) === 0, 'Stückpreis ohne Stück = 0 (kein Teilen durch 0)');
ok(isAccessoriesCategory('zubehör') && isAccessoriesCategory('Ersatzteile') && !isAccessoriesCategory('Strom') && !isAccessoriesCategory('Kleinteile'),
  'Kategorien: Zubehör/Ersatzteile ja, Strom/Kleinteile nein');

// ---------- old database (before the accessories stock) ----------
const data = tempDir('lh-acc-');
const old = new DatabaseSync(path.join(data, 'layerholm.db'));
old.exec(`CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0, shop TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
const oldInsert = old.prepare('INSERT INTO expenses (date, category, description, price, shop) VALUES (?, ?, ?, ?, ?)');
oldInsert.run('2025-03-01', 'Zubehör', 'Spachtel', 12.5, 'Baumarkt');
oldInsert.run('2025-03-02', 'Strom', 'Abschlag März', 30, null);
oldInsert.run('2025-03-03', 'Kleinteile', 'Schrauben M3', 5, null);
oldInsert.run('2025-03-04', 'Ersatzteile', 'PTFE-Schlauch', 9, 'Shop X');
old.exec('PRAGMA user_version = 23');
old.close();

const S = await startServer({ data });
const api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/**
 * Sum of all expenses on the costs page (GET costs).
 * @returns {Promise<number>}
 */
const costsSum = async () => Math.round((await api('GET', 'costs')).body.reduce((s, e) => s + e.amount, 0) * 100) / 100;
/**
 * Set the feature switches.
 * @param {Record<string, boolean>} f
 * @returns {Promise<void>}
 */
async function toggle(f) {
  const st = (await api('GET', 'settings')).body;
  await api('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), ...f } } });
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  const list = await api('GET', 'accessories');
  ok(list.status === 200, `GET zubehoer → ${list.status}`);
  const names = list.body.items.map((i) => i.description);
  ok(names.includes('Spachtel') && names.includes('PTFE-Schlauch'), 'bestehende Zubehör-/Ersatzteil-Posten erscheinen');
  ok(!names.includes('Abschlag März') && !names.includes('Schrauben M3'), 'Strom und Kleinteile erscheinen nicht');
  const filler = list.body.items.find((i) => i.description === 'Spachtel');
  ok(filler.counts.stock === 1 && filler.pack_total === 1 && filler.rows.length === 1 && filler.rows[0].state === 'stock',
    'bestehender Posten: im Lager, Anzahl 1');
  const base = await costsSum();

  // Create: same check as expenses
  ok((await api('POST', 'accessories', { description: 'Ohne Datum', category: 'Zubehör', price: 1 })).status === 400, 'ohne Datum → 400');
  ok((await api('POST', 'accessories', { description: 'Strom', category: 'Strom', price: 1, date: '2026-11-01' })).status === 400, 'fremde Kategorie → 400');
  ok((await api('POST', 'accessories', { description: 'Null', category: 'Zubehör', price: 1, date: '2026-11-01', pack_qty: 0 })).status === 400, '0 Stück → 400');
  ok((await api('POST', 'accessories', { description: 'Falsch', category: 'Zubehör', price: 1, date: '2026-13-40' })).status === 400, 'ungültiges Datum → 400');
  const needles = await api('POST', 'accessories', { description: 'Düsennadeln', category: 'Zubehör', price: '9,99', date: '2026-11-01', pack_qty: 10, location: 'Regal A' });
  ok(needles.status === 201, `Zubehör angelegt (${needles.status})`);
  const n1 = needles.body;
  ok(n1.unit_price === 1 && n1.counts.stock === 10 && n1.counts.stock_value === 9.99 && n1.rows[0].location === 'Regal A',
    '10 Stück à 9,99 €: Stückpreis 1,00 €, Wert im Lager 9,99 €, Lagerort übernommen');
  const socke = (await api('POST', 'accessories', { description: 'Hotend-Socke', category: 'Ersatzteile', price: '99,90', date: '2026-11-02', pack_qty: 10 })).body;
  ok(socke.unit_price === 9.99, 'Packung 99,90 € mit 10 Stück: 9,99 € je Stück');
  ok((await api('GET', 'expenses')).body.some((e) => e.description === 'Düsennadeln' && e.price === 9.99), 'neues Zubehör steht auch unter Kosten');
  ok(await costsSum() === Math.round((base + 9.99 + 99.9) * 100) / 100, 'Kosten zählen den Packungspreis genau einmal');

  // take out, correct
  const printer = (await api('GET', 'printers')).body[0];
  let r = await api('POST', `accessories/${n1.id}/withdrawal`, { qty: 1, state: 'in_use', printer_id: printer.id });
  ok(r.status === 200 && r.body.counts.stock === 9 && r.body.counts.in_use === 1, '1 Stück entnommen: 9 im Lager, 1 in Benutzung');
  ok(r.body.rows.some((z) => z.state === 'in_use' && z.printer_name === printer.name), 'in Benutzung mit Druckername');
  ok((await api('POST', `accessories/${n1.id}/withdrawal`, { qty: 20, state: 'gone' })).status === 400, 'mehr entnehmen als da ist → 400');
  r = await api('POST', `accessories/${n1.id}/withdrawal`, { qty: 2, state: 'gone' });
  ok(r.body.counts.stock === 7 && r.body.counts.gone === 2, '2 Stück aufgebraucht: 7 im Lager');
  ok(r.body.counts.stock_value === 6.99, 'Wert 7 von 10 Stück à 0,999 € = 6,99 €');
  const stockLine = r.body.rows.find((z) => z.state === 'stock');
  r = await api('PUT', `accessories/${n1.id}/stock/${stockLine.id}`, { qty: 8, state: 'stock', location: 'Regal B' });
  ok(r.status === 200 && r.body.counts.stock === 8 && r.body.rows.find((z) => z.state === 'stock').location === 'Regal B', 'Bestand korrigiert: 8 Stück in Regal B');
  ok(await costsSum() === Math.round((base + 9.99 + 99.9) * 100) / 100, 'Entnehmen/Korrigieren ändert die Kosten nicht');

  // pack contents
  r = await api('PUT', `accessories/${filler.id}`, { pack_qty: 4 });
  ok(r.status === 200 && r.body.counts.stock === 4 && r.body.unit_price === 3.13, 'Spachtel: Packung mit 4 Stück → 4 im Lager, 3,13 € je Stück');
  ok((await api('PUT', `accessories/${filler.id}`, { pack_qty: 1.5 })).status === 400, 'halbe Stück → 400');

  // Rename: name of the expense item, singly or with pack_qty
  r = await api('PUT', `accessories/${socke.id}`, { description: '  Hotend-Socke\u0007 groß\u200B  ' });
  ok(r.status === 200 && r.body.description === 'Hotend-Socke groß', 'Umbenennen: getrimmt, Steuerzeichen entfernt');
  ok(r.body.pack_total === 10 && r.body.counts.stock === 10 && r.body.unit_price === 9.99, 'Umbenennen allein lässt Packung, Bestand und Preis unverändert');
  ok((await api('GET', `expenses/${socke.id}`)).body.description === 'Hotend-Socke groß', 'neue Bezeichnung steht auch unter Kosten (expenses.description)');
  ok((await api('GET', 'costs')).body.some((e) => e.description === 'Hotend-Socke groß'), 'und in der Kostenliste der Auswertung');
  for (const empty of ['', '   ', '\u200B', null, { a: 1 }]) {
    ok((await api('PUT', `accessories/${socke.id}`, { description: empty })).status === 400, `leere Bezeichnung ${JSON.stringify(empty)} → 400`);
  }
  ok((await api('PUT', `accessories/${socke.id}`, { description: 'x'.repeat(2001) })).status === 400, 'zu lange Bezeichnung → 400');
  ok((await api('GET', `expenses/${socke.id}`)).body.description === 'Hotend-Socke groß', 'abgelehnte Namen ändern nichts');
  r = await api('PUT', `accessories/${socke.id}`, { pack_qty: 20 });
  ok(r.status === 200 && r.body.description === 'Hotend-Socke groß' && r.body.pack_total === 20, 'nur pack_qty lässt die Bezeichnung unverändert');
  r = await api('PUT', `accessories/${socke.id}`, { description: 'Hotend-Socke Silikon', pack_qty: 10 });
  ok(r.status === 200 && r.body.description === 'Hotend-Socke Silikon' && r.body.pack_total === 10, 'Bezeichnung und pack_qty zusammen');
  r = await api('PUT', `accessories/${socke.id}`, { description: 'Kaputt', pack_qty: 1.5 });
  ok(r.status === 400 && (await api('GET', `expenses/${socke.id}`)).body.description === 'Hotend-Socke Silikon',
    'ungültige pack_qty: auch die Bezeichnung bleibt (alles oder nichts)');
  ok((await api('PUT', `accessories/${socke.id}`, {})).status === 400, 'PUT ohne Feld → 400');

  // merge
  const n2 = (await api('POST', 'accessories', { description: 'Düsennadeln (10 Stück)', category: 'Zubehör', price: '9,99', date: '2026-11-20', pack_qty: 10 })).body;
  r = await api('POST', `accessories/${n2.id}/merge`, { into: n1.id });
  ok(r.status === 200 && r.body.id === n1.id && r.body.pack_total === 20 && r.body.price_total === 19.98 && r.body.unit_price === 1, 'zusammengelegt: 20 Stück, 19,98 €, 1,00 € je Stück');
  ok(r.body.counts.stock === 18 && r.body.purchases.length === 2, 'Bestand addiert (8 + 10 im Lager), beide Käufe sichtbar');
  ok(!(await api('GET', 'accessories')).body.items.some((i) => i.id === n2.id), 'zusammengelegter Posten steht nicht mehr eigens in der Liste');
  ok(await costsSum() === Math.round((base + 9.99 + 99.9 + 9.99) * 100) / 100, 'nach dem Zusammenlegen zählen die Kosten jeden Kauf genau einmal');
  ok((await api('POST', `accessories/${n1.id}/merge`, { into: n1.id })).status === 400, 'Posten mit sich selbst zusammenlegen → 400');
  ok((await api('POST', `accessories/${n1.id}/merge`, { into: n2.id })).status === 409, 'Ziel schon zusammengelegt → 409');

  // Goods receipt: a line taken from the shopping list strikes its entry, also with another text (and the id does not break the booking)
  const listed = (await api('POST', 'shopping', { kind: 'spool', material: 'PETG', qty: 2 })).body;
  const line = { kind: 'spool', manufacturer: 'Sunlu', material: 'PETG', color: 'Rot', qty: 1, shopping_id: listed.id };
  const taken = await api('POST', 'receipt', { date: '2026-11-25', items: [line] });
  ok(taken.status === 201 && taken.body.shopping_done === 1, 'Wareneingang mit Zettel-Eintrag: 1 vom Zettel gestrichen', JSON.stringify(taken.body));
  ok((await api('GET', 'shopping')).body.find((e) => e.id === listed.id)?.qty === 1, 'Teilmenge: am Eintrag bleibt 1 Rolle');
  // Goods receipt: quantity = pack contents
  const we = await api('POST', 'receipt', { date: '2026-11-25', shop: 'Shop Y', items: [{ kind: 'expense', description: 'Reinigungsfilament', category: 'Verbrauchsmaterial',
    qty: 5, price: '2,50', price_mode: 'unit' }] });
  ok(we.status < 300, `Wareneingang gebucht (${we.status})`);
  const cleaning = (await api('GET', 'accessories')).body.items.find((i) => i.description.startsWith('Reinigungsfilament'));
  ok(cleaning && cleaning.pack_total === 5 && cleaning.counts.stock === 5 && cleaning.unit_price === 2.5 && cleaning.purchase,
    'Wareneingang mit 5 Stück: 5 im Lager, 2,50 € je Stück, mit Wareneingang');

  // permissions
  await api('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await api('POST', 'users', { name: 'workshop-user', password: PW, role: 'workshop' });
  await api('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  await api('POST', 'auth/login', { name: 'workshop-user', password: PW }, 'w');
  ok((await api('GET', 'accessories', undefined, 'v')).status === 200, '„Nur ansehen“ darf die Liste lesen');
  ok((await api('POST', 'accessories', { description: 'X', category: 'Zubehör', price: 1, date: '2026-11-01' }, 'v')).status === 403, '„Nur ansehen“: Anlegen → 403');
  ok((await api('POST', `accessories/${n1.id}/withdrawal`, { qty: 1, state: 'gone' }, 'v')).status === 403, '„Nur ansehen“: Entnehmen → 403');
  ok((await api('PUT', `accessories/${n1.id}`, { pack_qty: 30 }, 'v')).status === 403, '„Nur ansehen“: Packung ändern → 403');
  ok((await api('PUT', `accessories/${n1.id}`, { description: 'Fremd' }, 'v')).status === 403, '„Nur ansehen“: Umbenennen → 403');
  ok((await api('PUT', `accessories/${n1.id}`, { description: 'Düsennadeln XL' }, 'w')).status === 200, 'Werkstatt darf umbenennen');
  ok((await api('GET', `expenses/${n1.id}`)).body.description === 'Düsennadeln XL', 'Werkstatt-Umbenennung steht in den Kosten');
  ok((await api('POST', `accessories/${n1.id}/withdrawal`, { qty: 1, state: 'gone' }, 'w')).status === 200, 'Werkstatt darf entnehmen');

  // Feature off
  await toggle({ accessories: false });
  const out = await api('GET', 'accessories');
  ok(out.status === 404 && /ausgeschaltet/.test(String(out.body && out.body.error)), 'Funktion aus: GET zubehoer → 404');
  ok((await api('POST', `accessories/${n1.id}/withdrawal`, { qty: 1 })).status === 404, 'Funktion aus: Entnehmen → 404');
  ok((await api('GET', 'expenses')).status === 200, 'Funktion aus: Kosten bleiben erreichbar');
  await toggle({ accessories: true });
  ok((await api('GET', 'accessories')).status === 200, 'Funktion wieder an: GET zubehoer → 200');
} finally {
  S.stop();
  if (fs.existsSync(data)) fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
