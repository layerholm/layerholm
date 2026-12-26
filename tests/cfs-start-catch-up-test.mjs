// Creality CFS without a print file (tests/cfs-world.mjs): the app ends for real between the consumption the printer tells and the booking
// (tests/kill-at.mjs). The next start books exactly once, also when the print has ended or the printer prints something else by then.
// Run: node tests/cfs-start-catch-up-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, waitUntil } from './helpers.mjs';
import { must, rows, job, restart, items, clear } from './spool-slot-world.mjs';
import { tempDir } from '../tools/temp-run.mjs';

const WAIT_MS = 60000, SETTLE_MS = 1500;
const killAt = path.join(tempDir('cfs-kill-'), 'kill-at');
process.env.LH_CFS_KILL_AT = killAt; // read when the world starts the app
const { w, printer, load, close } = await import('./cfs-world.mjs');

/** Has the app process ended? */
const gone = () => w.app.srv.exitCode !== null || w.app.srv.signalCode !== null;
/** Is there still a booking mark? */
const marked = () => rows(w, "SELECT 1 FROM alert_state WHERE key GLOB 'book_due:*'").length > 0;
/** The print of a job. @param {number} id @returns {any} */
const printOf = (id) => rows(w, 'SELECT p.id, p.review FROM prints p JOIN printer_jobs j ON j.print_id = p.id WHERE j.id = ?', id)[0];
/**
 * The app ends before the booking of a print of 100 g, the printer goes on, the app starts again.
 * @param {string} title
 * @param {Partial<typeof printer>} meanwhile what the printer does while the app is down
 * @param {number} review state of the booking afterwards (2 = running, 1 = to be rated)
 */
async function cutOff(title, meanwhile, review) {
  Object.assign(printer, { state: 'IDLE', tray: 255 });
  const spool = await load(1, 500);
  fs.writeFileSync(killAt, 'INSERT INTO prints\\b');
  // not begin(): it goes on reading the database for a booking the app no longer makes, and a reader can block the next start
  Object.assign(printer, { state: 'RUNNING', percent: 0, task: printer.task + 1, name: `cfs-${printer.task + 1}`, tray: 0, grams: [100] });
  ok(await waitUntil(gone, WAIT_MS), `${title}: die App ist vor dem Buchen zu Ende`);
  const id = job(w).id;
  ok(!printOf(id) && marked(), `${title}: nicht gebucht, aber vorgemerkt`);
  Object.assign(printer, meanwhile);
  await restart(w);
  ok(await waitUntil(() => printOf(id)?.review === review && !marked(), WAIT_MS), `${title}: nachgeholt (${JSON.stringify(printOf(id))})`);
  await new Promise((done) => setTimeout(done, SETTLE_MS)); // the time itself: a second booking would come at once
  const booked = rows(w, 'SELECT spool_id, grams FROM print_items WHERE print_id = ?', printOf(id).id);
  ok(booked.length === 1 && booked[0].grams === 100 && booked[0].spool_id === spool, `${title}: genau einmal 100 g (${JSON.stringify(booked)})`);
  Object.assign(printer, { state: 'IDLE', tray: 255 });
  ok(await waitUntil(() => !rows(w, 'SELECT 1 FROM printer_jobs WHERE ended_at IS NULL').length, WAIT_MS), `${title}: kein Auftrag bleibt offen`);
  await clear(w, rows(w, "SELECT id FROM spools WHERE status <> 'empty'").map((s) => s.id));
}

try {
  await cutOff('läuft noch', {}, 2);
  await cutOff('inzwischen fertig', { state: 'FINISH', percent: 100 }, 1);
  await cutOff('inzwischen ein anderer Druck', { name: 'other', task: 90, grams: [33] }, 1);
} catch (e) {
  ok(false, `Fehler: ${e.message}`);
} finally {
  await close();
}
