// Mesh reading in a worker thread (mesh-worker.js), one at a time so that several large files never sit in memory together.
// Entry: readMesh(file, kind, options). Used by the library, the guest wish previews and the own clips.
import { Worker } from 'node:worker_threads';

/** Largest mesh data that is still read: unpacked XML of a 3MF or the file itself (200 MB needs about 0.8 GB of memory) */
export const MESH_MAX_BYTES = 200 * 1024 * 1024;
/** Heap of the worker: if a file needs more, only the worker ends, not the server */
const WORKER_HEAP_MB = 1536;
const MB = 1024 * 1024;

/** @typedef {{ triangles: Float32Array|null, count: number, bbox: any }} Mesh */

/** The sentence for a file that is too large for the 3D view. @param {string} why @returns {Error} with tooLarge = true */
function tooLarge(why) {
  return Object.assign(new Error(`Für die 3D-Ansicht ist die Datei zu groß (${why}). Öffne sie im Slicer.`), { tooLarge: true });
}

/** Run the worker once. @param {Record<string, unknown>} workerData @returns {Promise<Mesh>} */
function run(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mesh-worker.js', import.meta.url), { workerData, resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB } });
    worker.once('message', (answer) => {
      if (answer.tooLarge) reject(tooLarge(`entpackt ${Math.ceil(answer.tooLarge / MB)} MB, höchstens ${Math.floor(Number(workerData.maxUnpacked) / MB)} MB`));
      else if (answer.error) reject(new Error(answer.error));
      else resolve(answer);
    });
    worker.once('error', (e) => reject(/** @type {any} */ (e).code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooLarge('zu viel Arbeitsspeicher') : e));
    worker.once('exit', (code) => reject(new Error(`Lesen abgebrochen (${code})`))); // after an answer this has no effect
  });
}

/** The reading before the next one */
let chain = /** @type {Promise<unknown>} */ (Promise.resolve());

/**
 * Read the triangles of a file without blocking the server.
 * @param {string|Buffer} file full path, or the bytes of an upload
 * @param {string} kind stl | obj | 3mf | gcode.3mf
 * @param {{ full?: boolean, maxUnpacked?: number }} [options] full: all triangles instead of the thinned ones for the view
 * @returns {Promise<Mesh>} triangles null = the file has no mesh
 * @throws {Error} with a German sentence if the file is too large or unreadable
 */
export function readMesh(file, kind, { full = false, maxUnpacked = MESH_MAX_BYTES } = {}) {
  /** The next file, whether the one before worked or not. @returns {Promise<Mesh>} */
  const job = () => run({ file, kind, full, maxUnpacked });
  const result = chain.then(job, job);
  chain = result.catch(() => {}); // the caller gets the error; the next file is read anyway
  return result;
}
