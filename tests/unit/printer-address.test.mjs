// Whose report is it: a printer address matches its device however it is typed, so a print the app booked is not deducted a
// second time through the Spoolman interface, and another device is never swallowed.
import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createSpoolman } from '../../layerholm/lib/inventory/spoolman.js';
import { isPrinterDevice, registeredPrinters } from '../../layerholm/lib/printers/printer-address.js';

/** Fixed answers of the name lookup: no test asks the network. @param {import('node:test').TestContext} t */
function fakeNames(t) {
  const known = { 'printer.local': '192.168.5.20', localhost: '127.0.0.1' };
  t.mock.method(dns, 'lookup', async (host) => {
    if (!known[host]) throw new Error('ENOTFOUND');
    return [{ address: known[host], family: 4 }];
  });
}

test('a printer address matches its device with and without port, scheme, case and as a name', async (t) => {
  fakeNames(t);
  const same = ['192.168.5.20', ' 192.168.5.20:7125 ', 'http://192.168.5.20', 'https://192.168.5.20:4443/path', 'Printer.LOCAL:7125', 'http://printer.local.'];
  for (const address of same) {
    assert.equal(await isPrinterDevice(address, '192.168.5.20'), true, address);
    assert.equal(await isPrinterDevice(address, '::ffff:192.168.5.20'), true, `${address} (IPv4 in IPv6)`);
    assert.equal(await isPrinterDevice(address, '192.168.5.21'), false, `${address} is not .21`);
  }
  assert.equal(await isPrinterDevice('fd00::A', 'fd00:0:0:0:0:0:0:a'), true, 'IPv6 spellings');
  assert.equal(await isPrinterDevice('http://[fd00::a]:80', 'fd00::a'), true);
  assert.equal(await isPrinterDevice('127.0.0.1:7125', '::1'), true, 'this machine');
  for (const none of ['', null, 'unknown.local', 'http://']) assert.equal(await isPrinterDevice(none, '192.168.5.20'), false, String(none));
});

test('the network search knows a registered printer by name and keeps two ports of one computer apart', async (t) => {
  fakeNames(t);
  const registered = await registeredPrinters([{ id: 1, ip: 'http://printer.local' }, { id: 2, ip: '192.168.5.30:7126' }, { id: 3, ip: '' }]);
  assert.equal(await registered('192.168.5.20'), 1, 'found by IP, registered by name');
  assert.equal(await registered('192.168.5.20:7125'), 1);
  assert.equal(await registered('192.168.5.20:7126'), null);
  assert.equal(await registered('192.168.5.30:7126'), 2);
  assert.equal(await registered('192.168.5.30'), null, 'the printer on the default port is another one');
});

/** A database with these printers and two spools. @param {string[]} addresses */
function database(addresses) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec('DELETE FROM printers'); // a new database already has one without an address
  addresses.forEach((ip, i) => db.prepare('INSERT INTO printers (id, name, ip) VALUES (?, ?, ?)').run(i + 1, `P${i + 1}`, ip));
  for (const id of [1, 2]) db.prepare("INSERT INTO spools (id, manufacturer, material, color, weight_g) VALUES (?, 'X', 'PLA', 'Rot', 1000)").run(id);
  return db;
}

/** App database with one spool pair and printers; returns the Spoolman interface and helpers. @param {string[]} addresses */
function spoolmanWorld(addresses) {
  const db = database(addresses);
  const settings = { spoolman_api: { enabled: true, allow: [] }, ui: { features: { spoolman: true } } };
  /** @type {Array<[number, number]>} */
  const booked = [];
  /** Keep what the interface books. */
  const logUsage = (spool, date, grams) => booked.push([spool, -grams]);
  const api = createSpoolman(/** @type {any} */ ({ db, getSettings: () => settings, getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id),
    effRemaining: () => 1000, logUsage, today: () => '2026-12-26' }));
  const job = jobsIn(db);
  /** The device reports 100 g of a spool; returns what gets booked. */
  async function report(ip, spool = 1) {
    booked.length = 0;
    const req = Object.assign(Readable.from([JSON.stringify({ use_weight: 100 })]), { method: 'PUT', headers: {}, socket: { remoteAddress: ip } });
    /** The answer is not looked at. */
    const res = { writeHead() {}, end() {} };
    await api.handle(req, res, new URL(`http://x/api/v1/spool/${spool}/use`));
    api.flush();
    return booked.length;
  }
  return { db, job, report };
}

