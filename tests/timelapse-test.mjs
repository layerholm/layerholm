// Timelapse (lib/camera/timelapse.js) without printer: test images (ffmpeg testsrc) instead of camera, clock wound forward.
// Run: node tests/timelapse-test.mjs [program folder]   (without argument: ../layerholm; in the container e.g. /opt/layerholm)
// Without ffmpeg (e.g. Windows development machine) it only checks that nothing is recorded - the video part
// reports "skipped". The video is not sent automatically (external review 29.11., EXT-4: old expectation).
import fs from 'node:fs';
import path from 'node:path';
import childProcess, { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL, ok, skip, tempDir, waitUntil } from './helpers.mjs';

const base = process.argv[2] ? pathToFileURL(path.resolve(process.argv[2])).href : APP_URL;
const { createTimelapse } = await import(`${base}/lib/camera/timelapse.js`);
const { ffmpegProgram } = await import(`${base}/lib/core/programs.js`);
/** the same ffmpeg as the app (Windows: only fixed paths, A2-710) */
const FFMPEG = ffmpegProgram();
const tmp = tempDir('tl-');
const db = new DatabaseSync(':memory:');
db.exec("CREATE TABLE prints (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT); INSERT INTO prints VALUES (5, 1, 'Testdruck')");
db.exec(`CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT, started_at TEXT, ended_at TEXT, print_id INTEGER)`);
/** A job of printer 1 that started a moment before the recording. @param {number|null} printId @param {string} [name] @returns {number} job ID */
const jobRunning = (printId, name = 'Testdruck') => Number(db.prepare('INSERT INTO printer_jobs (printer_id, name, started_at, print_id) VALUES (1, ?, ?, ?)')
  .run(name, new Date(Date.now() - 1000).toISOString(), printId).lastInsertRowid);
/**
 * Build a timelapse with dummies.
 * @param {Buffer[]} imgs camera images (in turn)
 * @param {object[]} sent collected messages
 * @param {boolean} [on] feature "timelapse" switched on?
 * @returns {any}
 */
function build(imgs, sent, on = true) {
  let i = 0;
  return createTimelapse({ db, DATA_DIR: tmp, getSettings: () => ({ timelapse_interval: 10 }), featOn: () => on,
    snapshotOf: async () => imgs[i++ % imgs.length], canWrite: () => true, notify: (t, k, m) => sent.push(m) });
}
const realNow = Date.now;
/** Time that passed by winding forward: the monotonic clock sees it too and never goes back. */
let passed = 0;
const realMono = performance.now.bind(performance);
/** Time in the process with what has passed. @returns {number} */
performance.now = () => realMono() + passed;
/**
 * Print "RUNNING" with wound-forward clock: n messages 11 s apart.
 * @param {any} tl timelapse
 * @param {number} n number of messages
 * @param {number} [later] begin this many milliseconds from now
 * @returns {Promise<void>}
 */
async function run(tl, n, later = 0) {
  let clock = realNow() + later;
  Date.now = () => clock;
  for (let k = 0; k < n; k++) { tl.tick(1, 'RUNNING'); await new Promise((r) => setImmediate(r)); clock += 11000; passed += 11000; }
}

/**
 * Stand-in for ffmpeg in place of child_process.spawn: "-version" succeeds, a conversion reads the single images the way ffmpeg would and writes the output file.
 * @param {{ calls: { args: string[], images: number }[], code: number }} state records the conversions; code = exit code of the next one
 * @returns {(program: string, args: string[]) => any}
 */
function fakeFfmpeg(state) {
  return (program, args) => {
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => true });
    setImmediate(() => {
      if (args[0] === '-version') return child.emit('close', 0);
      const input = args[args.indexOf('-i') + 1];
      let images = 0;
      while (fs.existsSync(input.replace('%05d', String(images + 1).padStart(5, '0')))) images++;
      state.calls.push({ args, images });
      // the head of an MP4 (a file type box) unless the stand-in is told to deliver garbage
      const out = Buffer.alloc(20000, 2); if (!state.broken) out.write('ftypisom', 4, 'latin1');
      fs.writeFileSync(args.at(-1), out);
      if (state.code) child.stderr.emit('data', 'stand-in: broken input');
      return child.emit('close', state.code);
    });
    return child;
  };
}

