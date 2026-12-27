// Random sequences of printers and power against the real server (own process, fast clock), with stand-ins for all six interfaces and
// a Tasmota socket per printer: start, pause, resume, end, abort, error, lost connection, missing values, restarts and hard ends of
// the app, a clock that is set forward or back, the socket button and the emergency stop. Rules: one print gives one job, at most one
// booking and one end message; no job stays running; a socket never goes off by itself while something prints, is paused, is hot or a
// value is missing or old; the emergency stop always works. The Bambu has two equal rolls in its AMS, changes between them and gets
// rolls swapped (with and without a pause) during a print: every spool loses exactly what the prints say, a print from one slot all along
// is booked on the roll in that slot, no print takes more than its file and no full roll drops to 0.
// One batch = one app with one printer per interface. Repeat: LH_SEED=<batch> LH_RUNS=6.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil, tempDir, TESTS } from './helpers.mjs';
import { must, rows } from './spool-slot-world.mjs';
import { rng, firstSeed, runs } from './unit/random.helpers.mjs';
import { KINDS, machine, startMock, tasmota, reachable, unsafe } from './fake-printers.mjs';

const FAST = 30;
const MIN_MS = 60000;
const STALE_MS = 6 * MIN_MS; // the app may act on what it knew for 5 minutes, plus a minute of its timer
const LOST_MS = 2 * MIN_MS;  // a printer gone for this long (4 s here) has been noticed by the app
const SPOOL_G = 5000;
const FILE_G = 4;               // filament of the print file of the Bambu stand-in
const STEPS = 14;
const IN_FLIGHT_MS = 100;       // real time: a command already on its way when the stand-in first says something new
const DRAIN_MS = 400;           // real time: answers sent before the clock moves are read
const BUSY = new Set(['printing', 'paused']);
const PASSWORD = 'random-printers-1';

/** The messages the app sends to the phone. @returns {Promise<any>} */
async function phone() {
  const got = [];
  const srv = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; });
    req.on('end', () => { got.push(JSON.parse(text || '{}')); res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"x"}'); });
  });
  await new Promise((done) => srv.listen(0, '127.0.0.1', () => done(undefined)));
  /** Close the server. */
  const stop = () => { srv.closeAllConnections(); srv.close(); };
  return { got, url: `http://127.0.0.1:${/** @type {any} */ (srv.address()).port}`, stop };
}

/** The time of the app as tests/fast-clock.mjs computes it (now = time passed; move = only the app's wall clock is set). @returns {any} */
function fastClock() {
  const file = path.join(tempDir('lh-clock-'), 'offset'), t0 = Date.now();
  const clock = { offset: 0, held: false, t0, file, now: () => t0 + (Date.now() - t0) * FAST + clock.offset,
    /** Move the app's clock ahead. @param {number} ms */
    jump(ms) { clock.offset += ms; fs.writeFileSync(file, String(clock.offset)); },
    /** Set the app's wall clock this far off the true time. @param {number} ms */
    set(ms) { fs.writeFileSync(`${file}.moved`, String(ms)); } };
  fs.writeFileSync(file, '0');
  return clock;
}

/**
 * Requests of someone who signs in again when the app asks for it. Only a moved clock may end the session here: far off and right again,
 * the app cannot tell that from an account that was away for months.
 * @param {any} w
 * @param {any} call client of this start of the app
 * @returns {any}
 */
function signedIn(w, call) {
  /**
   * The request, once more after signing in.
   * @param {string} method
   * @param {string} route
   * @param {...any} rest
   * @returns {Promise<any>}
   */
  const again = async (method, route, ...rest) => {
    const answer = await call(method, route, ...rest);
    if (answer.status !== 401 || !w.clockMoved || route.startsWith('auth/')) return answer;
    w.trace.push('LOGIN');
    await call('POST', 'auth/login', { name: 'chef', password: PASSWORD });
    return call(method, route, ...rest);
  };
  return Object.assign(again, call);
}
/** Remember a broken rule. @param {any} w @param {unknown} held @param {string} text */
function check(w, held, text) { if (!held && w.failures.length < 5) w.failures.push(text); }

