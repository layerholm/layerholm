// Technical English messages get a German sentence where a user reads them: log page, answers of the server, notifications.
// Run: node --test tests/unit/plain-error.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { plainError, plainMessage } from '../../layerholm/lib/util/plain-error.js';
import { createLog } from '../../layerholm/lib/util/log.js';
import { sendRequestError } from '../../layerholm/lib/http/http-answer.js';

/** The message of a real refused connection. @returns {Promise<string>} */
function refused() {
  return new Promise((done) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {net.AddressInfo} */ (server.address());
      server.close(() => net.connect(port, '127.0.0.1').on('error', (e) => done(e.message)));
    });
  });
}

test('raw messages get a sentence in front and keep their text behind it', async () => {
  const real = await refused();
  assert.equal(plainError(real), `Die Gegenstelle lehnt die Verbindung ab (${real})`);
  assert.equal(plainError(`Trockner aus: ${real}. Von Hand ausschalten!`), `Trockner aus: Die Gegenstelle lehnt die Verbindung ab (${real}). Von Hand ausschalten!`);
  assert.equal(plainError("ENOSPC: no space left on device, write"), 'Der Speicher ist voll (ENOSPC: no space left on device, write)');
  assert.equal(plainError('fetch failed (ENOTFOUND)'), 'Den Namen der Gegenstelle kennt das Netz nicht (fetch failed (ENOTFOUND))');
  assert.equal(plainError('database is locked'), 'Die Datenbank ist gerade belegt (database is locked)');
  assert.match(plainError("Cannot read properties of undefined (reading 'x')"), /^Programmfehler \(Cannot read/);
  assert.match(plainError('getaddrinfo EAI_AGAIN nas.local'), /^Den Namen der Gegenstelle/);
});

test('German texts, texts that already carry the technical part in brackets and a second pass stay as they are', async () => {
  const real = await refused();
  for (const text of ['Die Kamera hat kein gültiges Bild geliefert', `Verbindung zu 10.0.0.5 gestört (${real})`, plainError(real), 'connect EWHATEVER 1:2', 'HTTP 500']) {
    assert.equal(plainError(text), text);
  }
});

test('the log page shows the sentence for program messages, changes of users stay word for word', async () => {
  const real = await refused(), log = createLog({ db: new DatabaseSync(':memory:') });
  log.event('error', 'Drucker', real);
  log.event('change', 'Lager', 'database is locked', 'a');
  const texts = log.list().items.map((entry) => entry.text);
  assert.deepEqual(texts, ['database is locked', `Die Gegenstelle lehnt die Verbindung ab (${real})`]);
});

test('a refused request answers in German', async () => {
  const real = await refused();
  let body = '';
  /** Takes the answer. @param {unknown} b @returns {void} */
  function end(b) {
    body = String(b);
  }
  /** Head fields do not matter here. @returns {void} */
  function ignore() {}
  const res = { headersSent: false, req: {}, setHeader: ignore, writeHead: ignore, end };
  sendRequestError(/** @type {any} */ (res), Object.assign(new Error(real), { status: 502 }));
  assert.match(body, /Die Gegenstelle lehnt die Verbindung ab \(connect ECONNREFUSED/);
});

test('a notification gets the sentence in its text, the title and the rest stay', () => {
  const msg = { title: 'Trockner', text: 'fetch failed. Von Hand ausschalten!', key: 'k' };
  assert.deepEqual(plainMessage(msg), { ...msg, text: 'Die Gegenstelle ist nicht erreichbar (fetch failed). Von Hand ausschalten!' });
  assert.deepEqual(plainMessage({ title: 'x' }), { title: 'x' });
});

test('a very long line without a technical message costs next to nothing', () => {
  const line = 'a.'.repeat(100000), start = performance.now();
  assert.equal(plainError(line), line);
  assert.ok(performance.now() - start < 1000, 'the search grows with the length, not with its square');
});
