// german-all: allow legacy names (tests the old value spellings that the server still accepts)
import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptValue, valuesOfScope } from '../../layerholm/lib/core/legacy-values.js';

test('old spelling becomes the new one, new and unknown values stay', () => {
  assert.equal(acceptValue('ams.action', 'zuordnen'), 'assign');
  assert.equal(acceptValue('ams.action', 'assign'), 'assign');
  assert.equal(acceptValue('ams.action', 'something'), 'something');
  assert.equal(acceptValue('other.scope', 'zuordnen'), 'zuordnen');
  assert.equal(acceptValue('ams.action', 5), 5);
  assert.ok(valuesOfScope('ams.action').size >= 4);
});

test('every old request value of the package has its new spelling', () => {
  const expected = {
    'ams.action': { bleibt: 'stays', lager: 'stock', leer: 'empty', zuordnen: 'assign' },
    'scale.rest.path': { abbruch: 'cancel', bestaetigen: 'confirm' },
    'label.mount': { strebe: 'strut', stange: 'rod', griff: 'handle', flach: 'flat', klemm: 'clip', eigen: 'own' },
    'label.kind': { rolle: 'spool', teil: 'part', fach: 'compartment', deckel: 'lid' },
    'label.side': { rechts: 'right', links: 'left' },
    'label.placement': { buendig: 'flush', mittig: 'centered' },
    'hotend.answer': { lager: 'stock', defekt: 'defective', entsorgt: 'discarded', spaeter: 'later' },
    'calib.kind': { sorte: 'variety', rolle: 'spool' },
    'print.result': { gut: 'good', maengel: 'flawed', teil: 'partial', fehl: 'failed' },
    'bot.print_result': { gut: 'good', maengel: 'flawed', fehl: 'failed' },
    'print.sale': { verkauf: 'selling' },
    'printer.track_switch': { ja: 'yes', nein: 'no' },
  };
  for (const [scope, pairs] of Object.entries(expected)) {
    assert.deepEqual(Object.fromEntries(valuesOfScope(scope)), pairs, scope);
    for (const [old, name] of Object.entries(pairs)) {
      assert.equal(acceptValue(scope, old), name, `${scope}:${old}`);
      assert.equal(acceptValue(scope, name), name, `${scope}:${name} stays`);
    }
  }
});

test('an old value of another scope is not touched', () => {
  assert.equal(acceptValue('label.side', 'lager'), 'lager');
  assert.equal(acceptValue('hotend.answer', 'rechts'), 'rechts');
});