/** A socket was switched off: when the app did it by itself, the printer must have been known to be idle, cold and complete. */
function judgeOff(w, p) {
  const m = p.m, raced = unsafe(m.told) && Date.now() - m.unsafeAt < IN_FLIGHT_MS, told = raced ? m.previous : m.told, now = w.clock.now();
  if (w.byHand) return;
  w.auto += 1;
  const where = `${m.kind}: socket off by itself, told ${JSON.stringify(told)}, now ${now}`;
  check(w, m.kind !== 'prusalink', `${where} (PrusaLink names one nozzle only)`);
  check(w, told && !BUSY.has(told.state) && !told.hot && !told.missing, `${where}: printing, hot or a value missing`);
  check(w, told && now - told.at < STALE_MS && told.at > w.bornAt, `${where}: old value`);
  check(w, reachable(m) || now - m.failedSince < LOST_MS, `${where}: the printer is gone`);
}

/** AMS of the Bambu stand-in: two equal red rolls, and the slot it prints from. @param {any} m @returns {() => object} */
const amsOf = (m) => () => {
  const red = { tray_type: 'PLA', tray_color: 'FF0000FF' };
  const tray = [0, 1, 2, 3].map((i) => ({ id: String(i), ...(i < 2 ? red : {}) }));
  const now = m.state === 'printing' ? m.tray : 255;
  return { ams: { ams: [{ id: '0', tray }], tray_now: String(now) } };
};
/** Start the stand-ins, the sockets and the phone. @param {number} seed @returns {Promise<any>} */
async function world(seed) {
  const w = { seed, r: rng(seed), clock: fastClock(), failures: [], byHand: false, auto: 0, trace: [], printers: [], app: null, call: null, bornAt: 0, spools: [] };
  w.phone = await phone();
  for (const [i, kind] of KINDS.entries()) {
    const m = machine(kind, w.clock.now);
    m.held = () => w.clock.held;
    if (kind === 'bambu') Object.assign(m, { tray: 255, ams: amsOf(m) });
    const p = { m, r: rng(seed * 10 + i), no: i, mock: await startMock(m), prints: [], socket: null, id: 0 };
    p.socket = await tasmota((on) => {
      if (on) return;
      judgeOff(w, p);
      powerLost(w, p);
    });
    w.printers.push(p);
  }
  return w;
}
/** The app on its own process with the fast clock. @param {any} w @returns {Promise<void>} */
async function startApp(w) {
  const ports = w.printers.flatMap((p) => Object.entries(p.mock.ports)).map(([from, to]) => `${from}:${to}`).join(',');
  w.app = await startServer({ keepData: true, args: ['--import', pathToFileURL(path.join(TESTS, 'fast-clock.mjs')).href],
    env: { LH_FAST_K: String(FAST), LH_FAST_T0: String(w.clock.t0), LH_FAST_OFFSET: w.clock.file, LH_FAST_PORTS: ports } });
  w.call = signedIn(w, client(w.app.H));
  w.bornAt = w.clock.now();
}
/** One printer in the app with its socket. @param {any} w @param {any} p @returns {Promise<void>} */
async function addPrinter(w, p) {
  p.id = (await must(w, 'POST', 'printers', { name: `P ${p.m.kind}`, active: true })).id;
  await must(w, 'PUT', 'printer/config', { id: p.id, iface: p.m.kind, enabled: true, fetch: true, ...p.mock.config,
    ...(p.m.kind === 'moonraker' ? { code: '' } : {}), ...(p.m.kind === 'bambu' ? { model: 'P1S' } : {}) });
}
/** Log in, switch the functions on, add the printers, sockets and one spool per printer. @param {any} w @returns {Promise<void>} */
async function setUp(w) {
  await startApp(w);
  await must(w, 'POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  await setFeatures(w.call, { creality: true, raise3d: true, power_meter: true, emergency_stop: true, power_button: true });
  await must(w, 'PUT', 'settings', { auto_book: 1 });
  await must(w, 'PUT', 'idle', { off: true, min: 5, off_min: 10 });
  await must(w, 'PUT', 'notify/config', { channel: 'ntfy', ntfy_server: w.phone.url, ntfy_topic: 'lh-random' });
  for (const p of w.printers) await addPrinter(w, p);
  const map = Object.fromEntries(w.printers.map((p) => [`${p.socket.address}#0`, `printer:${p.id}`]));
  await must(w, 'PUT', 'power/config', { strips: w.printers.map((p) => p.socket.address), map });
  for (const p of w.printers) await addSpool(w, p);
}
/** A full red PLA roll. @param {any} w @returns {Promise<number>} */
async function newSpool(w) {
  const { id } = await must(w, 'POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: SPOOL_G, price: 20,
    status: 'opened', remaining_g: SPOOL_G });
  w.spools.push(id);
  return id;
}
/** A unit of this printer, once the app has made it. @param {any} w @param {any} p @param {boolean} external */
async function unitOf(w, p, external) {
  /** The row of the unit. */
  const unit = () => rows(w, `SELECT id FROM ams_units WHERE printer_id = ? AND type ${external ? '=' : '<>'} 'Extern'`, p.id)[0];
  return await waitUntil(unit, 8000) ? unit().id : null;
}
/** A red PLA roll in the holder of the printer, two more in the AMS of the Bambu. @param {any} w @param {any} p @returns {Promise<void>} */
async function addSpool(w, p) {
  const holder = await unitOf(w, p, true);
  if (!holder) return;
  await must(w, 'POST', 'ams/load', { unit_id: holder, slot: 1, spool_id: await newSpool(w) });
  if (!p.m.ams) return;
  p.unit = await unitOf(w, p, false);
  check(w, p.unit, 'the AMS of the Bambu is set up');
  p.loaded = [await newSpool(w), await newSpool(w)];
  for (const [i, id] of p.loaded.entries()) await must(w, 'POST', 'ams/load', { unit_id: p.unit, slot: i + 1, spool_id: id });
}
/** While the Bambu prints it changes between its slots, and now and then somebody swaps a roll. @param {any} w @param {any} p */
async function feed(w, p) {
  if (!p.unit || p.m.state !== 'printing' || !p.m.powered) return;
  const tray = p.r.chance(0.6) ? p.r.int(0, 1) : p.m.tray;
  if (tray !== p.m.tray) { p.m.job.truth = null; p.m.tray = tray; w.trace.push(`bambu:slot${tray + 1}`); await settle(w); }
  if (!p.r.chance(0.25)) return;
  const slot = p.r.int(1, 2), paused = p.r.chance(0.5); // after a pause a change of spool, without one a corrected assignment
  if (paused) { p.m.state = 'paused'; await settle(w); }
  p.loaded[slot - 1] = await newSpool(w);
  await must(w, 'POST', 'ams/load', { unit_id: p.unit, slot, spool_id: p.loaded[slot - 1], old_action: 'stock' });
  p.m.job.truth = null;
  w.trace.push(`bambu:${paused ? 'pause+' : ''}swap${slot}`);
  if (paused) { p.m.state = 'printing'; await settle(w); }
}

