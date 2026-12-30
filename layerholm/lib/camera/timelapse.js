// Timelapse (feature "timelapse", default off): during the print a camera image every few seconds,
// at the end turned into a short video (MP4) with ffmpeg, single images deleted afterwards. Video removed at print, via Telegram, after X days.
// Needs ffmpeg in the container (Debian: apt install ffmpeg). Without ffmpeg the app records no images.
//   Settings: timelapse_interval (seconds, default 30), timelapse_keep_days (default 30)
import { monoMs } from '../util/clock.js';
import { NEUTRAL_PRINT } from '../guests/guest-workshop.js';
import fs from 'node:fs';
import { errorText, plural } from '../util/util.js';
import path from 'node:path';
import { MS_PER_MINUTE, MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { ffmpegStart, FFMPEG_MISSING } from '../core/programs.js'; // Windows: only fixed paths, never the working directory (A2-710)

const MIN_FRAMES = 10;                    // fewer images: too short for a video
const JOB_START_BUFFER_MS = 15 * 60000;   // buffer: the job often starts shortly before the first image
const VIDEO_SECONDS = 15;
const MIN_FPS = 12, MAX_FPS = 30;
const FFMPEG_TIMEOUT_MS = 10 * 60000;
const FFMPEG_CHECK_TIMEOUT_MS = 5000;     // "ffmpeg -version" on the first call
const MS_PER_SECOND = 1000;
const MB = 1048576, KB = 1024;
// Image interval in seconds (setting timelapse_interval): default and allowed range
const DEFAULT_INTERVAL_S = 30, MIN_INTERVAL_S = 10, MAX_INTERVAL_S = 600;
const DEFAULT_KEEP_DAYS = 30;             // keep videos for this many days (setting timelapse_keep_days)
const MIN_IMAGE_BYTES = 1000;             // smaller camera answers are not a usable image
const ORPHAN_TMP_DAYS = 2;                // image folders without a running recording are deleted only after this many days
const PRUNE_INTERVAL_MS = 6 * 3600000;    // clean up every 6 hours
const FIRST_PRUNE_MS = 60000;             // first cleanup one minute after start
const ERROR_TEXT_MAX = 200;               // characters of the ffmpeg error message
const MP4_HEAD_BYTES = 12;                // head of the finished video that is looked at
const MP4_TYPE_FROM = 4, MP4_TYPE_TO = 8; // position of "ftyp" in it
const JOB_AFTER_FIRST_IMAGE_MS = MS_PER_MINUTE; // a left recording belongs to a job that began at most this much after its first image
const LAST_IMAGE_BEFORE_END_MS = 60000;      // substitute photo: taken at most 1 minute before the end of the print ...
const LAST_IMAGE_TO_END_MS = 15 * 60000; // ... and the end of the print at most 15 minutes ago (the message may wait for the print file)

/** @typedef {{ tries?: number, missed?: number, missedText?: string }} ImageFailure counters of a recording: images tried / failed */
/**
 * Count a failed camera image (instead of swallowing it silently).
 * @param {ImageFailure} session recording
 * @param {unknown} e error
 * @returns {void}
 */
function imageMissing(session, e) { session.missed = (session.missed || 0) + 1; session.missedText = errorText(e); }
/**
 * Write image number n of a recording; a half written file (disk full) is removed again.
 * @param {string} dir folder of the recording
 * @param {number} n number, from 1
 * @param {Buffer} image JPEG
 * @returns {void}
 */
function frameWrite(dir, n, image) {
  const file = path.join(dir, `f${String(n).padStart(5, '0')}.jpg`);
  try { fs.writeFileSync(file, image); } catch (e) {
    fs.rmSync(file, { force: true });
    throw new Error(/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOSPC' ? 'Datenträger voll' : `Bild nicht gespeichert (${errorText(e)})`);
  }
}
/**
 * Keep a camera image as the next one of the recording.
 * @param {{ dir: string, n: number }} session
 * @param {Buffer} image JPEG
 * @param {Function|undefined} canWrite is there room for it? (bytes) => boolean
 * @returns {void}
 */
function frameStore(session, image, canWrite) {
  if (canWrite && !canWrite(image.length)) throw new Error('zu wenig freier Speicherplatz');
  frameWrite(session.dir, session.n + 1, image);
  session.n++; // only now: a failed write leaves no gap and no half image in the sequence
}
/**
 * Is the file an MP4? A file type box ("ftyp") stands at the head of every MP4 that ffmpeg finishes.
 * @param {string} file
 * @returns {boolean}
 */
function isMp4(file) {
  const head = Buffer.alloc(MP4_HEAD_BYTES);
  try {
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, head, 0, MP4_HEAD_BYTES, 0); } finally { fs.closeSync(fd); }
  } catch { return false; /* no file at all */ }
  return head.toString('latin1', MP4_TYPE_FROM, MP4_TYPE_TO) === 'ftyp';
}
/**
 * Why ffmpeg made no video, in German; the last line of its own message stands behind it.
 * @param {number|null} code exit code, null: ended by a signal
 * @param {boolean} late ended by the app's time limit
 * @param {string} stderr
 * @returns {string}
 */
