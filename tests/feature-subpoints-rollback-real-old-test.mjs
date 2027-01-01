// Way back from the folded function list to v2026.12.29 (the REAL previous version, extracted with git archive): no key, default or usage
// type differs, and switches stored by this version, also a subpoint on under a main switch that is off, are read the same there.
// Run: node tests/feature-subpoints-rollback-real-old-test.mjs
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ok, client, setFeatures } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

const { oldApp, data } = previousSetup('b8b5549f5', 'lh-subs-');
const old = (await import(pathToFileURL(path.join(oldApp, 'lib', 'core', 'features.js')).href)).FEATURES;
/** What decides the behaviour of the switches, by key. @param {any[]} list */
const shape = (list) => JSON.stringify(list.map((f) => [f.key, f.defaultOn !== false, f.usage || '', !!f.usageFree, f.needs || []]).sort());
const known = new Set(old.map((f) => f.key)); // features added since then are allowed, none of the old ones may go or change
ok(shape(FEATURES.filter((f) => known.has(f.key))) === shape(old), `all ${old.length} keys of then with the same defaults, usage types and prerequisites`);

const login = { name: 'chef', password: 'Konto-Passwort-fuer-Unterpunkte' };
const wanted = { guest_gateway: false, guest_gateway_photos: true, ams: false, ams_auto: true, wishes: true, wish_dates: true, queue_order: false };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: ReturnType<typeof client>) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** The stored values of the wanted switches. @param {ReturnType<typeof client>} call */
const read = async (call) => {
  const features = (await call('GET', 'settings')).body.ui.features;
  return JSON.stringify(Object.keys(wanted).map((k) => features[k]));
};
const expected = JSON.stringify(Object.values(wanted));

await run('the new app', undefined, async (call) => {
  await setFeatures({ plain: (m, r, b) => call(m, r, b) }, wanted);
  ok(await read(call) === expected, 'stored');
}, 'auth/setup');
await run('the previous app (v2026.12.29)', oldApp, async (call) => ok(await read(call) === expected, 'reads the same values'));
await run('the new app again', undefined, async (call) => ok(await read(call) === expected, 'still the same'));
