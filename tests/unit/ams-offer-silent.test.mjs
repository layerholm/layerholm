// After "Anbrechen" or attaching a cap the app offers to put the spool into an AMS. Without any unit that offer says nothing: the notice about
// the missing unit would cover the one with "Rückgängig" (found by undo-stale-edge under load). Only a tap on „ins AMS“ gets the explanation.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

/** Run amsPlaceIn without any unit. @param {string} opt second argument as source text @returns {Promise<string[]>} the notices */
async function notices(opt) {
  /** @type {string[]} */
  const shown = [];
  const ctx = vm.createContext({ toast: shown.push.bind(shown), terms: String, api: async () => [], fail: assert.ifError, formOpenModal: assert.fail, byRole: String,
    isAdmin: () => false });
  for (const name of ['async function amsPlaceIn', 'function amsNoneNotice']) vm.runInContext(new RegExp(`^${name}\\([\\s\\S]*?^}`, 'm').exec(source('ams.js'))?.[0] ?? '', ctx);
  await vm.runInContext(`amsPlaceIn({ id: 1 }, ${opt})`, ctx);
  return shown;
}

test('without a unit the app does not offer one by itself, a tap explains what is missing', async () => {
  assert.deepEqual(await notices('{ offered: true }'), []);
  assert.match((await notices('{}')).join(), /angelegt/);
});

// source guard: wiring of the two callers: the silent branch above is run; undo-stale-edge covers the opened roll in the browser
test('both offers of the app are marked as such', () => {
  const text = source('spool-actions.js');
  assert.match(text, /title: 'Angebrochen\. Gleich '[^}]*offered: true/);
  assert.match(text, /SPOOL_AMS_AFTER_CAP = \{[^}]*offered: true/);
});
