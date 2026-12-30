// Storage locations of finished products: kind of a place (filament, product store, both), pieces per place from prints, bookings and moves,
// the sum of the places is always the stock, counting a product store, deleting and restoring a place, rolls never go into a product store.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** The first variant of the only product. @returns {Promise<any>} */
const variant = async () => (await api('GET', 'products')).body.products[0].variants[0];
/** Places of the variant as "name:qty" plus the rest without a place. @returns {Promise<string>} */
const where = async () => {
  const v = await variant();
  return [...v.places.map((p) => `${p.name}:${p.qty}`), `-:${v.unplaced}`].join(' ');
};
/** A new storage location. @param {string} name @param {number} [store] @param {Record<string, any>} [more] @returns {Promise<number>} */
const place = async (name, store = 0, more = {}) => (await api('POST', 'locations', { name, product_store: store, ...more })).body.id;
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { product_stock: true });
  const filament = await place('Regal'), shelf = await place('Fertigregal', 1), both = await place('Kallax', 2);
  const product = (await api('POST', 'products', { name: 'Haken' })).body.id;
  const v = (await variant()).id;

  // ---------- kinds ----------
  const rows = (await api('GET', 'locations')).body;
  ok(rows.find((l) => l.id === shelf).product_store === 1 && rows.find((l) => l.id === filament).product_store === 0, 'Art gespeichert, Vorgabe Filament');
  const acc = await place('Schublade', 1, { only_accessories: true });
  ok((await api('GET', 'locations')).body.find((l) => l.id === acc).only_accessories === 0, 'Produktlager ist kein Zubehör-Ort');
  ok((await api('PUT', `locations/${acc}`, { only_accessories: true })).status === 200, 'auf Zubehör umgestellt');
  ok((await api('GET', 'locations')).body.find((l) => l.id === acc).product_store === 0, 'dann kein Produktlager mehr');
  ok((await api('POST', 'locations', { name: 'x', product_store: 3 })).status === 400, 'unbekannte Art abgelehnt');
  const refused = await api('POST', 'spools', { material: 'PLA', manufacturer: 'Probe', color: 'Rot', weight_g: 1000, location: 'Fertigregal' });
  ok(refused.status === 400 && /Produktlager/.test(refused.body.error), 'Rolle nicht ins Produktlager');
  ok((await api('POST', 'spools', { material: 'PLA', manufacturer: 'Probe', color: 'Rot', weight_g: 1000, location: 'Kallax' })).status === 201, 'Rolle in „Beides“ geht');
  const spool = (await api('POST', 'spools', { material: 'PLA', manufacturer: 'Probe', color: 'Blau', weight_g: 1000, location: 'Regal' })).body.id;
  ok((await api('PUT', `spools/${spool}`, { location: 'Fertigregal' })).status === 400, 'Umlagern ins Produktlager abgelehnt');
  ok((await api('PUT', `locations/${filament}`, { product_store: 1 })).status === 200, 'Ort mit Rolle wird Produktlager (die App fragt vorher)');
  ok((await api('PUT', `spools/${spool}`, { location: 'Regal', notes: 'liegt noch' })).status === 200, 'die Rolle dort bleibt änderbar');
  await api('PUT', `locations/${filament}`, { product_store: 0 });
  const suggest = (await api('GET', 'suggest')).body.location;
  ok(suggest.includes('Regal') && suggest.includes('Kallax') && !suggest.includes('Fertigregal'), 'Vorschläge für Rollen ohne Produktlager');

  // ---------- pieces per place ----------
  /** Book opening stock or the given kind. @param {Record<string, any>} over */
  const book = (over) => api('POST', `products/${product}/moves`, { variant_id: v, kind: 'opening', date: '2026-12-01', ...over });
  await book({ qty: 10, location_id: shelf });
  await book({ qty: 2 });
  ok(await where() === 'Fertigregal:10 -:2', `Anfangsbestand mit und ohne Ort: ${await where()}`);
  ok((await book({ qty: 1, location_id: filament })).status === 400, 'fertige Teile nicht ins Filament-Lager');
  const print = (await api('POST', 'prints', { name: 'Haken', date: '2026-12-01', result: 'good', items: [] })).body.id;
  await api('PUT', `products/print/${print}`, { rows: [{ variant_id: v, qty: 4, location_id: both }] });
  ok(await where() === 'Fertigregal:10 Kallax:4 -:2', `Druck an einen Ort: ${await where()}`);
  await api('PUT', `products/print/${print}`, { rows: [{ variant_id: v, qty: 4 }] });
  ok(await where() === 'Fertigregal:10 Kallax:4 -:2', 'ohne Angabe bleibt der Ort');
  /** Move pieces between places. @param {Record<string, any>} over */
  const move = (over) => api('POST', `products/${product}/transfer`, { variant_id: v, ...over });
  ok((await move({ from_id: shelf, to_id: both, qty: 3 })).status === 201, 'umlagern');
  ok(await where() === 'Fertigregal:7 Kallax:7 -:2', `nach dem Umlagern: ${await where()}`);
  ok((await move({ from_id: shelf, to_id: both, qty: 8 })).status === 409, 'mehr als dort liegt: abgelehnt');
  ok((await move({ from_id: shelf, to_id: shelf, qty: 1 })).status === 400 && (await move({ from_id: 0, to_id: filament, qty: 1 })).status === 400, 'gleicher Ort, falsches Ziel');
  await move({ from_id: 0, to_id: shelf, qty: 2 });
  ok(await where() === 'Fertigregal:9 Kallax:7 -:0', 'aus „ohne Ort“ einsortiert');
  await book({ kind: 'sold', qty: 3, location_id: both });
  ok(await where() === 'Fertigregal:9 Kallax:4 -:0', `Entnahme aus dem Ort: ${await where()}`);
  await book({ kind: 'gift', qty: 6 });
  ok(await where() === 'Fertigregal:3 Kallax:4 -:0', 'Entnahme ohne Ort: die Summe bleibt der Bestand');
  ok((await variant()).stored === 7, 'Bestand 7');
  await move({ from_id: shelf, to_id: both, qty: 2 });
  const single = await move({ from_id: shelf, to_id: both, qty: 2 });
  ok(single.body.error === 'Dort liegt nur 1 Stück', `ein Stück: Einzahl (${single.body.error})`);
  await move({ from_id: both, to_id: shelf, qty: 2 });

  // ---------- counting ----------
  const count = await api('POST', 'products/count', { location_id: shelf, counts: [{ variant_id: v, qty: 5 }] });
  ok(count.status === 200 && count.body.changed === 1, 'Inventur: eine Korrektur');
  ok(await where() === 'Fertigregal:5 Kallax:4 -:0' && (await variant()).stored === 9, `gezählt: ${await where()}`);
  ok((await api('POST', 'products/count', { location_id: shelf, counts: [{ variant_id: v, qty: 5 }] })).body.changed === 0, 'zweimal zählen bucht nichts');
  ok((await api('POST', 'products/count', { location_id: filament, counts: [{ variant_id: v, qty: 1 }] })).status === 400, 'Filament-Lager wird nicht gezählt');

  // ---------- place deleted and restored ----------
  const gone = await api('DELETE', `locations/${both}`);
  ok(gone.status === 200 && await where() === 'Fertigregal:5 -:4', `gelöschter Ort: ohne Ort (${await where()})`);
  await api('POST', `trash/${gone.body.trash_id}/restore`);
  ok(await where() === 'Fertigregal:5 Kallax:4 -:0', 'wiederhergestellt: die Stücke sind wieder dort');
  await api('PUT', `locations/${both}`, { name: 'Kallax groß' });
  ok(await where() === 'Fertigregal:5 Kallax groß:4 -:0', 'umbenannt: Menge bleibt am Ort');
  const hints = (await api('GET', 'stockplus/tidy')).body.emptyLocs.map((l) => l.name);
  ok(!hints.includes('Fertigregal'), 'Aufräumen meldet das Produktlager nicht als leer');
} finally {
  await S.stop();
}
