// Layer preview: reads one plate of a print file as a stream in a thread of its own and writes its layers (lib/printing/layer-store.js).
// Started by lib/printing/layer-job.js, which also ends it after the time limit. workerData: { file, entry, out, limits }.
// Answer: { meta } | { error, tooLarge }.
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import { createGcodeReader } from './layer-gcode.js';
import { createLayerStore, tooBig } from './layer-store.js';
import { zipFileStream } from '../util/zip-file.js';

const { file, entry, out, limits } = workerData;
const CHUNK = 256 * 1024;
const MB = 1024 * 1024;
/** Linux: this thread alone steps back, so a running print and every request come first */
const NICE = 10;

/** Feed the file to the reader, piece by piece. @returns {Promise<object>} description of the written layers */
async function read() {
  const store = createLayerStore(out, limits), reader = createGcodeReader(store.sink);
  const source = entry ? zipFileStream(file, entry) : fs.createReadStream(file, { highWaterMark: CHUNK });
  let bytes = 0;
  for await (const chunk of source) {
    bytes += chunk.length;
    if (bytes > limits.bytes) throw tooBig(`mehr als ${Math.round(limits.bytes / MB)} MB G-Code`);
    reader.push(chunk);
  }
  const said = reader.end();
  return { ...store.finish(), ...said };
}

if (process.platform === 'linux') try { os.setPriority(NICE); } catch { /* not allowed: normal priority */ }
read().then((meta) => parentPort?.postMessage({ meta }),
  (e) => parentPort?.postMessage({ error: /** @type {Error} */ (e).message, tooLarge: !!(/** @type {any} */ (e).tooLarge) }));
