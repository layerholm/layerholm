// Capturing a print of an ended job: the print, what the app booked on its own and the share of the spool that took over are written in one
// transaction, and so is what the end of a print changes. Nobody reads them half done, and a process that ends in between cannot leave
// a part out. Real capture, split, rebooking and booking.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTablesAccess } from '../../layerholm/lib/db/tables.js';
import { createFallbackRole } from '../../layerholm/lib/core/fallback-role.js';
import { createConsumptionLog, createPrintCapture } from '../../layerholm/lib/printing/prints-capture.js';
import { createPrintRebooking } from '../../layerholm/lib/printing/prints-rebooking.js';
import { createPrintBooking } from '../../layerholm/lib/printing/print-auto-booking.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Spool 1 prints the first half, spool 2 takes over. */
const TOOK_OVER = '[[0,"0:0:1",1],[50,"0:0:2",2],[100,"0:254:1",null]]';
const SHARED = [[1, 50], [2, 50]];

/**
 * Database file with two equal spools and one job; a second connection stands for "somebody reads" and for the next start of the app.
 * @param {import('node:test').TestContext} t
 * @param {{ ended?: boolean }} [opt]
 */
function world(t, { ended = true } = {}) {
  const dir = tempDir('lh-capture-'), file = path.join(dir, 'a.db'), db = new DatabaseSync(file);
  setupSchema(db);
  db.exec('PRAGMA journal_mode = WAL');
  const other = new DatabaseSync(file);
  t.after(() => { other.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  for (const id of [1, 2]) {
    db.prepare(`INSERT INTO spools (id, manufacturer, material, color, color_hex, weight_g, remaining_g, status, price)
      VALUES (?, 'Acme', 'PLA', 'Rot', '#ff0000', 1000, 800, 'opened', 20)`).run(id);
  }
  db.prepare(`INSERT INTO printer_jobs (id, printer_id, task_key, name, state, percent, started_at, ended_at, tray_log, start_exact)
    VALUES (1, 1, 't1', 'Vase', ?, 100, '2026-12-24T10:00:00.000Z', ?, ?, 0)`).run(ended ? 'FINISH' : 'RUNNING', ended ? '2026-12-24T11:00:00.000Z' : null, TOOK_OVER);
  /** Positions as the other connection sees them. */
  const items = () => other.prepare('SELECT spool_id, grams FROM print_items ORDER BY spool_id').all().map((i) => [i.spool_id, i.grams]);
  return { db, other, items };
}

/**
 * The real capture and split on that database.
 * @param {DatabaseSync} db
 * @param {{ wrap?: (split: Function) => Function, jobEvent?: Function }} [opt] wrap stands between capture and split; jobEvent is called inside the split
 * @returns {any} the core
 */
function capture(db, { wrap = (split) => split, jobEvent = () => {} } = {}) {
  const access = createTablesAccess({ db });
  /** Nothing to do. */
  const idle = () => {};
  const core = /** @type {any} */ ({ ...access, ctx: access, HttpError, db, DATA_DIR: tempDir('lh-capture-data-'), PRINTFILES_DIR: '.',
    round2: (n) => Math.round(n * 100) / 100,
    today: () => '2026-12-24', safeName: (n) => n, effRemaining: (s) => s.remaining_g, spoolLabel: (s) => `${s.material} ${s.color}`, getSettings: () => ({}),
    computeCost: (p) => ({ rates: {}, items: p.items.map((i) => ({ ...i, cost: 0 })), material: 0, depreciation: 0, consumables: 0, power: 0, markup: 0, total: 0,
      energy_wh: null, grid_wh: null }) });
  createConsumptionLog(core);
  const split = createFallbackRole({ ...core, costsNewCompute: idle, jobEvent }).applyBackupSplit;
  core.late = { stockTick: idle, applyBackupSplit: wrap(split), queueArchive: idle };
  createPrintCapture(core);
  return core;
}
const BY_HAND = { name: 'Vase', job_id: 1, items: [{ spool_id: 1, grams: 100 }] };

test('captured by hand after the end: the share of the replacement spool is there when the answer is', (t) => {
  const w = world(t);
  capture(w.db).savePrint({ ...BY_HAND });
  assert.deepEqual(w.items(), SHARED); // without waiting: a process that ends now has lost nothing
});

test('captured by hand after the end: nobody reads the print before its booking is shared', (t) => {
  const w = world(t), seen = [];
  capture(w.db, { wrap: (split) => (...args) => { seen.push(w.items()); return split(...args); } }).savePrint({ ...BY_HAND });
  assert.deepEqual(seen, [[]]);
});

test('a split that fails takes itself back and keeps the print', (t) => {
  const w = world(t);
  /** The history cannot be written: the split breaks after it has moved the grams. */
  /** Breaks off inside the split. @throws {Error} always */
  const jobEvent = () => { throw new Error('boom'); };
  capture(w.db, { jobEvent }).savePrint({ ...BY_HAND });
  assert.deepEqual(w.items(), [[1, 100]]);
  assert.equal(w.other.prepare('SELECT COUNT(*) AS n FROM prints').get().n, 1);
});

/** The real booking by button and at the start, on the real capture. @param {any} core @returns {Record<string, Function>} */
function booking(core) {
  const filaments = [{ used_g: 100, best: 1, candidates: [] }], plan = { plate: { duration_s: 3600 }, sug: { filaments, hotend_ids: [], plate_id: null } };
  return createPrintBooking({ db: core.db, getRow: core.getRow, getSettings: () => ({}), DATA_DIR: core.DATA_DIR, PRINTFILES_DIR: '.', savePrint: core.savePrint },
    { formatGrams: (g) => `${g} g`, localDay: () => '2026-12-24', photo: async () => null, planFor: () => plan });
}

test('booked by button after the end: what the app booked and its share are both noted on the job', (t) => {
  const w = world(t), core = capture(w.db);
  assert.match(booking(core).bookJob(1, 'good'), /Gebucht/);
  assert.deepEqual(w.items(), SHARED);
  const noted = JSON.parse(String(w.other.prepare('SELECT booking FROM printer_jobs').get().booking));
  assert.deepEqual(noted.auto, [[1, 0]]);
  assert.deepEqual([noted.split.was, noted.split.own], [[[1, 100, 0]], true]);
});

test('booked at the start: print, "still printing" and what was booked arrive together or not at all', (t) => {
  const w = world(t, { ended: false }), core = capture(w.db);
  w.db.prepare("UPDATE printer_jobs SET file_name = 'part.3mf'").run();
  w.db.exec("CREATE TRIGGER cut BEFORE UPDATE OF booking ON printer_jobs BEGIN SELECT RAISE(ABORT, 'process ends here'); END");
  assert.throws(() => booking(core).autoBook(1), /process ends here/);
  assert.equal(w.other.prepare('SELECT COUNT(*) AS n FROM prints').get().n, 0);
  assert.deepEqual(w.items(), []);
});

/**
 * A print booked at its start (all on spool 1), then cancelled at 60 %: spool 2 took over at 50 %.
 * @param {import('node:test').TestContext} t
 * @param {(split: Function) => Function} [wrap] stands between the end and the split
 */
function cancelled(t, wrap) {
  const w = world(t, { ended: false }), core = capture(w.db, { wrap });
  /** Nothing costs anything here, nothing to do for a revived spool. */
  Object.assign(core, { costRates: () => ({ depreciation_per_h: 0, power_per_h: 0, consumables_per_h: 0, markup_pct: 0 }), trash: {}, onSpoolRevived: () => {} });
  createPrintRebooking(core);
  w.db.prepare("UPDATE printer_jobs SET file_name = 'part.3mf'").run();
  const filaments = [{ used_g: 100, best: 1, candidates: [] }], plan = { plate: { duration_s: 3600 }, sug: { filaments, hotend_ids: [], plate_id: null } };
  /** Stand-ins of the print end; at the photo the other connection looks. */
  const made = createPrintBooking({ ...core, getSettings: () => ({}), PRINTFILES_DIR: '.', backupSplit: core.late.applyBackupSplit, energyCost: () => 0.02 },
    { formatGrams: (g) => `${g} g`, localDay: () => '2026-12-24', planFor: () => plan,
      /** No picture; the other connection looks at this moment. */
      photo: async () => { w.atPhoto = w.review(); return null; } });
  made.autoBook(1);
  w.db.prepare("UPDATE printer_jobs SET state = 'FAILED', percent = 60, ended_at = '2026-12-24T11:00:00.000Z', energy_wh = 50 WHERE id = 1").run();
  /** Rating mark and power of the print as the other connection sees them. */
  w.review = () => w.other.prepare('SELECT review, energy_wh FROM prints').get();
  return { w, made };
}

test('end of a cancelled print: share, replacement spool, power and "please rate" are there before the photo', async (t) => {
  const { w, made } = cancelled(t);
  await made.finalizeJob(1);
  assert.deepEqual(w.items(), [[1, 50], [2, 10]]);
  assert.deepEqual({ ...w.atPhoto }, { review: 1, energy_wh: 50 });
});

test('end of a cancelled print: nobody reads the shrunk booking before it is shared', async (t) => {
  const seen = [];
  const { w, made } = cancelled(t, (split) => (...args) => { seen.push(w.items()); return split(...args); });
  await made.finalizeJob(1);
  assert.deepEqual(seen, [[[1, 100]]]);
});

test('end of a cancelled print: a process that ends before the last write leaves the booking of the start, not half of the end', async (t) => {
  const { w, made } = cancelled(t);
  w.db.exec("CREATE TRIGGER cut BEFORE UPDATE OF review ON prints WHEN NEW.review = 1 BEGIN SELECT RAISE(ABORT, 'process ends here'); END");
  await assert.rejects(() => made.finalizeJob(1), /process ends here/);
  assert.deepEqual(w.items(), [[1, 100]]);
  assert.deepEqual({ ...w.review() }, { review: 2, energy_wh: null });
});
