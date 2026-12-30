// The daily reminder for things nobody picked up: at ten o'clock, one key per matter and „Später erinnern“, no names. Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { HttpError } from './http-fakes.mjs';

/** What the module hands on when its hourly check runs at the given time. @param {import('node:test').TestContext} t @param {string} time */
function sentAt(t, time) {
  const sent = [], checks = [];
  /** Keeps the check instead of starting a timer. @param {() => void} run */
  const keep = (run) => { checks.push(run); return { unref: () => {} }; };
  t.mock.method(globalThis, 'setInterval', keep);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(time) });
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  const notifications = createNotifications(/** @type {any} */ ({ db, HttpError, getSettings: () => ({}), featOn: (key) => key === 'pickup_reminder',
    getInterface: () => null, eventFromNotify: (type, key, msg) => sent.push({ type, key, ...msg }) }));
  const due = [{ key: 'wish:3', kind: 'wish', title: 'Vase für Kim', waited: 9, later: null }, { key: 'project:4', kind: 'project', title: 'Regal', waited: 20,
    later: '2026-12-20T08:00:00.000Z' }];
  notifications.startDailyReminders({ dunning: {}, stockTools: {}, assist: {}, pickupDue: () => due });
  checks.at(-1)();
  db.close();
  return sent;
}

test('pickup reminder: at ten o’clock, once per matter, without names', (t) => {
  const sent = sentAt(t, '2026-12-28T10:05:00+01:00');
  assert.deepEqual(sent.map((m) => [m.type, m.key, m.hash]),
    [['pickup', 'pickup:wish:3:', '#wishes'], ['pickup', 'pickup:project:4:2026-12-20T08:00:00.000Z', '#projects']]);
  assert.equal(sent[0].text, 'Ein Druckwunsch ist seit 9 Tagen fertig und noch da. Welcher, steht in der App.');
  assert.doesNotMatch(JSON.stringify(sent), /Kim|Regal/);
});

test('pickup reminder: nothing at another hour', (t) => {
  assert.equal(sentAt(t, '2026-12-28T14:05:00+01:00').length, 0);
});
