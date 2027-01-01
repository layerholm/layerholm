// Stand-ins for tests of jobs across restarts and reused job numbers: the five printer interfaces (real adapters), the jobs module with the
// real booking on a database, and helpers to let time pass. A "restart" is a new jobs module on the same database with an empty runtime.
import { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTablesAccess } from '../../layerholm/lib/db/tables.js';
import { createOrders } from '../../layerholm/lib/printing/orders.js';
import { createPrintBooking } from '../../layerholm/lib/printing/print-auto-booking.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';
import { raise3dState } from '../../layerholm/lib/printers/adapters/raise3d.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { followDate } from './pass-time.mjs';

export const PRINTS = tempDir('lh-resume-');
fs.writeFileSync(path.join(PRINTS, 'part.gcode.3mf'), 'x');
const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; fs.rmSync(PRINTS, { recursive: true, force: true }); });
export const CONFIG = { enabled: true, ip: '192.0.2.7', code: 'key', login: '' };
/** Short stand-in for the test. */
const silent = { log: () => {}, warn: () => {}, error: () => {} };
export const HOUR_S = 3600;

// ---------- The printers: answers as the adapters read them ----------
/** Run a connection until its first state is there. @param {any} connection @returns {Promise<any>} raw report */
async function firstRaw(connection) {
  connection.start();
  // no timer: the answers are made here, and a 5 ms timer takes 15 ms on Windows
  for (const end = performance.now() + 3000; !connection.live().last_msg_at && performance.now() < end;) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(connection.live().last_msg_at, `no state: ${connection.live().error}`);
  const raw = connection.raw();
  connection.stop();
  return raw;
}
/** Fetch stand-in by path. @param {Record<string, any>} table @returns {void} */
function answers(table) {
  /** The stand-in itself. @param {any} url */
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return realFetch(url, options);
    const body = table[new URL(String(url)).pathname];
    if (typeof body === 'number') return new Response('', { status: body });
    return body === undefined ? new Response('', { status: 404 }) : Response.json(body);
  };
}
const MOON_STATE = { RUNNING: 'printing', PAUSE: 'paused', FINISH: 'complete', FAILED: 'cancelled', IDLE: 'standby' };
/**
 * One report of each interface. printed = seconds printed so far, percent = progress, id = job number (null: none).
 * @type {Record<string, (o: { state: string, percent: number, printed: number, id: number|null, name: string }) => Promise<any>>}
 */
export const PRINTER = {
  /** moonraker answers through its real adapter. */
  moonraker: async ({ state, percent, printed, id, name }) => {
    const file = state === 'IDLE' ? '' : `${name}.gcode`;
    answers({ '/printer/objects/list': { result: { objects: ['print_stats', 'virtual_sdcard'] } },
      '/printer/objects/query': { result: { status: { print_stats: { state: MOON_STATE[state], filename: file, total_duration: printed, print_duration: printed },
        virtual_sdcard: { progress: percent / 100 } } } },
      '/server/history/list': { result: { jobs: id === null ? [] : [{ job_id: id, filename: file }] } } });
    return firstRaw(createMoonraker({ getConfig: () => CONFIG, log: silent }));
  },
  /** octoprint answers through its real adapter. */
  octoprint: async ({ state, percent, printed, name }) => {
    const running = state === 'RUNNING' || state === 'PAUSE';
    const flags = { printing: state === 'RUNNING', paused: state === 'PAUSE', error: state === 'ERROR' };
    answers({ '/api/job': { state: state === 'PAUSE' ? 'Paused' : running ? 'Printing' : 'Operational',
      job: { file: running ? { name: `${name}.gcode`, path: `${name}.gcode`, origin: 'local' } : {} },
      progress: running ? { completion: percent, printTime: printed } : {} },
    '/api/printer': state === 'OFFLINE' ? 409 : { state: { text: state, flags }, temperature: {} } });
    return firstRaw(createOctoPrint({ getConfig: () => CONFIG, log: silent }));
  },
  /** prusalink answers through its real adapter. */
  prusalink: async ({ state, percent, printed, id, name }) => {
    const running = state !== 'IDLE';
    const words = { RUNNING: 'PRINTING', PAUSE: 'PAUSED', FINISH: 'FINISHED', FAILED: 'STOPPED', IDLE: 'IDLE', ERROR: 'ERROR' };
    answers({ '/api/v1/status': { printer: { state: words[state] }, ...(running ? { job: { id: id ?? undefined, progress: percent, time_printing: printed } } : {}) },
      '/api/v1/job': { id, file: { display_name: `${name}.gcode` } } });
    return firstRaw(createPrusaLink({ getConfig: () => CONFIG, log: silent }));
  },
  /** raise3d answers through its real adapter. */
  raise3d: async ({ state, percent, printed, id, name }) => {
    const words = { RUNNING: 'running', PAUSE: 'paused', FINISH: 'completed', FAILED: 'stopped', IDLE: 'idle', ERROR: 'error' };
    const job = state === 'IDLE' ? null : { job_id: id, file_name: `${name}.gcode`, print_progress: percent, printed_time: printed };
    /** Short stand-in for the test. */
    const poll = async () => raise3dState({ run: { running_status: words[state] }, bed: null, temps: [], job });
    return firstRaw(createPoller({ iface: 'raise3d', getConfig: () => CONFIG, configured: () => true, poll, log: silent }));
  },
  /** creality answers through its real adapter. */
  creality: async ({ state, percent, printed, id, name }) => {
    const code = { RUNNING: 1, PAUSE: 5, FINISH: 2, FAILED: 3, IDLE: 0 }[state];
    class Socket {
      readyState = 1;
      /** Open and send the whole state once. */
      constructor() {
        queueMicrotask(() => { this.onopen?.(); this.onmessage?.({ data: JSON.stringify({ state: code, printFileName: `/x/${name}.gcode`, printProgress: percent,
          printJobTime: printed, ...(id === null ? {} : { printStartTime: id }) }) }); });
      }
      /** Nothing to send. */
      send() {}
      /** Nothing to close. */
      close() {}
    }
    return firstRaw(createCreality({ getConfig: () => CONFIG, log: silent, WebSocketImpl: Socket }));
  },
  bambu: async ({ state, percent, printed, id, name }) => ({ print: { gcode_state: state, mc_percent: percent, subtask_name: name, gcode_file: `${name}.gcode`,
    task_id: id === null ? '0' : String(id), gcode_start_time: String(Math.round(Date.now() / 1000) - printed) } }),
};

