// Layer preview: collects the moves of the G-code reader per layer and writes them into one file, so that the server can hand out a single
// layer without reading the print file again. Held in memory: one block of the current layer, never more.
// A layer is a row of pieces: [kind u8][filament u8][points u16][points × (x i16, y i16)], little endian, coordinates in steps of 0.05 mm.
import fs from 'node:fs';
import { KIND } from './layer-gcode.js';

/** Steps per mm of the stored coordinates: 0.05 mm, ±1638 mm fit into 16 bits */
export const STEPS_PER_MM = 20;
const HEADER = 4;
const POINT = 4;
/** points of one piece; a longer line goes on in the next piece */
const PIECE_POINTS = 2048;
/** heights are told apart to a thousandth of a mm */
const PER_MM = 1000;
/** bytes of one layer kept before they are written */
const BLOCK = 256 * 1024;

/**
 * @typedef {{ z: number, points: number, parts: number[][] }} StoredLayer parts: [offset, bytes] in the file
 * @typedef {{ fd: number, size: number, buf: Buffer, used: number, at: number, count: number, kind: number, tool: number, x: number, y: number,
 *   layer: StoredLayer|null, layers: Map<number, StoredLayer>, points: number, box: number[], limits: { points: number, layers: number } }} Store
 */

/** The file holds more than the preview can show. @param {string} why @returns {Error} */
export const tooBig = (why) => Object.assign(new Error(`Für die Schichtvorschau ist die Datei zu groß (${why}).`), { tooLarge: true });

/** Write the block of the current layer to the file. @param {Store} s */
function flush(s) {
  if (!s.used || !s.layer) return;
  fs.writeSync(s.fd, s.buf, 0, s.used, s.size);
  s.layer.parts.push([s.size, s.used]);
  s.size += s.used;
  s.used = 0;
}

/** Close the current piece (its number of points is known now). @param {Store} s */
function closePiece(s) {
  if (s.at >= 0) s.buf.writeUInt16LE(s.count, s.at + 2);
  s.at = -1;
}

/** One point into the current piece. @param {Store} s @param {number} x in steps @param {number} y in steps */
function point(s, x, y) {
  s.buf.writeInt16LE(x, s.used);
  s.buf.writeInt16LE(y, s.used + 2);
  s.used += POINT;
  s.count++;
  s.x = x;
  s.y = y;
  if (++s.points > s.limits.points) throw tooBig('zu viele Bahnen');
  if (s.layer) s.layer.points++;
}

/** Start a new piece at a point. @param {Store} s @param {number} kind @param {number} tool @param {number} x @param {number} y */
function openPiece(s, kind, tool, x, y) {
  closePiece(s);
  if (s.used + HEADER + PIECE_POINTS * POINT > s.buf.length) flush(s);
  s.at = s.used;
  s.buf.writeUInt8(kind, s.used);
  s.buf.writeUInt8(tool, s.used + 1);
  s.used += HEADER;
  s.count = 0;
  s.kind = kind;
  s.tool = tool;
  point(s, x, y);
}

/** Grow the box of the printed area (travels do not count). @param {number[]} box [minX, minY, maxX, maxY] @param {number} x @param {number} y */
function grow(box, x, y) {
  const [minX, minY, maxX, maxY] = box;
  box.splice(0, box.length, Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y));
}

/**
 * A straight move of the head in the current layer. Moves before the first layer are not kept.
 * @param {Store} s
 * @param {number} kind
 * @param {number} tool
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 */
function line(s, kind, tool, x0, y0, x1, y1) {
  if (!s.layer) return;
  const ax = Math.round(x0 * STEPS_PER_MM), ay = Math.round(y0 * STEPS_PER_MM);
  const bx = Math.round(x1 * STEPS_PER_MM), by = Math.round(y1 * STEPS_PER_MM);
  if (ax === bx && ay === by) return;
  const goesOn = s.at >= 0 && s.kind === kind && s.tool === tool && s.x === ax && s.y === ay && s.count < PIECE_POINTS;
  if (!goesOn) openPiece(s, kind, tool, ax, ay);
  point(s, bx, by);
  if (kind === KIND.travel) return;
  grow(s.box, ax, ay);
  grow(s.box, bx, by);
}

/** Switch to the layer at this height; a height seen before (object by object) is the same layer. @param {Store} s @param {number} z */
function layer(s, z) {
  const key = Math.round(z * PER_MM);
  let next = s.layers.get(key);
  if (next && next === s.layer) return;
  closePiece(s);
  flush(s);
  if (!next) {
    if (s.layers.size >= s.limits.layers) throw tooBig('zu viele Schichten');
    s.layers.set(key, next = { z: key / PER_MM, points: 0, parts: [] });
  }
  s.layer = next;
}

/** Forget everything written so far. @param {Store} s */
function restart(s) {
  s.layers.clear();
  Object.assign(s, { layer: null, used: 0, at: -1, size: 0, points: 0, box: [Infinity, Infinity, -Infinity, -Infinity] });
  fs.ftruncateSync(s.fd, 0);
}

/** Write the rest, close the file and describe it. @param {Store} s */
function finish(s) {
  closePiece(s);
  flush(s);
  fs.closeSync(s.fd);
  const layers = [...s.layers.values()].filter((l) => l.points).sort((a, b) => a.z - b.z);
  return { layers, box: Number.isFinite(s.box[0]) ? s.box.map((v) => v / STEPS_PER_MM) : null, bytes: s.size };
}

/**
 * Store of the layers of one plate in the file `out`.
 * @param {string} out path of the file to write
 * @param {{ points: number, layers: number }} limits
 */
export function createLayerStore(out, limits) {
  /** @type {Store} */
  const s = { fd: fs.openSync(out, 'w'), size: 0, buf: Buffer.alloc(BLOCK), used: 0, at: -1, count: 0, kind: 0, tool: 0, x: 0, y: 0, layer: null,
    layers: new Map(), points: 0, box: [Infinity, Infinity, -Infinity, -Infinity], limits };
  return {
    sink: {
      /** @type {import('./layer-gcode.js').LayerSink['line']} */
      line: (kind, tool, x0, y0, x1, y1) => line(s, kind, tool, x0, y0, x1, y1),
      layer: (/** @type {number} */ z) => layer(s, z),
      restart: () => restart(s),
    },
    finish: () => finish(s),
  };
}
