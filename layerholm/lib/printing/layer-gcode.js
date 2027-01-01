// Layer preview: reads G-code line by line and hands every move of the head to a sink (lib/printing/layer-store.js), with the layer it belongs
// to and the kind of line. Understands Bambu Studio, OrcaSlicer, PrusaSlicer and Cura comments; without them the layers come from the height
// of the extruding moves. Pure: no files, no server.

/** Kinds of line as the preview draws them (the number goes into the layer data) */
export const KIND = { none: 0, wall: 1, infill: 2, solid: 3, support: 4, tower: 5, rim: 6, other: 7, travel: 15 };
/** Words of the slicer in "; FEATURE:" and ";TYPE:", the first hit wins */
const KIND_WORDS = [[/(prime|wipe)[ -]tower/, KIND.tower], [/support/, KIND.support], [/skirt|brim/, KIND.rim], [/wall|perimeter/, KIND.wall],
  [/top|bottom|solid|skin|bridge|ironing|surface|shell/, KIND.solid], [/fill/, KIND.infill]];
/** A line longer than this is no G-code; its rest is skipped */
const LINE_MAX = 4096;
/** Filament numbers above this are special commands of the printer (T255, T1000) */
const TOOL_MAX = 63;
const MM_PER_INCH = 25.4;
/** Coordinates beyond this are nonsense (the largest printers are about 1 m), in mm */
export const COORD_MAX = 1600;
/** Without layer comments: smallest rise of a spiral (vase mode) that starts a new layer, in mm */
const SPIRAL_LAYER = 0.2;
const Z_SAME = 0.001;
/** Arcs are drawn as straight pieces that stay this close to the circle, in mm; at most this many pieces */
const ARC_TOLERANCE = 0.05, ARC_PIECES_MAX = 180;
/** corners a bed outline has at least and is read at most */
const BED_MIN = 3, BED_MAX = 64;
const EPSILON = 1e-9;
const TURN = 2 * Math.PI;
/** G0 and G1 are straight, G2 and G3 arcs (G2 clockwise) */
const MOVES = new Set(['G0', 'G1', 'G2', 'G3', 'G00', 'G01', 'G02', 'G03']);
const ARC_FROM = 2, CLOCKWISE = 2;
/** Parameter letters of a move */
/** @type {Record<string, string>} */
const AXES = { X: 'x', Y: 'y', Z: 'z', E: 'e', I: 'i', J: 'j', R: 'r', F: 'f', S: 's' };

/** Kind of line for a name the slicer wrote. @param {string} name @returns {number} */
export function kindOfName(name) {
  const n = name.toLowerCase();
  return /** @type {number} */ (KIND_WORDS.find(([re]) => /** @type {RegExp} */ (re).test(n))?.[1] ?? KIND.other);
}

/** Numbers after the letters of a command line, e.g. "X1.5 E.2" → { x: 1.5, e: 0.2 }. NaN and Infinity are left out. @param {string} code */
export function paramsOf(code) {
  /** @type {Record<string, number>} */
  const out = {};
  for (let at = code.indexOf(' '); at >= 0; at = code.indexOf(' ', at + 1)) {
    const key = AXES[code[at + 1]];
    if (!key) continue;
    const end = code.indexOf(' ', at + 1);
    const value = Number(code.slice(at + 2, end < 0 ? code.length : end));
    if (Number.isFinite(value) && code.length > at + 2) out[key] = value;
  }
  return out;
}

/**
 * @typedef {{ line: (kind: number, tool: number, x0: number, y0: number, x1: number, y1: number) => void, layer: (z: number) => void,
 *   restart: () => void }} LayerSink
 * @typedef {{ x: number, y: number, z: number, e: number, known: boolean, rel: boolean, erel: boolean, eset: boolean, unit: number,
 *   tool: number, kind: number, block: boolean, commented: boolean, fresh: boolean, freshZ: number|null, layerZ: number|null,
 *   types: boolean, colors: string[], bed: number[]|null, sink: LayerSink }} Motion
 */

/** Where the head is and what the file has said so far. @param {LayerSink} sink @returns {Motion} */
const newMotion = (sink) => ({ x: 0, y: 0, z: 0, e: 0, known: false, rel: false, erel: false, eset: false, unit: 1, tool: 0, kind: KIND.none,
  block: false, commented: false, fresh: false, freshZ: null, layerZ: null, types: false, colors: [], bed: null, sink });

/** A layer starts by a comment. The first one throws away what came before (start code of the printer). @param {Motion} m */
function layerComment(m) {
  if (!m.commented) m.sink.restart();
  m.commented = true;
  m.fresh = true;
  m.freshZ = null;
}

