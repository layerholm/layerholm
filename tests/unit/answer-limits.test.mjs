// Answers from outside are read only up to a limit: filament database, HMS list, Home Assistant and devices, ntfy, Telegram, the mail
// server and the printer's FTPS control channel. Everything runs against stand-ins on 127.0.0.1 or a replaced fetch.
// Run: node --test tests/unit/
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { REAL } from './tls-pairs.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { createFilamentDb } from '../../layerholm/lib/inventory/filament-db.js';
import { createHmsTexts } from '../../layerholm/lib/printers/hms-texts.js';
import { jsonExplained } from '../../layerholm/lib/util/util.js';
import { sendNtfy } from '../../layerholm/lib/mail/notify.js';
import { telegramCall } from '../../layerholm/lib/bot/bot-telegram.js';
import { sendMail } from '../../layerholm/lib/mail/mail.js';
import { ftpsSession } from '../../layerholm/lib/printers/ftps.js';
import { certificateFolderSet, toCheck } from '../../layerholm/lib/printers/printer-certificate.js';

const MB = 1024 * 1024;
const realFetch = globalThis.fetch;
/** servers and folders to remove after each test */
const open = [], folders = [];
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const s of open.splice(0)) { s.closeAllConnections?.(); s.close(); }
  for (const d of folders.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** A JSON answer of about `megabytes`: valid, but far bigger than the real one. @param {string} json @param {number} megabytes @returns {Response} */
function padded(json, megabytes) {
  const blank = new Uint8Array(MB).fill(32);
  let sent = 0;
  return new Response(new ReadableStream({
    /** Next megabyte of blanks, then the JSON. */
    pull(c) {
      if (sent++ < megabytes) { c.enqueue(blank); return; }
      c.enqueue(new TextEncoder().encode(json));
      c.close();
    },
  }), { headers: { 'content-type': 'application/json' } });
}

/** Folder for one test, removed afterwards. @returns {string} */
const folder = () => { const d = tempDir('lh-limit-'); folders.push(d); return d; };

/** Listen on a free port. @param {import('node:net').Server} server @returns {Promise<number>} */
async function listen(server) {
  open.push(server);
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  return /** @type {import('node:net').AddressInfo} */ (server.address()).port;
}

test('filament database: an oversized list is refused with a German message and nothing is stored', async () => {
  const dir = folder();
  /** Stand-in: answers without the network. */
  globalThis.fetch = async () => padded('[{"manufacturer":"X","name":"Y","material":"PLA"}]', 45);
  const db = createFilamentDb({ DATA_DIR: dir });
  await db.refresh();
  assert.match(String(db.info().error), /Filament-Datenbank: Liste zu groß/);
  assert.equal(fs.existsSync(path.join(dir, 'filament-db.json')), false);
});

test('filament database: a list of the usual size is still taken over', async () => {
  /** Stand-in: answers without the network. */
  globalThis.fetch = async () => padded('[{"manufacturer":"X","name":"Y","material":"PLA"}]', 6);
  const db = createFilamentDb({ DATA_DIR: folder() });
  await db.refresh();
  assert.equal(db.info().count, 1);
});

test('HMS list: an oversized answer is refused', async () => {
  /** Stand-in: answers without the network. */
  globalThis.fetch = async () => padded('{"data":{"device_hms":{"de":[{"ecode":"0300","intro":"x"}]},"device_error":{}}}', 32);
  /** Stand-in: answers without the network. */
  const texts = createHmsTexts({ db: { prepare: () => ({ get: () => null }) }, HttpError: Error, DATA_DIR: folder() }, { setSetting() {} });
  await assert.rejects(texts.refreshHms(), /HMS-Liste: Antwort zu groß/);
});

test('devices and Home Assistant: an oversized answer is named, a normal one is read', async () => {
  await assert.rejects(jsonExplained('Shelly x', padded('{"a":1}', 6)), /Shelly x: Antwort zu groß/);
  assert.deepEqual(await jsonExplained('Home Assistant', padded('{"a":1}', 1)), { a: 1 });
  assert.deepEqual(await jsonExplained('Home Assistant', padded('{"a":1}', 12), 30 * MB), { a: 1 }, 'all states may be bigger');
});

test('ntfy: an endless answer of the server is no delivery', async () => {
  const port = await listen(http.createServer((req, res) => { res.writeHead(200); res.end(`${' '.repeat(12 * MB)}{"id":"1"}`); }));
  await assert.rejects(sendNtfy({ server: `http://127.0.0.1:${port}`, topic: 't' }, { title: 'a', text: 'b' }), /ntfy: unverständliche Antwort/);
});

test('Telegram: an oversized answer of the Bot API is an error', async () => {
  /** Stand-in: answers without the network. */
  globalThis.fetch = async () => padded('{"ok":true,"result":1}', 12);
  await assert.rejects(telegramCall('1:x', 'getMe'), /HTTP 200/);
});

test('mail server: a reply without end stops the session long before the time limit', async () => {
  const port = await listen(net.createServer((s) => { s.on('error', () => {}); s.write('2'.repeat(200 * 1024)); }));
  const started = Date.now();
  await assert.rejects(sendMail({ host: '127.0.0.1', port, secure: 'none', from: 'a@example.org' }, { to: 'b@example.org', subject: 's', text: 't' },
    { timeoutMs: 20000 }));
  assert.ok(Date.now() - started < 10000, `took ${Date.now() - started} ms`);
});

test('printer FTPS: a control reply without end is refused', async () => {
  const port = await listen(tls.createServer({ ...REAL }, (s) => { s.on('error', () => {}); s.write('2'.repeat(200 * 1024)); }));
  // the app knows the printer's certificate from its MQTT connection
  certificateFolderSet(folder());
  await new Promise((ok) => {
    const s = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false });
    toCheck(s, '127.0.0.1', port, () => { s.destroy(); ok(null); }, true);
  });
  await assert.rejects(ftpsSession({ host: '127.0.0.1', pass: 'x', port, timeoutMs: 8000 }), /Drucker-FTP: Antwort zu groß/);
});

test('Telegram file for the bot: far more than the Bot API hands out is not read to the end', async (t) => {
  const { downloadFile } = await import('../../layerholm/lib/bot/bot-telegram.js');
  const MB = 1024 * 1024;
  let pieces = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'photos/a.jpg' } });
    return new Response(new ReadableStream({ pull(c) { pieces++; if (pieces > 60) c.close(); else c.enqueue(new Uint8Array(MB)); } }));
  });
  await assert.rejects(downloadFile({ tg_token: '1:abc' }, 'f'), /zu groß/);
  assert.ok(pieces < 40, `stopped after ${pieces} MB`);
  pieces = 58;
  assert.equal((await downloadFile({ tg_token: '1:abc' }, 'f')).length, 2 * MB, 'a usual photo goes through');
});
