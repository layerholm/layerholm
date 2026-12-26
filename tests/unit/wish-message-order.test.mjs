// The app sorts a wish's history by time: a guest message counts from when the guest wrote it, not from when the app fetched it, and it never
// moves above a workshop message that stood before it in the gateway, whatever the two clocks say. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rawWish, wishDatabase } from './wishes-db.helpers.mjs';
import { checkWish } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { createWishImport } from '../../layerholm/lib/gateway/gateway-wish-import.js';
import { historyFrom, messageSave } from '../../layerholm/lib/guests/wish-history.js';

const REF = 'abcdefghijkl';
/** Discard. @returns {void} */
function nothing() { /* this check does not need it */ }
/** Seconds of an ISO time. @param {string} iso @returns {number} */
const sec = (iso) => Date.parse(iso) / 1000;

/**
 * The workshop asked at 10:00 (app time), then the app fetches the gateway history.
 * @param {any[]} messages history as /sync/wish delivers it, in the order of the gateway
 * @param {number} [ahead] seconds the clock of the gateway is ahead
 * @returns {string[]} texts in the order the app shows them
 */
function shown(messages, ahead = 0) {
  const db = wishDatabase();
  db.exec('ALTER TABLE wish_messages ADD COLUMN kind TEXT');
  const imp = createWishImport({ db, notify: nothing, log: nothing, clockOffset: () => ahead });
  imp.adopt(checkWish(rawWish(REF), REF));
  const wish = db.prepare('SELECT * FROM wishes').get();
  messageSave(db, wish.id, 'workshop', 'Frage', '2026-01-02T10:00:00.000Z');
  imp.adopt(checkWish({ ...rawWish(REF), messages }, REF));
  return historyFrom(db, wish, 'Werkstatt').map((m) => m.text);
}
/** Guest message of the gateway. @param {number} id @param {string|null} at ISO time @param {string} [text] @returns {Record<string, any>} */
const guest = (id, at, text = 'Gast') => ({ id, sender: 'guest', text, created_at: at && sec(at) });
/** The question as the gateway stores it. @param {number} id @returns {Record<string, any>} */
const question = (id) => ({ id, sender: 'workshop', text: 'Frage', app_msg_id: 1, created_at: sec('2026-01-02T10:01:00Z') });

test('a message written before the question stays above it although it arrives later', () => {
  assert.deepEqual(shown([guest(1, '2026-01-02T09:00:00Z'), question(2)]), ['Gast', 'Frage']);
});

test('a message below the question in the gateway stays below it even with a gateway clock that is behind', () => {
  assert.deepEqual(shown([question(1), guest(2, '2026-01-02T09:58:00Z')]), ['Frage', 'Gast']);
});

test('without a usable time the message counts from now, a time in the future too', () => {
  for (const at of [null, '2999-01-01T00:00:00Z']) assert.deepEqual(shown([guest(1, at)]), ['Frage', 'Gast']);
  assert.equal(checkWish({ ...rawWish(REF), messages: [{ id: 1, sender: 'guest', text: 'x', created_at: 1e20 }] }, REF).messages[0].at, null);
});

test('the time of the gateway is converted to the clock of the app', () => {
  // the gateway is 600 s ahead: its 10:05 is 09:55 here, before the question of 10:00
  assert.deepEqual(shown([guest(1, '2026-01-02T10:05:00Z'), question(2)], 600), ['Gast', 'Frage']);
});

/**
 * The workshop asked a question; the app then fetches this history.
 * @param {any[]} messages
 * @returns {string[]} kinds of the notifications
 */
function notified(messages) {
  const db = wishDatabase();
  db.exec('ALTER TABLE wish_messages ADD COLUMN kind TEXT');
  /** @type {string[]} */
  const kinds = [];
  const imp = createWishImport({ db, notify: (kind) => kinds.push(kind), log: nothing });
  imp.adopt(checkWish(rawWish(REF), REF));
  db.exec("UPDATE wishes SET status = 'accepted'");
  messageSave(db, db.prepare('SELECT id FROM wishes').get().id, 'workshop', 'Frage', '2026-01-02T10:00:00.000Z', 'question');
  for (const n of messages) imp.adopt(checkWish({ ...rawWish(REF), messages: n }, REF));
  return kinds.slice(1);
}

test('a message that reached the gateway before the question is no answer, the next one is', () => {
  const early = guest(1, '2026-01-02T09:59:00Z'), reply = guest(3, '2026-01-02T10:02:00Z', 'okay');
  assert.deepEqual(notified([[early, question(2)], [question(2), early, reply]]), ['message', 'answer']);
  assert.deepEqual(notified([[question(2), early]]), ['message'], 'it stands below the question, but came first');
});