function renderReason(code, late, stderr) {
  const minutes = FFMPEG_TIMEOUT_MS / MS_PER_MINUTE;
  if (late) return `ffmpeg wurde nach ${minutes} ${plural(minutes, 'Minute', 'Minuten')} beendet`;
  const own = stderr.trim().split('\n').pop()?.slice(0, ERROR_TEXT_MAX);
  return `ffmpeg ist abgebrochen (${own || (code === null ? 'von außen beendet' : `Ende ${code}`)})`;
}
/**
 * Wait for ffmpeg: fulfilled only with a video that is one; a run past the time limit is ended.
 * @param {import('node:child_process').ChildProcess} run
 * @param {string} out target file
 * @returns {Promise<void>}
 */
function renderEnd(run, out) {
  return new Promise((resolve, reject) => {
    let err = '', late = false;
    run.stderr?.on('data', (d) => { err += d; });
    const killTimer = setTimeout(() => { late = true; run.kill('SIGKILL'); }, FFMPEG_TIMEOUT_MS);
    run.on('close', (code) => {
      clearTimeout(killTimer);
      if (code !== 0) reject(new Error(renderReason(code, late, err)));
      else if (!isMp4(out)) reject(new Error('ffmpeg hat eine kaputte Videodatei geliefert'));
      else resolve();
    });
    run.on('error', (/** @type {NodeJS.ErrnoException} */ e) => {
      clearTimeout(killTimer);
      reject(new Error(e.code === 'ENOENT' ? FFMPEG_MISSING : `ffmpeg lässt sich nicht starten (${e.code || e.message})`));
    });
  });
}
/** As keepImages; nothing is kept if the guest was deleted while the video was made. @returns {ReturnType<typeof keepImages>|null} */
export function keptUnlessGone(/** @type {any} */ db, /** @type {any} */ job, /** @type {any} */ session, /** @type {string} */ out, /** @type {string} */ text) {
  if (!guestGone(db, job.id)) return keepImages(job, session, out, text);
  fs.rmSync(session.dir, { recursive: true, force: true });
  return null;
}
/**
 * No video: nothing gets lost. The broken output goes, the single images stay (until the retention period ends).
 * @param {{ id: number, name: string }} job
 * @param {{ dir: string, n: number }} session recording
 * @param {string} out target file of the video
 * @param {string} text reason in German
 * @returns {{ time: string, name: string, text: string, frames: number, folder: string }} what the settings show
 */
function keepImages(job, session, out, text) {
  const root = path.dirname(out);
  let folder = `kept-${job.id}-${Date.now()}`;
  try {
    fs.rmSync(out, { force: true });
    fs.renameSync(session.dir, path.join(root, folder));
    fs.utimesSync(path.join(root, folder), new Date(), new Date()); // the retention period counts from now
  } catch (e) { folder = path.basename(session.dir); console.error('Zeitraffer:', errorText(e)); }
  console.error(`Zeitraffer: kein Video für ${job.name}: ${text}. Die Bilder liegen in timelapse/${folder}`);
  return { time: new Date().toISOString(), name: job.name, text, frames: session.n, folder };
}
/**
 * Report camera dropouts of a finished recording ("n of m images failed").
 * @param {ImageFailure} session recording
 * @returns {{ time: string, failed: number, attempts: number, text: string }|null} null if nothing failed
 */
