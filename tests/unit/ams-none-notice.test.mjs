// „Ins AMS legen“ without a unit: the notice says so in the singular and leads to creating one, then back to the spool.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

/** The notices a roll without a unit gets. @param {boolean} admin @returns {Promise<any[]>} */
async function notices(admin) {
  const seen = [], opened = [];
  const page = loadScripts(['ams.js'], {
    /** What the page script expects from its page. */
    ROUTES: {}, window: { addEventListener: () => {} }, document: { addEventListener: () => {} }, store: { get: () => null }, printersShown: (p) => p, byRole: (a,
      b) => (admin ? a : b), isAdmin: () => admin, terms: (t) => t.replace(/keine Mehrfarb-Einheit\b/, 'kein AMS').replace('Mehrfarb-Einheit', 'AMS'),
    toast: (m) => seen.push({ text: m }), actionToast: (text, label, run) => seen.push({ text, label, run }),
    api: async (m, path) => (path === 'ams' || path === 'ams_units' ? [] : [{ id: 1, active: 1 }]),
    prnSetEditAmsUnit: (u, printers, units, after) => opened.push(after),
  });
  await page.amsPlaceIn({ id: 5 });
  if (seen[0]?.run) await seen[0].run();
  return [seen, opened];
}

test('an admin gets the button, the dialog comes with the way back', async () => {
  const [seen, opened] = await notices(true);
  assert.equal(seen[0].text, 'Noch kein AMS angelegt');
  assert.equal(seen[0].label, 'AMS anlegen');
  assert.equal(typeof opened[0], 'function');
});

test('others are told who can', async () => {
  const [seen] = await notices(false);
  assert.equal(seen[0].text, 'Noch kein AMS angelegt. Das macht ein Admin');
});
