// Random sequences of a printer through the real adapters, the jobs module and the booking: starts, pauses, ends, lost connection,
// doubled messages, missing fields, a wrong printer clock, app restarts, a time of 8 days between prints. The test keeps its own list
// of what the printer really printed and compares it with the jobs, prints and messages. Repeat: LH_SEED=<seed> LH_RUNS=1.
// Not covered on purpose (known limit): a printer that gives old numbers out again (reused-job-number.test.mjs has these cases).
import { followDate } from './pass-time.mjs';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PRINTER, CONFIG, app } from './reported-job.helpers.mjs';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { rng, firstSeed, runs } from './random.helpers.mjs';

const KINDS = ['moonraker', 'octoprint', 'prusalink', 'raise3d', 'creality', 'bambu'];
/** Interfaces that name every job with a number; Creality's number is the start time. */
const NUMBERED = new Set(['moonraker', 'prusalink', 'raise3d', 'creality', 'bambu']);
const NAMES = ['Halter', 'Deckel', 'Klemme'];
const PRINT_S = 3600;
const BASE = Date.parse('2026-06-01T08:00:00Z');
const say = process.stdout.write.bind(process.stdout);
/** The app logs every job: not wanted here. */
console.log = () => {};

/** Let the file fetch and the messages finish. @returns {Promise<void>} */
async function settle() { for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve)); }

/**
 * OctoPrint names no end: its adapter remembers the running print, so one connection stays for the life of the app.
 * @param {any} w
 * @param {string} state
 * @returns {Promise<any>} raw report
 */
async function octoMessage(w, state) {
  const p = w.print, running = state === 'RUNNING' || state === 'PAUSE';
  const file = p ? { name: `${p.name}.gcode`, path: `${p.name}.gcode`, origin: 'local' } : {};
  const table = { '/api/job': { state: state === 'PAUSE' ? 'Paused' : running ? 'Printing' : 'Operational', job: { file },
    progress: p ? { completion: p.percent, printTime: Math.max(1, Math.round((w.time.now() - p.began) / 1000)) } : {} },
  '/api/printer': { state: { flags: { printing: state === 'RUNNING', paused: state === 'PAUSE' } }, temperature: {} } };
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => Response.json(table[new URL(String(url)).pathname] ?? {});
  try {
    w.octo.start();
    for (let i = 0; i < 100 && w.octo.live().status !== 'connected'; i += 1) await new Promise((resolve) => setImmediate(resolve));
    w.octo.stop();
    return structuredClone(w.octo.raw());
  } finally { globalThis.fetch = real; }
}

