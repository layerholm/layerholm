// Filament mixer (feature color_mixer): recipe from the spools in stock, checks of the input, feature off, all roles may ask,
// nothing is changed in stock, empty spools and spools without colour do not take part.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';

const S = await startServer();
const call = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await loginTestAccounts(call, PW);
  /** Create a spool. @param {string} color @param {string|null} hex @returns {Promise<Record<string, any>>} */
  async function make(color, hex) {
    return (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color, color_hex: hex, weight_g: 1000 })).body;
  }
  const blue = await make('Blau', '#0000ff');
  await make('Weiß', '#ffffff');
  await make('Gelb', '#ffff00');
  const empty = await make('Rot', '#ff0000');
  await call('PUT', `spools/${empty.id}`, { status: 'empty' });
  await make('Ohne Farbe', null);
  const before = JSON.stringify((await call('GET', 'spools')).body);

  const r = (await call('GET', 'mixer/recipe?color=8080ff&grams=100')).body;
  ok(r.results.length === 3 && /Näherung/.test(r.note), 'three recipes and the note that this is an approximation');
  const names = r.results[0].parts.map((p) => p.name).sort();
  ok(names.length === 2 && names.some((n) => /Blau/.test(n)) && names.some((n) => /Weiß/.test(n)), `light blue = blue + white (${names})`);
  ok(r.results[0].parts.reduce((a, p) => a + p.share, 0) === 100, 'the shares add up to 100 percent');
  ok(r.results.every((x) => x.parts.every((p) => !/Rot/.test(p.name))), 'an empty spool does not take part');
  ok(r.results.every((x) => x.parts.every((p) => !/Ohne Farbe/.test(p.name))), 'a spool without colour does not take part');
  const exact = (await call('GET', 'mixer/recipe?color=%230000ff&grams=50')).body;
  ok(exact.results[0].quality === 'nah dran' && exact.results[0].parts[0].spool_id === blue.id, 'an exact spool colour: "nah dran" with that spool');

  ok((await call('GET', 'mixer/recipe?color=xyz')).status === 400, 'invalid colour: 400');
  ok((await call('GET', 'mixer/recipe?color=ff0000&grams=5')).status === 400, 'too little: 400');
  ok((await call('GET', 'mixer/recipe?color=ff0000&grams=99999')).status === 400, 'too much: 400');
  for (const who of ['v', 'w']) ok((await call('GET', 'mixer/recipe?color=8080ff', undefined, who)).status === 200, `role ${who} may ask`);
  ok(JSON.stringify((await call('GET', 'spools')).body) === before, 'stock stays untouched');

  await setFeatures(call, { color_mixer: false });
  ok((await call('GET', 'mixer/recipe?color=8080ff')).status === 403, 'feature off: 403');
  await setFeatures(call, { color_mixer: true });
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no programming errors in the log');
} catch (e) { ok(false, e.stack); }
await S.stop();
