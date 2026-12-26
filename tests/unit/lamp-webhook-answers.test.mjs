// Unit test: how the status light (WLED) and the webhooks report a receiver that fails, with stand-ins in this process.
//  - WLED answers a state change with {"success":true}; its error answers are not documented: https://kno.wled.ge/interfaces/json-api/
//  - a webhook receiver is the owner's own program; only HTTP counts. Redirects are not followed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { sendToLamp } from '../../layerholm/lib/printers/status-light.js';
import { createInterface } from '../../layerholm/lib/core/interface.js';

/** How the next request is answered: [status, body, headers], or null = the connection is cut. */
let answer = /** @type {any} */ ([200, '{"success":true}']);
const server = http.createServer((req, res) => {
  req.resume();
  if (!answer) { req.socket.destroy(); return; }
  res.writeHead(answer[0], answer[2] || {}).end(answer[1]);
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(undefined)); });
const HOST = `127.0.0.1:${/** @type {any} */ (server.address()).port}`;
test.after(() => { server.close(); });
/** Keeps the expected error lines out of the test output. */
console.error = () => {};

test('lamp: only {"success":true} counts as shown; every failure is said in words', async () => {
  answer = [200, '{"success":true}'];
  await sendToLamp(HOST, { on: true });
  for (const [sent, words] of [[[200, '<html>Router</html>'], /unverständliche Antwort/], [[200, '{"ok":1}'], /unverständliche Antwort/],
    [[401, ''], /401/], [null, /nicht erreichbar/]]) {
    answer = sent;
    await assert.rejects(sendToLamp(HOST, { on: true }), (e) => words.test(e.message) && !/fetch failed/.test(e.message), String(words));
  }
  await assert.rejects(sendToLamp('127.0.0.1:1', { on: true }), /nicht erreichbar/);
});

/** The test button of a webhook pointing at the address. @param {string} url @returns {Promise<string>} status line */
async function hookTest(url) {
  const db = new DatabaseSync(':memory:');
  let sent;
  /** The log is not looked at. */
  const iface = createInterface(/** @type {any} */ ({ db, HttpError: class extends Error {}, featOn: () => true, logEvent: () => {}, notifyTypes: () => ({}),
    /** Keeps what the route answers. */
    appUrl: () => '', readBody: async () => ({}), send: (_res, _code, body) => { sent = body; } }));
  db.prepare("INSERT INTO webhooks (name, url, secret) VALUES ('h', ?, 's')").run(url);
  await iface.handle({ method: 'POST' }, {}, ['interface', 'hooks', '1', 'test'], { role: 'admin' });
  assert.equal(db.prepare('SELECT last_status FROM webhooks').get()?.last_status, sent.status);
  return sent.status;
}

test('webhook: the status says what failed, and only a 2xx answer is ok', async () => {
  for (const [sent, want] of [[[204, ''], /^ok 204$/], [[401, ''], /^HTTP 401 \(Anmeldung verlangt\)$/], [[404, ''], /Adresse unbekannt/],
    [[500, ''], /^HTTP 500$/], [[301, '', { location: 'http://192.0.2.1/' }], /^HTTP 301 \(Weiterleitung/], [null, /^nicht erreichbar/]]) {
    answer = sent;
    assert.match(await hookTest(`http://${HOST}/hook`), want);
  }
  assert.match(await hookTest('http://127.0.0.1:1/hook'), /^nicht erreichbar \(/);
});
