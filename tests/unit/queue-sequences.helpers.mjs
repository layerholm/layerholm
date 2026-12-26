// Harness for the two waiting queues (phone notifications and webhooks): many random but repeatable sequences of events against stand-ins
// whose requests stay open until the harness answers them. After every sequence: every message arrives exactly once at every destination,
// the normal ones in the order they were created. The only allowed repeat is a process that dies after the receiver took a message
// and before the app could note it.
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pauseOver } from '../pause-over.mjs';
import { createInterface } from '../../layerholm/lib/core/interface.js';

/** Repeatable random numbers (mulberry32). @param {number} seed @returns {(n: number) => number} whole number from 0 to n-1 */
export function dice(seed) {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296 * n) | 0;
  };
}

/** Let everything that can run without an answer run. */
export async function settle() { for (let i = 0; i < 8; i++) await new Promise((ok) => setImmediate(ok)); }

/** @typedef {{ dest: string, id: string, gen: number, answer: (ok: boolean) => void }} OpenRequest */

/**
 * What the receivers took and which requests are still open. `unavoidable`: repeats that nothing can prevent (the process died between
 * the acceptance and the note of it); `fresh`: accepted, but maybe not noted yet (everything since the app last came to rest).
 */
export function world() {
  const state = { got: /** @type {{ dest: string, id: string }[]} */ ([]), open: /** @type {OpenRequest[]} */ ([]), down: /** @type {Set<string>} */ (new Set()),
    unavoidable: /** @type {Set<string>} */ (new Set()), fresh: /** @type {string[]} */ ([]), gen: 0, hold: false };
  return { ...state, state, request: (/** @type {string} */ dest, /** @type {string} */ id, /** @type {number} */ gen,
    /** @type {(ok: boolean) => Response} */ response) => arrive(state, { dest, id, gen }, response) };
}

/**
 * A request arrives at a receiver: answered at once, or kept open until the harness answers it.
 * @param {any} state of the world
 * @param {{ dest: string, id: string, gen: number }} from destination, message and the process it comes from
 * @param {(ok: boolean) => Response} response
 * @returns {Promise<Response>}
 */
function arrive(state, { dest, id, gen }, response) {
  if (gen !== state.gen) return Promise.reject(new Error('the process is gone'));
  return new Promise((resolve, reject) => {
    /** Answer it. @param {boolean} ok */
    const answer = (ok) => {
      if (gen !== state.gen) return reject(new Error('the process is gone'));
      const taken = ok && !state.down.has(dest);
      if (taken) { state.got.push({ dest, id }); state.fresh.push(`${dest} ${id}`); }
      resolve(response(taken));
    };
    if (state.hold) state.open.push({ dest, id, gen, answer }); else answer(true);
  });
}

/**
 * The webhook side of the app on a database, with nothing around it.
 * @param {any} db
 * @returns {ReturnType<typeof createInterface>}
 */
export function webhookApp(db) {
  return createInterface({ db, HttpError: /** @type {any} */ (Error), send: nothing, readBody: nothing, featOn: yes, logEvent: nothing, notifyTypes: types, appUrl: noUrl });
}
/** Not needed here. @returns {any} */
function nothing() { /* the harness has no web requests */ }
/** Every feature is on. @returns {boolean} */
function yes() { return true; }
/** The one kind of message the harness sends. @returns {Record<string, string>} */
function types() { return { wish: 'Wunsch' }; }
/** No address of the app: no links. @returns {string} */
function noUrl() { return ''; }

/**
 * One side of the harness (notifications or webhooks).
 * @typedef {Object} Side
 * @property {string[]} dests destinations
 * @property {string} waiting SQL that finds a row while something still waits
 * @property {string} schema tables of the queue
 * @property {(s: any) => any} create the app of a new process on s.db
 * @property {(s: any) => Promise<any>} run one run of the queue
 * @property {(s: any, id: string, key: string|null, urgent: boolean) => any} send a new message
 * @property {(s: any) => void} [quiet] switch the quiet hours
 */

/** One sequence on its own database file. @param {ReturnType<typeof world>} w @param {Side} side @param {string} file */
function sequence(w, side, file) {
  const s = { side, w, quiet: false, sent: /** @type {any[]} */ ([]), app: /** @type {any} */ (null), db: /** @type {any} */ (null) };
  return { ...s, start, restart, go };
  /** A new process on the database. @this {any} */
  function start() {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY'); // speed only: the process never really dies
    db.exec(side.schema);
    this.db = db;
    this.app = side.create(this);
  }
  /** The process dies: its database closes, its open requests get no answer. @this {any} */
  function restart() {
    w.fresh.forEach((taken) => w.unavoidable.add(taken)); // the process dies before it could note these
    w.fresh.length = 0;
    w.state.gen++;
    this.db.close();
    w.open.splice(0).forEach((r) => r.answer(false));
    this.start();
  }
  /** Keep a promise of the app; a dead process throws. @param {Promise<any>} p */
  function go(p) { p.catch(() => { /* the process it belonged to is gone */ }); }
}

