// The gateway places a workshop message where it was written (written_at), bounded so that it never lies in the future or above a message the app
// already knew. Who may write and whether an answer is expected go by arrival, not by the shown order. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';
import { createMessages } from '../../layerholm/gateway/lib/wish-messages.js';
import { detailVisibility, getOwn } from '../../layerholm/gateway/lib/wish-data.js';

const REF = 'abcdefghijkl';
const NOW = 2_000_000;

/** A gateway database with one accepted wish; `clock.now` is the time of the gateway. */
function gateway() {
  const db = openDb(':memory:');
  db.exec(`INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES ('k', 7, 'Anna', 'anna', 'x', 1);
    INSERT INTO wishes (ref, account_id, title, colors, quantity, state, rev, app_rev, parts_done, parts_total, created_at, updated_at)
    VALUES ('${REF}', 'k', 'Vase', '[]', 1, 'accepted', 1, 1, 0, 0, 1, 1)`);
  const clock = { now: NOW };
  /** Time of the gateway. @returns {number} */
  const nowSec = () => clock.now;
  const sync = createWishSync({ db, nowSec });
  const guest = createMessages({ db, nowSec });
  return { db, clock,
    say: (/** @type {string} */ text) => guest.post({ kid: 'k' }, REF, { text }).id,
    workshop: (/** @type {string} */ text, /** @type {number} */ appId, /** @type {object} */ more = {}) => sync.state({ ref: REF,
      message: { text, app_msg_id: appId, ...more } }),
    view: () => detailVisibility(db, getOwn(db, 'k', REF), clock.now),
    shown: () => detailVisibility(db, getOwn(db, 'k', REF), clock.now).messages.map((m) => m.text),
    listed: () => /** @type {any} */ (sync.read(new URL(`http://x/sync/wish?ref=${REF}`))).messages.map((/** @type {any} */ m) => m.text) };
}

test('a question written before the guest message stands above it, for guest and app; the guest can still answer', () => {
  const g = gateway();
  g.say('Gast');
  g.clock.now += 100;
  g.workshop('Frage', 5, { written_at: NOW - 50, kind: 'question' });
  assert.deepEqual(g.shown(), ['Frage', 'Gast']);
  assert.deepEqual(g.listed(), ['Frage', 'Gast']);
  const v = g.view();
  assert.equal(v.answer_expected, true, 'the guest wrote without having seen the question');
  assert.equal(v.can_write, true);
});

test('written_at never lies in the future', () => {
  const g = gateway();
  g.workshop('Frage', 5, { written_at: NOW + 999 });
  assert.equal(Number(g.db.prepare('SELECT created_at AS t FROM messages').get().t), NOW);
});

test('never above the guest message the app already had (after_id) or an earlier workshop message', () => {
  const g = gateway();
  const known = g.say('known');
  g.workshop('first', 5, { written_at: NOW - 500, after_id: known });
  g.workshop('second', 6, { written_at: NOW - 900 });
  assert.deepEqual(g.shown(), ['known', 'first', 'second']);
});

test('without written_at (an older app) the message stands at its arrival, also after the clock was set back', () => {
  const g = gateway();
  g.say('Gast');
  g.clock.now -= 1000;
  g.workshop('Frage', 5);
  g.say('noch eins');
  assert.deepEqual(g.shown(), ['Gast', 'Frage', 'noch eins']);
});

test('a repeated send does not add the message again, with or without the new fields', () => {
  const g = gateway();
  g.workshop('Frage', 5, { written_at: NOW });
  g.workshop('Frage', 5);
  assert.deepEqual(g.shown(), ['Frage']);
});

test('unusable values are refused', () => {
  const g = gateway();
  for (const more of [{ written_at: -1 }, { written_at: 1.5 }, { after_id: 'x' }]) assert.throws(() => g.workshop('x', 5, more), { status: 400 });
});
