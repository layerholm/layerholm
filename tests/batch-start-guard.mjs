// Shared world of the batch start guard tests: two fake Moonraker printers on 127.0.0.1 and an app whose time runs four times faster and
// can be moved forward (tests/fast-clock.mjs). The second printer is held back by the heat warning while a test changes something.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ok, setFeatures, waitUntil, client, TESTS } from './helpers.mjs';
import { batchCalls, closeWorld, rowOf } from './batch-start-calls.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn, printOnce, statePolls } from './fake-moonraker.mjs';

const MINUTE_MS = 60_000;
/** Polls and heat retries come four times sooner; the two hours of a confirmation still take half an hour, far longer than a test. */
const CLOCK_SPEED = '4';
/** Target of a nozzle that heats up */
const HOT = 215;

/** Give the two printers a red spool each and fill the queue. @param {(...a: any[]) => Promise<any>} call @param {number[]} printers ids */
async function fill(call, printers) {
  await setFeatures(call, { queue: true, batch_start: true, heat_warning: true, printer_lock: true, repairs: true, printer_memo: true });
  await call('PUT', 'settings', { heat_warn_count: 2 });
  for (let n = 1; n <= 14; n++) await call('POST', `planned/upload?name=Part-${n}.gcode`, testGcode(0.4), 'a', 'application/octet-stream');
  await waitQueueFit(call, 2);
  for (const id of printers) await redSpoolOn(call, id);
}

/**
 * Start the app with the faster clock, sign in as "chef" and set everything up.
 * @returns {Promise<Record<string, any>>} fakes A and B, the printers, call, view, body, jump(minutes), ready, heldBack, outcome, refusedAfter, stop
 */
export async function startGuardWorld() {
  const password = crypto.randomBytes(9).toString('hex');
  const two = await startTwoPrinterApp(password);
  const { A, B, pA, pB } = two;
  const clock = path.join(two.s.data, 'clock-ahead');
  let ahead = 0;
  /** Let the app's clock jump forward. @param {number} minutes */
  const jump = (minutes) => { ahead += minutes * MINUTE_MS; fs.writeFileSync(clock, String(ahead)); };
  jump(0);
  const s = await two.s.restartServer({ NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${pathToFileURL(path.join(TESTS, 'fast-clock.mjs')).href}`,
    LH_FAST_T0: String(Date.now()), LH_FAST_K: CLOCK_SPEED, LH_FAST_OFFSET: clock });
  const call = client(s.H);
  await call('POST', 'auth/login', { name: 'chef', password });
  await fill(call, [pA.id, pB.id]);
  const world = { A, B, pA, pB, s, call, password, jump, ...batchCalls(() => call), stop: () => closeWorld(s, [A, B]) };
  return { ...world, ...steps(world) };
}

/** Uploads that started a print. @param {any} fake */
export const starts = (fake) => fake.got.filter((/** @type {any} */ g) => g.print).length;

/** Both printers idle, proposed and with nothing left over from the step before. @param {Record<string, any>} w @returns {Promise<any>} the window */
async function ready(w) {
  Object.assign(w.A, { target: 0 });
  Object.assign(w.B, { target: 0 });
  w.jump(2);
  let v;
  ok(await waitUntil(async () => { v = await w.view(); return !v.run?.active && v.printers.length === 2; }, 60000, 300), `both free (${JSON.stringify(v.left_out)})`);
  return v;
}

/** Start both: A starts, B waits because A heats. @param {Record<string, any>} w @param {string} name @returns {Promise<number>} starts B had before */
async function heldBack(w, name, send = w.call) {
  const v = await ready(w), before = starts(w.B);
  w.A.target = HOT;
  await statePolls(w.A); // the app has seen it heating
  ok((await send('POST', 'queue/batch', w.body(v))).status === 200, `${name}: the run begins`);
  let run;
  /** Does the second printer wait for the heating? */
  const waits = async () => { run = (await w.view()).run; return /Heiz-Warnung/.test(rowOf(run, w.pB)?.note); };
  ok(await waitUntil(waits, 30000, 200), `${name}: the second one waits (${JSON.stringify(run)})`);
  ok(rowOf(run, w.pA).state === 'started' && rowOf(run, w.pB).state === 'waiting' && starts(w.B) === before, `${name}: only the first one started`);
  return before;
}

/** Wait for the end of the run, then let A print what it got. @param {Record<string, any>} w @returns {Promise<any>} the row of B */
async function outcome(w) {
  let run;
  ok(await waitUntil(async () => { run = (await w.view()).run; return !run.active; }, 40000, 200), `the run ends (${JSON.stringify(run?.rows)})`);
  w.A.target = 0;
  ok(await printOnce(w.A, 'complete', async () => false), 'A printed');
  return rowOf(run, w.pB);
}

/**
 * A change while B waits: the heating ends and B is refused with that reason.
 * @param {Record<string, any>} w the world
 * @param {string} name
 * @param {() => Promise<unknown>} change
 * @param {RegExp} why
 */
async function refusedAfter(w, name, change, why) {
  const before = await heldBack(w, name);
  await change();
  w.A.target = 0;
  w.jump(2);
  const row = await outcome(w);
  ok(row.state === 'refused' && why.test(row.note) && starts(w.B) === before, `${name}: not started (${row.state}: ${row.note})`);
}

/** The steps every guard test is made of, bound to one world. @param {Record<string, any>} w the world */
const steps = (w) => ({
  ready: () => ready(w),
  heldBack: (/** @type {string} */ name, /** @type {any} */ send) => heldBack(w, name, send),
  outcome: () => outcome(w),
  refusedAfter: (/** @type {string} */ name, /** @type {() => Promise<unknown>} */ change, /** @type {RegExp} */ why) => refusedAfter(w, name, change, why),
});