/** Value of the video column of the print. @returns {string|null} */
const videoAtPrint = () => db.prepare('SELECT timelapse FROM prints WHERE id = 5').get().timelapse;
/** Folders with single images still there. @returns {string[]} */
const imageFolders = () => fs.readdirSync(path.join(tmp, 'timelapse')).filter((x) => x.startsWith('tmp-'));
/** Folders with the images of a video that was not made. @returns {string[]} */
const kept = () => fs.readdirSync(path.join(tmp, 'timelapse')).filter((x) => x.startsWith('kept-'));
/** Number of videos in the folder. @returns {number} */
const videoFiles = () => fs.readdirSync(path.join(tmp, 'timelapse')).filter((x) => x.endsWith('.mp4')).length;
/** Wait (at most 4 s) until the condition holds. @param {() => unknown} done @returns {Promise<void>} */
async function settled(done) { for (let k = 0; k < 200 && !done(); k++) await new Promise((r) => setTimeout(r, 20)); }

/** A print of 30 images and its end: video at the print, images gone. @param {any} tl @param {any} state stand-in record @param {object[]} sent @returns {Promise<void>} */
async function checkVideoMade(tl, state, sent) {
  jobRunning(5);
  await run(tl, 30);
  ok(tl.status().recording[0]?.frames === 30, `Attrappe: 30 Bilder aufgenommen (${JSON.stringify(tl.status().recording)})`);
  tl.tick(1, 'FINISH');
  await settled(() => videoAtPrint() && !tl.pending(1));
  Date.now = realNow;
  const call = state.calls[0];
  ok(call?.images === 30 && call.args[call.args.indexOf('-framerate') + 1] === '12' && call.args.includes('libx264'),
    `Attrappe: Umwandlung liest die 30 Bilder, 12 Bilder je Sekunde (${call?.images})`);
  ok(!!videoAtPrint() && tl.videoPath(5) && fs.statSync(tl.videoPath(5)).size === 20000, `Attrappe: Video hängt am Druck (${videoAtPrint()})`);
  ok(sent.length === 0, 'Attrappe: keine Meldung mit dem Video');
  ok(!imageFolders().length, `Attrappe: Einzelbilder gelöscht (${imageFolders()})`);
}

/**
 * The conversion fails (ffmpeg stops, or ends with 0 and a broken file): no video at the print, no half file, the images stay and the status names the reason in German.
 * @param {any} tl
 * @param {any} state
 * @param {{ code: number, broken: boolean }} fault
 * @param {RegExp} reason
 * @returns {Promise<void>}
 */
async function checkVideoFails(tl, state, fault, reason) {
  db.exec('UPDATE prints SET timelapse = NULL WHERE id = 5');
  Object.assign(state, fault);
  const had = videoFiles(), seen = state.calls.length, keptBefore = kept().length;
  jobRunning(5);
  await run(tl, 30);
  tl.tick(1, 'FINISH');
  await settled(() => state.calls.length > seen && !tl.pending(1));
  Date.now = realNow;
  const failed = tl.status().last_failure;
  ok(state.calls.length === seen + 1 && !videoAtPrint() && videoFiles() === had, `Attrappe: Fehler der Umwandlung → kein Video (${videoAtPrint()})`);
  ok(!imageFolders().length && kept().length === keptBefore + 1 && fs.readdirSync(path.join(tmp, 'timelapse', failed.folder)).length === 30,
    `Attrappe: die 30 Bilder bleiben liegen (${failed.folder})`);
  ok(reason.test(failed.text) && failed.name === 'Testdruck' && failed.frames === 30, `Attrappe: Grund auf Deutsch (${failed.text})`);
}

/**
 * A job that is not booked yet must not take over another print (f13n-6): the video waits at the job and follows it to its print.
 * Without a job of this printer during the recording there is no video at all.
 * @param {any} tl
 * @param {any} state
 * @returns {Promise<void>}
 */