// ---------- The app around the jobs module ----------
/**
 * New jobs module with an empty runtime, as after a start of the app; returns "a report of the printer arrives".
 * @param {{ db: DatabaseSync, getRow: Function, sent: any[], assist: object, sug: object, notifications?: object }} world
 * @param {number} pid
 * @returns {((raw: any) => void) & { orders: any }}
 */
function jobsModule({ db, getRow, sent, assist, sug, notifications: own, connection }, pid) {
  const runtime = { pid, lastSeen: { state: null, name: null, key: null } };
  /** Short stand-in for the test. */
  const notifications = { notifyConfig: () => ({ low_g: 100 }), withdraw: () => {}, stockTick: () => {}, notify: async (type, key, msg) => sent.push(msg) };
  const orders = createOrders({ db, HttpError: Error, getRow, transaction: createTablesAccess({ db }).transaction, round2: (n) => n, PRINTFILES_DIR: PRINTS, THUMB_DIR: PRINTS,
    /** Short stand-in for the test. */
    storage: { canWrite: () => true }, parseFile: () => ({ plates: [] }), deleteFile: () => {}, suggestFor: () => sug, queueHintAfter: () => {},
    /** Short stand-in for the test. */
    queueHintDuring: () => {}, mainPrinterId: () => 1, printerConfig: () => ({ ...CONFIG, iface: 'moonraker', fetch: true, ...connection?.config }),
    runtimes: new Map([[pid, runtime]]),
    rtMain: () => runtime, connOf: () => ({ fetchFile: async () => 'part.gcode.3mf', ...connection }), prTag: () => '', unitsOf: () => [], amsToApp: () => new Map(),
    ACTIVE: new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']), jobByKey: (k) => db.prepare('SELECT * FROM printer_jobs WHERE task_key = ?').get(k),
    /** Short stand-in for the test. */
    fmtDur: (s) => `${s} s`, escH: (s) => s, effRemaining: () => 700, spoolLabel: () => 'Rot', DEFAULT_SPOOL_G: 1000, featOn: () => true,
    /** Short stand-in for the test. */
    notifications: own ? { ...notifications, ...own } : notifications, power: { fresh: () => null, keyOf: () => '', closeJobEnergy: async () => {} },
    roleOf: () => 'printer', getAssist: () => assist, getTimelapse: () => null });
  return Object.assign((raw) => { orders.trackJob(raw, runtime); }, { orders });
}

