// The clock is moved while a print runs (a Raspberry Pi gets the time only after the start, or somebody sets it by hand): the print
// stays one job with one booking, whatever interface reports it, with or without job number, also across a restart of the app.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { app, PRINTER, settle, running } from './reported-job.helpers.mjs';

const RealDate = Date;
let offset = 0;
globalThis.Date = class extends RealDate {
  /** @param {...any} args */
  constructor(...args) { if (args.length === 0) super(RealDate.now() + offset); else super(...args); }
  /** @returns {number} */
  static now() { return RealDate.now() + offset; }
};
after(() => { globalThis.Date = RealDate; });

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const JUMPS = { '10 minutes ahead': 10 * MIN, '3 hours ahead': 3 * HOUR, '20 days ahead': 20 * DAY, '2 years ahead': 730 * DAY,
  '10 minutes back': -10 * MIN, '3 hours back': -3 * HOUR, '2 years back': -730 * DAY };

/** A report of one print; a Bambu printer keeps its own start time. @param {string} kind @param {any} o @returns {Promise<any>} */
async function message(kind, o) {
  const raw = await PRINTER[kind]({ ...running, ...o });
  if (kind === 'bambu') raw.print.gcode_start_time = o.start;
  return raw;
}

/**
 * Start, move the clock, go on and finish.
 * @param {string} kind
 * @param {{ jump: number, id: number|null, restart: boolean, state: string }} run
 * @returns {Promise<{ jobs: any[], prints: any[] }>}
 */
async function printAcrossJump(kind, { jump, id, restart, state }) {
  offset = 0;
  const a = app(), start = String(Math.round(Date.now() / 1000) - running.printed);
  let report = a.start();
  report(await message(kind, { id, start })); await settle();
  offset = jump;
  if (restart) report = a.start(); // started while the clock was still wrong, or with the new time
  report(await message(kind, { id, start, percent: 32, printed: 640, state })); await settle();
  report(await message(kind, { id, start, percent: 40, printed: 700 })); await settle();
  // OctoPrint names no end: the connection would report it from its memory, which a new stand-in does not have
  if (kind !== 'octoprint') report(await message(kind, { id, start, percent: 100, printed: 1800, state: 'FINISH' }));
  await settle();
  return { jobs: a.jobs(), prints: a.prints() };
}

for (const kind of Object.keys(PRINTER)) {
  test(`${kind}: a moved clock makes no second job and no second booking`, async () => {
    const broken = [];
    const numbers = kind === 'octoprint' ? [null] : [null, 7];
    const cases = Object.entries(JUMPS).flatMap(([words, jump]) => numbers.map((id) => ({ words, jump, id })));
    for (const { words, jump, id } of cases) {
      const { jobs, prints } = await printAcrossJump(kind, { jump, id, restart: false, state: words.length % 2 ? 'PAUSE' : 'RUNNING' });
      const open = kind === 'octoprint' ? 1 : 0;
      const good = jobs.length === 1 && prints.length === 1 && jobs.filter((j) => !j.ended_at).length === open;
      if (!good) broken.push(`${words}, number ${id}: jobs ${jobs.map((j) => `${j.state}${j.ended_at ? '' : ' open'}`)}, ${prints.length} bookings`);
    }
    assert.deepEqual(broken, []);
  });
}

test('the times of the job move with the clock, the duration stays right', async () => {
  const { jobs: [job] } = await printAcrossJump('moonraker', { jump: 3 * HOUR, id: null, restart: false, state: 'RUNNING' });
  const duration = Date.parse(job.ended_at) - Date.parse(job.started_at);
  assert.ok(duration >= 9 * MIN && duration <= 12 * MIN, `about the ten printed minutes, not ${Math.round(duration / MIN)}`);
});

test('a jump of the uptime alone (lxcfs of a Proxmox container restarts) moves no job time', async () => {
  offset = 0;
  const a = app(), start = String(Math.round(Date.now() / 1000) - running.printed), uptime = os.uptime;
  const report = a.start();
  report(await message('moonraker', { id: null, start })); await settle();
  const before = a.jobs()[0].started_at;
  try {
    os.uptime = () => uptime() + 40 * 24 * 3600;
    report(await message('moonraker', { id: null, start, percent: 32, printed: 640 })); await settle();
  } finally { os.uptime = uptime; }
  assert.equal(a.jobs()[0].started_at, before);
});

test('the app starts with a clock that is behind and gets the right time while the print runs', async () => {
  const broken = [];
  for (const kind of Object.keys(PRINTER)) {
    offset = 0;
    const a = app(), start = String(Math.round(Date.now() / 1000) - running.printed);
    a.start()(await message(kind, { id: null, start })); await settle();
    offset = -5 * DAY; // restart of a computer without a clock chip
    const report = a.start();
    report(await message(kind, { id: null, start, percent: 35, printed: 700 })); await settle();
    offset = 0; // the time arrives from the network
    report(await message(kind, { id: null, start, percent: 36, printed: 720 })); await settle();
    if (a.jobs().length !== 1 || a.prints().length !== 1) broken.push(`${kind}: ${a.jobs().length} jobs, ${a.prints().length} bookings`);
  }
  assert.deepEqual(broken, []);
});