/** "0x0,256x0,256x256,0x256" → [minX, minY, maxX, maxY]. @param {string} text @returns {number[]|null} */
function bedOf(text) {
  const points = text.split(',').slice(0, BED_MAX).map((p) => p.split('x').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
  if (points.length < BED_MIN) return null;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Colours of the filaments and size of the bed, from the settings the slicer writes into the file. @param {Motion} m @param {string} text */
function settingComment(m, text) {
  const eq = text.indexOf('=');
  if (eq < 0) return;
  const key = text.slice(0, eq).trim(), value = text.slice(eq + 1).trim();
  if (key === 'filament_colour' || (key === 'extruder_colour' && !m.colors.some(Boolean))) {
    m.colors = value.split(';').slice(0, TOOL_MAX + 1).map((c) => /^"?#([0-9a-f]{6})/i.exec(c.trim())?.[1] || '').map((c) => (c ? `#${c.toUpperCase()}` : ''));
  } else if (key === 'printable_area' || key === 'bed_shape') m.bed = bedOf(value);
}

/** A comment line: layer change, height, kind of line, flush and tower blocks, settings. @param {Motion} m @param {string} text without ";" */
function takeComment(m, text) {
  if (/^(CHANGE_LAYER|LAYER_CHANGE|LAYER:-?\d)/.test(text)) return layerComment(m);
  const height = /^(?:Z_HEIGHT|Z):\s*(\d+(?:\.\d+)?)/.exec(text);
  if (height) { if (m.fresh) m.freshZ = Number(height[1]); return; }
  const type = /^(?:FEATURE|TYPE):\s*(.*)$/.exec(text);
  if (type) { m.kind = kindOfName(type[1]); m.types = true; return; }
  const block = /^(?:FLUSH|VFLUSH|WIPE_TOWER)_(START|END)\b/.exec(text);
  if (block) m.block = block[1] === 'START';
  else settingComment(m, text);
}

/** The layer of an extruding move. @param {Motion} m @param {number} z @param {boolean} rising the move itself changes the height */
function layerFor(m, z, rising) {
  if (m.commented) {
    if (!m.fresh) return;
    m.fresh = false;
    m.layerZ = m.freshZ ?? z;
  } else {
    const same = m.layerZ !== null && (rising ? z >= m.layerZ && z - m.layerZ < SPIRAL_LAYER : Math.abs(z - m.layerZ) < Z_SAME);
    if (same) return;
    m.layerZ = z;
  }
  m.sink.layer(/** @type {number} */ (m.layerZ));
}

/** New position from the parameters of a move; a position off the scale is not believed. @param {Motion} m @param {Record<string, number>} p */
function target(m, p) {
  const next = { x: m.x, y: m.y, z: m.z };
  for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
    if (p[axis] === undefined) continue;
    const value = p[axis] * m.unit + (m.rel ? m[axis] : 0);
    if (Math.abs(value) <= COORD_MAX) next[axis] = value;
  }
  return next;
}

/** Filament pushed by this move (negative = retraction). @param {Motion} m @param {Record<string, number>} p @returns {number} */
function extruded(m, p) {
  if (p.e === undefined) return 0;
  const value = p.e * m.unit;
  const delta = m.erel ? value : value - m.e;
  m.e = m.erel ? m.e + value : value;
  return delta;
}

/**
 * Points along an arc (G2 clockwise, G3 counter-clockwise), ending at the target.
 * @param {Motion} m
 * @param {{ x: number, y: number }} to
 * @param {Record<string, number>} p
 * @param {boolean} clockwise
 * @returns {number[][]} [x, y]
 */
function arcPoints(m, to, p, clockwise) {
  let cx = m.x + (p.i || 0) * m.unit, cy = m.y + (p.j || 0) * m.unit;
  if (p.r !== undefined && p.i === undefined && p.j === undefined) [cx, cy] = centreByRadius(m, to, p.r * m.unit, clockwise);
  const radius = Math.hypot(m.x - cx, m.y - cy);
  if (!(radius > 0 && radius <= COORD_MAX)) return [[to.x, to.y]];
  const from = Math.atan2(m.y - cy, m.x - cx);
  let sweep = Math.atan2(to.y - cy, to.x - cx) - from;
  if (clockwise && sweep >= -EPSILON) sweep -= TURN;
  if (!clockwise && sweep <= EPSILON) sweep += TURN;
  const step = 2 * Math.acos(Math.max(0, 1 - ARC_TOLERANCE / radius)) || 1;
  const pieces = Math.min(ARC_PIECES_MAX, Math.max(1, Math.ceil(Math.abs(sweep) / step)));
  const out = [];
  for (let n = 1; n < pieces; n++) out.push([cx + radius * Math.cos(from + (sweep * n) / pieces), cy + radius * Math.sin(from + (sweep * n) / pieces)]);
  out.push([to.x, to.y]);
  return out;
}

/**
 * Centre of an arc given by its radius (a negative radius takes the long way).
 * @param {Motion} m
 * @param {{ x: number, y: number }} to
 * @param {number} r
 * @param {boolean} clockwise
 * @returns {number[]}
 */
function centreByRadius(m, to, r, clockwise) {
  const dx = to.x - m.x, dy = to.y - m.y, chord = Math.hypot(dx, dy);
  if (!chord) return [m.x, m.y];
  const side = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) * (clockwise === (r > 0) ? -1 : 1);
  return [m.x + dx / 2 - (dy / chord) * side, m.y + dy / 2 + (dx / chord) * side];
}

/** A move G0 to G3: draw it and go there. @param {Motion} m @param {Record<string, number>} p @param {number} g */
function move(m, p, g) {
  const to = target(m, p);
  const extruding = extruded(m, p) > 0;
  const moves = to.x !== m.x || to.y !== m.y || (g >= ARC_FROM && (p.i !== undefined || p.j !== undefined));
  if (moves && (m.known || extruding)) draw(m, to, p, { g, extruding });
  if (p.x !== undefined || p.y !== undefined) m.known = true;
  Object.assign(m, to);
}

/**
 * The line of a move, as one straight piece or along its arc.
 * @param {Motion} m
 * @param {{ x: number, y: number, z: number }} to
 * @param {Record<string, number>} p
 * @param {{ g: number, extruding: boolean }} how
 */
function draw(m, to, p, how) {
  const { g, extruding } = how;
  // after a layer comment the way to the first line belongs to the new layer; without a stated height it cannot be placed and is left out
  const starting = m.commented && m.fresh;
  if (extruding || (starting && m.freshZ !== null)) layerFor(m, to.z, to.z !== m.z);
  else if (starting) return;
  const kind = !extruding ? KIND.travel : m.block ? KIND.tower : m.kind;
  let { x, y } = m;
  for (const [nx, ny] of g >= ARC_FROM ? arcPoints(m, to, p, g === CLOCKWISE) : [[to.x, to.y]]) {
    m.sink.line(kind, m.tool, x, y, nx, ny);
    x = nx;
    y = ny;
  }
}

/** Homing: the named axes (none named: all) go to zero, the way there is unknown. @param {Motion} m @param {string} code */
function home(m, code) {
  const all = !/ [XYZ]/.test(code);
  for (const axis of /** @type {const} */ (['x', 'y', 'z'])) if (all || code.includes(` ${axis.toUpperCase()}`)) m[axis] = 0;
  m.known = false;
}

/** G90/G91 set the extruder too, until the file says M82 or M83 (slicers do). @param {Motion} m @param {boolean} relative */
function mode(m, relative) {
  m.rel = relative;
  if (!m.eset) m.erel = relative;
}

/** Commands other than moves, by their first word. @type {Record<string, (m: Motion, code: string) => void>} */
const COMMANDS = {
  /** Inches. */
  G20: (m) => { m.unit = MM_PER_INCH; },
  /** Millimetres. */
  G21: (m) => { m.unit = 1; },
  G28: home, G90: (m) => mode(m, false), G91: (m) => mode(m, true),
  /** Extruder absolute. */
  M82: (m) => { m.erel = false; m.eset = true; },
  /** Extruder relative. */
  M83: (m) => { m.erel = true; m.eset = true; },
  /** New names for the position. */
  G92: (m, code) => {
    const p = paramsOf(code);
    for (const axis of /** @type {const} */ (['x', 'y', 'z', 'e'])) if (p[axis] !== undefined) m[axis] = p[axis] * m.unit;
  },
};

/** One command line without comment. @param {Motion} m @param {string} code */
function takeCommand(m, code) {
  const space = code.indexOf(' ');
  const word = space < 0 ? code : code.slice(0, space);
  if (MOVES.has(word)) return move(m, paramsOf(code), Number(word.slice(1)));
  if (word[0] === 'T') {
    const tool = Number(word.slice(1));
    if (Number.isInteger(tool) && tool >= 0 && tool <= TOOL_MAX) m.tool = tool;
    return;
  }
  COMMANDS[word]?.(m, code);
}

/** One line of the file. @param {Motion} m @param {string} line */
function takeLine(m, line) {
  if (line[0] === ';') return takeComment(m, line.slice(1).trim());
  const semicolon = line.indexOf(';');
  const code = (semicolon < 0 ? line : line.slice(0, semicolon)).trim();
  if (code) takeCommand(m, code.toUpperCase());
}

/**
 * Reader of a G-code stream: push pieces of the file, then end(). Only the current line is held, a line without end is cut at LINE_MAX.
 * @param {LayerSink} sink
 * @returns {{ push: (chunk: Buffer) => void, end: () => { types: boolean, colors: string[], bed: number[]|null } }}
 */
export function createGcodeReader(sink) {
  const m = newMotion(sink);
  let rest = '', skipping = false;
  return {
    /** A piece of the file. */
    push(chunk) {
      const text = rest + chunk.toString('latin1');
      let from = 0;
      for (let at = text.indexOf('\n'); at >= 0; from = at + 1, at = text.indexOf('\n', from)) {
        if (!skipping) takeLine(m, text.slice(from, Math.min(at, from + LINE_MAX)).trim());
        skipping = false;
      }
      rest = text.slice(from);
      if (rest.length <= LINE_MAX) return;
      if (!skipping) takeLine(m, rest.slice(0, LINE_MAX).trim());
      skipping = true;
      rest = '';
    },
    /** The last line, and what the file said about itself. */
    end() {
      if (rest && !skipping) takeLine(m, rest.trim());
      return { types: m.types, colors: m.colors, bed: m.bed };
    },
  };
}
