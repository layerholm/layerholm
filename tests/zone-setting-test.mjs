// Time zone as a setting in the app (lib/core/time-zone.js), against a real server:
//   part 1 (real clock, process on TZ=UTC): validation, order of precedence (setting > TZ_DISPLAY > Berlin), the setting survives a restart, the
//     day in the name of the backup and the "paid on" date follow the zone at once. Two zones 25 hours apart (Kiritimati +14, Pago Pago -11)
//     always have two different calendar days, so a server that stays on one zone cannot pass.
//   part 2 (fake clock 07:40 UTC on 17 Dec 2026 = 08:40 in Berlin, 02:40 in New York; the parent starts this file again as a child): the night
//     backup starts from 03:00 in the chosen zone. Berlin writes the start backup, New York (stored setting, after a restart) does not.
// Counter-check: with the old code (zone fixed at start from TZ_DISPLAY, SQLite 'localtime') the answers 400 and the dates stay on one zone: red.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, waitUntil } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const EAST = 'Pacific/Kiritimati', WEST = 'Pacific/Pago_Pago', NEW_YORK = 'America/New_York';
/** Calendar day of now in a zone. @param {string} zone @returns {string} */
const dayNow = (zone) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const PW = 'secret-secret-1';

/**
 * Run this file again as the child of the night part, with the clock moved to the given instant and the process on UTC.
 * @param {number} instant UTC milliseconds the clock shows
 * @returns {{ exit: number|null, found: string[] }} exit code and the result lines of the child
 */
