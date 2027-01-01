// Way back from a build plate for several printers to v2026.12.29 (the REAL previous version, extracted with git archive): the old app starts
// on the upgraded data, shows and changes the plate as before, and this version still knows afterwards which printers it fits.
// Run: node tests/rollback-plates-shared-real-old-test.mjs
import { ok } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { oldApp, data } = previousSetup('b8b5549f5', 'lh-plates-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Platten' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: any) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** @type {Record<string, number>} */
const ids = {};
/** The stored plate. @param {any} call */
const plate = async (call) => (await call('GET', 'plates')).body.find((p) => p.id === ids.plate);

await run('the new app', undefined, async (call) => {
  ids.a = (await call('GET', 'printers')).body[0].id;
  ids.b = (await call('POST', 'printers', { name: 'Zweiter', active: true })).body.id;
  ids.plate = (await call('POST', 'plates', { name: 'PEI', price: '9', printer_id: ids.a, other_printers: [ids.b], is_default: true })).body.id;
  ok((await plate(call)).other_printers === `[${ids.b}]`, 'fits both printers');
}, 'auth/setup');
await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  const renamed = await call('PUT', `plates/${ids.plate}`, { name: 'PEI glatt', is_default: true });
  ok(renamed.status === 200, `changes the plate (${renamed.status})`);
  const made = await call('POST', 'plates', { name: 'Alt', printer_id: ids.b, is_default: true });
  ok(made.status < 300, `creates a plate (${made.status})`);
  const trashed = await call('DELETE', `plates/${ids.plate}`);
  ok((await call('POST', `trash/${trashed.body.trash_id}/restore`)).status === 200, 'deletes it and brings it back');
});
await run('the new app again', undefined, async (call) => {
  const back = await plate(call);
  ok(back.name === 'PEI glatt' && back.printer_id === ids.a && back.other_printers === `[${ids.b}]`, `the printers are still there (${back.other_printers})`);
});
// german-all: allow legacy names (starts the real previous version, which still reads the old environment variable DRUCKORDNER_PRIVAT)
