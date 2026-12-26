// The app ends between a change and the step that change makes due: the next start carries the step out, exactly once. Real app, real
// process end (tests/kill-at.mjs), a Bambu stand-in (tests/fake-bambu.mjs) and a stand-in for ntfy. Covered: the automatic booking after
// the print file has arrived, the message about an unseen end, the timeline line of a corrected spool. Run: node tests/start-catch-up-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, waitUntil } from './helpers.mjs';
import { rows, load, add, start, job, lose, restart, history, finish } from './spool-slot-world.mjs';
import { killWorld } from './kill-world.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const WAIT_MS = 60000, SETTLE_MS = 1500;
const k = await killWorld(), { w, got, gone } = k;
await load(w, [[{ rest: 1000 }]]);

/** The time itself: what would come twice comes at once. */
const settle = () => new Promise((done) => setTimeout(done, SETTLE_MS));
/** The printer starts a print of 100 g; nothing is waited for. @param {string} name */
function begin(name) {
  const slice = '<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="1800"/>'
    + '<filament id="1" type="PLA" color="#FF0000" used_g="100"/></plate></config>';
  w.card.push({ name: `${name}.gcode.3mf`, data: zipFiles([['Metadata/slice_info.config', slice]]) });
  Object.assign(w.printer, { state: 'RUNNING', percent: 0, task: w.printer.task + 1, name, tray: 255 });
}
/** The app ends between the saved print file and the booking. @param {string} name @returns {Promise<number>} job */
async function dieAtBooking(name) {
  k.dieAt('INSERT INTO prints\\b');
  begin(name);
  ok(await waitUntil(gone, WAIT_MS), `${name}: die App ist vor dem Buchen zu Ende`);
  const before = job(w);
  ok(before.file_name && !before.print_id, `${name}: Datei gespeichert, noch nicht gebucht`);
  return before.id;
}
/** Change the database while the app is down. @param {string} sql @param {...any} values */
function offline(sql, ...values) {
  const db = new DatabaseSync(path.join(w.app.data, 'layerholm.db'));
  try { db.prepare(sql).run(...values); } finally { db.close(); }
}
/** Prints booked for a job. @param {number} id @returns {any[]} */
const booked = (id) => rows(w, 'SELECT p.id, p.review, (SELECT SUM(grams) FROM print_items i WHERE i.print_id = p.id) AS g FROM prints p'
  + ' JOIN printer_jobs j ON j.print_id = p.id WHERE j.id = ?', id);
/** Is there still a mark of this kind? @param {string} kind */
const marked = (kind) => rows(w, 'SELECT 1 FROM alert_state WHERE key GLOB ?', `${kind}:*`).length > 0;
/** Messages that name a print. @param {string} name @param {string} [word] */
const messages = (name, word = '') => got.filter((m) => m.includes(name) && m.includes(word));
/** Exactly one booking of 100 g with this state. @param {string} name @param {number} id @param {number} review */
async function onceBooked(name, id, review) {
  ok(await waitUntil(() => booked(id)[0]?.review === review && !marked('book_due'), WAIT_MS), `${name}: nachgeholt (${JSON.stringify(booked(id))})`);
  await settle();
  ok(booked(id).length === 1 && booked(id)[0].g === 100, `${name}: genau einmal 100 g (${JSON.stringify(booked(id))})`);
}
/** The printer is done and idle. */
function idle() { Object.assign(w.printer, { state: 'IDLE', tray: 255 }); }