/** The app with a notification stand-in that keeps the messages that were not taken back. @param {any} w @returns {void} */
function startApp(w) {
  w.octo = createOctoPrint({ getConfig: () => CONFIG, log: console });
  /** Count the message of a job. */
  const notify = async (type, key) => { if (String(key).startsWith('job:')) w.messages.set(key, (w.messages.get(key) || 0) + 1); };
  /** Settings and stock of the notifications: nothing to do here. */
  const rest = { notifyConfig: () => ({ low_g: 100 }), stockTick: () => null };
  /** A message taken back does not count. */
  const withdraw = (key) => w.messages.delete(key);
  w.live = w.a.start(1, { ...rest, withdraw, notify });
}
/** The message a printer sends now: the print, or idle without one. @param {any} w @param {string} state @returns {Promise<any>} */
async function message(w, state) {
  if (w.kind === 'octoprint') return octoMessage(w, state);
  const p = w.print;
  if (!p || state === 'IDLE') return PRINTER[w.kind]({ state: 'IDLE', percent: 0, printed: 0, id: null, name: '' });
  const printed = Math.max(1, Math.round((w.time.now() - p.began) / 1000));
  return PRINTER[w.kind]({ state, percent: p.percent, printed, id: w.kind === 'creality' ? Math.round(p.began / 1000) : p.id, name: p.name });
}
/** One report reaches the app (if it can). Missing fields and a wrong clock now and then. @param {any} w @param {string} state @returns {Promise<void>} */
async function send(w, state) {
  if (!w.connected) return;
  const raw = await message(w, state);
  const flaw = w.r.next();
  if (flaw < 0.04) delete raw.print.mc_percent;
  else if (flaw < 0.08) raw.print.gcode_start_time = w.r.pick([undefined, '946684800', String(Math.round(Date.now() / 1000) + 86400 * 400)]);
  w.live(raw);
  if (w.r.chance(0.15)) w.live(raw);
  await settle();
  if (w.print && state !== 'IDLE' && raw.print.gcode_state === state) w.print.seen.add(state);
}
/** Progress and time move on. @param {any} w @param {number} seconds @returns {void} */
function pass(w, seconds) {
  mock.timers.tick(seconds * 1000);
  const p = w.print;
  if (p && !p.paused && !p.ended) p.percent = Math.min(99, p.percent + Math.round((seconds / PRINT_S) * 100));
}
/** A new print starts at the printer. @param {any} w @returns {Promise<void>} */
async function begin(w) {
  w.number += 1;
  w.print = { id: NUMBERED.has(w.kind) ? w.number : null, name: w.r.pick(NAMES), percent: 1, began: w.time.now(), paused: false, ended: null, seen: new Set() };
  w.prints.push(w.print);
  pass(w, 30);
  await send(w, 'RUNNING');
}
/** The running print ends; the printer keeps showing it for a while. @param {any} w @param {'FINISH'|'FAILED'} how @returns {Promise<void>} */
async function end(w, how) {
  Object.assign(w.print, { ended: how, paused: false, percent: how === 'FINISH' ? 100 : w.print.percent });
  await send(w, how);
}
/** Without a print: the printer is idle and the app sees it long enough to know. @param {any} w @returns {Promise<void>} */
async function idle(w) {
  for (let i = 0; i < 4; i += 1) { await send(w, 'IDLE'); mock.timers.tick(10000); }
}
/** Steps while a print runs, and while none does (a repeated entry is more frequent). */
const WHILE_PRINTING = ['go', 'go', 'go', 'pause', 'finish', 'finish', 'fail', 'lost', 'back', 'restart', 'clock'];
const WHILE_IDLE = ['begin', 'begin', 'idle', 'again', 'long', 'lost', 'back', 'restart', 'clock'];
/** Ways the clock is set, in ms: minutes, hours, weeks, years */
const CLOCK_JUMPS = [2 * 60000, -2 * 60000, 3 * 3600000, -3 * 3600000, 20 * 86400000, -20 * 86400000, 800 * 86400000, -800 * 86400000];
/** How far behind a computer without a clock chip can start, in ms */
const BEHIND = [-3 * 60000, -3 * 3600000, -20 * 86400000, -800 * 86400000];
/** The app's clock is set this far off the true time; no time passes. @param {any} w @param {number} off ms */
function setClock(w, off) {
  const ms = off - (Date.now() - w.time.now());
  w.trace.push(`(clock ${off / 60000} min)`);
  mock.timers.setTime(Date.now() + ms);
  w.time.jump(ms);
}
/**
 * A clock that is off when the app ends cannot be told from time without the app (documented limit): before a restart the clock is put
 * right, and the printer's next report lets the app take it over. After the start it may be behind (a computer without a clock chip).
 * @param {any} w
 * @returns {Promise<void>}
 */
