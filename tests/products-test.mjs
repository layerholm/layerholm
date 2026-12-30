// Stock of finished products (lib/inventory/product-routes.js, page '#products'): feature off by default, products with colours and parts,
// bookings by hand, roles and read key, trash with everything that belongs to a product, and no money anywhere.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** The product list as the server answers it. @param {string} [who] @returns {Promise<any[]>} */
const products = async (who) => (await api('GET', 'products', undefined, who)).body.products;
/** Money tables as one text: nothing here may change. @returns {string} */
function moneyState() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const have = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
  const tables = ['projects', 'invoices', 'payments', 'dunnings', 'customers', 'prints', 'expenses'].filter((t) => have.has(t));
  const text = JSON.stringify(tables.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY id`).all()));
  db.close();
  return text;
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  ok((await api('GET', 'products')).status === 404, 'ab Werk aus: GET products → 404');
  ok((await api('POST', 'products', { name: 'X' })).status === 404, 'ab Werk aus: Anlegen → 404');
  await setFeatures(api, { product_stock: true });
  ok((await api('GET', 'products')).status === 200, 'eingeschaltet: 200');

  // ---------- create and check input ----------
  ok((await api('POST', 'products', { name: '' })).status === 400, 'ohne Name → 400');
  ok((await api('POST', 'products', { name: 'A', variants: [{ name: 'Rot' }, { name: '' }] })).status === 400, 'zwei Varianten brauchen Namen');
  ok((await api('POST', 'products', { name: 'A', auto_file: true, variants: [{ name: 'a' }, { name: 'b' }] })).status === 400, 'Mitzählen nur bei einer Variante');
  ok((await api('POST', 'products', { name: 'A', variants: [{ name: 'a', min_stock: -1 }] })).status === 400, 'Mindestbestand negativ → 400');
  ok((await api('POST', 'products', { name: 'A', variants: [{ name: 'a', color_hex: 'red;x' }] })).status === 400, 'Farbe nur als #rrggbb');
  ok((await products()).length === 0, 'nach den Fehlern ist nichts angelegt');
  const project = (await api('POST', 'projects', { name: 'Kundin', price_agreed: 50 })).body.id;
  const made = await api('POST', 'products', { name: 'Dose', note: 'Vermerk Q7', variants: [{ name: 'Rot', color_hex: '#ff0000', min_stock: 3 }, { name: 'Blau' }] });
  ok(made.status === 201, 'Produkt angelegt');
  const [dose] = await products();
  const [red, blue] = dose.variants;
  ok(red.stored === 0 && red.low === true && blue.low === false, 'frisch: 0, unter Minimum nur mit Minimum');
  const simple = (await api('POST', 'products', { name: 'Haken' })).body.id;
  ok((await products()).find((p) => p.id === simple).variants.length === 1, 'ohne Angabe eine Variante ohne Namen');

  // ---------- bookings ----------
  const money = moneyState();
  /** Book for the red variant. @param {Record<string, any>} body */
  const book = (body) => api('POST', `products/${dose.id}/moves`, { variant_id: red.id, ...body });
  ok((await book({ kind: 'opening', qty: 10, date: '2026-12-01' })).status === 201, 'Anfangsbestand');
  ok((await book({ kind: 'reserved', qty: 3, project_id: project, note: 'Vermerk Q7' })).status === 201, 'Reservierung anlegen');
  await book({ kind: 'gift', qty: 1 });
  await book({ kind: 'correction', qty: -2 });
  let v = (await products())[0].variants[0];
  ok(v.stored === 7 && v.reserved === 3 && v.free === 4 && v.gift === 1 && v.correction === -2 && v.low === false, `Rechnung der Buchungen: ${JSON.stringify(v)}`);
  for (const [body, why] of [[{ kind: 'opening', qty: 0 }, 'Menge 0'], [{ kind: 'sold', qty: -1 }, 'negativ verkauft'], [{ kind: 'sold', qty: '1,5' }, 'Komma'],
    [{ kind: 'sold', qty: 1000000 }, 'viel zu viel'], [{ kind: 'sold', qty: 'x' }, 'Text'], [{ kind: 'stolen', qty: 1 }, 'unbekannte Art'],
    [{ kind: 'sold', qty: 1, date: '2026-13-40' }, 'falsches Datum'], [{ kind: 'sold', qty: 1, project_id: 9999 }, 'unbekanntes Projekt'],
    [{ kind: 'correction', qty: 0 }, 'Korrektur 0']]) {
    ok([400, 404].includes((await book(body)).status), `abgelehnt: ${why}`);
  }
  ok((await api('POST', `products/${simple}/moves`, { variant_id: red.id, kind: 'sold', qty: 1 })).status === 404, 'Variante eines anderen Produkts → 404');
  ok((await products())[0].variants[0].stored === 7, 'abgelehnte Buchungen ändern nichts');
  const moves = (await api('GET', `products/${dose.id}/moves`)).body.moves;
  const reserved = moves.find((m) => m.kind === 'reserved');
  ok(reserved.project_name === 'Kundin' && reserved.variant_name === 'Rot', 'Verlauf nennt Projekt und Variante');
  ok((await api('POST', `products/moves/${reserved.id}/handover`)).status === 200, 'übergeben');
  ok((await api('POST', `products/moves/${reserved.id}/handover`)).status === 409, 'zweimal übergeben → 409');
  v = (await products())[0].variants[0];
  ok(v.stored === 4 && v.reserved === 0 && v.sold === 3 && v.free === 4, 'übergeben zählt einmal als abgegeben');
  ok((await api('PUT', `products/moves/${reserved.id}`, { qty: 5 })).status === 200, 'Buchung ändern');
  ok((await products())[0].variants[0].stored === 2, 'geänderte Menge zählt');
  await api('PUT', `products/moves/${reserved.id}`, { qty: 9 });
  ok((await products())[0].variants[0].stored === -2, 'Fehlbestand ist erlaubt und wird gezeigt');
  ok((await api('DELETE', `products/moves/${reserved.id}`)).status === 200, 'Buchung löschen');
  ok((await api('DELETE', `products/moves/${reserved.id}`)).status === 404, 'zweimal löschen → 404');
  ok((await products())[0].variants[0].stored === 7, 'nach dem Löschen wie vorher');
  ok(moneyState() === money, 'keine Buchung ändert Projekte, Rechnungen, Zahlungen oder Drucke');

  // ---------- parts and preview ----------
  await api('PUT', `products/${simple}`, { name: 'Haken', parts: [{ name: 'Arm', per_product: 1 }, { name: 'Platte', per_product: 1 }] });
  let hook = (await products()).find((p) => p.id === simple);
  await api('POST', `products/${simple}/moves`, { variant_id: hook.variants[0].id, kind: 'opening', qty: 4 });
  const preview = await api('POST', `products/${simple}/preview`, { parts: [{ id: hook.parts[0].id, per_product: 2 }] });
  ok(preview.status === 200 && preview.body.variants[0].stored === 4 && preview.body.variants[0].stored_after === 4, 'Vorschau liefert alt und neu');
  ok((await api('DELETE', `products/parts/${hook.parts[1].id}`)).status === 200, 'Teil ohne Drucke löschen');

  // ---------- roles ----------
  await api('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await api('POST', 'users', { name: 'hands', password: PW, role: 'workshop' });
  await api('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  await api('POST', 'auth/login', { name: 'hands', password: PW }, 'w');
  await book({ kind: 'reserved', qty: 1, project_id: project, note: 'Vermerk Q7' });
  const seen = JSON.stringify([await products('v'), (await api('GET', `products/${dose.id}/moves`, undefined, 'v')).body]);
  ok(!/Vermerk|Kundin|project_id/.test(seen) && seen.includes('"stored"'), '„Nur ansehen“ sieht Zahlen, keine Notizen und Projekte');
  for (const [method, pathPart, body] of [['POST', 'products', { name: 'x' }], ['PUT', `products/${dose.id}`, { name: 'x' }], ['DELETE', `products/${dose.id}`],
    ['POST', `products/${dose.id}/moves`, { variant_id: red.id, kind: 'sold', qty: 1 }], ['POST', `products/${dose.id}/preview`, {}],
    ['DELETE', `products/variants/${blue.id}`]]) {
    ok((await api(method, pathPart, body, 'v')).status === 403, `„Nur ansehen“: ${method} ${pathPart} → 403`);
  }
  ok((await api('POST', `products/${dose.id}/moves`, { variant_id: red.id, kind: 'own_use', qty: 1 }, 'w')).status === 201, 'Werkstatt bucht');
  const key = (await api('POST', 'apikeys', { name: 'read', role: 'view' })).body;
  if (key?.key) {
    const r = await fetch(`${S.B}products`, { headers: { authorization: `Bearer ${key.key}` } });
    ok(r.status === 200 && !(await r.text()).includes('Vermerk'), 'Lese-Schlüssel: Zahlen ohne Notizen');
  }
  ok((await fetch(`${S.B}products`)).status === 401, 'ohne Anmeldung → 401');

  // ---------- trash ----------
  const before = JSON.stringify(await products());
  ok((await api('DELETE', `products/variants/${red.id}`)).status === 200, 'Variante löschen');
  ok((await products())[0].variants.length === 1, 'Variante weg');
  ok((await api('DELETE', `products/variants/${blue.id}`)).status === 400, 'die letzte Variante bleibt');
  /** The newest trash entry. */
  const newest = async () => (await api('GET', 'trash')).body[0];
  const variantEntry = await newest();
  ok((await api('POST', `trash/${variantEntry.id}/restore`)).status === 200, 'Variante zurückholen');
  ok(JSON.stringify(await products()) === before, 'nach dem Zurückholen dieselben Zahlen');
  ok((await api('DELETE', `products/${dose.id}`)).status === 200, 'Produkt löschen');
  ok(!(await products()).some((p) => p.id === dose.id), 'Produkt weg');
  const productEntry = await newest();
  await api('POST', `trash/${productEntry.id}/restore`);
  ok(JSON.stringify(await products()) === before, 'Produkt mit Varianten und Buchungen zurück');
  await api('DELETE', `products/variants/${red.id}`);
  const lone = await newest();
  await api('DELETE', `products/${dose.id}`);
  ok((await api('POST', `trash/${lone.id}/restore`)).status === 409, 'Variante ohne ihr Produkt → 409, bleibt im Papierkorb');


  // ---------- a deleted project frees its reservation and brings it back ----------
  const hookVariant = (await products()).find((p) => p.id === simple).variants[0].id;
  await api('POST', `products/${simple}/moves`, { variant_id: hookVariant, kind: 'reserved', qty: 1, project_id: project });
  ok((await api('GET', `products/project/${project}`)).body.moves.length === 1, 'Projekt zeigt, was für es genommen wurde');
  ok((await api('GET', `products/project/${project}`, undefined, 'v')).body.moves.length === 0, '„Nur ansehen“: keine Zuordnung zu Projekten');
  await api('DELETE', `projects/${project}`);
  /** The reservation of the variant, if there is one. */
  const heldBack = async () => (await api('GET', `products/${simple}/moves`)).body.moves.find((m) => m.kind === 'reserved');
  ok(!(await heldBack()), 'Projekt gelöscht: Reservierung ist frei');
  await api('POST', `trash/${(await newest()).id}/restore`);
  ok((await heldBack())?.project_name, 'Projekt zurück: Reservierung wieder da, mit Projektname');
  await setFeatures(api, { product_stock: false });
  ok((await api('GET', 'products')).status === 404, 'wieder aus: 404');
} finally {
  S.stop();
}
