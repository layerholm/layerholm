// sec13b-6: deleting a guest also deletes the photo, the timelapse video and the archive copy of prints that came from the guest's wishes,
// unless another print uses the same file; a recording that is finished later leaves nothing behind.
// Run: node --test tests/unit/guest-delete-media.test.mjs
import { followDate } from './pass-time.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { guestDataRemove } from '../../layerholm/lib/guests/guest-data.js';
import { NEUTRAL_PRINT } from '../../layerholm/lib/guests/guest-workshop.js';
import { createTimelapse } from '../../layerholm/lib/camera/timelapse.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Tables the deletion and the recording need. @returns {DatabaseSync} */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, title TEXT, project_id INTEGER, planned_id INTEGER, note TEXT, link TEXT, color TEXT,
      file_name TEXT, file_size INTEGER);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT, project_id INTEGER, notes TEXT, person TEXT, file_name TEXT, thumb TEXT, photo TEXT,
      timelapse TEXT);
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT, file_name TEXT, started_at TEXT, ended_at TEXT, print_id INTEGER, timelapse TEXT);
    CREATE TABLE trash (id INTEGER PRIMARY KEY, kind TEXT, data TEXT);
    INSERT INTO users VALUES (3, 'gone', 'guest');
    INSERT INTO wishes (id, user_id, user_name, title, project_id) VALUES (1, 3, 'gone', 'Vase', 7);
    INSERT INTO projects VALUES (7, 'Vase', '', NULL)`);
  return db;
}

/** Create practice files. @param {string} data @param {string[]} files */
function files(data, files) {
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(data, f)), { recursive: true });
    fs.writeFileSync(path.join(data, f), 'x');
  }
}

test('photo, video and archive copy go with the guest; files another print uses stay', () => {
  const db = database(), data = tempDir('lh-guest-media-');
  db.exec(`INSERT INTO prints (id, name, project_id, file_name, photo, timelapse) VALUES (1, 'Vase', 7, 'vase.3mf', 'print-1.jpg', 'job-1.mp4'),
    (2, 'Vase 2', 7, 'box.3mf', 'shared.jpg', NULL), (3, 'Own box', NULL, 'box.3mf', 'shared.jpg', NULL);
    INSERT INTO printer_jobs (id, name, print_id, timelapse) VALUES (1, 'Vase', 1, 'job-1.mp4')`);
  db.prepare('INSERT INTO trash (kind, data) VALUES (?, ?)').run('print', JSON.stringify({ rows: { prints: [{ id: 9, project_id: 7, photo: 'print-9.jpg',
    file_name: 'old.3mf' }] } }));
  files(data, ['photos/print-1.jpg', 'photos/shared.jpg', 'photos/print-9.jpg', 'timelapse/job-1.mp4', 'archive/vase.3mf', 'archive/box.3mf', 'archive/old.3mf']);
  guestDataRemove(db, { dataDir: data, archiveDir: path.join(data, 'archive'), thumbDir: path.join(data, 'photos') }, 3);
  const left = ['photos', 'timelapse', 'archive'].flatMap((d) => fs.readdirSync(path.join(data, d)).map((f) => `${d}/${f}`)).sort();
  assert.deepEqual(left, ['archive/box.3mf', 'photos/shared.jpg']);
  assert.deepEqual({ ...db.prepare('SELECT photo, timelapse, file_name FROM prints WHERE id = 1').get() }, { photo: null, timelapse: null, file_name: null });
  assert.equal(db.prepare('SELECT timelapse FROM printer_jobs').get().timelapse, null);
});

/** Stand-in for ffmpeg: writes a video head; before that it runs `during` (once). @param {{ during: () => void }} state */
function fakeFfmpeg(state) {
  return (program, args) => {
    /** A stopped stand-in process needs nothing done. */
    const kill = () => true;
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill });
    setImmediate(() => {
      if (args[0] === '-version') return child.emit('close', 0);
      state.during();
      const out = Buffer.alloc(20000, 2);
      out.write('ftypisom', 4, 'latin1');
      fs.writeFileSync(args.at(-1), out);
      return child.emit('close', 0);
    });
    return child;
  };
}

/**
 * Record 30 images of a running job, call `before`, end the print and wait for the video.
 * @param {DatabaseSync} db
 * @param {string} data data folder
 * @param {number} start time of the first image
 * @param {() => void} before
 * @returns {Promise<void>}
 */
async function recordAndEnd(db, data, start, before) {
  let clock = start;
  const tl = createTimelapse({ db, DATA_DIR: data, getSettings: () => ({ timelapse_interval: 10 }), featOn: () => true,
    snapshotOf: async () => Buffer.alloc(5000, 1), canWrite: () => true, notify: Boolean, ffmpegPresent: true });
  db.exec("INSERT INTO prints (id, name, project_id) VALUES (1, 'Vase', 7)");
  db.prepare("INSERT INTO printer_jobs (id, printer_id, name, started_at, print_id) VALUES (1, 1, 'Vase', ?, 1)").run(new Date(clock - 1000).toISOString());
  /** The wound-forward clock. @returns {number} */
  const wound = () => clock;
  const realDate = Date.now, time = (Date.now = wound, followDate());
  for (let k = 0; k < 30; k++) { tl.tick(1, 'RUNNING'); await new Promise((r) => setImmediate(r)); clock += 11000; }
  before();
  tl.tick(1, 'FINISH');
  for (let k = 0; k < 200 && tl.pending(1); k++) await new Promise((r) => setTimeout(r, 20));
  time.stop();
}

/**
 * Record a print and end it, the guest being deleted before the end or while the video is made.
 * @param {boolean} whileRendering
 * @returns {Promise<string[]>} videos and image folders left
 */
async function recordAndDelete(whileRendering) {
  const db = database(), data = tempDir('lh-guest-video-'), now = Date.now, spawn = childProcess.spawn, program = process.env.LAYERHOLM_FFMPEG;
  process.env.LAYERHOLM_FFMPEG = process.execPath; // an existing full path, so the program counts as present on every system
  let done = false;
  /** Nothing happens during the conversion unless a test says so. */
  const nothing = () => {};
  const state = { during: nothing };
  /** Delete the guest. */
  const remove = () => { done = true; guestDataRemove(db, { dataDir: data }, 3); };
  childProcess.spawn = /** @type {any} */ (fakeFfmpeg(state));
  syncBuiltinESMExports();
  try {
    await recordAndEnd(db, data, now(), whileRendering ? () => { state.during = remove; } : remove);
  } finally {
    Date.now = now;
    childProcess.spawn = spawn;
    if (program === undefined) delete process.env.LAYERHOLM_FFMPEG; else process.env.LAYERHOLM_FFMPEG = program;
    syncBuiltinESMExports();
  }
  assert.ok(done, 'the guest was deleted during the test');
  assert.equal(db.prepare('SELECT name FROM prints').get().name, NEUTRAL_PRINT);
  assert.equal(db.prepare('SELECT timelapse FROM prints').get().timelapse, null);
  return fs.readdirSync(path.join(data, 'timelapse'));
}

test('a recording that ends after the deletion leaves no video', async () => {
  assert.deepEqual(await recordAndDelete(false), []);
});

test('a video that is being made while the guest is deleted is thrown away', async () => {
  assert.deepEqual(await recordAndDelete(true), []);
});

test('p17b: a print that ends while the time-lapse is switched off does not leave its recording to the next print', async () => {
  const data = tempDir('lh-timelapse-off-');
  let on = true;
  /** Switch of the feature. @returns {boolean} */
  const featOn = () => on;
  /** Camera picture. @returns {Promise<Buffer>} */
  const snapshotOf = async () => Buffer.alloc(2000, 1);
  /** Time-lapse part with stand-ins. */
  const timelapse = createTimelapse(/** @type {any} */ ({ db: database(), DATA_DIR: data, getSettings: () => ({}), featOn, snapshotOf, notify: () => {}, ffmpegPresent: true }));
  timelapse.tick(1, 'RUNNING');
  await new Promise((r) => setTimeout(r, 30));
  on = false;
  timelapse.tick(1, 'FINISH');
  on = true;
  timelapse.tick(1, 'RUNNING');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fs.readdirSync(path.join(data, 'timelapse')).length, 2);
});
