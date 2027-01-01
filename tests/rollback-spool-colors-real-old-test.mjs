// Way back from filament with several colours to v2026.12.29 (the REAL previous version, extracted with git archive): the old app starts
// on the upgraded data, edits and books such a roll, deletes and restores one, and this version still finds all colours afterwards.
// Run: node tests/rollback-spool-colors-real-old-test.mjs
import { ok } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { oldApp, data } = previousSetup('b8b5549f5', 'lh-colors-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Farben' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: any) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** @type {Record<string, any>} */
const ids = {};

await run('the new app', undefined, async (call) => {
  for (const key of ['edited', 'binned', 'trashed']) {
    ids[key] = (await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: key, color_hex: '#010203', more_colors: '#040506' })).body.id;
  }
  ids.entry = (await call('DELETE', `spools/${ids.trashed}`)).body.trash_id;
}, 'auth/setup');
await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  ok((await call('PUT', `spools/${ids.edited}`, { notes: 'alt bearbeitet' })).status === 200, 'edits a roll');
  const printed = await call('POST', 'prints', { name: 'Teil', date: '2026-12-01', duration_s: 3600, success: 1, items: [{ spool_id: ids.edited, grams: 5 }] });
  ok(printed.status < 300, `books a print (${printed.status})`);
  ids.again = (await call('DELETE', `spools/${ids.binned}`)).body.trash_id;
  ok((await call('POST', `trash/${ids.again}/restore`)).status === 200, 'deletes and restores a roll');
  ok((await call('POST', `trash/${ids.entry}/restore`)).status === 200, 'restores a roll this version had deleted');
});
await run('the new app again', undefined, async (call) => {
  const all = (await call('GET', 'spools')).body;
  for (const key of ['edited', 'binned', 'trashed']) {
    const spool = all.find((s) => s.color === key);
    ok(spool?.more_colors === '#040506', `${key}: the further colour is still there (${spool?.more_colors})`);
  }
});
