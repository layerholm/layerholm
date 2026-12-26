// Long-term and performance findings (audit round with 5-year data):
//   1. Storage guard (lib/db/storage.js): asynchronous, archive once per run, notes from the delete result, no
//      overlapping runs, the server stays responsive meanwhile
//   2. List of the share (GET /api/printfiles): remembered, new when the folder changes, fresh after deleting
//   3. Capture print: archive copy in the queue, then file from the share
//   8./9. Daily cleanup at start: old job_events gone, color/slot history empty after one year, leftovers in the backup folder gone
// Test files are created here in the temp folder; no real devices, no network.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir, startServer, client, APP_URL, waitUntil } from './helpers.mjs';

const { createStorage } = await import(`${APP_URL}/lib/db/storage.js`);
const DAY = 86400000;

/** Create a file with content and modification time (days back). */
function put(file, bytes, daysAgo = 0) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes, 1));
  const t = (Date.now() - daysAgo * DAY) / 1000;
  fs.utimesSync(file, t, t);
}

/**
 * Fill share and archive for the storage guard (with notes in printfile_archived).
 * @param {DatabaseSync} db database
 * @param {string} share share
 * @param {string} archive archive folder
 * @returns {void}
 */
function guardDataCreate(db, share, archive) {
  const mark = (name, size, daysAgo) => db.prepare('INSERT INTO printfile_archived VALUES (?, ?, ?)').run(name, size, new Date(Date.now() - daysAgo * DAY).toISOString());
  put(path.join(share, 'a.3mf'), 100, 40); mark('a.3mf', 100, 40);   // archived 40 days ago → gone
  put(path.join(share, 'b.3mf'), 100, 40);                            // never archived → stays
  put(path.join(share, 'c.3mf'), 100, 40); put(path.join(archive, 'c.3mf'), 100, 40); // is in the archive (without note) → gone
  put(path.join(share, 'd.gcode.part'), 100, 2);                      // leftover of an aborted transfer → gone
  put(path.join(share, 'e.3mf'), 100, 0); mark('e.3mf', 100, 0);      // freshly archived → stays (the note too)
  mark('gone.3mf', 5, 50);                                             // file no longer exists → note gone
  // Archive over the maximum size (1 MB): three files of 600 KB, the oldest must go
  put(path.join(archive, 'old.3mf'), 600 * 1024, 30); put(path.join(archive, 'medium.3mf'), 600 * 1024, 20); put(path.join(archive, 'new.3mf'), 600 * 1024, 10);
  // many files so the run takes a while – meanwhile timers must keep running (not blocked)
  for (let i = 0; i < 3000; i++) put(path.join(share, 'many', `f${i}.gcode`), 10, 0);
}

/** Part 1: storage guard directly via the module. */
async function memoryGuard() {
  const data = tempDir('lh-lz-'), share = path.join(data, 'printfiles'), archive = path.join(data, 'archive');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE printfile_archived (name TEXT PRIMARY KEY, size INTEGER, archived_at TEXT); CREATE TABLE prints (id INTEGER PRIMARY KEY, photo TEXT)');
  guardDataCreate(db, share, archive);
  const storage = createStorage({ db, DATA_DIR: data, PRINTFILES_DIR: share, getSettings: () => ({ storage_archive_max_mb: 1 }), notify: async () => {}, today: () => '2026-11-26' });
  let timerTicks = 0;
  const timer = setInterval(() => { timerTicks++; }, 1);
  const t1 = storage.tick(), t2 = storage.tick();
  await Promise.all([t1, t2]);
  clearInterval(timer);
  ok(t1 === t2, 'zweiter Anstoß während eines Laufs wartet auf denselben Lauf (keine Überlappung)');
  ok(timerTicks > 0, `Server bleibt während des Laufs ansprechbar (${timerTicks} Zeitgeber-Takte während 3000+ Dateien)`);
  const inShare = fs.readdirSync(share).sort().join(',');
  ok(inShare === 'b.3mf,e.3mf,many', `Freigabe aufgeräumt: archivierte und .part weg, übrige bleiben (${inShare})`);
  const marks = db.prepare('SELECT name FROM printfile_archived ORDER BY name').all().map((r) => r.name).join(',');
  ok(marks === 'e.3mf', `Vermerke gelöschter Dateien vergessen (${marks})`);
  const inArchive = fs.readdirSync(archive).sort().join(',');
  ok(!inArchive.includes('old.3mf') && inArchive.includes('new.3mf'), `Archiv auf Höchstgröße gekürzt, älteste zuerst (${inArchive})`);
  const r = await storage.cleanup(true);
  ok(r && typeof r.freed_mb === 'number', 'Aufräumen von Hand (asynchron) liefert das Ergebnis');
  fs.rmSync(data, { recursive: true, force: true });
}

