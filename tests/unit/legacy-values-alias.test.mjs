// german-all: allow legacy names (tests the old value spellings that the server still accepts)
import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptValue, valuesOfScope } from '../../layerholm/lib/core/legacy-values.js';

test('old spelling becomes the new one, new and unknown values stay', () => {
  assert.equal(acceptValue('label.kind', 'rolle'), 'spool');
  assert.equal(acceptValue('label.kind', 'spool'), 'spool');
  assert.equal(acceptValue('label.kind', 'something'), 'something');
  assert.equal(acceptValue('other.scope', 'rolle'), 'rolle');
  assert.equal(acceptValue('label.kind', 5), 5);
});

test('only addresses of printed labels and Telegram buttons of old messages are still translated', () => {
  const expected = {
    'label.mount': { strebe: 'strut', stange: 'rod', griff: 'handle', flach: 'flat', klemm: 'clip', eigen: 'own' },
    'label.kind': { rolle: 'spool', teil: 'part', fach: 'compartment', deckel: 'lid' },
    'label.side': { rechts: 'right', links: 'left' },
    'label.placement': { buendig: 'flush', mittig: 'centered' },
    'label.fix': { klebe: 'adhesive', schraube: 'screw' },
    'bot.print_result': { gut: 'good', maengel: 'flawed', fehl: 'failed' },
  };
  for (const [scope, pairs] of Object.entries(expected)) {
    assert.deepEqual(Object.fromEntries(valuesOfScope(scope)), pairs, scope);
    for (const [old, name] of Object.entries(pairs)) assert.equal(acceptValue(scope, old), name, `${scope}:${old}`);
  }
});

test('an old value that only our own browser or a script sent stays as it is', () => {
  for (const [scope, old] of [['ams.action', 'zuordnen'], ['print.result', 'fehl'], ['print.sale', 'verkauf'], ['calib.kind', 'rolle'], ['scale.rest.path', 'abbruch'],
    ['hotend.answer', 'lager'], ['printer.track_switch', 'ja'], ['empty.kind', 'verkauft'], ['parts.reason', 'entnommen']]) {
    assert.equal(acceptValue(scope, old), old, `${scope}:${old}`);
  }
});
