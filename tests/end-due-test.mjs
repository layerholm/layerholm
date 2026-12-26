// The app ends in between "print ended" and the booking of the end: the next start books it, exactly once. Real app, real process end
// (tests/kill-at.mjs) at every point, a Bambu stand-in (tests/fake-bambu.mjs) and a stand-in for ntfy. Run: node tests/end-due-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, waitUntil } from './helpers.mjs';
import { must, rows, load, start, job, restart } from './spool-slot-world.mjs';
import { killWorld } from './kill-world.mjs';

const WAIT_MS = 60000;
const k = await killWorld(), { w, got } = k;
const [spool] = await load(w, [[{ rest: 1000 }]]);

/** Sliced file for the queue. */
const GCODE = '; estimated printing time (normal mode) = 0h 30m 0s\n; filament used [g] = 100\n; filament_type = PLA\n; filament_colour = #FF0000\nG28\n';
/** Put the print twice into the queue, start it and wait for its booking. @param {string} name @returns {Promise<number>} queue entry */
async function printing(name) {
  const added = await w.call('POST', `planned/upload?name=${name}.gcode`, GCODE, 'a', 'application/octet-stream');
  const entry = rows(w, 'SELECT MAX(id) AS id FROM planned_prints')[0].id;
  ok(added.status < 300, `${name}: in der Warteschlange`);
  await must(w, 'PUT', `planned/${entry}`, { qty: 2 });
  await start(w, { name, file: [{ g: 100 }], tray: 0 });
  return entry;
}
/** The printer reports the end and the app ends at the given statement. @param {string} name @param {string} at */
async function endAndDie(name, at) {
  k.dieAt(at);
  Object.assign(w.printer, { state: 'FINISH', percent: 100 });
  ok(await k.waitGone(WAIT_MS), `${name}: die App ist an der Stelle zu Ende`);
}
/** Is there still a mark? @returns {boolean} */
const marked = () => rows(w, "SELECT 1 FROM alert_state WHERE key GLOB 'end_due:*'").length > 0;
/** Messages "finished" of a print. @param {string} name */
const messages = (name) => got.filter((m) => m.includes('Druck fertig') && m.includes(name));
/**
 * What must hold once the end is through.
 * @param {string} name
 * @param {number} entry queue entry
 * @param {number} id job
 * @param {boolean} late
 */
async function through(name, entry, id, late) {
  ok(await waitUntil(() => !marked(), WAIT_MS), `${name}: nachgeholt, kein Merker mehr`);
  const print = rows(w, 'SELECT p.id, p.review FROM prints p JOIN printer_jobs j ON j.print_id = p.id WHERE j.id = ?', id)[0];
  ok(print.review === 1, `${name}: Druck wartet auf die Bewertung (${print.review})`);
  const grams = rows(w, 'SELECT SUM(grams) AS g FROM print_items WHERE print_id = ?', print.id)[0].g;
  ok(grams === 100, `${name}: 100 g gebucht (${grams})`);
  const qty = rows(w, 'SELECT qty, done FROM planned_prints WHERE id = ?', entry)[0];
  ok(qty.qty === 1 && !qty.done, `${name}: Warteschlange genau einmal abgezogen (${JSON.stringify(qty)})`);
  ok(await waitUntil(() => messages(name).length > 0, WAIT_MS), `${name}: Meldung ist da`);
  await new Promise((done) => setTimeout(done, 1500)); // a second one would follow at once
  ok(messages(name).length === 1, `${name}: Meldung genau einmal (${messages(name).length})`);
  ok(messages(name)[0]?.includes('Nachgeholt') === late, `${name}: Hinweis „Nachgeholt“ nur beim Nachholen`);
}
/** The printer is done and idle. */
function idle() { w.printer.state = 'IDLE'; }
/**
 * One point of the end: print, die there, meanwhile something happens at the printer, start again.
 * @param {string} name
 * @param {string} at
 * @param {{ late?: boolean, meanwhile?: () => void }} [more]
 */
async function point(name, at, { late = true, meanwhile = idle } = {}) {
  const entry = await printing(name), id = job(w).id;
  await endAndDie(name, at);
  meanwhile();
  await restart(w);
  await through(name, entry, id, late);
  Object.assign(w.printer, { silent: false, state: 'IDLE', tray: 255 });
}

try {
  /** The connection is gone. */
  const silent = () => { w.printer.silent = true; };
  await point('before', 'INTO job_events.* done( |$)', { meanwhile: silent });
  /** The next print already runs. */
  const nextPrint = () => { Object.assign(w.printer, { task: w.printer.task + 1, name: 'next', state: 'RUNNING', percent: 3 }); };
  await point('during', 'UPDATE prints SET review = 1 WHERE', { meanwhile: nextPrint });
  await point('photo', 'INTO alert_state.* n:job:');
  await point('queue-step', 'UPDATE planned_prints SET qty', { late: false });
  // an entry of an older version has no mark: it stays as it is
  await printing('older');
  const old = job(w).id;
  await endAndDie('older', 'UPDATE prints SET review = 1 WHERE');
  const db = new DatabaseSync(path.join(w.app.data, 'layerholm.db'));
  db.exec("DELETE FROM alert_state WHERE key GLOB 'end_due:*'");
  db.close();
  w.printer.state = 'IDLE';
  await restart(w);
  await new Promise((done) => setTimeout(done, 3000)); // the time itself: nothing may happen after the start
  ok(rows(w, 'SELECT p.review FROM prints p JOIN printer_jobs j ON j.print_id = p.id WHERE j.id = ?', old)[0].review === 2 && !messages('older').length,
    'ohne Merker wird nichts nachgebucht und nichts gemeldet');
  ok(rows(w, 'SELECT remaining_g AS g FROM spools WHERE id = ?', spool)[0].g === 500, 'fünf Drucke, je einmal 100 g von der Rolle');
} catch (e) {
  ok(false, `Fehler: ${e.message}`);
} finally {
  await k.end();
}
