// Layer preview (feature "layer_preview"): a sliced file of the queue, the library or the print archive, layer by layer.
// GET layers?src=queue|library|archive&id=…[&plate=…] → plates, heights, colours; GET layers/data?…&n=… → one layer (lib/printing/layer-store.js).
// Read only. One file is read at a time, in a worker (lib/printing/layer-job.js); the layers are kept in <data>/cache/layers, which is emptied
// at every start and never backed up. Who may see the file may see its layers: the route is a plain GET (lib/auth/auth.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { zipFileEntries } from '../util/zip-file.js';
import { readLayers, LAYER_LIMITS } from './layer-job.js';
import { STEPS_PER_MM } from './layer-store.js';

/** layer files kept at most, together at most this many bytes */
const CACHE_FILES = 10, CACHE_BYTES = 200 * 1024 * 1024;
/** points of one layer sent to the device at most */
export const POINTS_SHOWN = 200_000;
/** files waiting to be read at most */
const WAITING_MAX = 3;
const PLATE_GCODE = /^Metadata\/plate_(\d+)\.gcode$/i;
const PIECE_HEADER = 4, POINT = 4;
/** letters of the hash that name a layer file */
const KEY_LENGTH = 32;
const BUSY = 503, UNREADABLE = 422;
/** a layer file may be this much larger than the print file (a packed 3MF unpacks to several times its size) */
const GROWTH = 4;

/** @typedef {{ full: string, name: string }} SourceFile */
/** @typedef {{ bin: string, meta: any }} Layers */

/** Where a source finds its file. @type {Record<string, (core: any, id: number) => SourceFile|null>} */
const SOURCES = {
  /** The file of an entry of the queue. */
  queue: (core, id) => {
    const row = core.getRow('planned_prints', id);
    return row?.file ? { full: path.join(core.QUEUE_DIR, path.basename(row.file)), name: core.queueShown(row.file) } : null;
  },
  /** The file of a model. */
  library: (core, id) => {
    const file = core.library.fileOf(id);
    return file ? { full: file.full, name: file.file } : null;
  },
  archive: (core, id) => core.archivedFile(id),
};

/** The plates of a file: the G-code entries of a 3MF, or the one plate of a G-code file. @param {any} core @param {SourceFile} source */
function platesOf(core, { full, name }) {
  if (/\.bgcode$/i.test(name)) throw new core.HttpError(422, 'Binären G-Code (.bgcode) zeigt die Schichtvorschau nicht. Exportiere im Slicer als .gcode.');
  if (/\.(gcode|gco|g)$/i.test(name)) return [{ plate: 1, entry: null }];
  let entries;
  // a broken or foreign file: say so to the user
  try { entries = zipFileEntries(full); } catch (e) { throw new core.HttpError(422, `Datei nicht lesbar: ${/** @type {Error} */ (e).message}`); }
  const plates = entries.map((e) => ({ found: PLATE_GCODE.exec(e.name), entry: e.name })).filter((p) => p.found)
    .map((p) => ({ plate: Number(/** @type {RegExpExecArray} */ (p.found)[1]), entry: p.entry })).sort((a, b) => a.plate - b.plate);
  if (!plates.length) throw new core.HttpError(422, 'Die Datei enthält keinen G-Code. Sie ist nicht geslict.');
  return plates;
}

/** File, plate and cache key of a request. @param {any} core @param {URL} url */
function wanted(core, url) {
  const src = url.searchParams.get('src') || '', id = Number(url.searchParams.get('id'));
  // a switched off source stays closed: its files are not reachable through the preview either
  const find = Object.hasOwn(SOURCES, src) && core.featOn(src) ? SOURCES[src] : null;
  const source = find && Number.isInteger(id) && id > 0 ? find(core, id) : null;
  const stat = source ? fs.statSync(source.full, { throwIfNoEntry: false }) : null;
  if (!source || !stat?.isFile()) throw new core.HttpError(404, 'Datei nicht mehr da');
  const plates = platesOf(core, source);
  const plate = plates.find((p) => p.plate === Number(url.searchParams.get('plate'))) || plates[0];
  const key = crypto.createHash('sha256').update(`${source.full}|${stat.size}|${stat.mtimeMs}|${plate.plate}`).digest('hex').slice(0, KEY_LENGTH);
  return { source, plates, plate, key, size: stat.size };
}

/**
 * The layers of the files read so far, newest use last; reads one file at a time.
 * @param {string} dir
 * @param {typeof readLayers} read
 */
