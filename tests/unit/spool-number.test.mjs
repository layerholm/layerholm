// Equal spools must stay apart: every list to choose a single spool from names the number that stands on its label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { source, cut } from './browser-source.mjs';
import vm from 'node:vm';

/** The line of a source file that starts like this. */
const line = (file, start) => source(file).split('\n').filter((l) => l.startsWith(start)).join('\n');
const ctx = vm.createContext({ state: { amsUnits: [], printers: [], settings: {} }, printersShown: (l) => l, fmtNum: String, DEFAULT_SPOOL_G: 1000,
  esc: String, feat: () => false, terms: String, spoolDot: () => '', counted: (n) => String(n), LOCATIONS_DELETE_SHOWN: 6,
  stockSpoolTitle: () => 'Acme PLA Rot', locTree: () => [], locationsFreeSlotsHtml: () => '' });
const code = `${line('stock.js', 'const stockSpoolNo')}\n${cut(source('stock.js'), 'function stockRemainingInfo')}
${cut(source('print-form.js'), 'function pfSpoolPlace')}\n${cut(source('print-form.js'), 'function pfSpoolLent')}\n${cut(source('print-form.js'),
  'function pfSpoolWhere')}\n${cut(source('locations-list.js'), 'function locationsDeleteBodyHtml')}`;
vm.runInContext(code, ctx);
/** A roll with these values. */
const spool = (id, rec) => ({ id, status: 'new', location: 'Regal', remaining_g: null, ...rec });

test('lists of spools name the lid number, else the spool number, as on the label', () => {
  assert.equal(ctx.pfSpoolWhere(spool(4)), 'Rolle 4 · Regal · 1000 g');
  assert.equal(ctx.pfSpoolWhere(spool(5, { cap_no: 12 })), 'Deckel 12 · Regal · 1000 g');
  const dialog = ctx.locationsDeleteBodyHtml({ id: 1 }, [spool(4), spool(5, { cap_no: 12 })], '');
  assert.ok(dialog.includes('Rolle 4') && dialog.includes('Deckel 12'), dialog);
});