/** A new message, sometimes urgent, with or without one-time key. @param {any} s @param {(n: number) => number} rnd */
function message(s, rnd) {
  const n = s.sent.length + 1, urgent = rnd(5) === 0, id = `id${n}`;
  s.sent.push({ id, urgent, dests: s.side.dests });
  s.go(Promise.resolve(s.side.send(s, id, rnd(2) ? `k${n}` : null, urgent)));
}

/** A destination goes down or comes back. @param {any} s @param {(n: number) => number} rnd */
function toggle(s, rnd) {
  const dest = s.side.dests[rnd(s.side.dests.length)];
  if (!s.w.down.delete(dest)) s.w.down.add(dest);
}

/** The receiver takes a message and the process dies before it can note it. @param {any} s */
function acceptAndDie(s) {
  const r = s.w.open.splice(0, 1)[0];
  if (!r) return;
  if (!s.w.down.has(r.dest)) s.w.unavoidable.add(`${r.dest} ${r.id}`);
  r.answer(true);
  s.restart();
}

/** The random steps, each with its share of 20. @type {Array<[number, (s: any, rnd: (n: number) => number) => void]>} */
const STEPS_OF_20 = [
  [6, message], [4, (s, rnd) => { if (s.w.open.length) s.w.open.splice(rnd(s.w.open.length), 1)[0].answer(true); }], [2, toggle],
  [1, (s) => { if (s.side.quiet) s.side.quiet(s); }], [1, (s) => s.go(s.side.run(s))], [1, (s) => pauseOver(s.db)], [1, (s) => s.restart()], [1, acceptAndDie],
  [1, (s) => { s.w.state.hold = !s.w.state.hold; }], [1, (s, rnd) => { message(s, rnd); message(s, rnd); }],
];

/** One random step. @param {any} s @param {(n: number) => number} rnd */
function step(s, rnd) {
  let what = rnd(20);
  const found = STEPS_OF_20.find(([share]) => (what -= share) < 0);
  if (found) found[1](s, rnd);
}

/** Everything works again: answer what is open and run the queue until nothing is left. @param {any} s */
async function calm(s) {
  s.w.down.clear(); s.w.state.hold = false; s.quiet = false;
  /** Is nothing waiting any more? */
  const empty = () => !s.db.prepare(s.side.waiting).get();
  for (let i = 0; i < 100 && !(i > 1 && !s.w.open.length && empty()); i++) {
    s.w.open.splice(0).forEach((r) => r.answer(true));
    await settle();
    if (!s.w.open.length) { pauseOver(s.db); s.go(s.side.run(s)); await settle(); }
  }
}

/**
 * Run the random sequences of one side and check each.
 * @param {Side} side
 * @param {{ seeds: number, steps: number, dir: string, use: (w: ReturnType<typeof world>) => void }} opts use: the stand-in takes the world
 */
export async function runSequences(side, { seeds, steps, dir, use }) {
  for (let seed = 1; seed <= seeds; seed++) {
    const w = world(), rnd = dice(seed), s = sequence(w, side, path.join(dir, `${seed}.db`));
    use(w);
    s.start();
    for (let i = 0; i < steps; i++) { step(s, rnd); await pause(rnd, w); }
    await calm(s);
    s.db.close();
    check(w, s.sent, `seed ${seed}`);
  }
}

/** Arrived, and only once unless nothing could prevent it. @param {any} w @param {string[]} arrived @param {{ dest: string, id: string, label: string }} m */
function arrivedRight(w, arrived, { dest, id, label }) {
  const times = arrived.filter((x) => x === id).length;
  assert.ok(times >= 1, `${label}: ${id} never reached ${dest}`);
  if (!w.unavoidable.has(`${dest} ${id}`)) assert.equal(times, 1, `${label}: ${id} reached ${dest} ${times} times; order ${arrived.join(',')}`);
}

/**
 * Check the result of one sequence.
 * @param {ReturnType<typeof world>} w
 * @param {{ id: string, urgent: boolean, dests: string[] }[]} sent messages in the order they were created
 * @param {string} label for the failure message
 */
export function check(w, sent, label) {
  const dests = [...new Set(sent.flatMap((m) => m.dests))];
  for (const dest of dests) {
    const arrived = w.got.filter((g) => g.dest === dest).map((g) => g.id);
    sent.filter((x) => x.dests.includes(dest)).forEach((m) => arrivedRight(w, arrived, { dest, id: m.id, label }));
    const normal = sent.filter((m) => !m.urgent && m.dests.includes(dest)).map((m) => m.id);
    const first = arrived.filter((id, i) => normal.includes(id) && arrived.indexOf(id) === i);
    assert.deepEqual(first, normal, `${label}: order at ${dest}`);
  }
}

/** Between two steps: usually everything runs that can, sometimes only a tick or two, so that steps meet in the middle of a run.
 * @param {(n: number) => number} rnd
 * @param {{ fresh: string[] }} w */
export async function pause(rnd, w) {
  if (rnd(4)) { await settle(); w.fresh.length = 0; return; }
  for (let ticks = rnd(4); ticks > 0; ticks--) await null;
}
