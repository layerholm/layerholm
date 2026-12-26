// Buttons under an old Telegram message: they never overwrite what was saved meanwhile, and they stay as long as there is
// still something to book. Real jobs module, real booking, real button dispatcher.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTelegramButtons } from '../../layerholm/lib/core/extra-modules.js';
import { PRINTER, app, booked, running, settle } from './reported-job.helpers.mjs';

/** The button dispatcher around a test world. @param {ReturnType<typeof app>} world @param {object} [assist] instead of the booking */
function buttons(world, assist = world.booking) {
  /** A row of the test database. */
  const getRow = (table, id) => world.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  const core = { db: world.db, getRow, prTag: () => '', assist, timelapse: null, HttpError: Error, bot: {}, late: { functionAn: () => true } };
  createTelegramButtons(/** @type {any} */ (core));
  return /** @type {any} */ (core).onBotButton;
}

/** A print that was booked at the start and has finished: it waits for its rating. */
async function finished() {
  const world = await booked('moonraker', { ...running, id: 1 });
  world.start()(await PRINTER.moonraker({ ...running, id: 1, state: 'FINISH', percent: 100, printed: 700 }));
  await settle();
  const job = world.jobs()[0];
  await world.booking.finalizeJob(job.id);
  /** The stored print. */
  const print = () => world.prints()[0];
  return { world, print };
}

test('an old "good" button does not overwrite a rating from the app', async () => {
  for (const [set, answer] of [
    ["success = 0, fail_reason = 'Warping'", 'Fehldruck</b> (Warping)'],
    ["success = 1, flawed = 1, fail_reason = 'Stringing'", 'gut mit Mängeln</b> (Stringing)'],
    ["success = 0, parts_ok = 2, parts_total = 3, fail_reason = '<x>'", 'teilweise gut</b> (&lt;x&gt;)'],
    ['success = 1, flawed = 0', '<b>gut</b>.'],
  ]) {
    const { world, print } = await finished();
    world.db.exec(`UPDATE prints SET ${set}, review = 0`); // what saving in the app stores
    const before = { ...print() };
    const reply = await buttons(world)(`r:${print().id}:good`);
    assert.ok(reply.html.startsWith('Schon bewertet: ') && reply.html.includes(answer), reply.html);
    assert.match(reply.html, /Ändern kannst du das in der App unter Drucke/);
    assert.deepEqual({ ...print() }, before, set);
    assert.equal(reply.done, true);
    const book = await buttons(world)(`b:${world.jobs()[0].id}:good`);
    assert.ok(book.html.includes(answer), `the booking button says the same: ${book.html}`);
  }
});

test('an open rating is still taken by the button, once', async () => {
  const { world, print } = await finished();
  assert.equal(print().review, 1);
  const press = buttons(world);
  assert.match((await press(`r:${print().id}:failed`)).html, /Bewertet: <b>Fehldruck/);
  assert.equal(print().review, 0);
  assert.match((await press(`r:${print().id}:good`)).html, /^Schon bewertet/);
});

test('a rating chosen while the print still ran stays at its end', async () => {
  const world = await booked('moonraker', { ...running, id: 1 });
  world.db.exec('UPDATE prints SET success = 0'); // marked as failed in the app during the print
  world.start()(await PRINTER.moonraker({ ...running, id: 1, state: 'FINISH', percent: 100, printed: 700 }));
  await settle();
  await world.booking.finalizeJob(world.jobs()[0].id);
  assert.equal(world.prints()[0].review, 0);
  assert.match((await buttons(world)(`r:${world.prints()[0].id}:good`)).html, /^Schon bewertet: <b>Fehldruck/);
});

test('the rating buttons stay while the print still runs', async () => {
  const world = await booked('moonraker', { ...running, id: 1 });
  const reply = await buttons(world)(`r:${world.prints()[0].id}:good`);
  assert.deepEqual([reply.html, reply.done], ['Der Druck läuft noch.', false]);
});

test('the booking buttons stay until the booking has worked', async () => {
  const world = app();
  world.db.exec(`INSERT INTO printer_jobs (task_key, name, state, printer_id, started_at, ended_at)
    VALUES ('k', 'Holder', 'FINISH', 1, '2026-12-26T08:00:00Z', '2026-12-26T09:00:00Z')`);
  const id = world.jobs()[0].id;
  for (const why of ['Eine Rolle ist unklar. Erfasse den Druck in der App.', 'Keine Druckdatei. Erfasse den Druck in der App.']) {
    const reply = await buttons(world, { bookJob: () => why })(`b:${id}:good`);
    assert.deepEqual([reply.html, reply.done, reply.buttons], [why, false, []]);
  }
  const reply = await buttons(world)(`b:${id}:good`);
  assert.match(reply.html, /^✅ Gebucht/);
  assert.equal(reply.done, true, 'booked: the buttons go');
  assert.equal((await buttons(world)('b:999:good')).done, true, 'no such job: the buttons go');
});
