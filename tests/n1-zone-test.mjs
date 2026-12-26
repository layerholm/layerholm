// N1-6: two times in the backup names and the plan of the full backup are display-zone time (TZ_DISPLAY, default Europe/Berlin), not
// the time of the process:
//   - the -HHMM of a package that is put aside ("Jetzt sichern" a second time: layerholm-YYYY-MM-DD-HHMM.tar),
//   - the plan time of the full backup (completeLastSlot, "02:00") and the stamp in the name layerholm-complete-YYYY-MM-DD-HHMM.tar.
// The parent runs this file twice with the fake clock (tests/fake-clock.mjs) on a process with TZ=UTC: 23:30 UTC (00:30 Berlin, the day is
// already the next) and 02:30 UTC (03:30 Berlin). The child does the checks. Old names (HHMM in process time) stay valid: listed and
// restorable. Counter-check: with the old backup.js and backups.js both clock times turn red.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ZONE = process.env.TZ_DISPLAY || 'Europe/Berlin';
const PLAN_HOUR_START = 3; // from this hour (display zone) the server makes its start package

if (!process.env.N1_ZONE_CHILD) {
  const now = new Date();
  const [y, m, d] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
  for (const [label, at] of [['23:30 UTC', new Date(Date.UTC(y, m, d, 23, 30, 0))], ['02:30 UTC', new Date(Date.UTC(y, m, d + 1, 2, 30, 0))]]) {
    const env = { ...process.env, TZ: 'UTC', N1_ZONE_CHILD: '1', LAYERHOLM_TEST_CLOCK_OFFSET_MS: String(at.getTime() - Date.now()),
      NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${pathToFileURL(path.join(here, 'fake-clock.mjs')).href}`.trim() };
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env, encoding: 'utf8', timeout: 300000 });
    const bad = (r.stdout + r.stderr).split(/\r?\n/).filter((l) => /^FEHLER/.test(l)).slice(0, 3).join(' | ');
    ok(r.status === 0, `display-zone times in package names and plan at ${label} with TZ=UTC${bad ? `: ${bad}` : ''}`);
  }
  process.exit(0);
}

/**
 * HHMM of an instant in the display zone.
 * @param {Date} date
 * @returns {string}
 */
const hhmm = (date) => date.toLocaleTimeString('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(':', '');

/** Day and time of an instant in the display zone. @param {Date} date @returns {string} YYYY-MM-DD HH:MM */
const wall = (date) => date.toLocaleString('sv-SE', { timeZone: ZONE }).slice(0, 16);
/**
 * The instant of the plan time 02:00 on a day. On the day the clocks jump forward there is no 02:00, the plan then means 03:00; on the day
 * they go back 02:00 comes twice and the plan means the second one.
 * @param {string} day YYYY-MM-DD
 * @returns {Date}
 */
function planInstant(day) {
  const quarters = Array.from({ length: 96 }, (_, i) => new Date(Date.parse(`${day}T02:00Z`) + (i - 48) * 900000));
  return quarters.findLast((q) => wall(q) === `${day} 02:00`) || quarters.find((q) => wall(q) === `${day} 03:00`);
}

const now = new Date();
const { completeLastSlot, stamp } = await import('../layerholm/lib/backup/backup.js');
ok(process.env.TZ === 'UTC' && new Date(2026, 0, 1, 12).getHours() === 12, 'the process runs on TZ=UTC');

// the plan of the full backup: 02:00 in the display zone
const slot = completeLastSlot({ enabled: true, mode: 'daily', time: '02:00', day: 0, mday: 1 }, now);
const today = planInstant(localDay()), due = today <= now ? today : planInstant(localDay(-1));
ok(slot.getTime() === due.getTime(), `last slot of the plan 02:00 is ${wall(due)} in the display zone (${slot.toISOString()})`);
ok(stamp(now) === `${localDay()}-${hhmm(now)}`, `stamp of the full backup name is display-zone time (${stamp(now)}, wanted ${localDay()}-${hhmm(now)})`);

// the package put aside
const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'secret-secret-1' });
  const dir = path.join(s.data, 'backups');
  // From 03:00 display time the server writes a start package on its own, right after start. Wait until it is complete: it sets the
  // file time of that package, and a late write would replace the file time the test sets below (the aside name comes from it).
  const startPackageDue = Number(hhmm(now)) >= PLAN_HOUR_START * 100;
  /** Is the start package of today in the folder? @returns {boolean} */
  const startPackage = () => fs.readdirSync(dir).some((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n));
  await waitUntil(() => fs.existsSync(dir) && (!startPackageDue || startPackage()) && !fs.readdirSync(dir).some((n) => n.startsWith('.') || n.endsWith('.tmp')), 20000);
  if (fs.existsSync(dir)) for (const n of fs.readdirSync(dir)) fs.rmSync(path.join(dir, n), { force: true });
  ok((await call('POST', 'backups', {})).status === 201, 'first "Jetzt sichern"');
  const today = fs.readdirSync(dir).find((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n));
  if (!today) throw new Error('no package of today');
  fs.utimesSync(path.join(dir, today), now, now);
  ok((await call('POST', 'backups', {})).status === 201, 'second "Jetzt sichern"');
  const aside = fs.readdirSync(dir).filter((n) => /^layerholm-\d{4}-\d{2}-\d{2}-\d{4}\.tar$/.test(n));
  const want = `${today.replace(/\.tar$/, '')}-${hhmm(now)}.tar`;
  ok(aside.join() === want, `the aside package carries the display-zone time: ${aside.join()} (wanted ${want})`);
  const list = (await call('GET', 'backups')).body.map((/** @type {{ name: string }} */ b) => b.name);
  ok(list.includes(want), 'the new aside name is listed');
  // an old name (HHMM in process time, from before this change) is still listed and can be restored
  const old = `layerholm-${localDay(-1)}-0230.tar`;
  fs.copyFileSync(path.join(dir, today), path.join(dir, old));
  ok((await call('GET', 'backups')).body.some((/** @type {{ name: string }} */ x) => x.name === old), 'an old aside name is listed');
  const back = await call('POST', `backups/${old}/restore`, {});
  ok(back.status === 200, `an old aside name can be restored (${back.status} ${JSON.stringify(back.body).slice(0, 120)})`);
  // the "state before" that the restore takes carries display-zone time as well (day and time in one zone)
  const before = String(back.body && back.body.before), later = new Date(Date.now() + 60000);
  ok([hhmm(new Date()), hhmm(later)].some((h) => before.startsWith(`before-${localDay()}-${h}`)), `name of the state before: display-zone time (${before})`);
} finally { s.stop(); }
