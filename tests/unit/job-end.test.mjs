// The end of a print: a printer that only says "idle" afterwards keeps the result and the progress reached, and a cancelled
// print is booked by its share exactly once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';
import { createPrintBooking } from '../../layerholm/lib/printing/print-auto-booking.js';
import { waitUntil } from '../helpers.mjs';
import { PRINTER, quiet, booked } from './reported-job.helpers.mjs';

/** The states a connection reports for these answers of a printer, one poll each. @param {object[]} answers @returns {Promise<any[]>} */
async function reported(answers) {
  const seen = [];
  let next = 0;
  /** The next answer; the last one repeats. */
  const poll = async () => ({ ...answers[Math.min(next++, answers.length - 1)] });
  const poller = createPoller({ iface: 'octoprint', getConfig: () => ({ enabled: true }), configured: () => true, intervalMs: 1, poll,
    onReport: (raw) => seen.push(raw.print) });
  poller.start();
  await waitUntil(() => seen.length >= answers.length);
  poller.stop();
  return seen.slice(0, answers.length).map((p) => [p.gcode_state, p.mc_percent]);
}

test('a cancelled print stays FAILED with its progress; a running print keeps its progress without a number', async () => {
  const running = { state: 'RUNNING', percent: 40, file: 'a.gcode' };
  const got = await reported([running, { state: 'RUNNING', percent: null, file: 'a.gcode' }, { state: 'IDLE', percent: null, file: '', done: false },
    { state: 'IDLE', percent: null, file: '' }]);
  assert.deepEqual(got, [['RUNNING', 40], ['RUNNING', 40], ['FAILED', 40], ['FAILED', 40]]);
});

/** Costs and replacement spools play no part here. */
function nothing() {}

test('a cancelled print is booked by its share, and only once', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, state TEXT, percent REAL, print_id INTEGER, printer_id INTEGER, energy_wh REAL, start_exact INTEGER, ended_at TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, review INTEGER);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, status TEXT);
    CREATE TABLE print_items (id INTEGER PRIMARY KEY, print_id INTEGER, spool_id INTEGER, grams REAL, deducted_g REAL);
    INSERT INTO printer_jobs VALUES (1, 'FAILED', 40, 1, 1, NULL, 0, '2026-12-24T10:00:00Z');
    INSERT INTO prints VALUES (1, 2);
    INSERT INTO print_items (id, print_id, spool_id, grams) VALUES (1, 1, 7, 300)`);
  const changes = [];
  /** Keep what would be changed on the print. @param {number} id @param {any} change */
  const updatePrint = (id, change) => changes.push(change);
  const booking = createPrintBooking(/** @type {any} */ ({ db, getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id), updatePrint,
    costsNewCompute: nothing, backupSplit: nothing, transaction: (fn) => fn(), DATA_DIR: 'unused', PRINTFILES_DIR: 'unused' }), /** @type {any} */ ({ photo: async () => null }));
  await booking.finalizeJob(1);
  assert.equal(await booking.finalizeJob(1), null, 'already finished: nothing to do');
  assert.deepEqual(changes, [{ result: 'failed', items: [{ id: 1, spool_id: 7, grams: 120 }] }]);
  db.close();
});

test('a printer that says "not printing" for a moment does not end the job', async () => {
  const a = await booked('moonraker');
  const report = a.start(), idle = await PRINTER.moonraker({ state: 'IDLE', percent: 0, printed: 0, id: null, name: '' });
  for (let i = 0; i < 4; i += 1) report(idle);
  assert.equal(a.jobs()[0].ended_at, null, 'four reports within a moment prove nothing');
  quiet(report, idle);
  assert.equal(a.jobs()[0].state, 'UNKNOWN', 'quiet for long enough: the end was not seen');
});