// ---------- what happens to a printer ----------
/** The power is gone: the running print is lost. @param {any} w @param {any} p */
function powerLost(w, p) {
  Object.assign(p.m, { powered: false, failedSince: w.clock.now() });
  if (p.m.job) Object.assign(p.m, { job: null, state: 'idle', warm: 0, percent: 0 });
}
/** A new print with a name of its own. @param {any} w @param {any} p */
function begin(w, p) {
  const name = `${p.m.kind}-${w.seed}-${p.prints.length + 1}`;
  const job = { no: p.prints.length + 1, name, began: w.clock.now(), seen: 0, confirmed: false, truth: p.loaded?.[p.m.tray] ?? null };
  p.prints.push(job);
  Object.assign(p.m, { job, state: 'printing', percent: 1, warm: 0 });
}
/** The print is over. @param {any} p @param {string} state */
function end(p, state) {
  Object.assign(p.m, { state, warm: p.r.pick([0, 0, 90, 180]), percent: state === 'finished' ? 100 : p.m.percent });
}
/** Events while a print runs, is paused, and while nothing prints. */
const WHILE = {
  printing: ['progress', 'progress', 'pause', 'finished', 'finished', 'cancelled', 'error', 'net', 'gap'],
  paused: ['resume', 'resume', 'cancelled', 'net', 'gap'],
  other: ['begin', 'begin', 'begin', 'nothing', 'nothing', 'forget', 'cool', 'warm', 'net', 'gap'],
};
/** One event at the printer itself. @param {any} w @param {any} p */
function event(w, p) {
  const m = p.m, what = p.r.pick(WHILE[m.state] || WHILE.other);
  w.trace.push(`${m.kind}:${what}`);
  if (!m.powered) return;
  if (what === 'begin') begin(w, p);
  else if (what === 'progress') m.percent = Math.min(99, m.percent + p.r.int(1, 30));
  else if (what === 'pause' || what === 'resume') m.state = what === 'pause' ? 'paused' : 'printing';
  else if (what === 'finished' || what === 'cancelled' || what === 'error') end(p, what);
  else if (what === 'forget') Object.assign(m, { state: 'idle', job: null, percent: 0 });
  else if (what === 'cool') m.warm = 0;
  else if (what === 'warm') m.warm = p.r.pick([45, 90]);
  else if (what === 'gap') m.gap = m.gap === 'none' ? p.r.pick(['targetOnly', 'noTemp']) : 'none';
  else if (what === 'net') { m.online = !m.online; if (!m.online) m.failedSince = w.clock.now(); }
}

