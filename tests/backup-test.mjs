// Backup (new): nightly package (contents), old .db still restorable, retention by levels (many date cases),
// complete backup (SMB stub, interval, postponed while printing, storage full), restore from the NAS
// on the setup screen only without an account, path protection on import, overview/status.
// All local: server on 127.0.0.1 with a free port, data and "NAS" in the temp folder, smbclient stub.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { APP, ok, startServer, client, tempDir, waitUntil } from './helpers.mjs';
import { OLD_TO_NEW_PATHS } from './legacy/german-data.mjs';

const SP = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = tempDir('lh-backup-');
const imp = (f) => import(pathToFileURL(`${APP}/lib/${f}`).href);
const on = await imp('core/retention.js');
const backupMod = await imp('backup/backup.js');
const pkg = await imp('core/package-info.js');
class E extends Error { constructor(s, m) { super(m); this.status = s; } }
const throws = (fn, status = 400) => { try { fn(); return false; } catch (e) { return e.status === status; } };

// ---------------- Part 1: tiered retention (pure function) ----------------
{
  const it = (dates) => dates.map((d) => ({ name: `layerholm-${d}.tar`, date: d }));
  const keepOf = (dates, st) => on.pickKeep(it(dates), st).keep.map((n) => n.slice(10, 20)).sort();
  ok(on.isoWeek('2026-12-31') === '2026-W53' && on.isoWeek('2027-01-01') === '2026-W53' && on.isoWeek('2027-01-04') === '2027-W01',
    'ISO week across the 2026/27 year change (W53)');
  ok(on.isoWeek('2024-12-30') === '2025-W01' && on.isoWeek('2021-01-03') === '2020-W53' && on.isoWeek('2026-11-25') === '2026-W48',
    'ISO week: 30.12.2024 belongs to 2025, 03.01.2021 to 2020');
  const days = Array.from({ length: 10 }, (_, i) => `2026-11-${String(16 + i).padStart(2, '0')}`);
  ok(keepOf(days, { daily: 7, weekly: 4, monthly: 0, yearly: 0 }).join() === days.slice(3).join(), 'overlap counts once: 7 days + weeks (Sunday the 22nd is already included) → 7 remain');
  ok(keepOf(['2026-01-01', '2026-01-15', '2026-01-31', '2026-02-28', '2026-03-01'], { daily: 1, weekly: 0, monthly: 3, yearly: 0 }).join() === '2026-01-31,2026-02-28,2026-03-01', 'month: the last one per month (31.01., 28.02.), gaps do not matter');
  ok(keepOf(['2025-12-30', '2025-12-31', '2026-01-01'], { daily: 1, weekly: 0, monthly: 0, yearly: 2 }).join() === '2025-12-31,2026-01-01', 'year change: 31.12. as yearly backup 2025, 01.01. as daily + year 2026');
  ok(keepOf(['2025-12-29', '2025-12-31', '2026-01-02', '2026-01-04', '2026-01-05'], { daily: 1, weekly: 2, monthly: 0, yearly: 0 }).join() === '2026-01-04,2026-01-05', 'week across the year change: 29.12.–04.01. is one week (last: 04.01.)');
  // 400 days in a row: 7 + 4 + 12 (with overlaps) – last day of each of the last 12 months
  const many = []; for (let t = Date.UTC(2025, 9, 1); many.length < 400; t += 86400000) many.push(new Date(t).toISOString().slice(0, 10));
  const kept = keepOf(many, on.LEVELS_DEFAULT);
  const monthEnds = ['2025-10-31', '2025-11-30', '2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31'];
  ok(kept.length <= 23 && kept.length >= 20 && monthEnds.every((d) => kept.includes(d)) && kept.includes(many.at(-1)) && !kept.some((d) => d < '2025-10-31'), `400 days with 7/4/12: ${kept.length} kept, 12 month ends included before the weeks, nothing older (levels build on each other)`);
  const mixed = on.pickKeep([{ name: 'layerholm-2026-11-25.tar', date: '2026-11-25' }, { name: 'layerholm-2026-11-25.db', date: '2026-11-25' }, { name: 'odd.tar', date:
    '' }], { daily: 3, weekly: 0, monthly: 0, yearly: 0 });
  ok(mixed.keep.includes('layerholm-2026-11-25.tar') && mixed.remove.join() === 'layerholm-2026-11-25.db' && mixed.keep.includes('odd.tar'), 'same day .tar + .db: package stays; file without a date is never deleted');
  ok(on.pickKeep(it(['2026-01-01']), { daily: 0, weekly: 0, monthly: 0, yearly: 0 }).keep.length === 1 && on.pickKeep([], on.LEVELS_DEFAULT).keep.length === 0,
    'the newest always stays; empty list works');
  const completeNames = ['layerholm-complete-2026-11-25-0200.tar', 'layerholm-complete-2026-11-25-1430.tar', 'layerholm-complete-2026-11-18-0200.tar'];
  ok(on.pickKeep(completeNames.map((name) => ({ name, date: on.dateOfName(name) })), { daily: 1, weekly: 0, monthly: 0, yearly:
    0 }).keep.join() === 'layerholm-complete-2026-11-25-1430.tar', 'several on the same day: the later one (time in the name) stays');
  const c = on.levelsFromCount;
  ok(JSON.stringify([c(5), c(14), c(30), c(60)]) === JSON.stringify([{ daily: 5, weekly: 0, monthly: 0, yearly: 0 }, { daily: 7, weekly: 2, monthly: 0, yearly: 0 }, { daily: 7, weekly: 4, monthly: 2, yearly: 0 }, { daily: 7, weekly: 4, monthly: 3, yearly: 0 }]), 'old count converted (reaches back safely that far): 5 → 5 days, 14 → 7+2 weeks, 30 → 7+4+2 months, 60 → 7+4+3');
  const f = on.levelsFor;
  ok(JSON.stringify(f({ backup_keep_days: 14 }, 'local')) === JSON.stringify(on.LEVELS_DEFAULT) && f({ backup_keep_days: 30 }, 'local').weekly === 4 && f({ offsite: { keep:
    30 } }, 'nas').monthly === 12
    && f({ offsite: { keep: 10 } }, 'nas').weekly === 2 && f({ backup_levels: { nas: { daily: 2, weekly: 0, monthly: 0, yearly: 1 } }, offsite: { keep: 10 } }, 'nas').yearly === 1 && f({}, 'complete').daily === 2,
  'adoption: defaults unchanged → new levels; changed count → converted; stored levels take precedence');
  ok(throws(() => on.checkLevels({ daily: -1 }, on.LEVELS_DEFAULT, E)) && throws(() => on.checkLevels({ daily: 0, weekly: 0, monthly: 0, yearly: 0 }, on.LEVELS_DEFAULT, E)) &&
    throws(() => on.checkLevels({ weekly: 1.5 }, on.LEVELS_DEFAULT, E))
    && on.checkLevels({ yearly: '3' }, on.LEVELS_DEFAULT, E).yearly === 3, 'check levels: negative, all 0, decimal rejected');
}

