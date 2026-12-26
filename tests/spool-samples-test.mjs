// Sample rolls (50 g): no spool of their own (empty weight 0, nothing booked into the empty spools when used up), unless the user winds them on a
// spool from the empty spools (reel_id): then the stock gives one and gets it back, on every way that empties or deletes the roll. "Almost empty"
// is at most a quarter of the roll, checked with 50, 250 and 1000 g.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const app = await startServer();
const call = client(app.H, { strictMode: true });
const raw = client(app.H);
/** Read one roll. @param {number} id @returns {Promise<any>} */
const stored = (id) => call('GET', `spools/${id}`);
/** New roll. @param {number} weight @param {object} [more] @returns {Promise<any>} */
const fresh = (weight, more = {}) => call('POST', 'spools', { manufacturer: 'Unger', material: 'PLA', color: `P${weight}`, weight_g: weight, price: 2, ...more });
const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
/** Count of an empty spool variety, read past the API: the list would match the stock on its own. @param {number} id @returns {number} */
const count = (id) => db.prepare('SELECT count FROM empty_spools WHERE id = ?').get(id).count;
/** Status of a change that is expected to fail. @param {string} route @param {object} body @returns {Promise<number>} */
const refused = async (route, body) => (await raw('PUT', route, body)).status;

try {
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password });
  await raw('POST', 'auth/login', { name: 'chef', password });
  await setFeatures(raw, { scale: true, spoolman: true });
  const big = await call('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Pappe', size_g: 1000, count: 2 });
  const other = await call('POST', 'emptyspools', { manufacturer: 'Unger', name: 'Kunststoff', size_g: 500, count: 1 });
  const none = await call('POST', 'emptyspools', { manufacturer: 'Leer', name: 'Nichts', size_g: 1000, count: 0 });
  // a variety of the sample's own size that counts automatically: a sample must never book into it
  const auto = await call('POST', 'emptyspools', { manufacturer: 'Unger', name: 'Mini', size_g: 50, count: 0 });

  // ---------- creating ----------
  const probe = await fresh(50, { reel_id: big.id });
  ok(probe.weight_g === 50 && probe.reel_id === null && probe.tare_g === null, `50 g anlegen: ohne Spule, Frage offen (${probe.weight_g}, ${probe.reel_id}, ${probe.tare_g})`);
  ok(count(big.id) === 2, 'Anlegen mit reel_id nimmt keine Spule aus dem Lager');
  await call('PUT', `spools/${probe.id}`, { status: 'opened' });
  ok(count(big.id) === 2 && (await stored(probe.id)).status === 'opened', 'Anbrechen ohne Antwort blockiert nichts und bucht nichts');

  // ---------- the answer ----------
  ok(await refused(`spools/${probe.id}`, { reel_id: big.id }) === 400, 'Ja ohne Gewicht der leeren Spule: abgelehnt');
  ok(await refused(`spools/${probe.id}`, { reel_id: none.id, tare_g: 200 }) === 400, 'Ja mit einer Sorte ohne Bestand: abgelehnt');
  ok(await refused(`spools/${probe.id}`, { reel_id: 999999, tare_g: 200 }) === 404, 'Ja mit unbekannter Sorte: abgelehnt');
  await call('PUT', `spools/${probe.id}`, { reel_id: big.id, tare_g: 210 });
  ok(count(big.id) === 1 && (await stored(probe.id)).tare_g === 210, 'Ja: Spule aus dem Lager (2 → 1), ihr Gewicht ist das Leergewicht');
  await call('PUT', `spools/${probe.id}`, { reel_id: big.id, tare_g: 210 });
  ok(count(big.id) === 1, 'dieselbe Antwort noch einmal nimmt keine zweite Spule');
  await call('PUT', `spools/${probe.id}`, { reel_id: 0, tare_g: null });
  ok(count(big.id) === 2, 'später geändert auf Nein: Spule zurück (1 → 2)');
  await call('PUT', `spools/${probe.id}`, { reel_id: other.id, tare_g: 90 });
  await call('PUT', `spools/${probe.id}`, { reel_id: big.id, tare_g: 210 });
  ok(count(other.id) === 1 && count(big.id) === 1, 'Sorte gewechselt: alte Spule zurück, neue aus dem Lager');

  // ---------- used up and back, on every way ----------
  await call('PUT', `spools/${probe.id}`, { status: 'empty', _empty_ask: true });
  ok(count(big.id) === 2 && count(auto.id) === 0, 'Verbraucht (mit Rückfrage): Spule zurück, keine weitere Leerspule gebucht');
  const never = await fresh(50);
  ok((await raw('POST', 'emptyspools/from-spool', { spool_id: never.id })).status === 409, 'Leerspule „aus der Rolle“ buchen geht bei einer Probe nicht');
  await call('PUT', `spools/${probe.id}`, { status: 'opened' });
  ok(count(big.id) === 1, 'Rückgängig: die Spule ist wieder weg');
  const deleted = await call('DELETE', `spools/${probe.id}`);
  ok(count(big.id) === 2, 'Löschen: Spule zurück');
  await call('POST', `trash/${deleted.trash_id}/restore`);
  ok(count(big.id) === 1, 'aus dem Papierkorb zurück: Spule wieder genommen');
  const unit = await call('POST', 'ams_units', { name: 'AMS', slots: 4 });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: probe.id });
  await call('POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'empty' });
  ok(count(big.id) === 2, 'im AMS als leer gemeldet: Spule zurück');
  await call('PUT', `spools/${probe.id}`, { status: 'opened' });
  db.prepare("UPDATE spools SET status = 'empty' WHERE id = ?").run(probe.id); // stands for stocktaking and import, which write directly
  await call('GET', 'emptyspools');
  ok(count(big.id) === 2, 'direkt in der Datenbank leer: der Abgleich holt die Spule zurück');

  // ---------- a sample without spool ----------
  const bare = await fresh(50);
  await call('PUT', `spools/${bare.id}`, { status: 'opened' });
  await call('PUT', `spools/${bare.id}`, { status: 'empty' });
  ok(count(auto.id) === 0, '„Rolle leer“ bei einer Probe ohne Spule bucht keine Leerspule');
  const normal = await fresh(250);
  await call('PUT', 'emptyspools/' + auto.id, { manufacturer: 'Unger', name: 'Mini', size_g: 250, count: 0, auto_count: true });
  await call('PUT', `spools/${normal.id}`, { status: 'empty' });
  ok(count(auto.id) === 1, 'Gegenstück: eine normale 250-g-Rolle bucht ihre Spule weiter');
  const refill = await fresh(50, { refill: true, manufacturer: 'Sunlu', color: 'Refill' });
  await call('PUT', `spools/${refill.id}`, { status: 'opened' });
  ok(count(big.id) === 2 && (await stored(refill.id)).on_reel === 0, 'Probe als Refill: die App nimmt von selbst keine Spule');

  // ---------- scale: gross is filament without a spool ----------
  await call('PUT', 'scale/config', { level2: true }); // so that the scale may name the roll itself
  const key = (await call('GET', 'scale/config')).key;
  /** Measurement as the scale sends it. @param {number} id @param {number} grams @returns {Promise<any>} */
  const weigh = async (id, grams) => (await fetch(`${app.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key },
    body: JSON.stringify({ spool_id: id, grams }) })).json();
  const open = await fresh(50);
  const a = await weigh(open.id, 30);
  ok(a.tare === 0 && a.net === 30, `Waage ohne Spule: 30 g sind 30 g Filament (${a.tare}, ${a.net})`);
  await call('PUT', `spools/${open.id}`, { reel_id: big.id, tare_g: 210 });
  const b = await weigh(open.id, 235);
  ok(b.tare === 210 && b.net === 25, `Waage auf Leerspule: 235 g minus 210 g (${b.tare}, ${b.net})`);

  // ---------- Spoolman ----------
  await call('PUT', 'spoolmanapi', { enabled: true, allow: '' });
  const listed = await (await fetch(`${app.H}/api/v1/spool`)).json();
  ok(listed.find((s) => s.id === bare.id) === undefined, 'Spoolman zeigt leere Rollen nicht');
  const bare2 = await fresh(50);
  const after = await (await fetch(`${app.H}/api/v1/spool`)).json();
  ok(after.find((s) => s.id === bare2.id).spool_weight === 0, `Spoolman: Probe mit Leergewicht 0 (${after.find((s) => s.id === bare2.id).spool_weight})`);

  // ---------- label and import ----------
  ok((await raw('GET', `labels/label.svg?id=${bare2.id}`)).status === 200, 'Etikett einer Probe wird erzeugt');
  const imported = await call('POST', 'spools', { manufacturer: 'Unger', material: 'PLA', color: 'Text', weight_g: '50' });
  ok(imported.weight_g === 50, 'Gewicht als Text „50“ wird angenommen');

  // ---------- goods receipt from a purchase ----------
  const line = { kind: 'spool', manufacturer: 'Unger', material: 'PLA', color: 'Blau', weight_g: 50, price: '3', qty: 2 };
  const receipt = await call('POST', 'receipt', { shop: 'Shop', items: [line] });
  const booked = (await call('GET', 'spools')).filter((s) => s.purchase_id === receipt.purchase_id);
  ok(booked.length === 2 && booked.every((s) => s.weight_g === 50 && !s.reel_id && !s.spool_weight), 'Wareneingang: zwei Proben mit 50 g, ohne Spule');

  // ---------- "almost empty": at most a quarter of the roll ----------
  const sizes = [[50, 12], [250, 62], [1000, 100]];
  for (const s of await call('GET', 'spools')) await call('DELETE', `spools/${s.id}`);
  const low = [], full = [];
  for (const [weight, limit] of sizes) {
    low.push((await fresh(weight, { status: 'opened', remaining_g: limit })).id);
    full.push((await fresh(weight, { status: 'opened', remaining_g: limit + 1 })).id);
  }
  const ids = (await call('GET', 'glance')).tiles.low_spools.items.map((i) => i.id);
  // ---------- prices ----------
  const sort = { manufacturer: 'Makerco', material: 'PETG', color: 'Blau' };
  await call('POST', 'spools', { ...sort, weight_g: 1000, price: 28, purchase_date: '2026-12-01', shop: 'Laden', status: 'opened' });
  await call('POST', 'spools', { ...sort, weight_g: 50, price: 3, purchase_date: '2026-12-20', shop: 'Laden' });
  const item = await call('POST', 'shopping', { kind: 'filament', ...sort, qty: 1 });
  const shopItem = (await call('GET', 'shopping')).find((i) => i.id === item.id);
  ok(shopItem.last_price === 28, `zuletzt bezahlt: die Rolle, nicht die Probe (${shopItem.last_price})`);
  ok(low.every((id) => ids.includes(id)) && !full.some((id) => ids.includes(id)), `Kachel „fast leer“: Grenze 12 / 62 / 100 g (${ids.length} von 3)`);
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
} finally {
  db.close();
  await app.stop();
}