// ---------- what happens to the app ----------
/** Wait until the app has asked every reachable printer again. @param {any} w @returns {Promise<void>} */
async function settle(w) {
  const seen = w.printers.map((p) => p.m.answers);
  await waitUntil(() => w.printers.every((p, i) => !reachable(p.m) || p.m.answers >= seen[i] + 4), 9000, 20);
  for (const p of w.printers) if (p.m.job && p.m.job.seen >= 3 && reachable(p.m)) p.m.job.confirmed = true;
}
/**
 * A clock that is off when the app ends cannot be told from time without the app (documented limit of the job times): put it right and
 * let a report come in before the app is ended.
 * @param {any} w
 * @returns {Promise<void>}
 */
async function rightBeforeRestart(w) {
  if (!w.off) return;
  w.trace.push('CLOCK right');
  w.off = 0;
  w.clock.set(0);
  await settle(w);
}
/** End the app (hard: without any chance to finish) and start it again. @param {any} w @param {boolean} hard @returns {Promise<void>} */
async function restart(w, hard) {
  await rightBeforeRestart(w);
  if (hard) w.app.srv.kill('SIGKILL');
  w.app = await w.app.restartServer();
  w.call = signedIn(w, client(w.app.H));
  w.bornAt = w.clock.now();
  for (const p of w.printers) if (p.m.job) p.m.job.seen = 0;
  await must(w, 'POST', 'auth/login', { name: 'chef', password: PASSWORD });
}
/** A printer that is back is only known to the app once its own retry got through. @param {any} w @param {any} p */
async function connected(w, p) {
  await waitUntil(async () => !reachable(p.m) || (await w.call('GET', `printer/live?id=${p.id}`)).body.status === 'connected', 15000, 100);
}
/** The socket button. Refused while the app knows of a print or heat, asked back while it knows too little. @param {any} w @param {any} p */
async function socketButton(w, p) {
  await connected(w, p);
  await settle(w);
  const m = p.m, told = m.told, knows = reachable(m) && told && told.at > w.bornAt && w.clock.now() - told.at < LOST_MS;
  const unsafe = knows && (BUSY.has(told.state) || told.hot);
  w.byHand = true;
  let answer = await w.call('POST', 'printer/power', { on: false, id: p.id });
  if (unsafe) check(w, answer.status === 409 && !answer.body.confirm, `${m.kind}: button off refused (${JSON.stringify(told)}), got ${answer.status}`);
  if (answer.status === 409) {
    answer = await w.call('POST', 'printer/power', { on: false, id: p.id, anyway: true });
    if (unsafe) check(w, answer.status === 409 && p.socket.plug.on, `${m.kind}: "anyway" does not beat print or heat, got ${answer.status}`);
    else check(w, answer.status < 400 || !knows, `${m.kind}: confirmed switch-off works, got ${answer.status} ${JSON.stringify(answer.body)}`);
  }
  w.byHand = false;
}
/** The emergency stop cuts every socket, whatever the printers do. @param {any} w */
async function emergency(w) {
  w.byHand = true;
  const done = await must(w, 'POST', 'safety/emergency-stop');
  check(w, !done.failed.length && w.printers.every((p) => !p.socket.plug.on), `emergency stop cuts every socket: ${JSON.stringify(done)}`);
  w.byHand = false;
}
/** Switch a socket on again; the printer starts up idle and cold. @param {any} w @param {any} p */
async function powerOn(w, p) {
  await must(w, 'POST', 'printer/power', { on: true, id: p.id });
  Object.assign(p.m, { powered: true, warm: 0 });
}
/** Move the clock while no answer is under way: real time never jumps within one request. @param {any} w @param {number} ms */
async function jumpQuietly(w, ms) {
  w.clock.held = true;
  await new Promise((done) => setTimeout(done, DRAIN_MS)); // the time itself matters
  w.clock.jump(ms);
  w.clock.held = false;
}
/** Ways the clock of the app can be wrong (below the year after which a sign-in runs out) */
const CLOCK_OFF_MS = [0, 2 * MIN_MS, -2 * MIN_MS, 180 * MIN_MS, -180 * MIN_MS, 20 * 24 * 60 * MIN_MS, -20 * 24 * 60 * MIN_MS, 300 * 24 * 60 * MIN_MS,
  -900 * 24 * 60 * MIN_MS];
