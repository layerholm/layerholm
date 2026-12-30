// „Wartet auf dich“ and time: „Später erinnern“ ends after a day, and a lent spool is only missing after its return date.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createWaiting } from '../../layerholm/lib/core/waiting.js';
import { WAITING_SOURCES } from '../../layerholm/lib/core/waiting-sources.js';
import { MS_PER_DAY } from '../../layerholm/lib/util/time-units.js';
import { HttpError } from './http-fakes.mjs';

const NOW = Date.parse('2026-12-10T12:00:00Z');
/** The source of lent spools. */
const LENT = WAITING_SOURCES.filter((s) => s.id === 'lent');

/** A list with one spool lent until this day. @param {string} until @returns {{ call: (method: string, parts: string[], body?: object) => Promise<any>, key: () => string[] }} */
function waitingList(until) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE spools (id INTEGER PRIMARY KEY, lent_to TEXT, lent_until TEXT, status TEXT)');
  db.prepare("INSERT INTO spools VALUES (1, 'Kim', ?, 'new')").run(until);
  const stubs = { db, featOn: Boolean.bind(null, true), today: String.bind(null, '2026-12-10'), spoolLabel: String.bind(null, 'PLA') };
  const sources = /** @type {any} */ (stubs);
  let asked = {}, answer;
  /** The body of the request. */
  const readBody = async () => asked;
  /** Keep the answer. @param {unknown} _res @param {number} _status @param {any} body */
  const send = (_res, _status, body) => { answer = body; };
  const list = createWaiting({ HttpError, sources, list: LENT, readBody, send });
  const me = { id: 1, role: 'admin' };
  /** One request to the list. @param {string} method @param {string[]} parts @param {object} [body] */
  const call = async (method, parts, body = {}) => { asked = body; await list.handle({ method, me }, {}, parts); return answer; };
  /** The keys the reader sees. @returns {string[]} */
  const key = () => list.data(me).items.map((i) => i.key);
  return { call, key };
}

test('lent spool: nothing on the return day, an entry from the day after', () => {
  assert.deepEqual(waitingList('2026-12-10').key(), []);
  assert.deepEqual(waitingList('2026-12-09').key(), ['lent:1:2026-12-09']);
});

test('„Später erinnern“: gone for a day, back after it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const list = waitingList('2026-12-09');
  const after = await list.call('POST', ['waiting', 'snooze'], { key: 'lent:1:2026-12-09' });
  assert.equal(after.snoozed, 1);
  t.mock.timers.setTime(NOW + MS_PER_DAY - 1000);
  assert.deepEqual(list.key(), [], 'still away just before the day ends');
  t.mock.timers.setTime(NOW + MS_PER_DAY + 1000);
  assert.deepEqual(list.key(), ['lent:1:2026-12-09'], 'back after a day');
});
