// Way back from compartments, the way of a roll, desiccant and wear factors to v2026.12.29 (the REAL previous version, extracted with
// git archive): the old app starts on the upgraded data, books and moves as before, and this version still finds everything afterwards.
// Run: node tests/rollback-bins-real-old-test.mjs
import { ok } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { oldApp, data } = previousSetup('b8b5549f5', 'lh-bins-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Faecher' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: any) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** @param {any} call */
const shelfSpools = async (call) => (await call('GET', 'spools')).body;
/** @type {Record<string, number>} */
const ids = {};

await run('the new app', undefined, async (call) => {
  ids.shelf = (await call('POST', 'locations', { name: 'Regal', bins: 4, is_dry: 1, desiccant: 'Silicagel', desiccant_days: 30 })).body.id;
  await call('POST', 'locations', { name: 'Kiste' });
  for (const [key, bin] of [['stays', 1], ['moves', 2]]) {
    ids[key] = (await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: String(key), location: 'Regal', bin })).body.id;
  }
  ok((await shelfSpools(call)).find((s) => s.id === ids.stays).bin === 1, 'compartments stored');
}, 'auth/setup');
await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  ok((await call('PUT', `spools/${ids.moves}`, { location: 'Kiste' })).status === 200, 'moves a roll');
  ok((await call('PUT', `locations/${ids.shelf}`, { name: 'Regal alt' })).status === 200, 'renames the place');
  const made = await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: 'alt', location: 'Kiste' });
  ok(made.status < 300, `books a new roll (${made.status})`);
  const printed = await call('POST', 'prints', { name: 'Teil', date: '2026-12-01', duration_s: 3600, success: 1, items: [{ spool_id: ids.stays, grams: 5 }] });
  ok(printed.status < 300, `books a print (${printed.status})`);
});
await run('the new app again', undefined, async (call) => {
  const all = await shelfSpools(call), stays = all.find((s) => s.id === ids.stays), moves = all.find((s) => s.id === ids.moves);
  ok(stays.bin === 1 && stays.bin_place === ids.shelf && stays.location === 'Regal alt', `the roll left in place keeps its compartment (${stays.bin}, ${stays.location})`);
  ok(moves.location === 'Kiste' && moves.bin === null, `the moved one has none (${moves.bin})`);
  const place = (await call('GET', 'locations')).body.find((l) => l.id === ids.shelf);
  ok(place.bins === 4 && place.desiccant === 'Silicagel', 'compartments and desiccant of the place are still there');
});
// german-all: allow legacy names (starts the real previous version, which still reads the old environment variable DRUCKORDNER_PRIVAT)