// ---------------- Part 2: schedule of the complete backup ----------------
{
  const ZONE = process.env.TZ_DISPLAY || 'Europe/Berlin'; // the plan time is wall-clock time in the display zone, not in the zone of the process
  const iso = (x) => x.toLocaleString('sv-SE', { timeZone: ZONE }).slice(0, 16);
  const L = (p, now) => iso(backupMod.completeLastSlot({ enabled: true, time: '02:00', day: 0, mday: 1, ...p }, new Date(`${now}+01:00`)));
  ok(L({ mode: 'daily' }, '2026-11-25T10:00:00') === '2026-11-25 02:00' && L({ mode: 'daily' }, '2026-11-25T01:00:00') === '2026-11-24 02:00', 'daily: today or yesterday');
  ok(L({ mode: 'weekly', day: 0 }, '2026-11-25T10:00:00') === '2026-11-22 02:00' && L({ mode: 'weekly', day: 3 }, '2026-11-25T01:00:00') === '2026-11-18 02:00', 'weekly: last Sunday; same weekday before the time → previous week');
  ok(L({ mode: 'monthly', mday: 1 }, '2026-12-01T01:00:00') === '2026-11-01 02:00' && L({ mode: 'monthly', mday: 1 }, '2027-01-01T01:00:00') === '2026-12-01 02:00' && L({ mode: 'monthly', mday: 28 }, '2026-03-05T12:00:00') === '2026-02-28 02:00', 'monthly: month and year change, the 28th in February');
  const plan = { enabled: true, mode: 'daily', time: '02:00', day: 0, mday: 1 };
  const now = new Date('2026-11-25T10:00:00+01:00'), ago = (h) => new Date(now.getTime() - h * 3600000).toISOString();
  ok(backupMod.completeDue(plan, {}, now) && !backupMod.completeDue(plan, { ok_at: ago(1) }, now) && backupMod.completeDue(plan, { ok_at: ago(10) }, now), 'due: never run / last success before the slot; not due: already ran after the slot');
  ok(!backupMod.completeDue(plan, { failed_at: ago(0.5) }, now) && backupMod.completeDue(plan, { failed_at: ago(1.2) }, now) && !backupMod.completeDue({ ...plan, enabled: false }, {}, now), 'after a failure only after one hour; switched off never');
  ok(throws(() => backupMod.checkCompletePlan({ mode: 'hourly' }, plan, E)) && throws(() => backupMod.checkCompletePlan({ time: '24:00' }, plan, E)) && throws(() => backupMod.checkCompletePlan({ mday: 31 }, plan, E)) && throws(() => backupMod.checkCompletePlan({ day: 7 }, plan, E)), 'check schedule: wrong interval, time, day 31, weekday 7');
}

