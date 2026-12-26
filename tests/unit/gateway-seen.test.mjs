// Audit run 14 (p14b): the pieces behind tests/gateway-seen-test.mjs. An answered follow-up question shows as answered in the gateway at once, the
// app names a self-deletion to the workshop without names, and the mark of a wish changes with everything the card shows. Each with a counter-check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { guestVisibility } from '../../layerholm/gateway/lib/wish-data.js';
import { createGatewayGuestDeleter } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { guestAccess, wishMark } from '../../layerholm/lib/guests/wish-seen.js';

/** Row of the gateway as the guest view reads it. */
const row = (extra) => ({ ref: 'r', title: 'Vase', colors: '[]', quantity: 1, state: 'query', parts_done: 0, parts_total: 1, unread: 0, created_at: 1,
  rev: 3, app_rev: 3, last_by: 'workshop', last_time: 1, last_kind: 'question', ...extra });

test('after the answer the guest reads "Antwort gesendet", before it the question of the workshop', () => {
  const asked = guestVisibility(row({}), 10);
  assert.deepEqual([asked.state, asked.state_text, asked.answered, asked.answer_expected], ['query', 'Rückfrage der Werkstatt', undefined, true]);
  const answered = guestVisibility(row({ last_by: 'guest', last_kind: null }), 10);
  assert.deepEqual([answered.state, answered.state_text, answered.answered], ['query', 'Antwort gesendet', true]);
  assert.equal(guestVisibility(row({ rev: 4 }), 10).state_text, 'Antwort gesendet', 'a changed wish is an answer too');
  assert.equal(guestVisibility(row({ state: 'accepted', last_by: 'guest' }), 10).state_text, 'Angenommen');
});

/** App database with one guest and the wishes in the given states. */
function appDb(states) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT); CREATE TABLE sessions (user_id INTEGER);'
    + ' CREATE TABLE gateway_guests (user_id INTEGER, expires_at INTEGER, permanent INTEGER);'
    + " CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, status TEXT, title TEXT); INSERT INTO users VALUES (1, 'Annegret', 'guest')");
  for (const status of states) db.prepare("INSERT INTO wishes (user_id, status, title) VALUES (1, ?, 'Geheimdose')").run(status);
  return db;
}

/** Messages of the workshop after the gateway reported the deletion of the guest. */
function announced(states, deletion = {}, settings = {}) {
  const messages = /** @type {string[]} */ ([]);
  /** The settings of the app. */
  const getSettings = () => settings;
  /** Run without a real transaction. */
  const transaction = (fn) => fn();
  /** The app part of the guest removal is not under test. */
  const guestRemove = () => {};
  /** Keep the message. */
  const announce = (text) => { messages.push(text); };
  const remove = createGatewayGuestDeleter({ db: appDb(states), getSettings, transaction, guestRemove, announce });
  remove({ extId: 1, name: 'Annegret', ...deletion });
  return messages;
}

test('a self-deletion is named to the workshop with the number of lost accepted wishes, without name or wish', () => {
  const [one] = announced(['accepted', 'new', 'collected']);
  assert.match(one, /1 angenommener Wunsch weggefallen/);
  const [two] = announced(['accepted', 'printed']);
  assert.match(two, /sind 2 angenommene Wünsche weggefallen/);
  assert.doesNotMatch(one + two, /Annegret|Geheimdose/);
  assert.equal(announced(['new'])[0], 'Ein Gast hat sein Konto gelöscht. Offene angenommene Wünsche gab es keine.'); // neutral: the workshop does not know the guest's gender
  assert.match(announced(['accepted'], {}, { gateway_guest_delete: 0 })[0], /bleiben die Daten/);
});

test('no message for an expired account or an unknown one', () => {
  assert.deepEqual(announced(['accepted'], { kind: 'expired' }), []);
  assert.deepEqual(announced(['accepted'], { name: 'Somebody else' }), []);
});

test('the mark changes with each thing the card shows; a blocked or expired guest is named', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT); CREATE TABLE gateway_guests (user_id INTEGER, status TEXT,'
    + " expires_at INTEGER, permanent INTEGER); INSERT INTO gateway_guests VALUES (1, 'blocked', NULL, 1), (2, 'active', 5, 0), (3, 'active', 5, 1)");
  const wish = { id: 1, status: 'changed', title: 'Vase', note: 'a', qty: 1 };
  const mark = wishMark(db, wish);
  assert.equal(wishMark(db, { ...wish, seen: 1, updated_at: 'later' }), mark, 'what the card does not show keeps the mark');
  for (const change of [{ note: 'b' }, { qty: 2 }, { status: 'new' }, { wanted_by: '2027-01-01' }]) assert.notEqual(wishMark(db, { ...wish, ...change }), mark);
  db.exec("INSERT INTO wish_messages (wish_id, sender) VALUES (1, 'workshop')");
  assert.equal(wishMark(db, wish), mark);
  db.exec("INSERT INTO wish_messages (wish_id, sender) VALUES (1, 'guest')");
  assert.notEqual(wishMark(db, wish), mark);
  assert.deepEqual([1, 2, 3, 4].map((id) => guestAccess(db, id)), ['blocked', 'expired', null, null]);
});