/** Adds jobs to this database. @param {any} db */
function jobsIn(db) {
  let jobs = 0;
  /** A job on a printer; with booked = a print that took spool 1. */
  return function job(printerId, { print = true, ended = null, seen = new Date().toISOString() } = {}) {
    let printId = null;
    if (print) {
      printId = Number(db.prepare("INSERT INTO prints (name, date) VALUES ('p', '2026-12-26')").run().lastInsertRowid);
      db.prepare('INSERT INTO print_items (print_id, spool_id, grams) VALUES (?, 1, 500)').run(printId);
    }
    db.prepare("INSERT INTO printer_jobs (task_key, name, state, printer_id, print_id, started_at, ended_at, seen_at) VALUES (?, ?, 'RUNNING', ?, ?, ?, ?, ?)")
      .run(`k${++jobs}`, 'j', printerId, printId, new Date(Date.now() - 3600000).toISOString(), ended, seen);
  };
}

test('a print the app booked is not deducted again, whatever way the printer address is typed', async (t) => {
  fakeNames(t);
  for (const address of ['192.168.5.20:7125', 'http://192.168.5.20', 'HTTP://Printer.local:7125']) {
    const world = spoolmanWorld([address]);
    world.job(1);
    assert.equal(await world.report('192.168.5.20'), 0, address);
    assert.equal(await world.report('192.168.5.20', 2), 0, `${address}, other spool chosen in Klipper`);
    assert.equal(await world.report('192.168.5.99'), 1, `${address}: another device is booked`);
  }
});

test('two printers on one computer: an unbooked print next door is still counted', async (t) => {
  fakeNames(t);
  const world = spoolmanWorld(['192.168.5.20:7125', '192.168.5.20:7126']);
  world.job(1);
  assert.equal(await world.report('192.168.5.20', 2), 0, 'the other printer is idle: the report belongs to the booked print');
  world.job(2, { print: false });
  assert.equal(await world.report('192.168.5.20', 2), 1, 'spool of the unbooked print');
  assert.equal(await world.report('192.168.5.20', 1), 0, 'spool of the booked print');
});

test('a report shortly after the end belongs to the booked print, a later one does not', async () => {
  /** A time this long ago. */
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  const world = spoolmanWorld(['192.168.5.20:7125']);
  world.job(1, { ended: ago(10000) });
  assert.equal(await world.report('192.168.5.20'), 0, 'ten seconds after the end');
  world.db.prepare('UPDATE printer_jobs SET ended_at = ?').run(ago(5 * 60000));
  assert.equal(await world.report('192.168.5.20'), 1, 'five minutes after the end');
  world.db.prepare('UPDATE printer_jobs SET ended_at = ?, print_id = NULL').run(ago(10000));
  assert.equal(await world.report('192.168.5.20'), 1, 'an unbooked print that just ended');
});

test('a switched-off printer entry only counts while the printer is still heard', async () => {
  const world = spoolmanWorld(['192.168.5.20']);
  world.job(1);
  world.db.prepare('UPDATE printers SET active = 0').run();
  assert.equal(await world.report('192.168.5.20'), 0, 'switched off in the middle of a print');
  world.db.prepare('UPDATE printer_jobs SET seen_at = ?').run(new Date(Date.now() - 3600000).toISOString());
  assert.equal(await world.report('192.168.5.20'), 1, 'an old entry with a stale job swallows nothing');
});
