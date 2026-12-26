// Price comparison set vs single spools: a link can sell a set with several spools (pack_qty). The comparison calculates packs,
// price per spool and per kilo; the lowest total price wins. The server rejects wrong values (empty, 0, negative, text).
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { seedSet } from './pack-price-seed.mjs';

const app = await startServer({ keepData: true });
const call = client(app.H, { strictMode: true });
/** Status of a request. @param {string} method @param {string} p @param {any} body @returns {Promise<number>} */
async function statusOf(method, p, body) {
  return (await call.plain(method, p, body)).status;
}
/** Line of the shopping list. @returns {Promise<any>} entry */
async function row() {
  return (await call('GET', 'shopping'))[0];
}
try {
  const { id: madeId, linkId } = await seedSet(app, call);

  let item = await row();
  ok(item.links.every((l) => l.pack_qty === 1), 'Vorgabe: jede Rolle einzeln (pack_qty 1)');
  ok(item.links[0].per_kg === 16 && item.links[0].packs === 4, `Einzelrolle: 16 € je kg, 4 Packungen (${item.links[0].per_kg}, ${item.links[0].packs})`);

  await call('PUT', `shopping/${madeId}`, { pack_qty2: 4 });
  item = await row();
  const set = item.links.find((l) => l.n === 2);
  const setFigures = JSON.stringify([set.per_spool, set.per_kg, set.packs]);
  ok(set.pack_qty === 4 && set.packs === 1 && set.per_spool === 12.5 && set.per_kg === 12.5 && set.surplus === 0,
    `Set mit 4 Rollen für 50 €: 12,50 € je Rolle (${setFigures})`);
  ok(item.best_url === 'https://b.example/rot-set', `Set ist am günstigsten (Gesamtpreis), best_url ${item.best_url}`);
  ok(item.effective_price === 12.5, `Preis je gewünschter Rolle rechnet das Set ein (${item.effective_price})`);

  await call('PUT', `shopping/${madeId}/links/${linkId}`, { pack_qty: 3 });
  item = await row();
  const three = item.links.find((l) => l.id === linkId);
  ok(three.pack_qty === 3 && three.packs === 2 && three.surplus === 2 && three.per_spool === 10,
    `Set mit 3 Rollen für 30 €, 4 gewünscht: 2 Packungen, 2 übrig (${JSON.stringify([three.packs, three.surplus])})`);
  ok(three.total >= 60 && three.total < 70, `Gesamtpreis rechnet Packungen mal Preis plus Versand (${three.total})`);

  await call('PUT', `shopping/${madeId}`, { qty: 2, target_price: 11 });
  item = await row();
  ok(item.effective_price === 10 && item.line_total === 30, `2 gewünscht, Set mit 3 für 30 €: 10 € je Rolle, 30 € gesamt (${item.effective_price}, ${item.line_total})`);
  ok(item.target_hit === true, `Wunschpreis 11 € je Rolle ist damit erreicht (${item.target_hit})`);
  const hinted = (await call('GET', 'alerts')).deals.find((d) => d.id === madeId);
  ok(hinted?.effective_price === 10, `Hinweis „Jetzt bestellen“ nennt denselben Preis je Rolle (${hinted?.effective_price})`);
  await call('PUT', `shopping/${madeId}`, { qty: 4, target_price: null });

  for (const bad of ['', 0, -2, 'two', 1.5, 101]) {
    ok(await statusOf('PUT', `shopping/${madeId}`, { pack_qty: bad }) === 400, `Eintrag lehnt pack_qty ${JSON.stringify(bad)} ab`);
    ok(await statusOf('PUT', `shopping/${madeId}/links/${linkId}`, { pack_qty: bad }) === 400, `Link lehnt pack_qty ${JSON.stringify(bad)} ab`);
  }
  ok(await statusOf('PUT', `shopping/${madeId}/links/99999`, { pack_qty: 2 }) === 404, 'unbekannter Link: 404');
  item = await row();
  ok(item.pack_qty2 === 4 && item.links.find((l) => l.id === linkId).pack_qty === 3, 'Fehleingaben ändern nichts');
  // old backup without the new columns (restore, older state): they are added at start, values are 1
  await app.stop();
  const oldDb = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  oldDb.exec('ALTER TABLE shopping DROP COLUMN pack_qty; ALTER TABLE shopping DROP COLUMN pack_qty2; ALTER TABLE shop_links DROP COLUMN pack_qty;');
  oldDb.close();
  const again = await startServer({ data: app.data });
  try {
    
    ok(again.isReady !== false, 'Start auf einer Datenbank ohne die Spalten klappt');
    const cols = new DatabaseSync(path.join(app.data, 'layerholm.db'));

    ok(['shopping', 'shop_links'].every((t) => cols.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'pack_qty')), `Spalten sind wieder da`);
    cols.close();
  } finally { await again.stop(); }
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
} finally {
  await app.stop();
}
