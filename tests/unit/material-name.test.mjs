// Brand names in front of the kind of plastic: „PolyTerra PLA“ is PLA for every comparison of a spool with a print file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { brandOfKind } from '../../layerholm/lib/util/material-name.js';
import { colorAlarmMatches } from '../../layerholm/lib/inventory/color-alarms.js';
import { colorGroup } from '../../layerholm/lib/inventory/color-rules.js';
import { createPrintFiles } from '../../layerholm/lib/printing/print-files.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';

test('brand in front of the kind: same plastic, but no fibre, no support material and no part of a word', () => {
  for (const [material, kind] of [['PolyTerra PLA', 'PLA'], ['Hyper PLA', 'pla'], ['HF PETG', 'PETG'], ['Hyper PLA-CF', 'PLA-CF'], ['PolyLite PLA+', 'PLA'],
    ['Matte PLA Pro', 'PLA']]) {
    assert.equal(brandOfKind(material, kind), true, `${material} is ${kind}`);
  }
  for (const [material, kind] of [['Hyper PLA-CF', 'PLA'], ['Hyper PLA GF', 'PLA'], ['Support for PLA', 'PLA'], ['Stützmaterial PLA', 'PLA'], ['Super PETG', 'PET'],
    ['HTPLA', 'PLA'],
    ['PolyTerra PLA', 'PETG'], ['', 'PLA'], ['PolyTerra PLA', ''], ['PolyTerra PLA', '(']]) {
    assert.equal(brandOfKind(material, kind), false, `${material} is not ${kind}`);
  }
});

test('print file with PLA: the loaded „PolyTerra PLA“ of the right colour is the suggestion, a PETG is not', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec("INSERT INTO printers (id, name, model) VALUES (1, 'P1S', 'P1S'); INSERT INTO ams_units (id, name, type, slots, printer_id) VALUES (900, 'AMS', 'AMS', 4, 1)");
  const add = db.prepare(`INSERT INTO spools (id, manufacturer, material, color, color_hex, status, weight_g, ams_unit_id, ams_slot)
    VALUES (?, 'Polymaker', ?, 'Forest Green', '#2f5d3a', 'opened', 1000, 900, ?)`);
  add.run(1, 'PETG', 1); add.run(2, 'PolyTerra PLA', 2);
  /** @type {any} */
  const core = { db, HttpError, PRINTFILES_DIR: '.', storage: {}, norm: (/** @type {any} */ s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
    effRemaining: () => 800, spoolLabel: (/** @type {any} */ s) => s.material,
    late: { featOn: () => false, mainPrinterId: () => 1, printerConfig: () => ({ model: 'P1S' }), runtimes: () => new Map() } };
  createPrintFiles(core);
  const [filament] = core.suggestFor({ filaments: [{ id: 1, type: 'PLA', color: '#2f5d3a', used_g: 40, vendor: 'Generic', profile: 'Generic PLA' }] }, 1).filaments;
  assert.equal(filament.best, 2);
});

test('colour alarm for PLA counts „PolyTerra PLA“, but not its carbon fibre version', () => {
  /** @type {any} */
  const alarm = { material: 'PLA', color: colorGroup('#000000', ''), unit: 'g', min: 500 };
  const black = { color: '', color_hex: '#000000' };
  assert.equal(colorAlarmMatches(alarm, /** @type {any} */ ({ ...black, material: 'PLA' })), true);
  assert.equal(colorAlarmMatches(alarm, /** @type {any} */ ({ ...black, material: 'PolyTerra PLA' })), true);
  assert.equal(colorAlarmMatches(alarm, /** @type {any} */ ({ ...black, material: 'Hyper PLA-CF' })), false);
});
