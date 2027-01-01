// german-all: allow legacy names (request bodies are still read with the German field names of before)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestBody } from '../../layerholm/gateway/lib/guest-names.js';
import { legacyRows } from '../../layerholm/gateway/lib/route-aliases.js';

test('the table of the old names is one to one', () => {
  const rows = legacyRows('field');
  assert.equal(new Set(rows.map((r) => r.old)).size, rows.length);
  assert.equal(new Set(rows.map((r) => r.name)).size, rows.length);
  assert.ok(rows.length >= 70);
});

test('a body with German names becomes the inner names', () => {
  const body = { titel: 'Vase', farben: [{ name: 'Rot', anzahl: 2 }], datei: { datei_id: 'a', groesse: 5 }, vorschlag: { alternativen: [], rueckfrage: false } };
  const inner = guestBody(body);
  assert.equal(inner.title, 'Vase');
  assert.equal(inner.colors[0].quantity, 2);
  assert.equal(inner.file.file_id, 'a');
  assert.equal(inner.follow_up, undefined);
  assert.equal(inner.suggestion.follow_up, false);
  assert.equal(inner.titel, undefined, 'counter-check: the German name is gone after the translation');
});

test('the old names of the sender fields and of the state become the inner names', () => {
  assert.deepEqual(guestBody({ von: 'gast', stand: 'x', an: true, tag: 'd' }), { sender: 'gast', state: 'x', enabled: true, day: 'd' });
});

test('the free map answers keeps its question ids as keys', () => {
  assert.deepEqual(guestBody({ antworten: { titel: 'x', farben: 'y', q1: 'a' } }), { answers: { titel: 'x', farben: 'y', q1: 'a' } });
});
