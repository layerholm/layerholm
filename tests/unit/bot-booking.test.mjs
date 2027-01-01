// Which sentences are a booking by chat, and who may book (lib/bot/bot-booking-text.js, bot-booking.js). Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBooking } from '../../layerholm/lib/bot/bot-booking-text.js';
import { createBotBooking, mayBook } from '../../layerholm/lib/bot/bot-booking.js';

test('sentences that book', () => {
  for (const [text, grams, words, id] of /** @type {[string, number, string, number?][]} */ ([
    ['40 g vom schwarzen PLA', 40, 'schwarzen PLA'], ['40g vom PLA', 40, 'PLA'], ['verbrauch 40 schwarz pla', 40, 'schwarz pla'],
    ['Verbrauch: 12,5 g schwarz pla.', 12.5, 'schwarz pla'], ['ich habe 40 g vom PLA verbraucht', 40, 'PLA'], ['buche 0,25 kg pla', 250, 'pla'],
    ['verbrauch 1.250 g pla', 1250, 'pla'], ['verbrauch schwarz pla 40 g', 40, 'schwarz pla'], ['verbrauch 40 rolle 12', 40, '', 12],
    ['40 g von der Rolle #12', 40, '', 12], ['#12 40 g', 40, '', 12],
  ])) {
    const read = /** @type {any} */ (readBooking(text));
    assert.deepEqual([read?.grams, read?.words.join(' '), read?.id], [grams, words, id ?? null], text);
  }
  assert.equal(/** @type {any} */ (readBooking('40 g von deckel 3')).cap, 3);
});

test('sentences that stay what they were', () => {
  for (const text of ['petg schwarz', 'wie viel schwarzes PLA habe ich?', 'Reicht 40 g vom PLA?', '40 grün', 'PLA 1.75', 'verbrauch', 'verbrauch letzten Monat',
    'rolle 12', 'deckel 3', '40 pla', 'Bestellung 40 g\nzweite Zeile']) assert.equal(readBooking(text), null, text);
});

test('a booking that cannot be done says why', () => {
  for (const [text, why] of [['verbrauch -5 pla', 'negative'], ['0 g vom pla', 'zero'], ['verbrauch 9999999 pla', 'huge'], ['verbrauch 1,2,3 pla', 'unclear'],
    ['rolle 12 verbraucht', 'unclear'], ['40 g vom schwarzen und 20 g vom weißen', 'several']]) assert.deepEqual(readBooking(text), { error: why }, text);
});

test('only the owner in their own chat may book', () => {
  const cfg = { tg_chat: '42', tg_group: '-100' };
  assert.equal(mayBook(cfg, '42', { id: 42 }), true);
  assert.equal(mayBook(cfg, '42', { id: 7 }), false);
  assert.equal(mayBook(cfg, '-100', { id: 42 }), false);
  assert.equal(mayBook({ tg_chat: '-100' }, '-100', { id: 7 }), false);
});

test('a lent spool says so before it is booked', async (t) => {
  const sent = /** @type {any[]} */ ([]);
  t.mock.method(globalThis, 'fetch', async (/** @type {any} */ _url, /** @type {any} */ options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({ ok: true, result: {} });
  });
  const spool = { id: 3, material: 'PLA', color: 'Rot', location: 'Regal', lent_to: 'Kim' };
  const booking = createBotBooking(/** @type {any} */ ({ findSpools: () => [spool], featureOn: () => true,
    data: { spools: () => [spool], rest: () => 500, bookSpool: () => [] } }));
  await booking.message({ tg_chat: '42', tg_token: 'x' }, { chat: { id: 42 }, from: { id: 42 } }, 'verbrauch 40 rolle 3');
  assert.match(sent[0]?.text, /📍 verliehen an Kim · Regal/);
});
