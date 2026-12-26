// The board shows its operating hint; a print aborted at an unknown point leaves the grams empty.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

test('the board says how to move and open a card, per device', () => {
  for (const [mode, sentence] of [['pc', 'Karte in eine andere Spalte ziehen, um den Stand zu ändern · anklicken zum Öffnen'],
    ['phone', 'Karte antippen: öffnen oder verschieben']]) {
    const ctx = vm.createContext({ deviceMode: () => mode, viewerOnly: () => false, salesBoardColumnHtml: () => '' });
    vm.runInContext(`${cut(source('sales.js'), 'function salesBoardBoardHtml')}\nglobalThis.f = salesBoardBoardHtml;`, ctx);
    assert.ok(ctx.f({ stages: [] }, []).includes(`>${sentence}</p>`), mode);
  }
});

test('"Nur ansehen": the board promises no moving', () => {
  const ctx = vm.createContext({ deviceMode: () => 'phone', viewerOnly: () => true, salesBoardColumnHtml: () => '' });
  vm.runInContext(`${cut(source('sales.js'), 'function salesBoardBoardHtml')}\nglobalThis.f = salesBoardBoardHtml;`, ctx);
  assert.ok(ctx.f({ stages: [] }, []).includes('>Karte antippen: öffnen</p>'));
});

test('aborted at an unknown point: no grams, never 0; at a known point: the share', () => {
  const ctx = vm.createContext({ printerPlatesForPrinter: () => [], localIsoDate: () => '2026-12-20', today: () => '2026-12-25' });
  const src = source('print-form.js');
  const from = src.indexOf('function pfCreateContext'), to = src.indexOf('* Selection per filament');
  vm.runInContext(`${src.slice(from, src.lastIndexOf('/**', to))}\nglobalThis.f = pfCreateContext;`, ctx);
  const plate = { name: 'x', duration_s: 1, plate_id: 1, hotend_ids: [], filaments: [{ used_g: 50 }] };
  /** Grams the form starts with for a print stopped at this percentage. */
  const grams = (percent) => ctx.f('save', { plate, job: { state: 'FAILED', percent, started_at: 0 } }, { spools: [], hotends: [], plates: [], projects: [] }).pf.items[0].grams;
  assert.deepEqual([grams(null), grams(undefined), grams(40), grams(0)], ['', '', 20, 0]);
});
