// Small traps in forms: late answers after closing, a new project without „abgeschlossen“, the plate that comes with the app, what a print booked.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut, loadScripts } from './browser-source.mjs';

test('a preview that arrives after the form was left writes nowhere', async () => {
  const preview = cut(source('print-form.js'), 'async function pfPreview');
  for (const answer of [async () => ({ part_items: [] }), async () => { throw new Error('offline'); }]) {
    const run = new Function('api', 'pfCollect', 'pfDrawParts', 'pfCostHtml', '$', 'esc', `${preview} return pfPreview;`)(answer, () => ({}), () => {}, () => '',
      () => null, String);
    await run({});
  }
});

test('a new project is not offered as „abgeschlossen“, an existing one is', () => {
  const page = loadScripts(['projects.js'], { ROUTES: {}, esc: String, feat: () => false, viewerOnly: () => false, featSlim: () => true, projectBoardCheckHtml: () => '',
    featUsageKind: () => 'personal', state: { settings: {} }, fmtEur: String, slipProjectButtonHtml: () => '', prodpBoxHtml: () => '', UNPRICED_BOOKED: () => '',
      unpricedSpoolsHtml: () => '' });
  assert.doesNotMatch(page.projectFormHtml({}, [], true), /name="closed"/);
  assert.match(page.projectFormHtml({ id: 1 }, [], false), /name="closed"/);
});

test('the plate that comes with the app is told apart by its surface; a saved print says that filament was taken', () => {
  const page = loadScripts(['print-form.js'], { ROUTES: {} });
  const name = vm.runInContext('pfPlateName', page), booked = vm.runInContext('pfBookedText', page);
  assert.equal(name({ name: 'Druckplatte', surface: 'Textured PEI' }), 'Druckplatte · Textured PEI');
  assert.equal(name({ name: 'Glatt', surface: 'PEI' }), 'Glatt');
  assert.equal(booked({ items: [{ grams: 25 }] }), ' · Filament abgebucht');
  assert.equal(booked({ items: [] }), '');
});