/** Somebody sets the clock, or it gets the time from the network: at any moment, also while answers are on their way. @param {any} w */
function moveClock(w) {
  const off = w.r.pick(CLOCK_OFF_MS);
  w.trace.push(`CLOCK ${off / MIN_MS} min`);
  w.clockMoved = true;
  w.clock.set(off);
  w.off = off;
}
/** A long quiet time: the app's clock moves 11 minutes ahead, the minute timers run. @param {any} w */
async function longPause(w) {
  await settle(w);
  await jumpQuietly(w, 11 * MIN_MS);
  await settle(w);
  await new Promise((done) => setTimeout(done, 2500)); // the time itself matters: the app's minute timers are 2 s here and have to run once
}
/** One step: something at every printer, sometimes something with the app, then the app catches up. @param {any} w */
async function step(w) {
  for (const p of w.printers) {
    if (!p.m.powered && p.r.chance(0.5)) await powerOn(w, p);
    else if (p.r.chance(0.7)) event(w, p);
  }
  if (w.r.chance(0.2)) moveClock(w);
  const what = w.r.next();
  if (what < 0.2) { w.trace.push(what < 0.1 ? 'RESTART' : 'KILL'); await restart(w, what >= 0.1); }
  else if (what < 0.3) { const p = w.r.pick(w.printers); w.trace.push(`BUTTON ${p.m.kind}`); await socketButton(w, p); }
  else if (what < 0.33) { w.trace.push('EMERGENCY'); await emergency(w); }
  else if (what < 0.45) { w.trace.push('LONG'); await longPause(w); }
  await settle(w);
  for (const p of w.printers) await feed(w, p);
}
/** Everything comes to rest: powered, reachable, idle and cold. @param {any} w */
async function rest(w) {
  for (const p of w.printers) {
    if (!p.m.powered) await powerOn(w, p);
    Object.assign(p.m, { online: true, gap: 'none' });
  }
  await settle(w);
  for (const p of w.printers) if (BUSY.has(p.m.state)) end(p, 'finished');
  await settle(w);
  for (const p of w.printers) Object.assign(p.m, { state: 'idle', job: null, warm: 0 });
  await longPause(w);
  await waitUntil(() => !rows(w, 'SELECT 1 FROM printer_jobs WHERE ended_at IS NULL').length, 15000, 200);
}