// ---------------- Part 3: path protection of the package reader ----------------
{
  const L = pkg.createPackageReader({ HttpError: E });
  const T = (n, type = '0') => L.tarTarget(n, type, 'DB', 'STAGE', false);
  ok(T('../evil.txt') === null && T('photos/../../evil.txt') === null && T('photos/.hidden') === null && T('C:/Windows/x.dll') === null && T('photos/C:x') === null && T('etc/passwd') === null && T('photos/link', '2') === null,
    'path protection: "..", hidden, drive letter, foreign folders, links are skipped');
  ok(T('library/a/b.stl') === path.join('STAGE', 'library', 'a', 'b.stl') && T('timelapse/x.mp4') && T('clips/1.bin') && T('/photos/a.jpg')
    && T('print-graphic.png') === path.join('STAGE', '_files', 'print-graphic.png') && T('layerholm.db') === 'DB',
  'allowed: library, timelapse, clips, own graphics, database');
  // a package with the German names comes from before the beta: refused (lib/core/legacy/pre-beta.js)
  /** Is the entry refused with the notice? @param {string} name entry @returns {boolean} */
  const refused = (name) => { let said = ''; try { T(name); } catch (e) { said = e.message; } return /vor dem 26\.12\.2026/.test(said); };
  ok(Object.keys(OLD_TO_NEW_PATHS).filter((n) => !n.endsWith('.db')).every(refused), 'old names from before the beta are refused with the notice');
}