/**
 * So much time passed: move the stored times of a job back.
 * @param {DatabaseSync} db
 * @param {any} job
 * @param {number} hours
 * @returns {void}
 */
export function moveBack(db, job, hours) {
  for (const column of ['started_at', 'seen_at', 'ended_at'].filter((name) => job[name])) {
    const back = new Date(Date.parse(job[column]) - hours * HOUR_S * 1000).toISOString();
    db.prepare(`UPDATE printer_jobs SET ${column} = ? WHERE id = ?`).run(back, job.id);
  }
}

/**
 * The real booking module on the test database; a print file of 300 g with a certain spool.
 * @param {DatabaseSync} db
 * @param {Function} getRow
 * @param {{ plate: object, sug: object }} plan
 * @returns {Record<string, Function>}
 */
function bookingOn(db, getRow, plan) {
  /** Book a print like savePrint does (without costs). @param {any} p @returns {any} */
  const savePrint = (p, alongside) => {
    const id = Number(db.prepare('INSERT INTO prints (name, date) VALUES (?, ?)').run(p.name, p.date).lastInsertRowid);
    db.prepare('UPDATE printer_jobs SET print_id = ? WHERE id = ?').run(id, p.job_id);
    alongside?.(id);
    return { id, cost: { total: 0 } };
  };
  /** Short stand-in for the test. */
  return createPrintBooking({ db, getRow, getSettings: () => ({}), DATA_DIR: PRINTS, PRINTFILES_DIR: PRINTS, savePrint, updatePrint: () => {},
    /** Short stand-in for the test. */
    costsNewCompute: () => {}, backupSplit: () => {}, transaction: (fn) => fn() },
  { formatGrams: (g) => `${g} g`, localDay: () => '2026-12-23', photo: async () => null, planFor: () => plan });
}

/**
 * Database, booking and a list of sent messages; start() gives a jobs module like after a start of the app.
 * @returns {{ db: DatabaseSync, sent: any[], booking: Record<string, Function>,
 *   start: (pid?: number, notifications?: object, connection?: object) => ((report: any) => void) & { orders: any },
 *   jobs: () => any[], prints: () => any[], age: (hours: number) => void }}
 */
export function app() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  /** Short stand-in for the test. */
  const getRow = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  const sent = [];
  const plan = { plate: { duration_s: HOUR_S }, sug: { filaments: [{ used_g: 300, best: 1 }], hotend_ids: [] } };
  const booking = bookingOn(db, getRow, plan);
  /** Short stand-in for the test. */
  const assist = { ...booking, onJobDone: () => {}, checkJobStart: () => {}, photo: async () => null };
  /** Short stand-in for the test. */
  const start = (pid = 1, notifications = undefined, connection = undefined) => {
    const world = { db, getRow, sent, assist, sug: plan.sug, notifications, connection };
    return jobsModule(world, pid);
  };
  /** Short stand-in for the test. */
  const jobs = () => db.prepare('SELECT * FROM printer_jobs ORDER BY id').all();
  /** Short stand-in for the test. */
  const prints = () => db.prepare('SELECT * FROM prints ORDER BY id').all();
  /** Time passes for every stored job. */
  const age = (/** @type {number} */ hours) => jobs().forEach((job) => moveBack(db, job, hours));
  return { db, sent, start, jobs, prints, age, booking };
}
/** Let the file fetch and the messages finish. @returns {Promise<void>} */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
/** The printer keeps reporting "not printing" long enough. @param {(raw: any) => void} report @param {any} raw @returns {void} */
export function quiet(report, raw) {
  const realNow = Date.now, time = followDate();
  try {
    for (let i = 0; i < 4; i += 1) { Date.now = () => realNow() + i * 10000; report(raw); }
  } finally { Date.now = realNow; time.stop(); }
}
export const running = { state: 'RUNNING', percent: 30, printed: 600, id: null, name: 'Halter' };
/** A print is running and booked, then the app stops. @param {string} kind @param {object} [first] @returns {Promise<ReturnType<typeof app>>} */
export async function booked(kind, first = running) {
  const a = app();
  a.start()(await PRINTER[kind](first));
  await settle();
  assert.equal(a.prints().length, 1, 'booked at the start');
  return a;
}
/** One hour later the app is back and the printer reports this. @param {ReturnType<typeof app>} a @param {string} kind @param {object} now */
export async function later(a, kind, now) {
  a.age(1);
  const report = a.start();
  const raw = await PRINTER[kind]({ ...running, percent: 60, printed: 600 + HOUR_S, ...now });
  report(raw);
  await settle();
  return { report, raw };
}