function nightChild(instant) {
  const preload = pathToFileURL(path.join(here, 'fake-clock.mjs')).href;
  const env = { ...process.env, TZ: 'UTC', TZ_DISPLAY: '', ZONE_SETTING_CHILD: '1', LAYERHOLM_TEST_CLOCK_OFFSET_MS: String(instant - Date.now()),
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${preload}`].filter(Boolean).join(' ') };
  const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env, encoding: 'utf8', timeout: 300000 });
  return { exit: run.status, found: `${run.stdout}${run.stderr}`.split(/\r?\n/).filter((l) => /^(OK|FEHLER)/.test(l)) };
}

/**
 * Run a server with the process on UTC and without TZ_DISPLAY in the environment, unless given.
 * @param {Record<string, string>} [env]
 * @param {string} [data]
 * @returns {Promise<any>}
 */
const start = (env = {}, data) => startServer({ keepData: true, data, env: { TZ: 'UTC', TZ_DISPLAY: '', ...env } });

/**
 * One zone, saved and used at once: the day in the backup name and the "paid on" date.
 * @param {any} s server
 * @param {(m: string, p: string, b?: unknown) => Promise<any>} call
 * @param {string} zone
 * @returns {Promise<void>}
 */
async function zoneUsed(s, call, zone) {
  const put = await call('PUT', 'settings', { time_zone: zone });
  ok(put.status === 200 && put.body.time_zone === zone && put.body.time_zone_active.source === 'app', `${zone}: saved (${put.status})`);
  const made = await call('POST', 'backups', {});
  const dir = path.join(s.data, 'backups'), name = `layerholm-${dayNow(zone)}.tar`;
  ok(made.status === 201 && fs.readdirSync(dir).includes(name), `${zone}: the backup carries the day of the zone (${name})`);
  const project = (await call('POST', 'projects', { name: `Paid ${zone}` })).body;
  await call('PUT', `projects/${project.id}`, { name: `Paid ${zone}`, paid: 1 });
  const got = (await call('GET', `projects/${project.id}`)).body;
  ok(got.paid_at === dayNow(zone), `${zone}: "paid on" is ${dayNow(zone)} (${got.paid_at})`);
  fs.rmSync(path.join(dir, name), { force: true });
}

/**
 * Restart on the same data with another TZ_DISPLAY: the stored setting wins; emptied, the environment applies.
 * @param {any} s server (stopped here)
 * @returns {Promise<any>} the stopped server of the restart
 */
async function precedenceAfterRestart(s) {
  const next = await start({ TZ_DISPLAY: 'Asia/Tokyo' }, s.data);
  const call = client(next.H);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  let active = (await call('GET', 'settings')).body.time_zone_active;
  ok(active.zone === NEW_YORK && active.source === 'app' && active.env === 'Asia/Tokyo', `setting survives the restart and beats TZ_DISPLAY (${JSON.stringify(active)})`);
  await call('PUT', 'settings', { time_zone: '' });
  active = (await call('GET', 'settings')).body.time_zone_active;
  ok(active.zone === 'Asia/Tokyo' && active.source === 'env', `emptied: TZ_DISPLAY applies (${JSON.stringify(active)})`);
  await next.stop();
  return next;
}

/**
 * Add-on (SUPERVISOR_TOKEN) with the zone of the supervisor in TZ: it applies without a setting; Docker (no token) stays on Berlin.
 * @returns {Promise<void>}
 */
async function addonPart() {
  const wanted = [[{ SUPERVISOR_TOKEN: 'x', TZ: NEW_YORK }, NEW_YORK, true], [{ TZ: NEW_YORK }, 'Europe/Berlin', false]];
  for (const [env, zone, supervisor] of /** @type {[Record<string, string>, string, boolean][]} */ (wanted)) {
    const s = await start(env);
    try {
      const call = client(s.H);
      await call('POST', 'auth/setup', { name: 'chef', password: PW });
      const active = (await call('GET', 'settings')).body.time_zone_active;
      ok(active.zone === zone && active.supervisor === supervisor, `${supervisor ? 'add-on' : 'Docker'}: automatic zone ${zone} (${JSON.stringify(active)})`);
    } finally { await s.stop(); fs.rmSync(s.data, { recursive: true, force: true }); }
  }
}

/** Part 1: setting, order of precedence, persistence and dates. */
async function settingPart() {
  let s = await start();
  const call = client(s.H);
  try {
    await call('POST', 'auth/setup', { name: 'chef', password: PW });
    const first = (await call('GET', 'settings')).body;
    const base = first.time_zone_active;
    ok(base.zone === 'Europe/Berlin' && base.source === 'default', `without anything: Berlin by default (${JSON.stringify(base)})`);
    ok(!('time_zone_offset' in first), 'the offset row for the triggers does not go to the browser');
    const bad = await call('PUT', 'settings', { time_zone: 'Mars/Base' });
    ok(bad.status === 400 && /unbekannt/.test(JSON.stringify(bad.body)), `unknown zone is refused (${bad.status})`);
    ok((await call('PUT', 'settings', { time_zone: '+01:00' })).status === 400, 'an offset is no zone name');
    for (const zone of [EAST, WEST]) await zoneUsed(s, call, zone); // at once, without a restart
    await call('PUT', 'settings', { time_zone: NEW_YORK });
    await s.stop();
    s = await precedenceAfterRestart(s);
    // way back: an older version does not know the setting and must be able to run the database (triggers without the function of the app)
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.exec("INSERT INTO projects (name, paid) VALUES ('Way back', 1)");
    const paidAt = String(db.prepare("SELECT paid_at FROM projects WHERE name = 'Way back'").get()?.paid_at);
    ok(/^\d{4}-\d{2}-\d{2}$/.test(paidAt), 'the trigger runs in a connection that does not know local_offset()');
    db.close();
  } finally { await s.stop(); fs.rmSync(s.data, { recursive: true, force: true }); } // stop() twice is harmless: the process is gone
}

/** Part 2 (child with the fake clock): the night backup and the zone. */
async function nightPart() {
  let s = await start();
  let call = client(s.H);
  try {
    await call('POST', 'auth/setup', { name: 'chef', password: PW });
    const dir = path.join(s.data, 'backups');
    const written = await waitUntil(() => fs.existsSync(dir) && fs.readdirSync(dir).some((n) => /^layerholm-2026-12-17\.tar$/.test(n)), 20000);
    ok(written, 'Berlin (08:40): the server writes the start backup on its own');
    await call('PUT', 'settings', { time_zone: NEW_YORK });
    await waitUntil(() => !fs.readdirSync(dir).some((n) => n.startsWith('.') || n.endsWith('.tmp')), 20000);
    await s.stop();
    for (const n of fs.readdirSync(dir)) fs.rmSync(path.join(dir, n), { force: true });
    s = await start({}, s.data);
    call = client(s.H);
    await call('POST', 'auth/login', { name: 'chef', password: PW });
    const quiet = await waitUntil(() => fs.readdirSync(dir).some((n) => /\.tar$/.test(n)), 6000);
    ok(!quiet, 'New York (02:40, stored setting): no night backup yet');
    ok((await call('GET', 'settings')).body.time_zone_active.zone === NEW_YORK, 'New York is still the zone after the restart');
    await call('PUT', 'settings', { time_zone: '' });
    const made = await call('POST', 'backups', {});
    ok(made.status === 201 && fs.readdirSync(dir).includes('layerholm-2026-12-17.tar'), 'Berlin again: the manual backup carries the Berlin day');
  } finally { await s.stop(); fs.rmSync(s.data, { recursive: true, force: true }); } // stop() twice is harmless: the process is gone
}

if (process.env.ZONE_SETTING_CHILD) {
  await nightPart();
} else {
  const lines = nightChild(Date.UTC(2026, 11, 17, 7, 40, 0));
  for (const l of lines.found) console.log(l);
  ok(lines.exit === 0 && lines.found.length > 0, `night backup part with the fake clock (exit ${lines.exit})`);
  await settingPart();
  await addonPart();
}
