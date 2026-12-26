// Findings of review run 17 (settings, mails): raw UTF-8 headers, broken .msg files, times of day, the MQTT port, the app address, webhook kinds,
// /bestand without storage locations and one colon in /drucker. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import vm from 'node:vm';
import { mailFileToText } from '../../layerholm/lib/util/mail-file.js';
import { createBotStockCommands } from '../../layerholm/lib/bot/bot-stock.js';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';
import { createInterface } from '../../layerholm/lib/core/interface.js';

test('a subject in raw UTF-8 is read as UTF-8; one in Latin-1 stays as it was', () => {
  /** An .eml with this subject. @param {string} subject @param {BufferEncoding} enc */
  const eml = (subject, enc) => Buffer.concat([Buffer.from('From: shop@example.com\r\nSubject: '), Buffer.from(subject, enc), Buffer.from('\r\n\r\nText\r\n')]);
  assert.match(mailFileToText('a.eml', eml('Bestellung EU123456 bestätigt', 'utf8')), /Bestellung EU123456 bestätigt/);
  assert.match(mailFileToText('a.eml', eml('Bestellung bestätigt', 'latin1')), /bestätigt/);
});

const SPOOLS = [
  { id: 1, manufacturer: 'Acme', material: 'PLA', color: 'Rot', status: 'new', location: 'Box 2 (PETG)' },
  { id: 2, manufacturer: 'Acme', material: 'PETG', color: 'Blau', status: 'new', location: 'Regal' },
];
const stock = createBotStockCommands({ data: { spools: () => SPOOLS, rest: () => null } });

test('/bestand and the spool search do not look into the storage location', () => {
  assert.match(stock.cmdStock('petg'), /1 Rolle, 1 Sorte/);
  assert.deepEqual(stock.findSpools('petg').map((s) => s.id), [2]);
});

test('the exact name of a storage location shows what is stored there and says so', () => {
  const found = stock.findSpools('box 2 (petg)');
  assert.deepEqual(found.map((s) => s.id), [1]);
  assert.match(stock.spoolList(found, 'box 2 (petg)'), /1 Rolle am Lagerort „Box 2 \(PETG\)“/);
});

test('/drucker of a printer with missing data has one colon', () => {
  const live = { enabled: true, status: 'off', error: 'Es fehlt noch: Zugangscode' };
  const text = createBotWorkshopCommands({ data: { live: () => live } }).cmdPrinter();
  assert.equal(text, 'Drucker: aus. Es fehlt noch: Zugangscode');
});

test('a webhook that only names unknown kinds is refused', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE webhooks (id INTEGER PRIMARY KEY, name, url, events, secret, active)');
  class HttpError extends Error {
    /** @param {number} status @param {string} message */
    constructor(status, message) { super(message); this.status = status; }
  }
  /** The answer is not looked at. */
  const send = () => {};
  /** Nothing is logged here. */
  const api = createInterface(/** @type {any} */ ({ db, HttpError, send, readBody: async (req) => req.body, featOn: () => true, logEvent: () => {},
    notifyTypes: () => ({ print: 'x' }), appUrl: () => '' }));
  const req = { method: 'POST', headers: {}, body: { url: 'http://127.0.0.1:9/h', events: ['xxx'] } };
  await assert.rejects(api.handle(req, {}, ['interface', 'hooks'], { role: 'admin', name: 'a' }), /Unbekanntes Ereignis „xxx“/);
  db.close();
});

test('the second sentence of a mail notice stands on its own line (a stacked notice)', () => {
  const source = fs.readFileSync(new URL('../../layerholm/public/mail.js', import.meta.url), 'utf8');
  const start = source.indexOf('function mailOrderStatusHtml');
  const context = { mailTypeOf: (t) => t, fmtDate: () => '1.1.', esc: (t) => t };
  const render = vm.runInNewContext(`${source.slice(start, source.indexOf('\n}\n', start) + 2)}; mailOrderStatusHtml`, context);
  for (const mail_type of ['shipping_confirmation', 'payment_receipt', 'order_confirmation']) {
    const html = render({ mail_type, booked: mail_type === 'order_confirmation' ? { date: '2026-01-01' } : null }, null);
    assert.match(html, /class="notice (info|warn) stack"/, mail_type);
  }
});
