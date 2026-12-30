// The real Spoolman interface, capture, replacement split, rebooking and trash over one database file; a restart builds them anew.
import { after } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createProductTables } from '../../layerholm/lib/inventory/product-tables.js';
import { createTablesAccess } from '../../layerholm/lib/db/tables.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { allOrNothing } from '../../layerholm/lib/db/all-or-nothing.js';
import { createFallbackRole } from '../../layerholm/lib/core/fallback-role.js';
import { createConsumptionLog, createPrintCapture } from '../../layerholm/lib/printing/prints-capture.js';
import { createPrintRebooking } from '../../layerholm/lib/printing/prints-rebooking.js';
import { createSpoolman } from '../../layerholm/lib/inventory/spoolman.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

const DEVICE = '192.168.5.20';
const TODAY = '2026-12-26';
const dirs = [], open = new Set();
after(() => {
  for (const db of open) db.close();
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** Nothing to do. */
const idle = () => {};
/** Costs do not matter here. @param {any} p */
const noCost = (p) => ({ rates: {}, items: p.items.map((i) => ({ ...i, cost: 0 })), material: 0, depreciation: 0, consumables: 0, power: 0, markup: 0, total: 0,
  energy_wh: null, grid_wh: null });
/** Remainder of a spool as the app sees it. @param {any} s */
const effRemaining = (s) => s.remaining_g ?? (s.status === 'new' ? s.weight_g : null);

/** The parts of the app on this database. @param {any} db @param {string} dir */
function parts(db, dir) {
  nameKeyRegister(db);
  const access = createTablesAccess({ db });
  /** Run in one transaction. */
  const transaction = (fn) => allOrNothing(db, fn);
  const core = /** @type {any} */ ({ ...access, ctx: access, HttpError, db, DATA_DIR: dir, PRINTFILES_DIR: '.', transaction,
    trash: createTrash({ db, HttpError, transaction }), round2: (n) => Math.round(n * 100) / 100, today: () => TODAY, safeName: (n) => n,
    effRemaining, spoolLabel: (s) => `${s.material} ${s.color}`, computeCost: noCost, onSpoolRevived: idle, onSpoolEmptiedAgain: idle, getSettings: () => ({}),
    costRates: () => ({ depreciation_per_h: 0, power_per_h: 0, consumables_per_h: 0, markup_pct: 0 }) });
  createConsumptionLog(core);
  core.late = { stockTick: idle, queueArchive: idle, applyBackupSplit: createFallbackRole({ ...core, costsNewCompute: idle, jobEvent: idle }).applyBackupSplit };
  createPrintCapture(core);
  createPrintRebooking(core);
  const settings = { spoolman_api: { enabled: true, allow: [] }, ui: { features: { spoolman: true } } };
  const api = createSpoolman(/** @type {any} */ ({ db, getSettings: () => settings, getRow: core.getRow, effRemaining, logUsage: core.logUsage, today: core.today }));
  return { core, api };
}

/** A device reports consumption. @param {any} api @param {number} grams @param {number} spool */
async function send(api, grams, spool) {
  const req = Object.assign(Readable.from([JSON.stringify({ use_weight: grams })]), { method: 'PUT', headers: {}, socket: { remoteAddress: DEVICE } });
  /** The answer is not looked at. */
  const res = { writeHead() {}, end() {} };
  await api.handle(req, res, new URL(`http://x/api/v1/spool/${spool}/use`));
  api.flush();
}

/** A new database with one printer, one running job and two spools. @param {number} left grams on spool 1 */
function create(left) {
  const dir = tempDir('lh-jobuse-'), file = path.join(dir, 'a.db'), db = new DatabaseSync(file);
  dirs.push(dir);
  setupSchema(db);
  createProductTables(db); // as the start of the app does: deleting a print recalculates the stock bookings
  db.prepare("INSERT INTO printers (name, ip) VALUES ('P1S', ?)").run(DEVICE);
  for (const id of [1, 2]) {
    db.prepare(`INSERT INTO spools (id, manufacturer, material, color, color_hex, weight_g, remaining_g, status, price)
      VALUES (?, 'Acme', 'PLA', 'Rot', '#ff0000', 1000, ?, 'opened', 20)`).run(id, id === 1 ? left : 1000);
  }
  db.prepare(`INSERT INTO printer_jobs (id, printer_id, task_key, name, state, started_at, seen_at, start_exact)
    VALUES (1, (SELECT id FROM printers), 't1', 'Vase', 'RUNNING', ?, ?, 0)`).run(new Date().toISOString(), new Date().toISOString());
  return { dir, file, db };
}

/**
 * The running app on its database; restart closes the file and builds everything anew.
 * @param {ReturnType<typeof create>} made
 */
function running(made) {
  const run = { db: made.db, app: parts(made.db, made.dir),
    /** Stop and start again on the same file. */
    restart() {
      run.close();
      run.db = new DatabaseSync(made.file);
      open.add(run.db);
      run.app = parts(run.db, made.dir);
    },
    /** End of the test. */
    close() { open.delete(run.db); run.db.close(); },
  };
  open.add(run.db);
  return run;
}

/** The app with its one job. @param {number} [left] grams on spool 1 */
export function startApp(left = 1000) {
  const run = running(create(left));
  let print = 0, trash = 0;
  /** Remainder of a spool. */
  const remaining = (spool = 1) => Number(run.app.core.getRow('spools', spool).remaining_g);
  return {
    remaining, restart: run.restart, close: run.close, db: () => run.db, core: () => run.app.core,
    report: (grams, spool = 1) => send(run.app.api, grams, spool),
    /** Book the job with what its file says. */
    book(grams) { print = run.app.core.savePrint({ name: 'Vase', job_id: 1, items: [{ spool_id: 1, grams }] }).id; },
    /** Put the spool on the scale. */
    weigh(value) {
      const before = remaining();
      run.db.prepare('UPDATE spools SET remaining_g = ? WHERE id = 1').run(value);
      run.app.core.logUsage(1, TODAY, value - before, value, 'scale');
    },
    /** Delete the print and credit its filament. */
    remove() { trash = run.app.core.deletePrint(print, true).trash_id; },
    /** Take it back from the trash. */
    restore() { run.app.core.trash.restore(trash); },
    /** Grams the consumption reports count for spool 1. */
    consumed: () => -Number(run.db.prepare('SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = 1 AND delta_g < 0').get().g),
  };
}
