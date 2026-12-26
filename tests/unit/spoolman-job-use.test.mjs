// Every gram of a print leaves the stock exactly once, whatever comes first: the Spoolman report during the print or the booking of
// the job, with weighing, deleting, restoring and a restart in between. The real app runs over one database file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyMissing } from '../../layerholm/lib/db/restore-missing.js';
import { startApp } from './spoolman-job-use.helpers.mjs';

/** Numbers from a seed, the same every run. @param {number} seed */
function random(seed) {
  let x = seed;
  return (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
}

test('a report during the print and the booking afterwards take the print once', async () => {
  const app = startApp();
  await app.report(60);
  assert.equal(app.remaining(), 940, 'the report counts at once');
  app.book(100);
  assert.equal(app.remaining(), 900);
  assert.equal(app.consumed(), 100);
  app.close();
});

test('more reported than the file says: the stock stays as the device reported it', async () => {
  const app = startApp();
  await app.report(120);
  app.book(100);
  assert.equal(app.remaining(), 880);
  app.remove();
  assert.equal(app.remaining(), 980, 'the print gives back its 100 g, the rest was reported on top');
  app.close();
});

test('a spool that runs empty during the print is not charged twice', async () => {
  const app = startApp(30);
  await app.report(30);
  app.book(100);
  assert.equal(app.remaining(), 0);
  app.remove();
  assert.equal(app.remaining(), 30);
  app.close();
});

test('weighing wins: nothing is charged or credited on top of it', async () => {
  const app = startApp();
  await app.report(60);
  app.weigh(900);
  app.book(100);
  assert.equal(app.remaining(), 860, 'only the 40 g not reported yet');
  app.remove();
  assert.equal(app.remaining(), 900, 'the weighed value comes back, not the 60 g before it');
  app.close();
});

test('the job is never booked: the deduction of the device stays, also after a restart', async () => {
  const app = startApp();
  await app.report(60);
  app.restart();
  assert.equal(app.remaining(), 940);
  app.book(100);
  assert.equal(app.remaining(), 900, 'remembered over the restart');
  app.close();
});

/**
 * One step of a random run: a report, the booking, the scale, a restart, or delete and restore.
 * @param {{ app: any, pick: (n: number) => number, grams: number, state: Record<string, any> }} run
 */
async function step({ app, pick, grams, state }) {
  const what = pick(6);
  if (what <= 1 && !state.booked) {
    const g = 1 + pick(40);
    await app.report(g);
    state.reported += g;
    state.trail.push(`report ${g}`);
  } else if (what === 2 && !state.booked) {
    app.book(grams);
    state.booked = true;
    state.trail.push(`book ${grams}`);
  } else if (what === 3) {
    state.base = 500 + pick(300); // low enough that deleting the print afterwards stays below the full spool
    state.weighed = state.booked ? Math.max(grams, state.reported) : state.reported;
    app.weigh(state.base);
    state.trail.push(`weigh ${state.base}`);
  } else if (what === 4) {
    app.restart();
    state.trail.push('restart');
  } else if (what === 5 && state.booked) {
    app.remove();
    app.restore();
    state.trail.push('delete+restore');
  }
}

/**
 * One random run. The expected stock: what was weighed last (or the full spool) minus every gram printed since, where a booked print
 * counts its file's grams or, if the device reported more, what it reported.
 * @param {number} seed
 */
async function randomRun(seed) {
  const pick = random(seed), app = startApp(), grams = 50 + pick(150);
  const state = { reported: 0, weighed: 0, base: 1000, booked: false, trail: [] };
  for (let i = 0; i < 12; i++) {
    await step({ app, pick, grams, state });
    const gone = state.booked ? Math.max(grams, state.reported) : state.reported;
    assert.equal(app.remaining(), state.base - (gone - state.weighed), `seed ${seed}: ${state.trail.join(', ')}`);
  }
  app.close();
}

test('random order of report, booking, weighing, delete, restore and restart', async () => {
  for (let seed = 1; seed <= 80; seed++) await randomRun(seed * 7919);
});

test('a backup without the table: the notes go, without a word about photos', () => {
  const app = startApp(), db = app.db();
  db.prepare("INSERT INTO spoolman_job_use (spool_id, usage_id, grams, jobs) VALUES (1, 1, 5, '[1]')").run();
  db.exec("ATTACH ':memory:' AS bk");
  assert.equal(emptyMissing(db), 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM spoolman_job_use').get().n, 0);
  db.exec('DETACH bk');
  app.close();
});

test('a replacement spool that took over: each spool loses its share once', async () => {
  const app = startApp(50);
  await app.report(50, 1);
  await app.report(50, 2);
  app.db().prepare("UPDATE printer_jobs SET state = 'FINISH', ended_at = ?, tray_log = ?")
    .run(new Date().toISOString(), '[[0,"0:0:1",1],[50,"0:0:2",2],[100,"0:254:1",null]]');
  app.book(100);
  assert.deepEqual([app.remaining(1), app.remaining(2)], [0, 950]);
  app.close();
});

test('unknown remainder: the consumption log counts the print once, before and after weighing', async () => {
  const app = startApp(/** @type {any} */ (null));
  await app.report(60);
  assert.equal(app.consumed(), 60, 'the report counts at once');
  app.db().prepare('UPDATE spools SET remaining_g = 800 WHERE id = 1').run(); // put on the scale: 60 g are gone already
  app.book(100);
  assert.equal(app.consumed(), 100);
  assert.equal(app.remaining(), 760);
  app.close();
});

test('unknown remainder: it stays unknown', async () => {
  const app = startApp(/** @type {any} */ (null));
  await app.report(100);
  app.book(100);
  assert.equal(app.consumed(), 100);
  assert.equal(app.db().prepare('SELECT remaining_g AS g FROM spools WHERE id = 1').get().g, null);
  app.close();
});

test('more reported than the spool had: the log does not count the surplus twice', async () => {
  const app = startApp(100);
  await app.report(150);
  await app.report(20);
  assert.equal(app.consumed(), 100, 'what the spool really lost');
  app.book(170);
  assert.deepEqual([app.consumed(), app.remaining()], [170, 0]);
  app.remove();
  assert.equal(app.remaining(), 100);
  app.close();
});