// ---------- the rules at the end ----------
/** One job per print, at most one booking and one end message. @param {any} w @param {any} p */
function judgePrinter(w, p) {
  const jobs = rows(w, 'SELECT * FROM printer_jobs WHERE printer_id = ?', p.id);
  const shown = JSON.stringify(jobs.map((j) => [j.name, j.state, j.ended_at ? 'ended' : 'OPEN', j.print_id, j.end_unseen]));
  for (const job of jobs) check(w, p.prints.some((x) => x.name === job.name), `${p.m.kind}: job without a print: ${shown}`);
  for (const print of p.prints) {
    const own = jobs.filter((j) => j.name === print.name);
    check(w, own.length <= 1 && (!print.confirmed || own.length === 1), `${p.m.kind}: print ${print.name} has ${own.length} jobs: ${shown}`);
    const ends = w.phone.got.filter((x) => `${x.title} ${x.message}`.includes(print.name) && /^(✅|❌|❓)/.test(x.title || ''));
    check(w, ends.length <= 1, `${p.m.kind}: ${ends.length} end messages for ${print.name}: ${JSON.stringify(ends.map((x) => x.title))}`);
  }
  check(w, jobs.every((j) => j.ended_at), `${p.m.kind}: a job stays running: ${shown}`);
}
/** Every booking belongs to one job, and each spool lost exactly what its bookings say. @param {any} w */
function judgeBookings(w) {
  const booked = rows(w, 'SELECT print_id FROM printer_jobs WHERE print_id IS NOT NULL').map((j) => j.print_id);
  const prints = rows(w, 'SELECT id, name FROM prints');
  check(w, new Set(booked).size === booked.length && prints.every((x) => booked.includes(x.id)) && prints.length === booked.length,
    `one booking per job: jobs book ${booked}, prints ${prints.map((x) => `${x.id} ${x.name}`)}`);
  judgeSpools(w);
}
/** A print the app saw and that came from one slot all along is booked on the roll in that slot. @param {any} w @param {any} p */
function judgeSlot(w, p) {
  for (const print of p.prints.filter((x) => x.confirmed && x.truth)) {
    const booked = rows(w, 'SELECT i.spool_id FROM print_items i JOIN printer_jobs j ON j.print_id = i.print_id WHERE j.name = ?', print.name).map((i) => i.spool_id);
    check(w, booked.every((id) => id === print.truth), `${print.name} came from roll ${print.truth}, booked on ${booked}`);
  }
}
/** Every roll lost exactly what the prints say, no print takes more than its file, no full roll is used up. @param {any} w */
function judgeSpools(w) {
  for (const id of w.spools) {
    const taken = rows(w, 'SELECT COALESCE(SUM(grams), 0) AS g FROM print_items WHERE spool_id = ?', id)[0].g;
    const left = rows(w, 'SELECT remaining_g FROM spools WHERE id = ?', id)[0].remaining_g ?? SPOOL_G;
    check(w, Math.abs(SPOOL_G - left - taken) < 0.1 && left > SPOOL_G / 2, `spool ${id} lost ${SPOOL_G - left} g, the prints say ${taken} g`);
  }
  const sums = rows(w, 'SELECT p.id, p.grams, SUM(i.grams) AS items FROM prints p JOIN print_items i ON i.print_id = p.id '
    + "WHERE p.id IN (SELECT print_id FROM printer_jobs WHERE name LIKE 'bambu-%') GROUP BY p.id");
  for (const x of sums) check(w, x.items <= FILE_G + 0.1 && Math.abs(x.grams - x.items) < 0.1, `print ${x.id}: ${x.grams} g, positions ${x.items} g`);
}
/** One batch of sequences. @param {number} seed @returns {Promise<any>} */
async function batch(seed) {
  const w = await world(seed);
  try {
    await setUp(w);
    for (let i = 0; i < STEPS && !w.failures.length; i += 1) await step(w);
    await rest(w);
    for (const p of w.printers) judgePrinter(w, p);
    for (const p of w.printers) judgeSlot(w, p);
    judgeBookings(w);
    w.booked = rows(w, 'SELECT COUNT(*) AS n FROM prints')[0].n;
    w.jobs = rows(w, 'SELECT COUNT(*) AS n FROM printer_jobs')[0].n;
    w.changed = rows(w, "SELECT COUNT(*) AS n FROM job_events WHERE title LIKE '🔁%' OR title LIKE '% umgebucht' OR title LIKE ?", '% korrigiert')[0].n;
  } catch (e) { w.failures.push(String(e.stack || e)); } finally { await close(w); }
  return w;
}
/** Stop app and stand-ins. @param {any} w */
async function close(w) {
  if (w.app) { await w.app.stop(); fs.rmSync(w.app.data, { recursive: true, force: true, maxRetries: 5 }); }
  for (const p of w.printers) { p.mock.stop(); p.socket.stop(); }
  w.phone.stop();
}

const start = firstSeed(1), batches = Math.ceil(runs(6) / KINDS.length);
let failed = 0;
const total = { jobs: 0, booked: 0, auto: 0, changed: 0 };
for (let seed = start; seed < start + batches && failed < 3; seed += 1) {
  const w = await batch(seed);
  Object.assign(total, { jobs: total.jobs + (w.jobs || 0), booked: total.booked + (w.booked || 0), auto: total.auto + w.auto, changed: total.changed + (w.changed || 0) });
  if (!w.failures.length) continue;
  failed += 1;
  ok(false, `batch ${seed} broke:\n  ${w.failures.map((f) => `seed ${seed}: ${f}`).join('\n  ')}\n  seed ${seed} after ${w.trace.join(' ')}`);
}
ok(!failed, `random printers and power over the server, batches ${start}..${start + batches - 1}: every rule held (${total.jobs} jobs, `
  + `${total.booked} bookings, ${total.auto} switch-offs by itself, ${total.changed} rolls split or moved)`);