/** Stop the server without deleting the data folder. */
const kill = (srv) => new Promise((resolve) => { srv.once('exit', resolve); srv.kill(); });

/**
 * List of the share: concurrent fetches, new file visible immediately, fresh after deleting.
 * @param {Function} api client of the test server
 * @param {string} share folder "Drucke" (prints) of the share
 * @returns {Promise<void>}
 */
async function shareList(api, share) {
  for (const n of ['one.gcode', 'two.gcode']) fs.writeFileSync(path.join(share, n), '; filament used [g] = 1.5\nG1 X1\n');
  const parallel = await Promise.all([1, 2, 3].map(() => api('GET', 'printfiles')));
  const seen = parallel.map((x) => `${x.status} ${JSON.stringify(x.body).slice(0, 200)}`);
  ok(parallel.every((x) => x.status === 200 && x.body.length === 2), `gleichzeitige Abrufe der Freigabe: je 2 Dateien (${seen})`);
  fs.writeFileSync(path.join(share, 'three.gcode'), 'G1 X1\n');
  const after = await api('GET', 'printfiles');
  ok(after.body.length === 3, `neue Datei im Ordner erscheint sofort (Ordner geändert): ${after.body.length}`);
  // Folder time only accurate to milliseconds (measurement: about 17 % equal right after a second file). Forced here: set folder time to
  // a whole second that has just passed, list, create file, set folder time exactly the same again. The list must still be new.
  const now = Math.floor(Date.now() / 1000);
  fs.utimesSync(share, now, now);
  ok((await api('GET', 'printfiles')).body.length === 3, 'Liste bei gesetzter Ordnerzeit: 3 Dateien');
  fs.writeFileSync(path.join(share, 'four.gcode'), 'G1 X1\n');
  fs.utimesSync(share, now, now);
  ok(fs.statSync(share).mtimeMs === now * 1000, 'Ordnerzeit nach dem Anlegen unverändert (wie im selben Zeitschritt)');
  ok((await api('GET', 'printfiles')).body.length === 4, 'neue Datei erscheint auch, wenn die Ordnerzeit gleich geblieben ist');
  fs.unlinkSync(path.join(share, 'four.gcode'));
  await api('DELETE', 'printfiles/three.gcode');
  ok((await api('GET', 'printfiles')).body.length === 2, 'nach dem Löschen über die App: Liste frisch');
}

/**
 * Wait up to 20 s until one.gcode is in the archive and gone from the share.
 * @param {string} data data folder
 * @param {string} share folder "Drucke" (prints) of the share
 * @returns {Promise<boolean>} archived?
 */
async function waitArchived(data, share) {
  return waitUntil(() => fs.existsSync(path.join(data, 'archive', 'one.gcode')) && !fs.existsSync(path.join(share, 'one.gcode')), 20000, 100);
}

/**
 * Create old print jobs, events and leftovers in the backup folder (server is stopped).
 * @param {string} data data folder
 * @returns {void}
 */
