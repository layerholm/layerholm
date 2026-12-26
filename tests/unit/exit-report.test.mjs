// No way for a test script to end red without saying why (tests/exit-report.mjs, tests/edge-cdp.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { edgeConnect } from '../edge-cdp.mjs';

const HELPERS = new URL('../helpers.mjs', import.meta.url).href;

/** Run a script that imports the test helpers. @param {string} body */
const script = (body) => spawnSync(process.execPath, ['--input-type=module', '-e', `const { ok } = await import('${HELPERS}'); ok(true, 'step one'); ${body}`],
  { encoding: 'utf8', timeout: 60000 });

for (const [name, body, code, reason] of [
  ['exit() without text', 'process.exit(1);', 1, 'no error was thrown'],
  ['a rejection that is no Error', "Promise.reject({ broken: true });", 1, 'unhandledRejection'],
  ['a wait that can never end', 'await new Promise(() => {});', 13, 'unsettled await'],
]) {
  test(`a script ending by ${name} names reason and last steps`, () => {
    const run = script(String(body));
    assert.equal(run.status, code);
    assert.match(run.stdout, new RegExp(`FEHLER.*exit code ${code}: .*${reason}`));
    assert.match(run.stdout, /FEHLER {2}last steps: .*step one/);
  });
}

test('a failed check names itself, no further report', () => {
  assert.doesNotMatch(script("ok(false, 'broken');").stdout, /last steps/);
});

/** A WebSocket server that drops the connection at the first message. */
async function droppingServer() {
  const server = http.createServer();
  server.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.once('data', () => socket.destroy());
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  return server;
}

test('a browser that goes away fails the waiting call and the next one, with a line that says so', async (t) => {
  const server = await droppingServer(), lines = [], log = console.log, before = process.exitCode;
  t.after(() => server.close());
  console.log = (line) => lines.push(line);
  try {
    const edge = await edgeConnect(`ws://127.0.0.1:${/** @type {any} */ (server.address()).port}`);
    await assert.rejects(edge.dispatch('Page.enable'), /closed the DevTools connection.*Page.enable/);
    await assert.rejects(edge.dispatch('Page.enable'), /Edge is gone .*was not sent/);
  } finally { console.log = log; process.exitCode = before; }
  assert.match(lines.join('\n'), /FEHLER {2}Edge closed the DevTools connection/);
});
