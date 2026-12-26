// Preload for the app server of tests/random-printer-server-test.mjs: the app's time runs LH_FAST_K times faster. Time that passes
// can be added through the file LH_FAST_OFFSET; the wall clock alone can be set forward or back through LH_FAST_OFFSET.moved (the
// monotonic clock and the uptime do not see that, as on a real computer). The waits between two rounds (polling and its back-off, minute timers) are correspondingly
// shorter while network timeouts stay as they are, and the fixed printer ports (Bambu MQTT, FTPS and camera, Creality) lead to the
// stand-ins of the test (LH_FAST_PORTS "8883:1234,…"). Only for this machine.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';

const K = Number(process.env.LH_FAST_K || 1), T0 = Number(process.env.LH_FAST_T0 || 0);
const FILE = process.env.LH_FAST_OFFSET || '';
const Real = Date;
const realInterval = globalThis.setInterval;
let offset = 0, moved = 0;

/**
 * How far the test has moved the clock ahead. Read every time: the app must never be behind the test, also not right after a start.
 * @returns {number} ms
 */
function ahead() {
  if (FILE) offset = Math.max(offset, Number(fs.readFileSync(FILE, 'utf8')) || 0); // empty while the test writes: the last value
  return offset;
}
/** How far the wall clock was set away from the time that passed. @returns {number} ms */
function set() {
  const text = FILE && fs.existsSync(`${FILE}.moved`) ? fs.readFileSync(`${FILE}.moved`, 'utf8') : '';
  if (text) moved = Number(text) || 0;
  return moved;
}
/** Time that has passed since T0 in ms. @returns {number} */
const passed = () => (Real.now() - T0) * K + ahead();
/** The app's wall clock in ms. @returns {number} */
const virtualNow = () => T0 + passed() + set();
if (T0) {
  globalThis.Date = class extends Real {
    /** @param {...any} args */
    constructor(...args) { if (args.length === 0) super(virtualNow()); else super(...args); }
    /** @returns {number} */
    static now() { return Math.floor(virtualNow()); }
  };
  const born = passed(), up = os.uptime() * 1000 - born;
  performance.now = () => passed() - born;
  os.uptime = () => (up + passed()) / 1000;
  syncBuiltinESMExports();
}
/** Polling interval of the printers; its back-off doubles it. */
const POLL_MS = 3000, MINUTE_MS = 60000;
/** Is this the wait between two rounds? Everything else is a timeout and keeps its length. @param {number} ms @returns {boolean} */
const betweenRounds = (ms) => ms >= MINUTE_MS || (ms >= POLL_MS && Number.isInteger(Math.log2(ms / POLL_MS)));
const timeout = globalThis.setTimeout;
/** A wait between rounds runs K times sooner. @param {any} fn @param {number} [ms] @param {...any} rest */
const fasterTimeout = (fn, ms, ...rest) => timeout(fn, betweenRounds(ms) ? Math.ceil(ms / K) : ms, ...rest);
globalThis.setTimeout = /** @type {any} */ (fasterTimeout);
/** A repeating timer of a second or more runs K times sooner. @param {any} fn @param {number} [ms] @param {...any} rest */
const fasterInterval = (fn, ms, ...rest) => realInterval(fn, ms >= 1000 ? Math.ceil(ms / K) : ms, ...rest);
globalThis.setInterval = /** @type {any} */ (fasterInterval);

const ports = new Map(String(process.env.LH_FAST_PORTS || '').split(',').filter(Boolean).map((x) => /** @type {[number, number]} */ (x.split(':').map(Number))));
const connect = net.Socket.prototype.connect;
/** A connection to one of the fixed printer ports goes to the stand-in. @param {...any} args as net.Socket#connect */
net.Socket.prototype.connect = function redirected(...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (o && typeof o === 'object' && ports.has(Number(o.port))) o.port = ports.get(Number(o.port));
  return connect.apply(this, /** @type {any} */ (args));
};
