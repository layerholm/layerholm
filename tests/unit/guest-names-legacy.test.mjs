// german-all: allow legacy names (a guest page from before the English names sends and reads German field names and words)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestBody, isNewDialect, setGuestDialect } from '../../layerholm/gateway/lib/guest-names.js';
import { legacyRows } from '../../layerholm/gateway/lib/route-aliases.js';

/** Answer of the gateway as a page without the dialect header receives it (the hook of sendJson). */
function oldAnswer(answer) {
  const res = {};
  setGuestDialect({ headers: {} }, res);
  return res.syncAnswer(answer);
}

test('the table of the old names is one to one', () => {
  const rows = legacyRows('field');
  assert.equal(new Set(rows.map((r) => r.old)).size, rows.length);
  assert.equal(new Set(rows.map((r) => r.name)).size, rows.length);
  assert.ok(rows.length >= 70);
});

test('round trip: German to inner and back gives the same body', () => {
  const body = { titel: 'Vase', farben: [{ name: 'Rot', anzahl: 2 }], datei: { datei_id: 'a', groesse: 5 }, vorschlag: { alternativen: [], rueckfrage: false } };
  const inner = guestBody(body);
  assert.equal(inner.title, 'Vase');
  assert.equal(inner.colors[0].quantity, 2);
  assert.equal(inner.file.file_id, 'a');
  assert.equal(inner.follow_up, undefined);
  assert.equal(inner.suggestion.follow_up, false);
  assert.equal(inner.titel, undefined, 'counter-check: the German name is gone after the translation');
  assert.deepEqual(oldAnswer(inner), body, 'a page from before the update gets the German names back');
});

test('the old names of the sender fields and of the state become the inner names', () => {
  assert.deepEqual(guestBody({ von: 'gast', stand: 'x', an: true, tag: 'd' }), { sender: 'gast', state: 'x', enabled: true, day: 'd' });
  assert.deepEqual(oldAnswer({ sender: 'guest', state: 'x', enabled: true, day: 'd' }), { von: 'guest', stand: 'x', an: true, tag: 'd' });
});

test('words of values: a page from before gets the German word, a page of the new dialect never', () => {
  assert.deepEqual(oldAnswer({ status: 'checking', error_code: 'locked' }), { status: 'pruefung', fehler_code: 'gesperrt' });
  assert.deepEqual(oldAnswer({ status: 'checked' }), { status: 'geprueft' });
  assert.deepEqual(oldAnswer({ status: 'rejected' }), { status: 'abgelehnt' });
  assert.deepEqual(oldAnswer({ error_code: 'expired' }), { fehler_code: 'abgelaufen' });
  assert.deepEqual(oldAnswer({ state: 'rejected' }), { stand: 'rejected' }, 'counter-check: only the keys status and error_code carry old words');
});

test('the free map answers keeps its question ids as keys', () => {
  assert.deepEqual(guestBody({ antworten: { titel: 'x', farben: 'y', q1: 'a' } }), { answers: { titel: 'x', farben: 'y', q1: 'a' } });
});

/** Answer of the gateway as a page of the given dialect receives it. @param {string} header value of the header or '' @param {any} answer @returns {any} */
function answerOf(header, answer) {
  const res = {};
  setGuestDialect({ headers: header ? { 'x-guest-dialect': header } : {} }, res);
  return res.syncAnswer(answer);
}

test('three dialects: en2 gets the English words, en (release v2026.12.17, open in a tab) the old words under English names, no header the German names', () => {
  const answer = { error_code: 'locked', status: 'checking', purpose: 'decor', sender: 'workshop' };
  assert.deepEqual(answerOf('en2', answer), { error_code: 'locked', status: 'checking', purpose: 'decor', by: 'workshop' });
  assert.deepEqual(answerOf('en', answer), { error_code: 'gesperrt', status: 'pruefung', purpose: 'deko', by: 'workshop' });
  assert.equal(answerOf('', answer).error_code === undefined, true, 'no header: the field name is German too');
  assert.equal(isNewDialect({ headers: { 'x-guest-dialect': 'en2' } }), true);
});