function recordingDropout(session) {
  const wrong = session.missed || 0, from = session.tries || wrong;
  if (!wrong) return null;
  console.warn(`Zeitraffer: ${wrong} von ${from} ${plural(from, 'Bild', 'Bildern')} fehlgeschlagen (${session.missedText || 'unbekannt'})`);
  return { time: new Date().toISOString(), failed: wrong, attempts: from, text: session.missedText || '' };
}
/** Errors and attempts of all running recordings. @param {ImageFailure[]} running @returns {{ failed: number, attempts: number }} */
const errorSum = (running) => running.reduce((a, s) => ({ failed: a.failed + (s.missed || 0), attempts: a.attempts + (s.tries || 0) }),
  /** @type {{ failed: number, attempts: number }} */ ({ failed: 0, attempts: 0 }));
/**
 * The video columns: at the print, and at the printer job as long as that is not booked yet. When the job gets its print
 * (automatically, by hand or after an undo) the database hands the video on, so no booking path has to know about videos.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function videoColumns(db) {
  for (const table of ['prints', 'printer_jobs']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (columns.length && !columns.some((c) => c.name === 'timelapse')) db.exec(`ALTER TABLE ${table} ADD COLUMN timelapse TEXT`);
  }
  db.exec(`CREATE TRIGGER IF NOT EXISTS printer_jobs_timelapse AFTER UPDATE OF print_id ON printer_jobs WHEN NEW.print_id IS NOT NULL AND NEW.timelapse IS NOT NULL
    BEGIN UPDATE prints SET timelapse = NEW.timelapse WHERE id = NEW.print_id AND timelapse IS NULL; END`);
}
/**
 * Which printer job does the recording belong to? Only a job of this printer that was running during the recording -
 * otherwise the video stays without an owner: a wrong one would replace the video of another print (f13n-6).
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId printer
 * @param {{ started: number }} session recording
 * @returns {{ id: number, name: string }|null}
 */
function jobOfSession(db, printerId, session) {
  const since = new Date(session.started - JOB_START_BUFFER_MS).toISOString(); // the job often starts shortly before the first image
  try {
    return /** @type {{ id: number, name: string }|undefined} */ (db.prepare(`SELECT id, name FROM printer_jobs WHERE printer_id = ? AND started_at >= ?
      AND started_at <= ? AND (ended_at IS NULL OR ended_at >= ?) ORDER BY started_at DESC LIMIT 1`)
      .get(printerId, since, new Date(Date.now()).toISOString(), new Date(session.started).toISOString())) || null;
  } catch { return null; /* no job table: nobody to assign it to */ }
}
/**
 * Images of a recording the app left behind (restart in the middle of a print): the oldest image folder of this printer that was
 * begun while its latest job was running. A folder of an earlier job stays where it is.
 * @param {import('../core/types.js').Db} db
 * @param {string} root timelapse folder
 * @param {number} printerId printer
 * @returns {{ dir: string, n: number, started: number }|null}
 */
function leftRecording(db, root, printerId) {
  try {
    const job = /** @type {{ started_at: string, ended_at: string|null }} */ (db.prepare(`SELECT started_at, ended_at FROM printer_jobs
      WHERE printer_id = ? ORDER BY id DESC LIMIT 1`).get(printerId));
    const from = Date.parse(job.started_at) - JOB_AFTER_FIRST_IMAGE_MS, to = job.ended_at ? Date.parse(job.ended_at) : Infinity;
    const prefix = `tmp-${printerId}-`;
    const started = fs.readdirSync(root).filter((f) => f.startsWith(prefix)).map((f) => Number(f.slice(prefix.length)))
      .filter((s) => s >= from && s <= to).sort((a, b) => a - b)[0];
    if (!started) return null;
    const dir = path.join(root, prefix + started);
    return { dir, n: fs.readdirSync(dir).filter((f) => /^f\d{5}\.jpg$/.test(f)).length, started };
  } catch { return null; /* no job yet, no folder, no job table (tests): nothing to continue */ }
}
/** A new recording, or the continued one with its images. @param {{ dir: string, n: number, started: number }} recording @returns {any} */
const sessionOf = (recording) => ({ ...recording, last: -Infinity, busy: false, tries: 0, missed: 0, missedText: '' });
/**
 * Images of a print before the latest job, left because the next print began while the app was off: kept like a video that was not made.
 * @param {any} db
 * @param {string} root folder of the time-lapses
 * @param {number} printerId
 * @returns {ReturnType<typeof keepImages>|null} report of the youngest one, null without any
 */
