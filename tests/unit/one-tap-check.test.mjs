// The check before a one-tap button writes must never stand in the way of booking offline, and it asks only about a change.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

/** Nothing to show or redraw here. */
const nothing = () => undefined;
/** formChangesTap of form-changes.js with a page that is online or offline. @param {boolean} offline @returns {{ tap: Function, asked: string[] }} */
function page(offline) {
  const asked = [], code = source('form-changes.js');
  /** Answer "no". @param {string} question */
  const confirm = (question) => { asked.push(question); return false; };
  const ctx = vm.createContext({ offlineSince: offline ? '2026-12-26T10:00:00' : null, toast: nothing, confirm, document: { addEventListener: nothing } });
  vm.runInContext(`${code}\nglobalThis.tap = formChangesTap;`, ctx);
  return { tap: ctx.tap, asked };
}
const SEEN = { id: 1, status: 'opened' };
/** One line when the status differs. @param {any} seen @param {any} now @returns {string[]} */
const lines = (seen, now) => (seen.status === now.status ? [] : [now.status]);
/** Run the check against a server that gives `load`. @param {boolean} offline @param {() => Promise<any>} load */
async function run(offline, load) {
  const { tap, asked } = page(offline);
  return { got: await tap(SEEN, { load, lines, redraw: nothing }), asked };
}

test('unchanged record: goes on without a question', async () => {
  const { got, asked } = await run(false, async () => ({ id: 1, status: 'opened' }));
  assert.deepEqual([got.status, asked.length], ['opened', 0]);
});

test('changed record: asks, "no" writes nothing', async () => {
  const { got, asked } = await run(false, async () => ({ id: 1, status: 'empty' }));
  assert.deepEqual([got, asked.length], [null, 1]);
});

test('server not reachable: goes on with what the page shows', async () => {
  const { got, asked } = await run(false, async () => { throw new TypeError('Failed to fetch'); });
  assert.deepEqual([got, asked.length], [SEEN, 0]);
});

test('offline with a stored older answer: it is not compared', async () => {
  const { got, asked } = await run(true, async () => ({ id: 1, status: 'new' }));
  assert.deepEqual([got, asked.length], [SEEN, 0]);
});
