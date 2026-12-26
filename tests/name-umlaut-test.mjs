// Names with umlauts through the real server (inspection run 17): "JÖRG" is "Jörg" for accounts, storage places,
// variety profiles and the shopping list.
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const server = await startServer();
const call = client(server.H);
/** @returns {Promise<any>} the answer of the server */
const post = (path, body) => call('POST', path, body);
try {
  await post('auth/setup', { name: 'Chefin Öz', password: 'long-password-123' });
  const login = await post('auth/login', { name: 'CHEFIN ÖZ', password: 'long-password-123' });
  ok(login.status === 200, `sign-in with the umlaut written large works (${login.status})`);
  await setFeatures(call, { locations: true, shopping: true });
  const first = await post('users', { name: 'Jörg', password: 'long-password-123' });
  const second = await post('users', { name: 'JÖRG', password: 'long-password-123' });
  ok(first.status === 201 && second.status === 409, `"JÖRG" after "Jörg" is refused (${first.status}, ${second.status})`);
  const place = await post('locations', { name: 'Regal Über' });
  const twin = await post('locations', { name: 'REGAL ÜBER' });
  ok(place.status < 300 && twin.status === 409, `second storage place in another spelling is refused (${place.status}, ${twin.status})`);
  await post('shopping', { kind: 'other', description: 'Düse Öl' });
  await post('shopping', { kind: 'other', description: 'DÜSE ÖL' });
  const list = (await call('GET', 'shopping')).body;
  const rows = (Array.isArray(list) ? list : list.items || []).filter((r) => /düse/i.test(r.description));
  ok(rows.length === 1, `shopping entry is not doubled (${rows.length})`);
  await post('spools', { manufacturer: 'Müller', material: 'PLA', color: 'Grün', weight_g: 1000 });
  await post('spools', { manufacturer: 'MÜLLER', material: 'PLA', color: 'GRÜN', weight_g: 1000 });
  await call('PUT', 'sorts', { manufacturer: 'Müller', material: 'PLA', color: 'Grün', min_stock: 1 });
  const again = await call('PUT', 'sorts', { manufacturer: 'MÜLLER', material: 'PLA', color: 'GRÜN', min_stock: 2 });
  ok(again.body.manufacturer === 'Müller' && again.body.min_stock === 2, `one variety profile, not two (${JSON.stringify(again.body).slice(0, 80)})`);
  await call('PUT', 'spool_tare', { items: [{ manufacturer: 'Müller', weight_g: 1000, grams: 200 }] });
  const tare = await call('PUT', 'spool_tare', { items: [{ manufacturer: 'MÜLLER', weight_g: 1000, grams: 210 }] });
  const own = (tare.body.items || tare.body).filter((r) => /müller/i.test(r.manufacturer) && r.weight_g === 1000);
  ok(own.length === 1 && own[0].own === 210, `one empty spool weight per manufacturer (${JSON.stringify(own).slice(0, 120)})`);
} finally { await server.stop(); }
