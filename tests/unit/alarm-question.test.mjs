// The page asks before it switches something on during a smoke alarm and sends the request again with the answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

/** The question of the page with a stand-in for the answer and the sending. @param {boolean} yes @param {any[]} sent */
const ask = (yes, sent) => vm.runInNewContext(`${cut(source('basics.js'), 'async function apiDespiteAlarm')}; apiDespiteAlarm`,
  /** Stand-ins for what the page offers. */
  { confirm: () => yes, api: async (...args) => { sent.push(args); return 'done'; } });

test('yes sends again with the permission, no sends nothing', async () => {
  const sent = [];
  assert.equal(await ask(true, sent)('POST', 'safety/dryer', { hours: 1 }, new Error('?')), 'done');
  assert.equal(sent[0][2].despite_alarm, true);
  assert.equal(sent[0][2].hours, 1);
  await assert.rejects(ask(false, sent)('POST', 'safety/dryer', {}, new Error('?')), /Nicht eingeschaltet/);
  assert.equal(sent.length, 1);
});
