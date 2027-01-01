// german-all: allow legacy names (sends the old words of earlier versions and checks that they are refused or ignored)
// Old request words that only our own browser or an old script sent are no longer translated: nothing is booked or opened by guessing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessCheck, choiceName } from '../../layerholm/lib/gateway/gateway-access.js';
import { logCount } from '../../layerholm/lib/gateway/gateway-guests.js';
import { strictChoice } from '../../layerholm/lib/core/input-values.js';
import { HttpError } from './http-fakes.mjs';

test('protection level: only the current names are accepted', () => {
  for (const old of ['aus', 'zwei_faktor', 'starkes_kennwort', 'keine']) assert.equal(choiceName(old), null, old);
  assert.throws(() => accessCheck({ choice: 'starkes_kennwort', confirmed: true }, 'two_factor', HttpError), (e) => e.status === 400);
  assert.equal(accessCheck({ choice: 'strong_password', confirmed: true }, 'two_factor', HttpError).choice, 'strong_password');
});

test('deletion log: the old query parameter no longer asks for all entries', () => {
  assert.equal(logCount('/api/gateway/deletion-log?alle=1'), 100);
  assert.equal(logCount('/api/gateway/deletion-log?all=1'), 500);
});

test('a choice takes its own words, leaves empty empty and refuses the rest instead of guessing', () => {
  for (const empty of [undefined, null, '']) assert.equal(strictChoice(empty, ['nas', 'own'], 'Ziel'), '');
  assert.equal(strictChoice('own', ['nas', 'own'], 'Ziel'), 'own');
  for (const wrong of ['mine', 'Own', 1, true, ['own'], {}]) {
    assert.throws(() => strictChoice(wrong, ['nas', 'own'], 'Ziel'), (e) => e.status === 400 && /^Ziel: /.test(e.message));
  }
});