export function createLayerCache(dir, read = readLayers) {
  fs.rmSync(dir, { recursive: true, force: true });
  /** @type {Map<string, Layers>} */
  const kept = new Map();
  /** @type {Map<string, Promise<Layers>>} */
  const running = new Map();
  /** @type {Map<string, Error>} a file that hit a limit is not read again and again */
  const failed = new Map();
  let chain = /** @type {Promise<unknown>} */ (Promise.resolve());
  /** Drop the longest unused until the limits hold; the newest stays. */
  const trim = () => {
    let bytes = [...kept.values()].reduce((sum, l) => sum + l.meta.bytes, 0);
    for (const [key, layers] of kept) {
      if (kept.size <= 1 || (kept.size <= CACHE_FILES && bytes <= CACHE_BYTES)) break;
      fs.rmSync(layers.bin, { force: true });
      kept.delete(key);
      bytes -= layers.meta.bytes;
    }
  };
  /** Read a file into the cache. @param {string} key @param {{ file: string, entry: string|null }} job @returns {Promise<Layers>} */
  const build = async (key, job) => {
    fs.mkdirSync(dir, { recursive: true });
    const bin = path.join(dir, `${key}.bin`);
    try {
      const layers = { bin, meta: await read({ ...job, out: bin }) };
      kept.set(key, layers);
      trim();
      return layers;
    } catch (e) {
      if (failed.size >= CACHE_FILES) failed.clear();
      if (/** @type {any} */ (e).tooLarge) failed.set(key, /** @type {Error} */ (e));
      throw e;
    }
  };
  return {
    /**
     * The layers of a file: kept, already being read, or read after the files before.
     * @param {string} key
     * @param {{ file: string, entry: string|null }} job
     * @returns {Promise<Layers>}
     */
    get(key, job) {
      const hit = kept.get(key);
      if (hit) { kept.delete(key); kept.set(key, hit); return Promise.resolve(hit); }
      const error = failed.get(key);
      if (error) return Promise.reject(error);
      let next = running.get(key);
      if (next) return next;
      if (running.size >= WAITING_MAX) return Promise.reject(Object.assign(new Error('Gerade werden schon andere Dateien gelesen. Versuch es gleich nochmal.'), { busy: true }));
      /** Read it, whether the file before worked or not. */
      const start = () => build(key, job);
      next = chain.then(start, start).finally(() => running.delete(key));
      chain = next.catch(() => {}); // the caller gets the error; the next file is read anyway
      running.set(key, next);
      return next;
    },
  };
}

/** The bytes of one layer, whole pieces only, at most POINTS_SHOWN points. @param {string} bin @param {number[][]} parts */
export function layerBytes(bin, parts) {
  const fd = fs.openSync(bin, 'r');
  try { return Buffer.concat(blocksWithin(fd, parts, POINTS_SHOWN)); } finally { fs.closeSync(fd); }
}

/** The blocks of a layer until the points are used up. @param {number} fd @param {number[][]} parts @param {number} room */
function blocksWithin(fd, parts, room) {
  const out = [];
  for (const [from, length] of parts) {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, from);
    const fit = piecesWithin(buf, room);
    room -= fit.points;
    out.push(buf.subarray(0, fit.end));
    if (fit.end < length) break;
  }
  return out;
}

/** How many whole pieces of a block have at most `room` points. @param {Buffer} buf @param {number} room */
function piecesWithin(buf, room) {
  let end = 0, points = 0;
  while (end < buf.length && points + buf.readUInt16LE(end + 2) <= room) {
    points += buf.readUInt16LE(end + 2);
    end += PIECE_HEADER + buf.readUInt16LE(end + 2) * POINT;
  }
  return { end, points };
}

/** Numbers of the layers too large to send whole. @param {{ points: number }[]} layers */
const cutLayers = (layers) => layers.flatMap((l, n) => (l.points > POINTS_SHOWN ? [n] : []));

/**
 * What the page needs to show a file.
 * @param {ReturnType<typeof wanted>} want
 * @param {any} meta
 */
function overview(want, meta) {
  const { source, plates, plate } = want;
  return { name: source.name, plates: plates.map((p) => p.plate), plate: plate.plate, layers: meta.layers.map((/** @type {any} */ l) => l.z),
    cut: cutLayers(meta.layers),
    box: meta.box, bed: meta.bed, colors: meta.colors, types: meta.types, step: 1 / STEPS_PER_MM };
}

/**
 * The layers of the wanted file, or a clear message why there are none.
 * @param {any} core
 * @param {ReturnType<typeof createLayerCache>} cache
 * @param {ReturnType<typeof wanted>} want
 */
async function layersOf(core, cache, want) {
  const room = Math.min(want.size * GROWTH, LAYER_LIMITS.points * POINT);
  if (!core.storage.canWrite(room)) throw new core.HttpError(507, 'Speicher fast voll. Die Schichtvorschau liest gerade keine Datei.');
  try {
    return await cache.get(want.key, { file: want.source.full, entry: want.plate.entry });
  } catch (e) {
    const error = /** @type {any} */ (e);
    const message = error.tooLarge || error.busy ? error.message : `Datei nicht lesbar: ${error.message}`;
    throw new core.HttpError(error.busy ? BUSY : UNREADABLE, message);
  }
}

/**
 * Core part: GET /api/layers and /api/layers/data.
 * @param {any} core the core (getRow, QUEUE_DIR, queueShown, library, archivedFile, storage, featOn, reply, HttpError, DATA_DIR)
 * @returns {void}
 */
export function createLayerPreview(core) {
  const cache = createLayerCache(path.join(core.DATA_DIR, 'cache', 'layers'));
  /**
   * Answer /api/layers and /api/layers/data.
   * @param {import('../core/types.js').ApiRoute} route
   * @returns {Promise<boolean>}
   */
  core.layerRoutes = async ({ res, url, method, action }) => {
    if (method !== 'GET' || (action && action !== 'data')) return false;
    if (!core.featOn('layer_preview')) throw new core.HttpError(403, 'Die Schichtvorschau ist ausgeschaltet.');
    const want = wanted(core, url);
    const { bin, meta } = await layersOf(core, cache, want);
    if (!meta.layers.length) throw new core.HttpError(422, 'In der Datei stehen keine Druckbahnen. Vom Drucker kommt manchmal nur eine verschlankte Kopie ohne Fahrbefehle.');
    if (!action) return core.reply(res, 200, overview(want, meta));
    const layer = meta.layers[Number(url.searchParams.get('n'))];
    if (!layer) throw new core.HttpError(404, 'Diese Schicht gibt es nicht');
    const body = layerBytes(bin, layer.parts);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    res.end(body);
    return true;
  };
}
