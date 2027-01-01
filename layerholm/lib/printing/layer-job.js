// Layer preview: runs lib/printing/layer-worker.js with its limits for memory, time, size and number of points.
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import { tooBig } from './layer-store.js';

const MS_PER_SECOND = 1000;

/** What one plate may cost. 1 GB of G-code holds about 150 million points, 4 bytes each in the layer file. Memory does not grow with them. */
export const LAYER_LIMITS = { bytes: 1024 * 1024 * 1024, ms: 180000, points: 150_000_000, layers: 20000, heapMb: 256 };

/**
 * Read the layers of one plate into the file `out`.
 * @param {{ file: string, entry: string|null, out: string }} job entry: name inside a 3MF, null for a plain G-code file
 * @param {typeof LAYER_LIMITS} [limits]
 * @returns {Promise<any>} { layers, box, bytes, types, colors, bed }
 * @throws {Error} with a German sentence; tooLarge = true when a limit was reached
 */
export function readLayers(job, limits = LAYER_LIMITS) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./layer-worker.js', import.meta.url), { workerData: { ...job, limits },
      resourceLimits: { maxOldGenerationSizeMb: limits.heapMb } });
    const timer = setTimeout(() => fail(tooBig(`Lesen dauert länger als ${Math.round(limits.ms / MS_PER_SECOND)} s`)), limits.ms);
    let ended = false;
    /** End with an error: stop the thread (it closes its files), take the half file away, then report. @param {Error} e */
    const fail = (e) => {
      clearTimeout(timer);
      if (ended) return;
      ended = true;
      worker.terminate().finally(() => fs.rm(job.out, { force: true }, () => reject(e)));
    };
    worker.once('message', (answer) => {
      clearTimeout(timer);
      if (answer.meta) { ended = true; resolve(answer.meta); }
      else fail(Object.assign(new Error(answer.error), { tooLarge: answer.tooLarge }));
    });
    worker.once('error', (e) => fail(/** @type {any} */ (e).code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooBig('zu viel Arbeitsspeicher') : e));
    worker.once('exit', (code) => fail(new Error(`Lesen abgebrochen (${code})`))); // after an answer this has no effect
  });
}
