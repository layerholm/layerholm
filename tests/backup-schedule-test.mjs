// p17e: the running app with a moved clock. One night after the other it writes its backup, the copy in a folder target and the complete
// backup, and each place keeps what its retention levels say.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import { tempDir } from '../tools/temp-run.mjs';
import { pickKeep, dateOfName } from '../layerholm/lib/core/retention.js';

/** The app's time runs this much faster: the half-hour timer of the backup fires every second */
const FAST = 1800;
const DAY = 86400000, NIGHT_HOUR = 1, DAYS = 40, WAIT = 30000;
const LEVELS = { daily: 3, weekly: 2, monthly: 2, yearly: 0 };
const clockFile = path.join(tempDir('lh-clock-'), 'offset'), target = tempDir('lh-night-');
const t0 = Date.now();
let offset = 0;
fs.writeFileSync(clockFile, '0');
/** The app's time, as tests/fast-clock.mjs computes it. */
const now = () => t0 + (Date.now() - t0) * FAST + offset;

const preload = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fast-clock.mjs')).href;
const S = await startServer({ args: ['--import', preload], env: { LH_FAST_K: String(FAST), LH_FAST_T0: String(t0), LH_FAST_OFFSET: clockFile } });
const call = client(S.H, { strictMode: true });
const local = path.join(S.data, 'backups'), complete = path.join(target, 'Komplett');
/** Files of a folder that match. @param {string} dir @param {RegExp} re */
const files = (dir, re) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => re.test(n)).sort() : []);
const NIGHT = /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/, FULL = /^layerholm-complete-.*\.tar$/;

// Set the app's clock to 1 a.m. of the next day: the daily cleanup runs first, then the backups start as time passes. The cleanup
// tells leftover files by their age, and file times stay real under a moved clock: it must not meet a running backup here.
/** One night: wait for that day's backups in all three places. */
async function night() {
  const next = new Date(now() + DAY);
  next.setHours(NIGHT_HOUR, 0, 0, 0);
  offset += next.getTime() - now();
  fs.writeFileSync(clockFile, String(offset));
  const day = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  /** Is the day's file in all three places? @returns {boolean} */
  const there = () => [local, target].every((d) => files(d, NIGHT).some((n) => n.includes(day))) && files(complete, FULL).some((n) => n.includes(day));
  return (await waitUntil(there, WAIT)) ? day : null;
}

/** The day the test begins, local. */
const FIRST_DAY = new Date(t0).toLocaleDateString('sv-SE');
/** Does a folder hold exactly what the levels keep of the days written so far? */
function keeps(dir, re, written, label) {
  const found = files(dir, re).map((n) => dateOfName(n)?.slice(0, 10)).sort();
  // the server may have made one of the first day by itself: on the last day of a month or year the levels keep it
  const days = found.includes(FIRST_DAY) ? [FIRST_DAY, ...written] : written;
  const kept = pickKeep(days.map((d) => ({ name: d, date: d })), LEVELS).keep.sort();
  ok(kept.every((d) => found.includes(d)) && found.length === kept.length, `${label}: ${found.join(' ')} (expected ${kept.join(' ')})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'offsite', { target, enabled: true });
  await call('PUT', 'backup-plan', { complete: { enabled: true, mode: 'daily', time: '02:00' }, levels: { local: LEVELS, nas: LEVELS, complete: LEVELS } });
  const written = [];
  for (let i = 0; i < DAYS; i++) {
    const day = await night();
    if (!day) break;
    written.push(day);
  }
  ok(written.length === DAYS, `a backup in all three places every day (${written.length} of ${DAYS}, last ${written.at(-1)})`);
  await new Promise((r) => setTimeout(r, 2000)); // the last copy and its pruning
  keeps(local, NIGHT, written, 'app folder');
  keeps(target, NIGHT, written, 'folder target');
  keeps(complete, FULL, written, 'complete backups');
} catch (e) { ok(false, `${e.message}\n${S.log().slice(-3000)}`); } finally { await S.stop(); }