try {
  const running = await dieAtBooking('run-on');
  await restart(w);
  await onceBooked('läuft noch', running, 2);
  await finish(w);
  ok(booked(running).length === 1 && booked(running)[0].review === 1, 'läuft noch: das Ende schließt die eine Buchung ab');

  const meanwhile = await dieAtBooking('done-meanwhile');
  Object.assign(w.printer, { state: 'FINISH', percent: 100 });
  await restart(w);
  await onceBooked('inzwischen fertig', meanwhile, 1);
  ok(await waitUntil(() => messages('done-meanwhile', 'Druck fertig').length === 1, WAIT_MS), 'inzwischen fertig: eine Meldung zum Ende');
  idle();

  // the end is stored already (a booking that failed, then a later end): without and with the mark of an unfinished end
  for (const [name, endMark] of [['ended-silent', false], ['ended-marked', true]]) {
    const id = await dieAtBooking(String(name));
    offline("UPDATE printer_jobs SET state = 'FINISH', percent = 100, ended_at = ? WHERE id = ?", new Date().toISOString(), id);
    if (endMark) offline('INSERT INTO alert_state (key, value) VALUES (?, ?)', `end_due:${id}`, 'open');
    idle();
    await restart(w);
    await onceBooked(String(name), id, 1);
    const want = endMark ? 1 : 0;
    ok(await waitUntil(() => messages(String(name), 'Druck fertig').length === want, WAIT_MS), `${name}: Meldungen zum Ende: ${want}`);
  }

  for (const [name, at] of [['lost-early', 'INTO alert_state.* n:job:'], ['lost-late', 'DELETE FROM alert_state.* tell_due:']]) {
    await start(w, { name, file: [{ g: 100 }] });
    const id = job(w).id;
    k.dieAt(at);
    w.printer.state = 'IDLE';
    ok(await waitUntil(gone, 2 * WAIT_MS), `${name}: die App ist beim Melden zu Ende`);
    ok(job(w).state === 'UNKNOWN' && marked('tell_due'), `${name}: Ende nicht gesehen, die Meldung ist vorgemerkt`);
    await restart(w);
    ok(await waitUntil(() => !marked('tell_due') && messages(name).length > 0, WAIT_MS), `${name}: Meldung kommt an`);
    await settle();
    ok(messages(name).length === 1 && booked(id).length === 1, `${name}: genau eine Meldung (${messages(name).length})`);
  }
  await start(w, { name: 'told', file: [{ g: 100 }] });
  await lose(w);
  ok(await waitUntil(() => messages('told').length === 1 && !marked('tell_due'), WAIT_MS), 'ohne Abbruch: eine Meldung, kein Merker');

  /** Print from slot 1; then another spool is put into that slot. @param {string} name @returns {Promise<void>} */
  async function correcting(name) {
    idle();
    await start(w, { name, file: [{ g: 100 }], tray: 0 });
    const unit = rows(w, "SELECT id FROM ams_units WHERE printer_id = ? AND type <> 'Extern'", w.pid)[0].id;
    await add(w, unit, 1, { rest: 1000 }).catch(() => {}); // the app may end while it still answers
  }
  /** Timeline lines about a corrected spool. */
  const corrections = () => history(w).filter((line) => line.startsWith('Rolle korrigiert')).length;
  /** Has the history of the print the correction? */
  const corrected = () => String(job(w).tray_log).includes('"fix"');

  // the history cannot be saved for a while (the printer reports on): the line is not told again with every report
  offline(`CREATE TRIGGER no_fix BEFORE UPDATE OF tray_log ON printer_jobs WHEN NEW.tray_log LIKE '%"fix"%' BEGIN SELECT RAISE(ABORT, 'test'); END`);
  await correcting('fix-fails');
  await settle();
  offline('DROP TRIGGER no_fix');
  ok(await waitUntil(corrected, WAIT_MS), 'Rolle korrigiert: danach gemerkt');
  await settle();
  ok(corrections() === 1, `Rolle korrigiert steht genau einmal im Verlauf (${corrections()})`);

  // the app ends while saving: line and history agree afterwards (not watched all the time = no correction any more)
  k.dieAt('SET tray_log .*"fix"');
  await correcting('fix-dies');
  ok(await waitUntil(gone, WAIT_MS), 'Rolle korrigiert: die App ist beim Merken zu Ende');
  await restart(w);
  ok(await waitUntil(() => String(job(w).tray_log).includes('unseen'), WAIT_MS), 'Rolle korrigiert: nach dem Start wieder gefolgt');
  await settle();
  ok(corrections() === (corrected() ? 1 : 0), `Rolle korrigiert: Verlauf und Merkstand passen zusammen (${corrections()} Zeilen, ${job(w).tray_log})`);
} catch (e) {
  ok(false, `Fehler: ${e.message}`);
} finally {
  await k.end();
}