export function giveUpOlder(db, root, printerId) {
  const prefix = `tmp-${printerId}-`;
  let report = null;
  try {
    const latest = db.prepare('SELECT started_at FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(printerId);
    const from = Date.parse(String(latest?.started_at)) - JOB_AFTER_FIRST_IMAGE_MS;
    const older = fs.readdirSync(root).filter((f) => f.startsWith(prefix) && Number(f.slice(prefix.length)) < from).sort();
    for (const folder of older) report = giveUp(db, path.join(root, folder), printerId, Number(folder.slice(prefix.length))) || report;
  } catch { /* no folder yet, no job table (tests): nothing left behind */ }
  return report;
}

/** One left folder: empty ones go, the others are kept and reported. @returns {ReturnType<typeof keepImages>|null} */
function giveUp(/** @type {import('node:sqlite').DatabaseSync} */ db, /** @type {string} */ dir, /** @type {number} */ printerId, /** @type {number} */ started) {
  const n = fs.readdirSync(dir).filter((f) => /^f\d{5}\.jpg$/.test(f)).length;
  if (!n) { fs.rmSync(dir, { recursive: true, force: true }); return null; }
  const job = db.prepare('SELECT id, name FROM printer_jobs WHERE printer_id = ? AND started_at <= ? ORDER BY id DESC LIMIT 1')
    .get(printerId, new Date(started + JOB_AFTER_FIRST_IMAGE_MS).toISOString());
  if (job && guestGone(db, Number(job.id))) { fs.rmSync(dir, { recursive: true, force: true }); return null; } // deleted guest: no picture is kept
  return keepImages(/** @type {any} */ (job || { id: 0, name: 'Druck' }), /** @type {any} */ ({ dir, n }), `${dir}.mp4`, 'Die App war aus, als der Druck endete');
}

/** An empty recording with its image folder. @param {string} root timelapse folder @param {number} printerId printer @returns {any} */
function emptyRecording(root, printerId) {
  const started = Date.now(), dir = path.join(root, `tmp-${printerId}-${started}`);
  fs.mkdirSync(dir, { recursive: true });
  return sessionOf({ dir, n: 0, started });
}
/**
 * Does the job belong to a print of a deleted guest's wish? Then no picture of the model is kept.
 * @param {import('../core/types.js').Db} db
 * @param {number} jobId
 * @returns {boolean}
 */
function guestGone(db, jobId) {
  return !!db.prepare('SELECT 1 FROM printer_jobs WHERE id = ? AND name = ?').get(jobId, NEUTRAL_PRINT);
}
/**
 * Hang the finished video on the job, and on its print if it has one by now.
 * @param {import('../core/types.js').Db} db
 * @param {number} jobId
 * @param {string} name file of the video
 * @returns {void}
 */
function attachVideo(db, jobId, name) {
  db.prepare('UPDATE printer_jobs SET timelapse = ? WHERE id = ?').run(name, jobId);
  db.prepare('UPDATE prints SET timelapse = ? WHERE id = (SELECT print_id FROM printer_jobs WHERE id = ?)').run(name, jobId);
}
/**
 * Timelapse recording per printer (collect images, make an MP4 at the end of the print, delete old videos).
 * @param {{ db: import('../core/types.js').Db, DATA_DIR: string, getSettings: import('../core/types.js').GetSettingsFn, featOn: (name: string) => boolean,
 *   snapshotOf: Function, canWrite: Function, notify: Function, ffmpegPresent?: boolean }} deps
 * @returns {{ tick: Function, videoPath: (printId: number) => string | null, status: () => object,
 *   pending: (printerId: number) => boolean, available: () => boolean, ready: () => Promise<boolean>, lastImage: (printerId: number) => Buffer|null }}
 *   ready: check for ffmpeg finished; lastImage: substitute for the photo at the end of the print
 */
export function createTimelapse({ db, DATA_DIR, getSettings, featOn, snapshotOf, canWrite, notify, ffmpegPresent }) {
  const DIR = path.join(DATA_DIR, 'timelapse');
  try { videoColumns(db); } catch { /* tables missing (tests) */ }
  let ffmpegOk = ffmpegPresent === true; // ffmpegPresent only for tests: pretend ffmpeg exists even without the program
  // Is ffmpeg callable? Checked once asynchronously on creation (formerly spawnSync at the first printer report, which
  // blocked the server for up to 5 s). Until the answer arrives, "not present" applies: at most the first images are missing.
  /** @type {Promise<boolean>} */
  const ffmpegCheck = new Promise((resolve) => {
    let child;
    /** Remember and report the result of the ffmpeg check. @param {boolean} ok @returns {void} */
    const done = (ok) => { ffmpegOk = ok || ffmpegPresent === true; resolve(ffmpegOk); };
    try { child = ffmpegStart(['-version'], { stdio: 'ignore', windowsHide: true, timeout: FFMPEG_CHECK_TIMEOUT_MS }); } catch { done(false); return; }
      child.on('error', () => done(false)); // not installed
    child.on('close', (code) => done(code === 0));
  });
  /** Is ffmpeg present (result of the check on creation)? @returns {boolean} */
  const hasFfmpeg = () => ffmpegOk;
  const sessions = new Map(); // printer → { dir, n, last, busy, started }
  /** last timelapse image per printer - substitute if the camera does not answer at the end of the print; endedAt = end of print (recording ended)
   *  @type {Map<number, { image: Buffer, takenAt: number, endedAt?: number }>} */
  const last = new Map();
  /**
   * Last timelapse image of a printer - only if it was taken at most 1 minute before the end of the print (owner's wish:
   * otherwise something could still have gone wrong at the end) and the end was at most 15 minutes ago; otherwise null.
   * @param {number} printerId
   * @returns {Buffer|null}
   */
  const lastImage = (printerId) => {
    const l = last.get(printerId), now = monoMs(), end = l && l.endedAt ? l.endedAt : now;
    return l && end - l.takenAt <= LAST_IMAGE_BEFORE_END_MS && now - end <= LAST_IMAGE_TO_END_MS ? l.image : null;
  };
  /** Image interval from the settings. @returns {number} milliseconds */
  const interval = () => Math.max(MIN_INTERVAL_S, Math.min(MAX_INTERVAL_S, Number(getSettings().timelapse_interval) || DEFAULT_INTERVAL_S)) * MS_PER_SECOND;
  /** Retention period from the settings (at least 1 day). @returns {number} days */
  const keepDays = () => Math.max(1, Number(getSettings().timelapse_keep_days) || DEFAULT_KEEP_DAYS);

  /**
   * Fetch a camera image and save it as the next single image (only if enough storage is free).
   * @param {number} printerId printer
   * @param {{ dir: string, n: number, busy: boolean, tries?: number, missed?: number, missedText?: string }} session running recording
   * @returns {Promise<void>}
   */
  async function grab(printerId, session) {
    session.busy = true; session.tries = (session.tries || 0) + 1;
    try {
      const image = await snapshotOf(printerId);
      if (image && image.length > MIN_IMAGE_BYTES) {
        frameStore(session, image, canWrite);
        last.set(printerId, { image, takenAt: monoMs() });
      }
    } catch (e) { imageMissing(session, e); } // camera currently not reachable: counted, reported at the end (no longer swallowed silently)
    session.busy = false;
  }

  const lookedForLeft = new Set(); // printers whose left recording was looked for (once after the app start)
  /**
   * The first report after an app start continues what was recorded before it (also when the print has ended meanwhile).
   * @param {number} printerId printer
   * @returns {any} the continued recording, or nothing
   */
  function continueLeft(printerId) {
    if (lookedForLeft.has(printerId)) return undefined;
    lookedForLeft.add(printerId);
    failure = giveUpOlder(db, DIR, printerId) || failure;
    const left = leftRecording(db, DIR, printerId);
    if (!left) return undefined;
    sessions.set(printerId, sessionOf(left));
    return sessions.get(printerId);
  }

  /**
   * On every printer message: a print is running → image if needed; print over → video.
   * @param {number} printerId printer
   * @param {string} state printer state (RUNNING, PAUSE, PREPARE, FINISH ...)
   * @returns {void}
   */
  function tick(printerId, state) {
    if (!featOn('timelapse') || !hasFfmpeg()) return void (state && !['RUNNING', 'PAUSE', 'PREPARE'].includes(state) && sessions.delete(printerId)); // drop an ended one
    const running = state === 'RUNNING';
    let session = sessions.get(printerId) || (state ? continueLeft(printerId) : undefined);
    if (running) {
      if (!session) sessions.set(printerId, session = emptyRecording(DIR, printerId));
      if (!session.busy && monoMs() - session.last >= interval()) { session.last = monoMs(); grab(printerId, session); }
    } else if (session && state && state !== 'PAUSE' && state !== 'PREPARE') {
      sessions.delete(printerId);
      const l = last.get(printerId);
      if (l) l.endedAt = monoMs(); // remember the end of the print: the substitute photo counts from here
      processing.add(printerId);
      finish(printerId, session, state).catch((e) => console.error('Zeitraffer:', errorText(e))).finally(() => processing.delete(printerId));
    }
  }

  // Only one ffmpeg at a time: if several prints end shortly after each other, several conversions would run in parallel and
  // occupy all cores (on a small container/Pi the UI and printer connections would then stall).
  let renderQueue = Promise.resolve();
  /**
   * Create video - queue it as soon as the previous one is done.
   * @param {{ dir: string, n: number }} session recording
   * @param {string} out target file
   * @returns {Promise<void>}
   */
  function renderVideo(session, out) {
    const run = renderQueue.then(() => renderNow(session, out));
      renderQueue = run.catch(() => { /* the caller reports the error - the queue keeps running */ });
    return run;
  }
  /**
   * Start ffmpeg and wait for the end. About 15 s of video: frame rate by number of images (12-30 fps),
   * width at most 1280; -threads 2 leaves cores free.
   * @param {{ dir: string, n: number }} session recording
   * @param {string} out target file
   * @returns {Promise<void>}
   */
  function renderNow(session, out) {
    const fps = Math.max(MIN_FPS, Math.min(MAX_FPS, Math.round(session.n / VIDEO_SECONDS)));
    return new Promise((resolve, reject) => {
      const ffmpegProcess = ffmpegStart(['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(session.dir, 'f%05d.jpg'),
        '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '26',
        '-movflags', '+faststart', out], { stdio: ['ignore', 'ignore', 'pipe'] });
      renderEnd(ffmpegProcess, out).then(resolve, reject);
    });
  }

  /**
   * Finish the recording: create the video, assign it to the print, delete the single images.
   * @param {number} printerId printer
   * @param {{ dir: string, n: number, started: number, tries?: number, missed?: number, missedText?: string }} session recording
   * @param {string} state final state (for the log)
   * @returns {Promise<void>}
   */
  async function finish(printerId, session, state) {
    const cleanup = () => { try { fs.rmSync(session.dir, { recursive: true, force: true }); } catch { /* images already gone - does not matter */ } };
    dropout = recordingDropout(session) || dropout; // report camera dropouts, even if the video is too short or does not come about
    if (session.n < MIN_FRAMES) { cleanup(); return; } // too short for a video
    const job = jobOfSession(db, printerId, session);
    if (!job || guestGone(db, job.id)) { cleanup(); return; } // cannot be assigned → better no video than a wrong one; deleted guest → none
    const name = `job-${job.id}-${Date.now()}.mp4`;
    const out = path.join(DIR, name);
    try { await renderVideo(session, out); } catch (e) { failure = keptUnlessGone(db, job, session, out, errorText(e)) || failure; return; }
    cleanup();
    failure = null;
    if (guestGone(db, job.id)) fs.rmSync(out, { force: true }); // the guest was deleted while the video was made
    else attachVideo(db, job.id, name);
    // The video is not sent on its own (large files, often unwanted): it hangs on the print (playable in the app);
    // in Telegram the button "🎞 Zeitraffer zeigen" under the finished message fetches it (lib/core/extra-modules.js onBotButton)
    console.log(`Zeitraffer: ${job.name} (${state}) – ${session.n} ${plural(session.n, 'Bild', 'Bilder')}, ${Math.round(fs.statSync(out).size / KB)} KB`);
  }
  let dropout = /** @type {ReturnType<typeof recordingDropout>} */ (null); // report of the last recording with camera dropouts
  let failure = /** @type {{ time: string, name: string, text: string, frames: number, folder: string }|null} */ (null); // last video that was not made
  // printers whose video is still being created (ffmpeg running) - for the answer "again in a moment"
  const processing = new Set();

  /** Delete old videos and leftover image folders (runs regularly). @returns {void} */
  function prune() {
    const cutoff = Date.now() - keepDays() * DAY_MS;
    let files = [];
    try { files = fs.readdirSync(DIR); } catch { return; } // folder does not exist yet - nothing to clean up
    for (const file of files) {
      try { pruneEntry(file, cutoff); } catch { /* file locked or already gone - again at the next cleanup */ }
    }
  }
  /**
   * Delete a video or an old image folder if older than cutoff.
   * @param {string} file name in the timelapse folder
   * @param {number} cutoff time limit in ms
   * @returns {void}
   */
  function pruneEntry(file, cutoff) {
    const full = path.join(DIR, file);
    const stats = fs.statSync(full);
    if (stats.mtimeMs >= cutoff) return;
    if (file.startsWith('tmp-') && !(stats.mtimeMs < Date.now() - ORPHAN_TMP_DAYS * DAY_MS)) return; // not running recordings
    fs.rmSync(full, { recursive: true, force: true });
    if (!file.endsWith('.mp4')) return;
    db.prepare('UPDATE prints SET timelapse = NULL WHERE timelapse = ?').run(file);
    try { db.prepare('UPDATE printer_jobs SET timelapse = NULL WHERE timelapse = ?').run(file); } catch { /* no job table (tests) */ }
  }
  setInterval(prune, PRUNE_INTERVAL_MS).unref();
  setTimeout(prune, FIRST_PRUNE_MS).unref();

  /**
   * Path of the timelapse video of a print.
   * @param {number} printId print
   * @returns {string|null} path or null (no video, invalid name or file missing)
   */
  const videoPath = (printId) => {
    const print = db.prepare('SELECT timelapse FROM prints WHERE id = ?').get(printId);
    if (!print || !print.timelapse || !/^[\w.-]+\.mp4$/.test(print.timelapse)) return null;
    const file = path.join(DIR, print.timelapse);
    return fs.existsSync(file) ? file : null;
  };
  /**
   * Report the bytes of an entry to add(): a video directly, an image folder (tmp-...) image by image.
   * @param {string} full path
   * @param {(n: number) => void} add counter
   * @returns {void}
   */
  const addEntryBytes = (full, add) => {
    const stats = fs.statSync(full);
    if (stats.isFile()) { add(stats.size); return; }
    for (const frame of fs.readdirSync(full)) add(fs.statSync(path.join(full, frame)).size);
  };
  /**
   * Used space in the timelapse folder; stops at the first error and counts only what was gathered until then.
   * @returns {number} bytes
   */
  const usedBytes = () => {
    let bytes = 0;
    /**
     * Add bytes to the sum.
     * @param {number} n bytes
     */
    const add = (n) => { bytes += n; };
    try {
      for (const file of fs.readdirSync(DIR)) addEntryBytes(path.join(DIR, file), add);
    } catch { /* folder missing or file just gone - the display is only approximate */ }
    return bytes;
  };
  /**
   * State for the settings: ffmpeg present, running recordings, used space, settings.
   * @returns {object} status
   */
  const status = () => {
    const bytes = usedBytes();
    const recording = [...sessions.entries()].map(([printerId, session]) => ({
      printer_id: printerId, frames: session.n, since: new Date(session.started).toISOString(),
    }));
    return { ffmpeg: hasFfmpeg(), recording, image_errors_running: errorSum([...sessions.values()]), last_dropout: dropout, last_failure: failure,
      mb: Math.round(bytes / MB), interval_s: interval() / MS_PER_SECOND, keep_days: keepDays() };
  };
  /**
   * Is a recording or a video being created for this printer right now?
   * @param {number} printerId printer
   * @returns {boolean}
   */
  const pending = (printerId) => sessions.has(printerId) || processing.has(printerId);
  return { tick, videoPath, status, pending, available: () => featOn('timelapse') && hasFfmpeg(), ready: () => ffmpegCheck, lastImage };
}