async function checkNeverAnOtherPrint(tl, state) {
  db.exec("UPDATE prints SET timelapse = NULL; DELETE FROM printer_jobs; INSERT OR REPLACE INTO prints (id, printer_id, name) VALUES (6, 1, 'Second print')");
  // an older print of this printer is booked, its job ended before the recording started
  db.prepare('INSERT INTO printer_jobs (printer_id, name, started_at, ended_at, print_id) VALUES (1, ?, ?, ?, 5)')
    .run('Older print', new Date(Date.now() - 600000).toISOString(), new Date(Date.now() - 60000).toISOString());
  const before = videoFiles(), seen = state.calls.length;
  await run(tl, 30);
  tl.tick(1, 'FINISH');
  await settled(() => !tl.pending(1));
  Date.now = realNow;
  ok(state.calls.length === seen && videoFiles() === before && !videoAtPrint(), `Attrappe: ohne passenden Auftrag kein Video, der alte Druck bleibt (${videoAtPrint()})`);
  const job = jobRunning(null, 'Open job');
  await run(tl, 30);
  tl.tick(1, 'FINISH');
  await settled(() => videoFiles() > before && !tl.pending(1));
  Date.now = realNow;
  const waiting = db.prepare('SELECT timelapse FROM printer_jobs WHERE id = ?').get(job).timelapse;
  ok(!!waiting && !videoAtPrint(), `Attrappe: Auftrag ohne Buchung behält sein Video, der alte Druck bekommt keins (${waiting}, ${videoAtPrint()})`);
  db.prepare('UPDATE printer_jobs SET print_id = 6 WHERE id = ?').run(job); // what every way of booking does
  ok(db.prepare('SELECT timelapse FROM prints WHERE id = 6').get().timelapse === waiting && !videoAtPrint(), 'Attrappe: beim Buchen wandert das Video zum Druck');
}

/** 30 images of a running print, then the app ends: a new instance stands for the app after its start. @param {object[]} sent @returns {Promise<any>} */
async function restartedAfter30(sent) {
  db.exec("DELETE FROM printer_jobs; UPDATE prints SET timelapse = NULL");
  const job = jobRunning(5), first = build([Buffer.alloc(50000, 1)], sent);
  await first.ready();
  await run(first, 30);
  Date.now = realNow;
  const tl = build([Buffer.alloc(50000, 1)], sent);
  await tl.ready();
  return { tl, job };
}

/**
 * An app restart in the middle of a print loses nothing: the recording goes on with the images it has, also when the print ended meanwhile.
 * @param {any} state stand-in record
 * @returns {Promise<void>}
 */
async function checkRestart(state) {
  const long = 20 * 60000;
  let { tl } = await restartedAfter30([]);
  let seen = state.calls.length;
  await run(tl, 5, long);
  ok(tl.status().recording[0]?.frames === 35, `restart: the recording goes on (${JSON.stringify(tl.status().recording)})`);
  tl.tick(1, 'FINISH');
  await settled(() => videoAtPrint() && !tl.pending(1));
  Date.now = realNow;
  ok(state.calls[seen]?.images === 35 && !!videoAtPrint(), `restart: one video with all images at the print (${state.calls[seen]?.images}, ${videoAtPrint()})`);
  ({ tl } = await restartedAfter30([]));
  seen = state.calls.length;
  db.prepare('UPDATE printer_jobs SET ended_at = ?').run(new Date(Date.now() + long).toISOString());
  Date.now = () => realNow() + long;
  tl.tick(1, 'FINISH');
  await settled(() => videoAtPrint() && !tl.pending(1));
  Date.now = realNow;
  ok(state.calls[seen]?.images === 30 && !!videoAtPrint(), `ended while the app was off: the video is made from what is there (${videoAtPrint()})`);
  ok(!imageFolders().length, `restart: no image folder is left (${imageFolders()})`);
  await checkAnotherPrint(long);
}

/**
 * A print that began while the app was off keeps its images apart; the app reports the left images of the print before once, like a video
 * that was not made, and keeps them for the retention period.
 * @param {number} long time the app was off
 * @returns {Promise<void>}
 */
async function checkAnotherPrint(long) {
  const { tl } = await restartedAfter30([]);
  db.prepare('UPDATE printer_jobs SET ended_at = ?').run(new Date(Date.now() + 60000).toISOString());
  db.prepare('INSERT INTO printer_jobs (printer_id, name, started_at) VALUES (1, ?, ?)').run('Next', new Date(Date.now() + long).toISOString());
  await run(tl, 3, long);
  const left = tl.status().last_failure;
  ok(tl.status().recording[0]?.frames === 3 && imageFolders().length === 1, `another print meanwhile: its images stay apart (${imageFolders()})`);
  ok(left?.name === 'Testdruck' && left.frames === 30 && /^kept-\d+-\d+$/.test(left.folder)
    && fs.readdirSync(path.join(tmp, 'timelapse', left.folder)).length === 30, `the left images are reported and kept (${JSON.stringify(left)})`);
  Date.now = realNow;
}

