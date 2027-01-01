// Market sales (lib/inventory/market.js): off by default, pack, count, close once, take back; stock, annual list, roles, trash. Numbers by hand.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
const today = new Date().toLocaleDateString('sv-SE');
/** The variants of the first product by name. @returns {Promise<Record<string, any>>} */
const variants = async () => Object.fromEntries((await api('GET', 'products')).body.products.flatMap((p) => p.variants.map((v) => [v.name, v])));
/** The markets as the page gets them. @param {string} [who] @returns {Promise<any[]>} */
const markets = async (who) => (await api('GET', 'products/markets', undefined, who)).body.markets;
/** One market. @param {number} id */
const market = async (id) => (await markets()).find((m) => m.id === id);
/** Rows of the annual list about markets. @returns {Promise<string[]>} */
const yearRows = async () => (await api('GET', 'sales/year.csv')).text.split('\r\n').filter((l) => l.includes('Marktverkauf'));
/** A value from the database. @param {string} sql @returns {any[]} */
function rows(sql) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return db.prepare(sql).all(); } finally { db.close(); }
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { product_stock: true });
  ok((await api('GET', 'products/markets')).status === 404, 'Marktverkauf ab Werk aus: 404');
  await api('PUT', 'settings', { usage_type: 'selling', quote_vat_pct: 19 });
  await setFeatures(api, { product_stock: true, yearly_list: true, labels: true });
  ok((await api('GET', 'products/markets')).status === 404, '„Ich verkaufe“ allein schaltet ihn nicht ein');
  await setFeatures(api, { market_sales: true });
  ok((await api('GET', 'products/markets')).status === 200, 'eingeschaltet: 200');

  const dose = (await api('POST', 'products', { name: 'Dose', variants: [{ name: 'Rot' }, { name: 'Blau' }] })).body.id;
  let v = await variants();
  const red = v.Rot.id, blue = v.Blau.id;
  /** Opening stock. @param {number} id @param {number} qty */
  const stock = (id, qty) => api('POST', `products/${dose}/moves`, { variant_id: id, kind: 'opening', qty });
  await stock(red, 10);
  await stock(blue, 6);

  // ---------- pack ----------
  /** Pack a box. @param {Record<string, any>[]} items @param {Record<string, any>} [over] */
  const pack = (items, over = {}) => api('POST', 'products/markets', { name: 'Herbstmarkt', date: today, items, ...over });
  ok((await pack([{ variant_id: red, qty: 11 }])).status === 409, 'mehr als frei → 409');
  ok((await pack([])).status === 400, 'leere Kiste → 400');
  ok((await pack([{ variant_id: red, qty: 1 }, { variant_id: red, qty: 1 }])).status === 400, 'dasselbe Teil zweimal → 400');
  ok((await pack([{ variant_id: red, qty: 1, price: -1 }])).status === 400, 'negativer Preis → 400');
  ok((await pack([{ variant_id: red, qty: 1 }], { date: '2026-02-30' })).status === 400, 'Datum, das es nicht gibt → 400');
  ok((await markets()).length === 0 && (await variants()).Rot.free === 10, 'nach den Fehlern ist nichts gebucht');
  const a = (await pack([{ variant_id: red, qty: 8, price: '4,50' }, { variant_id: blue, qty: 5, price: 3 }])).body.id;
  v = await variants();
  ok(v.Rot.stored === 10 && v.Rot.free === 2 && v.Rot.market === 8 && v.Blau.free === 1, 'eingepackt: Bestand bleibt, frei sinkt');
  ok((await pack([{ variant_id: red, qty: 3 }])).status === 409, 'zweiter Markt: nur was noch frei ist');
  const b = (await pack([{ variant_id: red, qty: 2, price: 5 }], { name: 'Nachbarmarkt' })).body.id;
  ok((await variants()).Rot.free === 0, 'zwei Märkte zugleich');

  const reserved = (await api('GET', `products/${dose}/moves`)).body.moves.find((m) => m.market_id === a);
  ok((await api('DELETE', `products/moves/${reserved.id}`)).status === 409 && (await api('POST', `products/moves/${reserved.id}/handover`)).status === 409
    && (await api('PUT', `products/moves/${reserved.id}`, { qty: 1 })).status === 409, 'Markt-Reservierung nur im Markt änderbar');
  ok((await api('DELETE', `products/${dose}`)).status === 409 && (await api('DELETE', `products/variants/${red}`)).status === 409, 'eingepacktes Teil nicht löschbar');
  const store = (await api('POST', 'locations', { name: 'Fertigregal', product_store: 1 })).body.id;
  ok((await api('POST', 'products/count', { location_id: store, counts: [{ variant_id: red, qty: 4 }] })).status === 409, 'Zählen eines Teils auf dem Markt → 409');
  await api('PUT', `products/${dose}`, { name: 'Büchse' });
  ok((await market(a)).items[0].name === 'Büchse · Rot', 'umbenannt: der Markt zeigt den neuen Namen');

  // ---------- two people ----------
  const seen = await market(a);
  const changed = { rev: seen.rev, name: 'Herbstmarkt', date: today, items: [{ variant_id: red, qty: 8, price: 4.5 }, { variant_id: blue, qty: 6, price: 3 }] };
  ok((await api('PUT', `products/markets/${a}`, changed)).status === 200 && (await variants()).Blau.free === 0, 'Kiste ändern: eigene Stücke zählen als frei');
  ok((await api('PUT', `products/markets/${a}`, changed)).status === 409, 'mit altem Stand speichern → 409');
  await api('PUT', `products/markets/${a}`, { ...changed, rev: seen.rev + 1, items: [changed.items[0], { variant_id: blue, qty: 5, price: 3 }] });

  // ---------- count and close ----------
  const box = await market(a), [ir, ib] = box.items;
  const single = await api('POST', `products/markets/${a}/tally`, { item_id: ir.id, by: 1 });
  ok(single.status >= 400 && single.status < 500 && ir.tally === undefined, `einzelne Verkäufe nimmt die App nicht an (${single.status})`);
  // red: 8 packed, 2 back, 1 given away -> 5 sold x 4,50 = 22,50; blue: 5 packed, 0 back, 1 broken -> 4 x 3,00 = 12,00
  const count = { rows: [{ item_id: ir.id, rest: 2, gifted: 1 }, { item_id: ib.id, rest: 0, broken: 1 }], cash: '30,00', card: 6, rev: box.rev };
  const url = `products/markets/${a}`;
  ok((await api('POST', `${url}/preview`, { ...count, rows: [count.rows[0]] })).status === 400, 'Rest fehlt → 400');
  ok((await api('POST', `${url}/preview`, { ...count, rows: [{ item_id: ir.id, rest: 9 }, count.rows[1]] })).status === 400, 'mehr zurück als eingepackt → 400');
  const pre = (await api('POST', `${url}/preview`, count)).body;
  ok(pre.expected_amount === 34.5 && pre.counted_amount === 36 && pre.diff_amount === 1.5 && pre.income_amount === 36 && pre.lines[0].sold === 5
    && pre.lines[1].sold === 4 && pre.late === false, `Vorschau: ${JSON.stringify(pre)}`);
  ok((await variants()).Rot.stored === 10 && (await yearRows()).length === 0, 'die Vorschau bucht nichts');
  const both = await Promise.all([api('POST', `${url}/close`, count), api('POST', `${url}/close`, count)]);
  ok(both.map((r) => r.status).sort().join() === '200,409', 'zweimal abschließen: genau einmal');
  v = await variants();
  ok(v.Rot.stored === 4 && v.Rot.sold === 5 && v.Rot.gift === 1 && v.Rot.reserved === 2 && v.Rot.free === 2, `Rot nach dem Abschluss: ${JSON.stringify(v.Rot)}`);
  ok(v.Blau.stored === 1 && v.Blau.sold === 4 && v.Blau.scrap === 1 && v.Blau.free === 1, 'Blau nach dem Abschluss');
  // 36,00 at 19 %: 36 - 36 / 1,19 = 5,75
  const year = await yearRows();
  ok(year.length === 1 && year[0].includes(';36,00;5,75') && year[0].includes('Herbstmarkt: 9 Stück'), `Jahresliste: ${year}`);
  const report = (await api('GET', `comfort/report?month=${today.slice(0, 7)}`)).body;
  ok(report.data?.income?.v === 36 && /1 Markt\b/.test(report.text), `Monatsbericht: ${report.text}`);
  ok((await api('DELETE', url)).status === 409, 'abgeschlossener Markt bleibt');

  // ---------- take back ----------
  ok((await api('POST', `${url}/undo`)).status === 200, 'Abschluss zurückgenommen');
  v = await variants();
  ok(v.Rot.stored === 10 && v.Rot.market === 10 && v.Blau.stored === 6 && v.Blau.free === 1 && (await yearRows()).length === 0, 'alles wie vorher');
  ok((await api('POST', `${url}/undo`)).status === 409, 'zweimal zurücknehmen → 409');
  await api('POST', `${url}/close`, { ...count, rev: (await market(a)).rev });
  await api('POST', `products/${dose}/moves`, { variant_id: blue, kind: 'gift', qty: 1 });
  ok((await api('POST', `${url}/undo`)).status === 409, 'nach einer weiteren Buchung nicht mehr zurücknehmbar');

  // ---------- money without cash, late ----------
  const late = (await pack([{ variant_id: red, qty: 2, price: '0,10' }], { name: 'Alt', date: '2026-03-08' })).body.id;
  const lm = await market(late);
  const res = (await api('POST', `products/markets/${late}/close`, { rev: lm.rev, rows: [{ item_id: lm.items[0].id, rest: 0 }], card: 5 })).body;
  ok(res.late === true && res.income_amount === 5 && res.counted_amount === 5 && res.diff_amount === 4.8, `nur Karte: das Gezählte zählt: ${JSON.stringify(res)}`);
  await api('POST', `products/markets/${late}/undo`);
  const none = (await api('POST', `products/markets/${late}/close`, { rev: (await market(late)).rev, rows: [{ item_id: lm.items[0].id, rest: 0 }], cash: '', card: '' })).body;
  ok(none.income_amount === 0.2 && none.counted_amount === null, 'beide leer: die Soll-Einnahme');
  ok(rows(`SELECT booked_on FROM markets WHERE id = ${late}`)[0].booked_on === '2026-03-08', 'Einnahme am Markttag');

  // ---------- delete an open market ----------
  const trashId = (await api('DELETE', `products/markets/${b}`)).body.trash_id;
  ok((await variants()).Rot.market === 0 && !(await market(b)), 'ausgepackt: wieder frei');
  await api('POST', `trash/${trashId}/restore`);
  ok((await market(b))?.items.length === 1 && (await variants()).Rot.market === 2, 'aus dem Papierkorb zurück');

  // ---------- pages to print ----------
  const list = await api('GET', `products/markets/${b}/list.html`);
  ok(list.status === 200 && list.text.includes('Büchse · Rot') && list.text.includes('5,00 €'), 'Packliste');
  const tag = await api('GET', `labels/sheet.html?kind=price&ids=${(await market(b)).items[0].id}&format=62x29`);
  ok(tag.status === 200 && tag.text.includes('5,00 €') && tag.text.includes('Büchse'), 'Preisschild');

  // ---------- roles ----------
  for (const [name, role, jar] of [['looker', 'view', 'v'], ['hands', 'workshop', 'w']]) {
    await api('POST', 'users', { name, password: PW, role });
    await api('POST', 'auth/login', { name, password: PW }, jar);
  }
  const view = await markets('v');
  ok(view.length === 3 && view.every((m) => m.income_amount === undefined && m.items.every((i) => i.price === undefined)), '„Nur ansehen“: keine Beträge');
  ok(!(await api('GET', `products/markets/${b}/list.html`, undefined, 'v')).text.includes('5,00 €'), '„Nur ansehen“: Packliste ohne Preise');
  ok((await api('POST', `products/markets/${b}/close`, {}, 'v')).status === 403, '„Nur ansehen“: kein Abschluss');
  ok((await api('GET', 'products/markets', undefined, 'w')).status === 200, 'Werkstatt sieht die Märkte');
  await api('PUT', 'settings', { usage_type: 'personal' });
  await setFeatures(api, { product_stock: true, market_sales: true });
  ok((await api('GET', 'products/markets')).status === 404, 'ohne Verkauf: 404');
} finally {
  S.stop();
}