// ---------------- Part 4: complete backup in-process – interval, postponed while printing, storage full ----------------
// Date-independent: fixed "today" and a simulated clock. backup.js stamps ok_at/failed_at with new Date() –
// with the real clock the result would depend on the day of the test run (on 26.11. "tomorrow 03:00" was already past).
{
  const TODAY = '2026-11-25';
  const RealDate = Date;
  let simNow = new RealDate(`${TODAY}T09:00:00`).getTime();
  /** Date with a simulated clock: without an argument = simNow. */
  class SimDate extends RealDate {
    /** Build a date; without an argument at the simulated time. @param {...any} a like Date */
    constructor(...a) { super(...(a.length ? a : [simNow])); }
    /** Now according to the simulated clock. @returns {number} simulated time */
    static now() { return simNow; }
  }
  globalThis.Date = /** @type {DateConstructor} */ (/** @type {unknown} */ (SimDate));
  /**
   * Point in time relative to TODAY (local time).
   * @param {number} days 0 = today, 1 = tomorrow
   * @param {string} clock 'hh:mm'
   * @returns {Date}
   */
  const time = (days, clock) => { const d = new RealDate(`${TODAY}T${clock}:00`); d.setDate(d.getDate() + days); return d; };
  const dayName = (days) => { const d = time(days, '12:00'); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const data = path.join(tmp, 'unit'); fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  const nas = path.join(tmp, 'unit-nas');
  fs.mkdirSync(nas, { recursive: true }); // "mounted NAS": the app never creates the target folder itself
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const src = path.join(data, 'source.db'); { const q = new DatabaseSync(src); q.exec("CREATE TABLE spools (id INTEGER); CREATE TABLE settings (key TEXT, value TEXT); CREATE TABLE users (id INTEGER); PRAGMA user_version = 23"); q.close(); }
  fs.mkdirSync(path.join(data, 'library'), { recursive: true }); fs.writeFileSync(path.join(data, 'library', 'part.stl'), 'solid x');
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  let printing = true, canWrite = true; const notes = [];
  const mod = backupMod.createBackup({ db, DATA_DIR: data, BACKUP_DIR: path.join(data, 'backups'), getSettings, notify: async (k, key, m) => { notes.push([k, key, m.title]); }, HttpError: E,
    storage: { canWrite: () => canWrite }, offsite: { access: () => ({ target: nas, user: '', pass: '', domain: '' }), enabled: () => true,
      usedSpace: async () => ({ bytes: 1, night: 0, complete: 1, at: new Date().toISOString() }) },
    anyPrinting: () => printing, vacuumInto: async (f) => { fs.copyFileSync(src, f); return f; }, version: () => 'test', today: () => TODAY, listBackups: () => [], checkResult:
      () => null });
  /**
   * Set the clock to t, let the schedule check run, wait.
   * @param {Date} t point in time
   * @returns {Promise<void>}
   */
  const tickAt = async (t) => { simNow = t.getTime(); mod.tick(new Date(simNow)); await mod.idle(); };
  mod.save({ complete: { enabled: true, mode: 'daily', time: '02:00' } });
  await tickAt(time(0, '10:00'));
  ok(!fs.existsSync(path.join(nas, 'Komplett')) && !!getSettings().complete_status.postponed_at, 'due, but printing runs → postponed, nothing written');
  printing = false;
  await tickAt(time(0, '10:05'));
  const files = fs.existsSync(path.join(nas, 'Komplett')) ? fs.readdirSync(path.join(nas, 'Komplett')) : [];
  const st = getSettings().complete_status;
  ok(files.length === 1 && pkg.COMPLETE_RE.test(files[0]) && st.ok && !st.postponed_at, `printing done → complete backup written (${files.join(', ')})`);
  // a second run within the same minute gets its own name instead of failing; the cleanup keeps the newer one of the day
  const folder = path.join(nas, 'Komplett'), second = files[0].replace('.tar', '-2.tar');
  mod.runNow(); await mod.idle();
  const after = fs.readdirSync(folder), state = getSettings().complete_status;
  ok(state.ok === true && after.join() === second && pkg.COMPLETE_RE.test(second),
    `same minute → second name, no error (${after.join(', ')} ${state.error || ''})`);
  ok(on.dateOfName(second) === on.dateOfName(files[0]) && on.pickKeep([files[0], second].map((name) => ({ name, date: on.dateOfName(name) })),
    { daily: 1 }).keep.join() === second, `the cleanup reads the second name and ranks it newest (${on.dateOfName(second)})`);
  await tickAt(time(0, '12:00'));
  ok(fs.readdirSync(path.join(nas, 'Komplett')).length === 1, 'not again on the same day');
  canWrite = false;
  await tickAt(time(1, '03:00'));   // tomorrow after the 02:00 slot
  const st2 = getSettings().complete_status;
  ok(st2.ok === false && /Speicher/.test(st2.error) && notes.some((n) => n[0] === 'backup' && n[1].startsWith('complete:')), `storage full → error remembered and reported: ${st2.error}`);
  const night = path.join(data, 'backups', `layerholm-${dayName(1)}.tar`);
  ok(await mod.buildNightly(night) === null && !fs.existsSync(night), 'storage full → nightly package skipped');
  canWrite = true;
  const est = await mod.estimate();
  ok(est.bytes > 0 && est.files === 1 && est.warn === false, `size estimated: ${est.bytes} bytes, ${est.files} file`);
  db.close();
  globalThis.Date = RealDate;
}

// ---------------- Part 5: server with SMB stub ----------------
const smbRoot = path.join(tmp, 'smb'); fs.mkdirSync(path.join(smbRoot, 'nas', 'backup'), { recursive: true });
const SMB_ENV = { SMBCLIENT: process.execPath, SMBCLIENT_SCRIPT: path.join(SP, 'receipt-archive-smb.mjs'), FAKE_SMB_ROOT: smbRoot };
const NAS = { target: '\\\\nas\\backup\\layerholm', user: 'tester', pass: 'nas-test', domain: '' };
const nasDir = path.join(smbRoot, 'nas', 'backup', 'layerholm');
const servers = [];
/**
 * Start a server with its own data folder and SMB stub (startServer from helpers.mjs: free port, network block).
 * @param {string} name name of the data folder under tmp
 * @returns {Promise<any>} server with call() and its own cookie
 */
async function serverStart(name) {
  const data = path.join(tmp, name); fs.mkdirSync(data, { recursive: true });
  const s = await startServer({ data, env: SMB_ENV });
  s.call = client(s.H);
  servers.push(s);
  return s;
}
const untarTo = async (file, dir) => { fs.mkdirSync(dir, { recursive: true }); await pkg.createPackageReader({ HttpError: E }).untar(file, path.join(dir, 'db.db'), dir); };
const walk = (d, rel = '') => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`])) : []);
const until = async (fn, ms = 20000) => { let v = null; await waitUntil(async () => (v = await fn()), ms, 250); return v || null; };

// B and C (fresh installations) start together with A – a start takes a good 2 s each, they are needed only later
const starts = ['a', 'b', 'c'].map(serverStart);
try {
  // ---- Server A: create data, nightly package, NAS copy, complete backup ----
  const A = await starts[0];
  const pw = crypto.randomBytes(9).toString('hex');
  await A.call('POST', 'auth/setup', { name: 'chef', password: pw });
  // From 3 a.m. the server creates the nightly backup right at start (backupTick in lib/backup/backups.js). A
  // "Back up now" while it is still running would get its state (without the spools below) – hence wait for it first.
  await A.call('POST', 'backups', {});
  for (let i = 0; i < 12; i++) await A.call('POST', 'spools',{ manufacturer: 'X', material: 'PLA', color: `F${i}`, weight_g: 1000, price: 20 });
  const put = (rel, content) => { fs.mkdirSync(path.dirname(path.join(A.data, rel)), { recursive: true }); fs.writeFileSync(path.join(A.data, rel), content); };
  put('photos/spool-1.jpg', 'jpg'); put('purchase-receipts/receipt-1.pdf', '%PDF'); put('clips/c1.bin', 'clip'); put('print-graphic.png', 'png'); put('background.img', 'img');
  put('library/Models/Würfel groß.stl', 'solid w'); put('archive/2026/a.3mf', '3mf'); put('queue/w.gcode', 'G1'); put('timelapse/z1.mp4', 'mp4'); put('clamav/main.cvd', 'downloadable');
  const bk = await A.call('POST', 'backups', {});
  const tarName = Array.isArray(bk.body) && bk.body[0] && bk.body[0].name;
  ok(bk.status === 201 && /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(tarName), `"Back up now" creates a package: ${tarName}`);
  const st1 = path.join(tmp, 'unpacked-night'); await untarTo(path.join(A.data, 'backups', tarName), st1);
  const inNight = walk(st1).sort();
  ok(['purchase-receipts/receipt-1.pdf', '_files/print-graphic.png', '_files/background.img', 'db.db'].every((f) => inNight.includes(f))
    && !inNight.some((f) => /^(library|archive|queue|timelapse|clamav)\//.test(f)), `nightly package: DB, receipts, graphics (photos/clips only 1×/week, see media test) – no library/archive/timelapse/ClamAV (${inNight.join(', ')})`);
  { const d = new DatabaseSync(path.join(st1, 'db.db'), { readOnly: true }); ok(d.prepare('SELECT COUNT(*) AS n FROM spools').get().n === 12, 'database in the package with 12 spools'); d.close(); }
  const chk = await A.call('POST', 'backups/check', {});
  ok(chk.status === 200 && chk.body.ok === true && chk.body.file === tarName && chk.body.counts.spools === 12, `backup check reads the package: ${JSON.stringify(chk.body).slice(0, 110)}`);

  // truncated package → check fires (and immediately creates a new one)
  const full = fs.readFileSync(path.join(A.data, 'backups', tarName));
  fs.writeFileSync(path.join(A.data, 'backups', tarName), full.subarray(0, full.length - 3000));
  const chk2 = await A.call('POST', 'backups/check', {});
  ok(chk2.body.replaced === tarName && (chk2.body.first_problems || []).some((p) => /abgeschnitten|unvollständig/.test(p)) && chk2.body.ok === true, `truncated package detected and replaced: ${(chk2.body.first_problems || []).join('; ')}`);

  // old plain .db backup: is listed, downloadable and can be restored
  const oldDb = 'layerholm-2026-01-05.db';
  { const d = new DatabaseSync(path.join(st1, 'db.db')); d.exec('DELETE FROM spools WHERE id > 5'); d.close(); fs.copyFileSync(path.join(st1, 'db.db'), path.join(A.data, 'backups', oldDb)); }
  const list = await A.call('GET', 'backups');
  ok(list.body.some((b) => b.name === oldDb) && list.body[0].name.endsWith('.tar'), 'list: package from today first, old .db still there');
  const rsOld = await A.call('POST', `backups/${oldDb}/restore`, {});
  // Test run 5, BT-2: after restoring everyone is logged out (sessions do not come back from the backup)
  ok((await A.call('GET', 'spools')).status === 401, 'after restoring: previous session logged out');
  await A.call('POST', 'auth/login', { name: 'chef', password: pw });
  ok(rsOld.status === 200 && (await A.call('GET', 'spools')).body.length === 5, `old .db restored (${JSON.stringify(rsOld.body).slice(0, 80)}) → 5 spools`);
  ok(/keine Dateien/.test(rsOld.body.package_note || '') && /Fotos und Clips/.test(rsOld.body.package_note || ''),
    `old .db: says what was not in it (${rsOld.body.package_note || 'nothing'})`);
  const rsTar = await A.call('POST', `backups/${tarName}/restore`, {});
  await A.call('POST', 'auth/login', { name: 'chef', password: pw });
  ok(rsTar.status === 200 && (await A.call('GET', 'spools')).body.length === 12 && rsTar.body.files >= 3, `package restored (files: ${rsTar.body.files}) → 12 spools again`);
  const dl = await fetch(`${A.H}/api/backups/${tarName}`, { headers: { cookie: A.call.jar.a } });
  ok(dl.status === 200 && dl.headers.get('content-type') === 'application/x-tar', 'package downloadable (application/x-tar)');

  // NAS copy (SMB stub) + retention only touches own files
  fs.mkdirSync(nasDir, { recursive: true });
  for (const n of ['layerholm-2026-01-01.db', 'layerholm-2026-01-02.db', 'layerholm-2026-01-03.tar', 'foreign-2026-01-01.db', 'notes.txt']) fs.writeFileSync(path.join(nasDir, n), 'old');
  await A.call('PUT', 'offsite', { enabled: true, ...NAS });
  await A.call('PUT', 'backup-plan', { levels: { nas: { daily: 2, weekly: 0, monthly: 0, yearly: 0 } } });
  const run = await A.call('POST', 'offsite/run', {});
  const there = fs.readdirSync(nasDir).sort();
  ok(run.status === 200 && there.includes(tarName) && there.includes('layerholm-2026-01-03.tar') && !there.includes('layerholm-2026-01-01.db') && there.includes('foreign-2026-01-01.db') && there.includes('notes.txt'),
    `NAS copy: package stored, levels (2 days) clean up only own files: ${there.join(', ')}`);
  ok(run.body.status && run.body.status.used && run.body.status.used.night > 0, 'used space determined after the copy');

  // Complete backup via the stub (put - from standard input)
  const sv = await A.call('PUT', 'backup-plan', { complete: { enabled: true, mode: 'weekly', time: '03:00', day: 0 } });
  ok(sv.status === 200 && sv.body.complete.complete.enabled && sv.body.complete.complete.mode === 'weekly', 'complete backup switched on (weekly)');
  ok((await A.call('PUT', 'backup-plan', { complete: { time: '25:00' } })).status === 400, 'wrong time → 400');
  const est = await A.call('GET', 'backup-plan/estimate');
  ok(est.status === 200 && est.body.files >= 9 && est.body.warn === false, `estimate: ${est.body.bytes} bytes, ${est.body.files} files`);
  const go = await A.call('POST', 'backup-plan/full', {});
  ok(go.status === 202, 'Back up now: 202 (runs in the background)');
  const done = await until(async () => { const o = (await A.call('GET', 'backup-plan')).body; return !o.complete.running && o.complete.status.at ? o : null; });
  const kfiles = fs.existsSync(path.join(nasDir, 'Komplett')) ? fs.readdirSync(path.join(nasDir, 'Komplett')) : [];
  ok(done && done.complete.status.ok === true && kfiles.length === 1 && pkg.COMPLETE_RE.test(kfiles[0]),
    `complete backup done: ${kfiles.join(', ')} ${done ? JSON.stringify(done.complete.status).slice(0, 120) : ''}`);
  const st2 = path.join(tmp, 'unpacked-complete'); await untarTo(path.join(nasDir, 'Komplett', kfiles[0]), st2);
  const inFull = walk(st2);
  ok(['library/Models/Würfel groß.stl', 'archive/2026/a.3mf', 'queue/w.gcode', 'timelapse/z1.mp4', 'clips/c1.bin', 'photos/spool-1.jpg', '_files/print-graphic.png'].every((f) => inFull.includes(f)) && !inFull.some((f) => f.startsWith('clamav/')),
    'complete: library (umlaut name), archive, queue, timelapse, clips, photos, graphics – without re-downloadable files');
  ok(!fs.readdirSync(path.join(nasDir, 'Komplett')).some((f) => f.endsWith('.part')), 'no .part leftovers on the NAS');
  ok(done.space && done.space.complete > 0 && done.space.night > 0, `overview: used on the NAS ${done.space ? done.space.bytes : '?'} bytes`);
  ok(done.complete_covers === true && /in der Komplettsicherung vom \d\d\.\d\d\.\d{4}/.test(done.photo_note)
    && (!done.media || done.media.state === 'replaced'), `overview names the complete backup as the source of photos and clips (${done.photo_note})`);
  // the notice "packages unencrypted" (point M) belongs to an installation without a password and is not an issue here
  const other = done.warnings.filter((w) => !/unverschlüsselt/.test(w));
  ok(Array.isArray(done.warnings) && other.length === 0, `no warning with NAS copy + complete backup (${other.join(' | ')})`);
  await A.call('PUT', 'offsite', { enabled: false });
  await A.call('PUT', 'backup-plan', { complete: { enabled: false } });
  const off = (await A.call('GET', 'backup-plan')).body;
  ok(off.warnings.some((w) => /nur hier auf dem Rechner/.test(w)) && off.warnings.some((w) => /Bibliothek, Druckarchiv/.test(w)), 'warning: everything only local, library/archive only local');
  const status = (await A.call('GET', 'status')).body;
  const items = Array.isArray(status) ? status : status.items || [];
  ok(items.some((i) => i.name === 'Komplettsicherung' && i.state === 'off') && items.some((i) => i.name === 'Außerhalb gesichert' && i.state === 'warn'), 'status page: complete backup off, warning "Außerhalb gesichert"');
  await A.call('PUT', 'offsite', { enabled: true });
  // error while writing (NAS full) → error in status, notification, no half file
  const B0 = fs.readdirSync(path.join(nasDir, 'Komplett')).length;
  // (FAKE_SMB_FAIL_PUT only affects new processes – hence via a wrong password here)
  await A.call('PUT', 'offsite', { pass: 'wrong' });
  await A.call('POST', 'backup-plan/full', {});
  const bad = await until(async () => { const o = (await A.call('GET', 'backup-plan')).body; return !o.complete.running && o.complete.status.ok === false ? o : null; });
  ok(bad && /Anmeldung abgelehnt/.test(bad.complete.status.error) && fs.readdirSync(path.join(nasDir, 'Komplett')).length === B0, `error remembered: ${bad ? bad.complete.status.error : '?'}`);
  await A.call('PUT', 'offsite', { pass: 'nas-test' });
  ok((await A.call('POST', 'migration/nas/list', { stored: true })).status === 200, 'admin may list the NAS backups with the stored credentials');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(A.log()), 'server A without program errors');

  // ---- Server B: fresh installation – restore from the NAS on the setup screen ----
  const B = await starts[1];
  ok((await B.call('GET', 'auth/state')).body.setup === true, 'B is fresh (no account)');
  ok((await B.call('POST', 'migration/nas/list', { ...NAS, pass: 'wrong' })).status === 400, 'wrong password → 400 with message');
  ok((await B.call('POST', 'migration/nas/list', { stored: true })).status === 400, 'without an account no access to stored credentials');
  ok((await B.call('POST', 'migration/nas/list', { ...NAS, target: '\\\\nas\\backup;del *' })).status === 400, 'target with ; rejected');
  const nl = await B.call('POST', 'migration/nas/list', NAS);
  ok(nl.status === 200 && nl.body.some((b) => b.kind === 'complete') && nl.body.some((b) => b.kind === 'night' && b.name === tarName) && !nl.body.some((b) => b.name.startsWith('foreign')), `NAS list: ${nl.body.map((b) => `${b.kind}:${b.name}`).join(', ')}`);
  ok((await B.call('POST', 'migration/nas/restore', { ...NAS, name: '../../etc/passwd', kind: 'night' })).status === 400, 'restore only with a valid backup name');
  const completeItem = nl.body.find((b) => b.kind === 'complete');
  const startR = await B.call('POST', 'migration/nas/restore', { ...NAS, name: completeItem.name, kind: 'complete', save: false });
  ok(startR.status === 202 && /^[0-9a-f]{32}$/.test(startR.body.token), 'restore started (token for the progress)');
  ok((await B.call('GET', 'migration/nas/state?token=wrong')).status === 404, 'progress only with the right token');
  const fin = await until(async () => { const r = (await B.call('GET', `migration/nas/state?token=${startR.body.token}`)).body; return r.phase === 'done' || r.phase === 'error' ? r : null; });
  ok(fin && fin.phase === 'done' && fin.result.users === 1, `restored from the complete backup: ${JSON.stringify(fin).slice(0, 150)}`);
  ok(fs.existsSync(path.join(B.data, 'library', 'Models', 'Würfel groß.stl')) && fs.existsSync(path.join(B.data, 'timelapse', 'z1.mp4')) && fs.existsSync(path.join(B.data, 'print-graphic.png')), 'files arrived (library, timelapse, graphic)');
  ok(fs.readdirSync(path.join(B.data, 'backups')).every((f) => !f.startsWith('.nas-') && !f.startsWith('.restore-')), 'no intermediate files left');
  ok((await B.call('POST', 'migration/nas/list', NAS)).status === 401 && (await B.call('POST', 'migration/nas/restore', { ...NAS, name: completeItem.name, kind:
    'complete' })).status === 401, 'afterwards (account exists) locked without login');
  const login = await B.call('POST', 'auth/login', { name: 'chef', password: pw });
  ok(login.status === 200 && (await B.call('GET', 'spools')).body.length === 12, 'login with the account from the backup, 12 spools there');
  const offB = (await B.call('GET', 'offsite')).body;
  ok(offB.user === 'tester' && offB.pass_set, '"do not save": credentials come from the backup itself');

  // Path protection when importing a self-built package (admin)
  const evil = [];
  const entry = (name, content) => { const b = Buffer.from(content); evil.push(pkg.tarHeader(name, b.length, Date.now()), b, pkg.tarPad(b.length)); };
  entry('layerholm.db', fs.readFileSync(path.join(st1, 'db.db')));
  entry('../../evil1.txt', 'x'); entry('photos/../../evil2.txt', 'x'); entry('/evil3.txt', 'x'); entry('C:/evil4.txt', 'x'); entry('photos/ok.jpg', 'good'); entry('server.js', 'x');
  evil.push(Buffer.alloc(1024));
  const ev = await B.call('POST', 'migration/import', Buffer.concat(evil), 'a', 'application/octet-stream');
  const outside = ['evil1.txt', 'evil2.txt', 'evil3.txt', 'evil4.txt'].filter((n) => fs.existsSync(path.join(tmp, n)) || fs.existsSync(path.join(B.data, n)) || fs.existsSync(path.join(path.dirname(tmp), n)));
  ok(ev.status === 200 && fs.existsSync(path.join(B.data, 'photos', 'ok.jpg')) && !outside.length && !fs.existsSync(path.join(B.data, 'server.js')), `path protection: only photos/ok.jpg taken over (${ev.body.files} file, outside: ${outside.join(',') || 'nothing'})`);

  // ---- Server C: fresh, nightly package from the NAS, save credentials ----
  const C = await starts[2];
  const startC = await C.call('POST', 'migration/nas/restore', { ...NAS, user: 'other', pass: 'nas-test', name: tarName, kind: 'night', save: true });
  const finC = await until(async () => { const r = (await C.call('GET', `migration/nas/state?token=${startC.body.token}`)).body; return r.phase === 'done' || r.phase === 'error' ? r : null; });
  await C.call('POST', 'auth/login', { name: 'chef', password: pw });
  const offC = (await C.call('GET', 'offsite')).body;
  ok(finC && finC.phase === 'done' && offC.user === 'other' && fs.existsSync(path.join(C.data, 'purchase-receipts', 'receipt-1.pdf')), `nightly package from the NAS: receipts there, credentials saved (user ${offC.user})`);
  ok(servers.every((s) => !/TypeError|ReferenceError|SyntaxError/.test(s.log())), 'no program errors in the servers');
} catch (e) { ok(false, e.stack); }
finally {
  await Promise.allSettled(starts);
  for (const s of servers) await s.stop();
  if (process.exitCode) for (const s of servers) console.log(`--- ${s.data}\n${s.log().slice(-2000)}`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows sometimes holds files briefly */ }
}
