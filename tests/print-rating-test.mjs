// Rating prints (stars 1 to 5) with a filter in the print list: save and read stars, invalid values, filter by minimum stars
// and words from material and color (also in the key figures).
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const app = await startServer();
const call = client(app.H, { strictMode: true });
/** Print names of the list with this filter, sorted. @param {string} q Query @returns {Promise<string>} */
async function names(q) {
  return (await call('GET', `prints?${q}`)).map((p) => p.name).sort().join(',');
}
/** Create a print with one spool. @param {string} name @param {{ id: number }} spool @returns {Promise<any>} */
function make(name, spool) {
  return call('POST', 'prints', { name, duration_s: 600, items: [{ spool_id: spool.id, grams: 10 }] });
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const petg = await call('POST', 'spools', { manufacturer: 'A', material: 'PETG', color: 'Weiß', weight_g: 1000, price: 20, status: 'new' });
  const pla = await call('POST', 'spools', { manufacturer: 'B', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, status: 'new' });
  const a = await make('Vase', petg), b = await make('Halter', petg), c = await make('Clip', pla);
  ok(a.rating == null, 'neuer Druck ist nicht bewertet');
  ok((await call('PUT', `prints/${a.id}`, { rating: 5 })).rating === 5, 'Sterne 5 gespeichert');
  ok((await call('PUT', `prints/${b.id}`, { rating: 2 })).rating === 2, 'Sterne 2 gespeichert');
  ok((await call('PUT', `prints/${c.id}`, { rating: 4.4 })).rating === 4, 'Kommazahl wird gerundet (4)');
  ok((await call('PUT', `prints/${c.id}`, { rating: 9 })).rating === null, 'mehr als 5 Sterne zählt als nicht bewertet');
  ok((await call('PUT', `prints/${c.id}`, { rating: 'lots' })).rating === null, 'Text zählt als nicht bewertet');
  await call('PUT', `prints/${c.id}`, { rating: 4 });
  ok((await call('PUT', `prints/${c.id}`, { notes: 'nur Notiz' })).rating === 4, 'andere Änderung lässt die Sterne stehen');
  ok(await names('') === 'Clip,Halter,Vase', 'ohne Filter: alle drei');
  ok(await names('r=4') === 'Clip,Vase', 'ab 4 Sternen: Clip und Vase');
  ok(await names('r=5') === 'Vase', 'ab 5 Sternen: nur Vase');
  ok(await names('mat=PETG') === 'Halter,Vase', 'Material PETG: Halter und Vase');
  ok(await names('mat=petg%20wei%C3%9F&r=4') === 'Vase', '„petg weiß“ ab 4 Sternen: nur Vase (Groß/klein egal, beide Wörter)');
  ok(await names('mat=%25') === '', 'Prozentzeichen im Filter ist kein Platzhalter');
  ok((await call('GET', 'prints/stats?r=4&mat=PETG')).count === 1, 'Kennzahlen folgen dem Filter (1 Druck)');
  ok((await call('GET', 'prints/stats')).count === 3, 'Kennzahlen ohne Filter: 3');
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await app.stop();
}