async function rightBeforeRestart(w) {
  if (Math.abs(Date.now() - w.time.now()) < 60000) return;
  setClock(w, 0);
  const p = w.print;
  if (p) await send(w, p.ended || (p.paused ? 'PAUSE' : 'RUNNING'));
}
/** One random step of printer, network or app. @param {any} w @returns {Promise<void>} */
async function step(w) {
  const p = w.print, running = p && !p.ended;
  const what = w.r.pick(running ? WHILE_PRINTING : WHILE_IDLE);
  w.trace.push(what);
  if (what === 'clock') setClock(w, w.r.pick(CLOCK_JUMPS));
  else if (what === 'go') { pass(w, w.r.pick([3, 20, 90, 200])); await send(w, p.paused ? 'PAUSE' : 'RUNNING'); }
  else if (what === 'pause') { p.paused = !p.paused; pass(w, w.r.pick([5, 600])); await send(w, p.paused ? 'PAUSE' : 'RUNNING'); }
  else if (what === 'finish') { pass(w, 60); await end(w, 'FINISH'); }
  else if (what === 'fail') { pass(w, 60); await end(w, 'FAILED'); }
  else if (what === 'begin') { if (!w.connected) w.connected = true; await idle(w); await begin(w); }
  else if (what === 'idle') await idle(w);
  else if (what === 'again') { if (p) await send(w, p.ended); }
  else if (what === 'long') { w.print = null; mock.timers.tick(w.r.pick([2, 26, 200]) * 3600000); }
  else if (what === 'lost') { w.connected = false; pass(w, w.r.pick([30, 400, 1200])); }
  else if (what === 'back') { w.connected = true; pass(w, 3); if (p) await send(w, p.ended || (p.paused ? 'PAUSE' : 'RUNNING')); }
  else if (what === 'restart') await restartApp(w, p);
}
/** The app is ended and started again, now and then with a clock that is behind. @param {any} w @param {any} p @returns {Promise<void>} */
async function restartApp(w, p) {
  await rightBeforeRestart(w);
  pass(w, w.r.pick([5, 120, 900]));
  startApp(w);
  if (w.r.chance(0.3)) setClock(w, w.r.pick(BEHIND));
  if (p) await send(w, p.ended || (p.paused ? 'PAUSE' : 'RUNNING'));
}
/** Must the app have a job for this print? Seen running, or seen ended with a number it can create a job from. @param {any} w @param {any} p @returns {boolean} */
const expected = (w, p) => p.seen.has('RUNNING') || p.seen.has('PAUSE') || (NUMBERED.has(w.kind) && p.seen.size > 0);
/** The rules after the last report. @param {any} w @param {string} where @returns {void} */
function judge(w, where) {
  const jobs = w.a.jobs(), prints = w.a.prints();
  const want = w.prints.filter((p) => expected(w, p));
  const shown = jobs.map((j) => `${j.name} ${j.state} ${j.ended_at ? '' : 'open'}`).join(', ');
  const list = want.map((p) => `${p.name} ${p.ended || 'running'} [${[...p.seen]}]`).join(', ');
  assert.equal(jobs.length, want.length, `one job per print ${where}\n jobs: ${shown}\n prints: ${list}`);
  jobs.forEach((job, i) => {
    assert.ok(job.ended_at, `no job stays running ${where}: ${job.name} ${job.state}`);
    assert.equal(job.name, want[i].name, `name of the job ${where}`);
    if (want[i].ended && want[i].seen.has(want[i].ended)) assert.equal(job.state, want[i].ended, `result of ${job.name} ${where}`);
    assert.ok((w.messages.get(`job:${job.id}`) || 0) <= 1, `at most one "done" message ${where}`);
  });
  const booked = jobs.filter((j) => j.print_id);
  assert.equal(new Set(booked.map((j) => j.print_id)).size, booked.length, `no print for two jobs ${where}`);
  assert.equal(prints.length, booked.length, `every print belongs to one job ${where}`);
  jobs.forEach((job, i) => { if (want[i].seen.has('RUNNING')) assert.ok(job.print_id, `a print seen running is booked ${where}: ${job.name}`); });
}
/** One whole sequence. @param {number} seed @returns {Promise<void>} */
async function sequence(seed) {
  const r = rng(seed);
  const w = { r, kind: r.pick(KINDS), a: app(), live: null, connected: true, print: null, prints: [], number: 0, trace: [], messages: new Map() };
  mock.timers.enable({ apis: ['Date'], now: BASE });
  w.time = followDate();
  try {
    startApp(w);
    const steps = r.int(6, 24);
    for (let i = 0; i < steps; i += 1) await step(w);
    w.connected = true;
    if (w.print && !w.print.ended) { pass(w, 20); await send(w, w.print.paused ? 'PAUSE' : 'RUNNING'); pass(w, 60); await end(w, 'FINISH'); }
    w.print = null;
    await idle(w);
    judge(w, `(seed ${seed}, ${w.kind}: ${w.trace.join(' ')})`);
  } finally { w.time.stop(); mock.timers.reset(); }
}

test('OctoPrint: a new print of the same file days after an unseen end is a job of its own', async () => {
  const w = { r: rng(1), kind: 'octoprint', a: app(), live: null, connected: true, print: null, prints: [], number: 0, trace: [], messages: new Map() };
  w.r.pick = (list) => list[0];
  w.r.next = () => 0.5;
  w.r.chance = () => false;
  mock.timers.enable({ apis: ['Date'], now: BASE });
  w.time = followDate();
  try {
    startApp(w);
    await begin(w);
    pass(w, 600);
    await send(w, 'RUNNING');
    w.connected = false;
    mock.timers.tick(200 * 3600000);
    w.connected = true;
    w.print = null;
    await idle(w);
    await begin(w);
    pass(w, 60);
    await end(w, 'FINISH');
    judge(w, '(same file again after eight days)');
  } finally { w.time.stop(); mock.timers.reset(); }
});

test('random printer sequences: one job per print, one message, nothing stays open', async () => {
  const start = firstSeed(100), count = runs(30);
  for (let seed = start; seed < start + count; seed += 1) await sequence(seed);
  say(`seeds ${start}..${start + count - 1} passed\n`);
});
