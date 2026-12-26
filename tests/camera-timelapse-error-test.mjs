// Timelapse reports camera errors (lib/camera/timelapse.js): "n von m Bildern fehlgeschlagen" instead of swallowing them silently.
// ffmpeg is only faked (ffmpegPresent); with 6 images no video is created. No printers, no camera.
// Run: node tests/camera-timelapse-error-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL, ok, tempDir, waitUntil } from './helpers.mjs';

const { createTimelapse } = await import(`${APP_URL}/lib/camera/timelapse.js`);
const tmp = tempDir('tl-');
const db = new DatabaseSync(':memory:');
db.exec("CREATE TABLE prints (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT); INSERT INTO prints VALUES (5, 1, 'Testdruck')");
const realNow = Date.now, warn = console.warn;
/** Time that passed by winding forward: the monotonic clock sees it too and never goes back. */
let passed = 0;
const realMono = performance.now.bind(performance);
/** Time in the process with what has passed. @returns {number} */
performance.now = () => realMono() + passed;
const messages = [];
/** Collect warnings. @param {...unknown} a @returns {void} */
function collect(...a) { messages.push(a.join(' ')); }
console.warn = collect;
/** Settings of the dummy. @returns {Record<string, number>} */
function settings() { return { timelapse_interval: 10 }; }
/** Always yes. @returns {boolean} */
function yesButton() { return true; }
/** Ignore the message. @returns {void} */
function nothing() { /* dummy */ }
try {
  let n = 0;
  /** Camera dummy: every second image fails. @returns {Promise<Buffer>} */
  async function camera() { n++; if (n % 2 === 0) throw new Error('Kamera: Zeitüberschreitung'); return Buffer.alloc(50000, 1); }
  const tl = createTimelapse({ db, DATA_DIR: tmp, getSettings: settings, featOn: yesButton,
    snapshotOf: camera,
    canWrite: yesButton, notify: nothing, ffmpegPresent: true });
  await tl.ready();
  let clock = realNow();
  /** Wound-forward clock. @returns {number} */
  function clockFn() { return clock; }
  Date.now = clockFn;
  for (let k = 0; k < 6; k++) { tl.tick(1, 'RUNNING'); await new Promise((r) => setImmediate(r)); clock += 11000; passed += 11000; }
  const running = tl.status().image_errors_running;
  ok(running.failed === 3 && running.attempts === 6, `laufende Zählung 3 von 6 (${JSON.stringify(running)})`);
  tl.tick(1, 'FINISH');
  Date.now = realNow; // waitUntil() counts with the real clock
  await waitUntil(() => messages.some((m) => /3 von 6 Bildern/.test(m)));
  ok(messages.some((m) => /3 von 6 Bildern fehlgeschlagen/.test(m)), `Abschluss meldet „3 von 6 Bildern fehlgeschlagen“ (${messages.join(' | ')})`);
  const a = tl.status().last_dropout;
  ok(a && a.failed === 3 && a.attempts === 6 && /Zeitüberschreitung/.test(a.text), 'status().last_dropout gefüllt');
} catch (e) { ok(false, `Abbruch: ${e.message}`); } finally {
  Date.now = realNow; console.warn = warn; fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