function oldEntriesCreate(data) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
  db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, color_log, tray_log) VALUES ('old', 'Old', 'FINISH', ?, ?, '[[0,\"#fff\"]]', '[]')")
    .run(iso(400), iso(400));
  db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, color_log) VALUES ('new', 'New', 'FINISH', ?, ?, '[[0,\"#000\"]]')").run(iso(10), iso(10));
  const jobId = db.prepare("SELECT id FROM printer_jobs WHERE task_key = 'old'").get().id;
  db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, ?, 'done', 'old')").run(jobId, iso(800));
  db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, ?, 'done', 'new')").run(jobId, iso(5));
  db.close();
  const bk = path.join(data, 'backups');
  fs.mkdirSync(bk, { recursive: true });
  put(path.join(bk, '.night-123.db'), 10, 3); put(path.join(bk, 'layerholm-2026-01-01.tar.tmp'), 10, 3); put(path.join(bk, '.complete-456.db'), 10, 0);
}

/**
 * After the restart: old events, old histories and leftovers in the backup folder gone, younger ones stay.
 * @param {string} data data folder
 * @returns {void}
 */
function startCleanupCheck(data) {
  const bk = path.join(data, 'backups');
  const db2 = new DatabaseSync(path.join(data, 'layerholm.db'));
  const events = db2.prepare('SELECT title FROM job_events ORDER BY id').all().map((x) => x.title).join(',');
  const logs = db2.prepare("SELECT task_key, color_log IS NULL AS c, tray_log IS NULL AS t FROM printer_jobs WHERE task_key IN ('old', 'new') ORDER BY task_key DESC").all();
  db2.close();
  ok(events === 'new', `job_events älter als 2 Jahre gelöscht (${events})`);
  ok(logs[0].c === 1 && logs[0].t === 1 && logs[1].c === 0, 'Farb-/Fachverlauf nach einem Jahr geleert, jüngere bleiben');
  const left = fs.readdirSync(bk);
  ok(!left.includes('.night-123.db') && !left.includes('layerholm-2026-01-01.tar.tmp') && !left.includes('.complete-456.db'),
    `Reste im Sicherungsordner beim Start gelöscht, auch frische (BT9b-04; ${left.filter((x) => x.startsWith('.') || x.endsWith('.tmp')).join(',')})`);
}

/**
 * Create a test server for parts 2, 3 and 8/9 and start it right away – it boots while part 1 is computing.
 * @returns {{ data: string, share: string, env: Record<string, string>, start: Promise<any> }} folder, environment, start
 */
function serverPrepare() {
  // PRINTFILES_DIR is the whole share; the print files are in it in the folder "Drucke" (server.js)
  const data = tempDir('lh-lz-srv-'), share = path.join(data, 'share', 'Drucke');
  fs.mkdirSync(share, { recursive: true });
  const env = { PRINTFILES_DIR: path.dirname(share) };
  return { data, share, env, start: startServer({ data, env }) };
}

/**
 * Test server for parts 2, 3 and 8/9: via a real test server.
 * @param {ReturnType<typeof serverPrepare>} v prepared server
 * @returns {Promise<void>}
 */
async function server(v) {
  const { data, share, env } = v;
  let s = await v.start;
  if (!s.isReady) throw new Error(`Testserver nicht bereit: ${s.log().slice(-300)}`); // otherwise the first request fails with nothing but "fetch failed"
  try {
    const api = client(s.H);
    await api('POST', 'auth/setup', { name: 'chef', password: 'secret123' });
    await shareList(api, share);
    // Capture print → file goes to the archive and then disappears from the share (in the background)
    const saved = await api('POST', 'prints', { name: 'One', file_name: 'one.gcode' });
    const archived = await waitArchived(data, share);
    ok(saved.status === 201 && archived, `Druck erfasst (${saved.status}): Datei im Archiv und aus der Freigabe genommen`);
    await kill(s.srv);
    oldEntriesCreate(data); // then restart: the daily cleanup runs at start
    s = await startServer({ data, env });
    // the server answers: the cleanup of the start is part of the start itself
    await kill(s.srv);
    startCleanupCheck(data);
  } finally {
    try { s.srv.kill(); } catch { /* already ended */ }
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
}

const prepared = serverPrepare();
try {
  await memoryGuard();
  await server(prepared);
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  (await prepared.start).srv.kill(); // in case part 1 aborts; already ended: harmless
}
process.exit(process.exitCode || 0);