/** Recording and video step with the stand-in in place of the program. @returns {Promise<void>} */
async function withFakeFfmpeg() {
  const realSpawn = childProcess.spawn, before = process.env.LAYERHOLM_FFMPEG, state = { calls: [], code: 0 };
  process.env.LAYERHOLM_FFMPEG = process.execPath; // an existing full path, so the program counts as present on every system
  childProcess.spawn = /** @type {any} */ (fakeFfmpeg(state));
  syncBuiltinESMExports();
  try {
    const sent = [], tl = build([Buffer.alloc(50000, 1)], sent);
    await tl.ready();
    ok(tl.status().ffmpeg === true, 'Attrappe: ffmpeg erkannt');
    await checkVideoMade(tl, state, sent);
    await checkVideoFails(tl, state, { code: 1, broken: false }, /^ffmpeg ist abgebrochen \(stand-in: broken input\)$/);
    await checkVideoFails(tl, state, { code: 0, broken: true }, /^ffmpeg hat eine kaputte Videodatei geliefert$/);
    Object.assign(state, { code: 0, broken: false });
    await checkNeverAnOtherPrint(tl, state);
    await checkRestart(state);
  } finally {
    childProcess.spawn = realSpawn;
    syncBuiltinESMExports();
    if (before === undefined) delete process.env.LAYERHOLM_FFMPEG; else process.env.LAYERHOLM_FFMPEG = before;
    Date.now = realNow;
  }
}

try {
  const hasFfmpeg = !!FFMPEG && spawnSync(FFMPEG, ['-version'], { timeout: 300000 }).status === 0;
  const fake = [Buffer.alloc(50000, 1)];
  // feature off → no recording (applies with and without ffmpeg)
  const out = build(fake, [], false);
  await run(out, 3); Date.now = realNow;
  ok(out.status().recording.length === 0, 'Funktion „zeitraffer“ aus → keine Aufnahme');
  if (!hasFfmpeg) {
    const tl = build(fake, []);
    await tl.ready(); // the check for ffmpeg runs asynchronously
    ok(tl.status().ffmpeg === false, 'ohne ffmpeg: status().ffmpeg = false');
    await run(tl, 3); Date.now = realNow;
    ok(tl.status().recording.length === 0 && !fs.existsSync(path.join(tmp, 'timelapse')), 'ohne ffmpeg: keine Einzelbilder, kein Ordner');
    skip('Video mit echtem ffmpeg (Format, Größe) – ffmpeg ist auf diesem Rechner nicht installiert; der Ablauf läuft unten mit einer Attrappe');
  } else {
    // create 40 test images 640×360 in advance
    const src = path.join(tmp, 'src'); fs.mkdirSync(src);
    const g = spawnSync(String(FFMPEG), ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=10', '-frames:v', '40', '-q:v', '4', path.join(src, 'i%03d.jpg')],
      { timeout: 300000 });
    ok(g.status === 0, 'Testbilder erzeugt');
    const imgs = fs.readdirSync(src).sort().map((f) => fs.readFileSync(path.join(src, f)));
    const sent = [];
    const tl = build(imgs, sent);
    await tl.ready(); // the check for ffmpeg runs asynchronously
    ok(tl.status().ffmpeg === true, 'ffmpeg erkannt');
    jobRunning(5);
    await run(tl, 30);
    ok(tl.status().recording[0] && tl.status().recording[0].frames === 30, `30 Bilder aufgenommen (${JSON.stringify(tl.status().recording)})`);
    tl.tick(1, 'FINISH');
    // wait until the video hangs on the print (ffmpeg runs in the background) - at most 20 s
    await waitUntil(() => db.prepare('SELECT timelapse FROM prints WHERE id = 5').get().timelapse, 20000, 200);
    Date.now = realNow;
    const row = db.prepare('SELECT timelapse FROM prints WHERE id = 5').get();
    const f = tl.videoPath(5);
    ok(row.timelapse && f && fs.statSync(f).size > 10000, `Video gespeichert: ${row.timelapse} (${f ? Math.round(fs.statSync(f).size / 1024) : 0} KB)`);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_frames', '-of', 'csv=p=0', f || '/x'], { timeout: 300000,
      encoding: 'utf8' });
    ok(/^h264,640,360,30/.test(probe.stdout.trim()), `MP4 lesbar: ${probe.stdout.trim()}`);
    // The video is deliberately NOT sent by itself (large files) - it hangs on the print, Telegram fetches it via button
    ok(sent.length === 0, 'keine automatische Meldung mit dem Video (Abruf per Knopf „Zeitraffer zeigen“)');
    ok(!fs.readdirSync(path.join(tmp, 'timelapse')).some((x) => x.startsWith('tmp-')), 'Einzelbilder danach gelöscht');
  }
  await withFakeFfmpeg();
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  Date.now = realNow;
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
