// The message to the workshop names what happened (f13c-4): withdrawn before or after the acceptance, answer to a question or a message.
// The gateway page breaks a long title instead of growing wider than the phone (f13c-7). Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP } from '../helpers.mjs';
import { rawWish, wishDatabase } from './wishes-db.helpers.mjs';
import { checkWish } from '../../layerholm/lib/gateway/gateway-wish-form.js';

const REF = 'abcdefghijkl';
import { createWishImport } from '../../layerholm/lib/gateway/gateway-wish-import.js';
import { wishGuestMessage } from '../../layerholm/lib/guests/wish-guest.js';

test('withdrawn: a new wish is not called "already accepted", an accepted one is', () => {
  assert.doesNotMatch(wishGuestMessage('withdrawn_new').text, /schon angenommener/);
  assert.match(wishGuestMessage('withdrawn').text, /angenommen/);
  assert.match(wishGuestMessage('message').text, /hat zu einem Druckwunsch geschrieben/);
  assert.doesNotMatch(wishGuestMessage('message').text, /Rückfrage/);
});

test('long titles break on the gateway page', () => {
  const css = fs.readFileSync(path.join(APP, 'gateway/public/gateway.css'), 'utf8');
  // source guard: the look itself was checked in the browser at 375 and 1280 px
  assert.match(css, /h1 \{[^}]*overflow-wrap: anywhere/);
});

/**
 * A wish from the gateway in the given state of the app, then one change; returns the kinds of the notices of that change.
 * @param {string} status
 * @param {Record<string, any>} change fields of the gateway wish
 * @param {any[]} [messages]
 * @param {boolean} [question] a question of the workshop is open
 * @param {boolean} [arrived] the gateway already has it, so its history lists it in front of the guest's messages
 */
function noticesOf(status, change, messages = [], question = false, arrived = question) {
  const db = wishDatabase(), kinds = /** @type {string[]} */ ([]);
  db.exec('ALTER TABLE wish_messages ADD COLUMN kind TEXT');
  const imp = createWishImport({ db, notify: (kind) => kinds.push(kind), log: console.log });
  imp.adopt(checkWish(rawWish(REF), REF));
  db.prepare('UPDATE wishes SET status = ?').run(status);
  const ask = "INSERT INTO wish_messages (wish_id, sender, text, created_at, kind) SELECT id, 'workshop', '?', '2026-01-01', 'question' FROM wishes";
  const asked = question ? [{ id: 4, sender: 'workshop', text: '?', app_msg_id: Number(db.prepare(ask).run().lastInsertRowid) }] : [];
  kinds.length = 0;
  const next = rawWish(REF, change); // a message alone does not raise rev, a withdrawal does
  imp.adopt(checkWish({ ...next, messages: [...(arrived ? asked : []), ...messages] }, REF));
  return kinds;
}
const said = [{ id: 5, sender: 'guest', text: 'Hallo', at: '2026-01-02T00:00:00.000Z' }];

test('the collected change chooses the message by what happened', () => {
  assert.deepEqual(noticesOf('new', { state: 'withdrawn', rev: 2 }), ['withdrawn_new']);
  assert.deepEqual(noticesOf('changed', { state: 'withdrawn', rev: 2 }), ['withdrawn_new']);
  assert.deepEqual(noticesOf('accepted', { state: 'withdrawn', rev: 2 }), ['withdrawn']);
  assert.deepEqual(noticesOf('new', {}, said), ['message']);
  assert.deepEqual(noticesOf('query', {}, said), ['answer']);
  assert.deepEqual(noticesOf('accepted', {}, said, true), ['answer']);
  assert.deepEqual(noticesOf('accepted', {}, said), ['message']);
  // a question the gateway does not have yet cannot be what the guest answers
  assert.deepEqual(noticesOf('accepted', {}, said, true, false), ['message']);
});
