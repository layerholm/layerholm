// german-all: allow legacy names (old protection levels and guest actions in requests stay valid through the alias table)
// Unit test: old German level and action names are accepted in requests and mapped to the current names; anything else is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessCheck, choiceName } from '../../layerholm/lib/gateway/gateway-access.js';
import { actionName } from '../../layerholm/lib/gateway/gateway-guests.js';
import { HttpError } from './http-fakes.mjs';

test('Schutzstufe: alte und neue Namen werden angenommen und zu den neuen', () => {
  assert.equal(choiceName('aus'), 'off');
  assert.equal(choiceName('zwei_faktor'), 'two_factor');
  assert.equal(choiceName('starkes_kennwort'), 'strong_password');
  for (const now of ['off', 'two_factor', 'strong_password']) assert.equal(choiceName(now), now);
  assert.equal(accessCheck({ choice: 'starkes_kennwort', confirmed: true }, 'two_factor', HttpError).choice, 'strong_password');
});

test('Schutzstufe: Gegenprobe, unbekannte Werte und die Stufe „keine“ bleiben abgelehnt', () => {
  for (const bad of ['keine', 'an', '', 1, null, ['aus']]) assert.equal(choiceName(bad), null, String(bad));
  assert.throws(() => accessCheck({ choice: 'keine', confirmed: true }, null, HttpError), (e) => e.status === 400);
});

test('Aktion eines Gasts: alte Namen werden zu den neuen, Unbekanntes bleibt unverändert', () => {
  const pairs = { sperren: 'block', freigeben: 'release', verlaengern: 'extend', dauerhaft: 'permanent', befristen: 'limit' };
  for (const [old, now] of Object.entries(pairs)) { assert.equal(actionName(old), now); assert.equal(actionName(now), now); }
  assert.equal(actionName('quatsch'), 'quatsch', 'Gegenprobe: der Aufrufer lehnt es ab');
});
