// Offer releases (lib/billing/offer-release.js) with an own clock: an expired offer cannot be accepted, the day it is valid until still can.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createOfferRelease } from '../../layerholm/lib/billing/offer-release.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

test('an offer is accepted up to the day it is valid until, not after', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE project_offers (id INTEGER PRIMARY KEY, project_id INTEGER, version INTEGER, released_at TEXT, valid_until TEXT, total REAL,
    doc TEXT, state TEXT, answered_at TEXT, answer_name TEXT, answer_message TEXT, seen_at TEXT)`);
  let day = '2027-03-01';
  const notes = [];
  const offers = createOfferRelease({ db: /** @type {any} */ (db), HttpError, today: () => day,
    offerOf: () => ({ lines: [{ text: 'Ring', sub: '', qty: 1, total: 10 }], net: 10, total: 10, vat: 0, tax_mode: 'E', valid_until: '2027-03-31' }),
    notify: (...a) => notes.push(a) });
  const project = { id: 1, price_agreed: 10 };
  offers.release(project);
  day = '2027-04-01';
  assert.equal(offers.publicOffer(project)?.expired, true);
  assert.throws(() => offers.answer(project, { version: 1, accept: true, name: 'A' }), /abgelaufen/);
  day = '2027-03-31';
  offers.answer(project, { version: 1, accept: true, name: 'A' });
  offers.answer(project, { version: 1, accept: true, name: 'A' });
  assert.equal(offers.publicOffer(project)?.state, 'accepted');
  assert.equal(notes.length, 1, 'one message for one acceptance');
  assert.doesNotMatch(JSON.stringify(notes), /10|Ring|"A"/, 'no amount and no name in the message');
});
