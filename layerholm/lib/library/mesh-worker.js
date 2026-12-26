// Reads the mesh of an STL, OBJ or 3MF in a thread of its own: a large painted 3MF takes seconds and hundreds of MB, and in the main thread
// nobody would reach the app meanwhile. Started by lib/library/mesh-job.js. workerData: { file, kind, full, maxUnpacked }.
// file: path or the bytes of an upload. Answer: { tooLarge: bytes } | { error } | { triangles: Float32Array, count, bbox } (triangles thinned unless full).
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { meshOf, bboxOf, thin, meshEntry } from './model-meshes.js';
import { zipUnpackedSize } from '../util/zip3mf.js';

const { file, kind, full, maxUnpacked } = workerData;

/** Read the mesh and answer. @returns {void} */
function answer() {
  // an upload that is not stored yet arrives as bytes
  const buf = typeof file === 'string' ? fs.readFileSync(file) : Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  // the mesh of a 3MF is XML in the ZIP: its unpacked size decides, not the size of the file
  const unpacked = kind === '3mf' || kind === 'gcode.3mf' ? zipUnpackedSize(buf, meshEntry) : buf.length;
  if (unpacked > maxUnpacked) { parentPort?.postMessage({ tooLarge: unpacked }); return; }
  const all = meshOf(buf, kind);
  if (!all || !all.length) { parentPort?.postMessage({ triangles: null, count: 0, bbox: null }); return; }
  const triangles = full ? all : thin(all);
  const own = triangles.byteOffset === 0 && triangles.byteLength === triangles.buffer.byteLength ? triangles : triangles.slice();
  parentPort?.postMessage({ triangles: own, count: all.length / 9, bbox: bboxOf(all) }, [/** @type {ArrayBuffer} */ (own.buffer)]);
}

try { answer(); } catch (e) { parentPort?.postMessage({ error: /** @type {Error} */ (e).message }); }
