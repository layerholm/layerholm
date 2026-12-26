// The report of a hang names only requests that can still be open (tests/edge-guard.mjs): a page that is left does not report the end of every
// request, and those leftovers once read like a server that answers nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEdgeCommands } from '../edge-guard.mjs';

/** The report after these events. @param {Array<[string, object]>} events @returns {Promise<string>} */
async function reportAfter(events) {
  const commands = createEdgeCommands(() => {}, () => true);
  for (const [method, params] of events) commands.message({ method, params });
  const said = [], log = console.log, code = process.exitCode;
  console.log = (line) => said.push(line);
  try { await commands.lost('staged'); } finally { console.log = log; process.exitCode = code; }
  return said.join('\n');
}
/** A request of a document. @returns {[string, object]} */
const sent = (requestId, type, loaderId) => ['Network.requestWillBeSent', { requestId, type, loaderId, request: { url: `http://x/${requestId}` } }];

test('requests of a document that was left are dropped, the next page on its way stays', async () => {
  const report = await reportAfter([sent('old', 'Fetch', 'A'), sent('next', 'Document', 'C'),
    ['Page.frameNavigated', { frame: { loaderId: 'B', url: 'about:blank' } }], sent('new', 'Fetch', 'B')]);
  assert.doesNotMatch(report, /http:\/\/x\/old/);
  assert.match(report, /Document http:\/\/x\/next/);
  assert.match(report, /Fetch http:\/\/x\/new \[0 s, not on the network/);
});

test('a frame inside the page drops nothing, an answer and an end are told apart', async () => {
  const report = await reportAfter([sent('a', 'Fetch', 'A'), sent('b', 'Fetch', 'A'),
    ['Page.frameNavigated', { frame: { parentId: 'main', loaderId: 'B', url: 'http://x/frame' } }],
    ['Network.responseReceived', { requestId: 'a' }], ['Network.loadingFinished', { requestId: 'b' }]]);
  assert.match(report, /http:\/\/x\/a \[0 s, answered, body not finished\]/);
  assert.doesNotMatch(report, /http:\/\/x\/b/);
});
