// Own clips for slot labels: upload a model (STL/3MF/OBJ), the app looks for flat faces and puts the QR code
// (with slot number) as an inlay on one of them – no AI, only geometry.
//
// Flow: find flat faces (triangles with the same direction and the same distance) → draw each face into a grid
// → largest square in it → the code sits there. The black modules lie as a second part 0.6 mm
// IN the face (flush). Bambu Studio/Orca cut overlapping parts of an object out themselves
// ("clip_multipart_objects", on by default) – this way the code becomes a color inlay, no matter how the part lies on the bed.
import { qrMatrix } from '../util/qr.js';
import { BOX_TRIANGLES, FONT_ROWS, clipFontText, labelPixelRow, labelWidthPixels } from '../labels/pixel-font.js';

export const MIN_MODULE = 0.5;   // smallest module size a 0.4 nozzle prints cleanly (mm)
export const INLAY = 0.6;        // depth of the color inlay (mm) – needs at least this much material there
export const MAX_TRIS = 400000;  // larger models are rejected (clips are small)
const EDGE = 0.4;                // distance of the code to the face edge (mm)
const MIN_FACE_AREA = 80;        // do not even offer smaller faces (mm²)

/**
 * Point or direction in space (exactly three numbers x, y, z). As a number list instead of a tuple, because the calculations
 * all work with map().
 * @typedef {number[]} Vec3
 */
/** Point in face coordinates (exactly two numbers u, v). @typedef {number[]} Vec2 */

/**
 * Flat face the code fits on (result of analyze()).
 * @typedef {object} Face
 * @property {Vec3} n normal (outward)
 * @property {number} d distance of the plane from the origin
 * @property {Vec3} u axis to the right
 * @property {Vec3} v axis upward or backward
 * @property {number} a left edge of the square (in u)
 * @property {number} b lower edge of the square (in v)
 * @property {number} side edge length of the square (mm, without margin)
 * @property {number} area area of the plane (mm²)
 * @property {Vec2} extent extent of the plane in u/v
 * @property {string} dir direction as a visible German text (facing a main direction, or slanted towards the nearest one)
 * @property {number} [id]
 */

/**
 * Grid of a face for finding the largest square.
 * @typedef {{ grid: Uint8Array, nx: number, ny: number, cell: number, a0: number, b0: number }} FaceGrid
 */

const QUIET = 2;                 // quiet zone around the code (modules per side)
const TEXT_GAP = 0.8;            // distance code → slot number, including the bottom margin (mm)
const MIN_TEXT_PIXEL = 0.45;     // finer lettering is no longer printed legibly by the 0.4 nozzle
const MAX_CODE_SIZE = 60;        // larger than 6 cm is pointless (mm)
const MAX_MODEL_SIZE = 400;      // mm – larger usually means: wrong unit
const MIN_MODEL_SIZE = 5;        // mm
const MAX_CANDIDATE_GROUPS = 24; // this many of the largest flat groups are examined more closely
const MAX_FACES = 8;             // this many faces are offered
const MIN_FACE_SIDE = 6;         // mm – smaller squares are pointless for a code
const MAX_GRID_CELLS = 500;    // grid per face at most 500 cells wide …
const MIN_GRID_CELL = 0.2;     // … and cells no finer than 0.2 mm
const SVG_MAX_TRIANGLES = 30000; // preview: for larger models only every n-th triangle
const SVG_SIZE_PX = 240;
const FACE_COLOR = '#5eb8a8';
const MAX_NEEDS_SIDE = 80;       // needs(): this large (mm) is the most that is searched for room for the slot number
const NEEDS_STEP = 0.1;          // needs(): step size when enlarging the square (mm)
const MAX_TEXT_PIXEL = 1.0;      // larger than 1 mm per lettering pixel the slot number does not get
const FLOATS_PER_TRIANGLE = 9;   // three corners with x, y, z each
const MIN_TRIANGLES = 4;         // fewer triangles do not make a closed body (tetrahedron)
const NORMAL_STEPS = 60;         // direction rounded to 1/60 per axis (~1°) when grouping the planes
const DISTANCE_STEPS_PER_MM = 20; // distance of the plane rounded to 0.05 mm
const MIN_TRIANGLE_AREA = 1e-6;  // smaller triangles (mm²) are degenerate and have no reliable direction
const VECTOR_EPSILON = 1e-12;    // shorter vectors/denominators count as 0
const GRID_EPSILON = 1e-9;     // tolerance for rounding errors when rasterizing and comparing
const UPRIGHT_LIMIT = 0.9;       // |n.z| below this: face counts as vertical (code stands upright)
const STRAIGHT_LIMIT = 0.95;     // match with a main direction from here on "faces …"
const FACING_LIMIT = 0.02;       // preview: leave out triangles that hardly face the viewer
const ON_FACE_DISTANCE = 0.06;   // preview: this close (mm) to the plane a triangle counts as part of the face …
const ON_FACE_ALIGNMENT = 0.999; // … if it also has almost exactly the same direction
const SVG_PADDING = 2;           // margin of the preview (mm)
const SHADE_BASE = 150;          // preview: gray value of a triangle at a right angle to the viewing direction …
const SHADE_RANGE = 80;          // … plus this much in a frontal view
const MIN_FRAME_STROKE = 0.15;   // preview: thinnest line of the code frame (mm)
const FRAME_STROKE_DIVISOR = 250; // frame line grows with the width of the view (1/250)

/**
 * Difference a − b.
 * @param {Vec3} a first vector
 * @param {Vec3} b second vector
 * @returns {Vec3}
 */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * Dot product.
 * @param {Vec3} a first vector
 * @param {Vec3} b second vector
 * @returns {number}
 */
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Cross product a × b.
 * @param {Vec3} a first vector
 * @param {Vec3} b second vector
 * @returns {Vec3}
 */
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Normalize to length 1.
 * @param {Vec3} a vector
 * @returns {Vec3|null} null for length ≈ 0
 */
const normalize = (a) => {
  const length = Math.hypot(a[0], a[1], a[2]);
  return length > VECTOR_EPSILON ? [a[0] / length, a[1] / length, a[2] / length] : null;
};

/**
 * Round to two decimal places. Deliberately not round2 from util.js: that rounds via toPrecision and could
 * give a different result in edge cases.
 * @param {number} x number
 * @returns {number}
 */
const roundTwoDecimals = (x) => Math.round(x * 100) / 100;

/**
 * Corner k (0–2) of triangle t from the flat list [x, y, z, x, y, z, …].
 * @param {ArrayLike<number>} tris triangles
 * @param {number} t number of the triangle
 * @param {number} k number of the corner
 * @returns {Vec3}
 */
const vertexOf = (tris, t, k) => {
  const start = t * FLOATS_PER_TRIANGLE + k * 3;
  return [tris[start], tris[start + 1], tris[start + 2]];
};

/**
 * Error "invalid model" (HTTP 400).
 * @param {string} message text for the user
 * @returns {Error & { status: number }}
 */
const badModel = (message) => Object.assign(new Error(message), { status: 400 });

/** Runs [start, end) of filled cells in a row. @param {ArrayLike<unknown>} row @param {number} length @returns {Array<Vec2>} */
function filledRuns(row, length) {
  const runs = [];
  let c = 0;
  while (c < length) {
    if (!row[c]) { c++; continue; }
    let e = c;
    while (e < length && row[e]) e++;
    runs.push([c, e]);
    c = e;
  }
  return runs;
}

/**
 * Split of a square with edge length s: code (q) and below it the slot number (pixel size px), or only the code.
 * @param {number} s edge length (mm)
 * @param {number} cells modules of the code including quiet zone
 * @param {string} label slot number ('' = none)
 * @returns {{ q: number, px: number }|null} null if not even the code fits
 */
function layout(s, cells, label) {
  if (label) {
    const px = Math.min(MAX_TEXT_PIXEL, s / labelWidthPixels(label)), q = s - (FONT_ROWS * px + TEXT_GAP);
    if (px >= MIN_TEXT_PIXEL && q / cells >= MIN_MODULE) return { q, px };
  }
  return s / cells >= MIN_MODULE - GRID_EPSILON ? { q: s, px: 0 } : null;
}

/**
 * How large must a flat face be at least?
 * @param {string} url content of the code
 * @param {string} [text] slot number
 * @returns {{ modules: number, qr: number, withText: number }} qr = code only, withText = code with slot number (square, mm)
 */
export function needs(url, text = 'C-12') {
  const n = qrMatrix(url).length, cells = n + 2 * QUIET, label = clipFontText(text);
  const qr = cells * MIN_MODULE;
  let s = qr;
  while (s < MAX_NEEDS_SIDE && !(layout(s, cells, label) || {}).px) s += NEEDS_STEP;
  return { modules: n, qr: roundTwoDecimals(qr + 2 * EDGE), withText: roundTwoDecimals(s + 2 * EDGE) };
}

/**
 * Smallest/largest coordinate per axis.
 * @param {ArrayLike<number>} tris triangles
 * @param {number} triangleCount number of triangles
 * @returns {{ lo: Vec3, hi: Vec3 }}
 * @throws {Error} for invalid numbers
 */
function modelBounds(tris, triangleCount) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < triangleCount * FLOATS_PER_TRIANGLE; i++) {
    const value = tris[i], axis = i % 3;
    if (!Number.isFinite(value)) throw badModel('Modell enthält ungültige Zahlen');
    lo[axis] = Math.min(lo[axis], value);
    hi[axis] = Math.max(hi[axis], value);
  }
  return { lo, hi };
}

/**
 * Group triangles by plane: direction to ~1° and distance to 0.05 mm.
 * @param {ArrayLike<number>} tris triangles
 * @param {number} triangleCount number of triangles
 * @returns {{ n: Vec3, d: number, area: number, tris: number[] }[]}
 */
function groupPlanes(tris, triangleCount) {
  const groups = new Map();
  for (let t = 0; t < triangleCount; t++) {
    const a = vertexOf(tris, t, 0), b = vertexOf(tris, t, 1), c = vertexOf(tris, t, 2);
    const crossProduct = cross(sub(b, a), sub(c, a));
    const area = Math.hypot(...crossProduct) / 2;
    if (area < MIN_TRIANGLE_AREA) continue;
    const n = normalize(crossProduct), d = dot(n, a);
    const key = `${Math.round(n[0] * NORMAL_STEPS)},${Math.round(n[1] * NORMAL_STEPS)},${Math.round(n[2] * NORMAL_STEPS)},`
      + `${Math.round(d * DISTANCE_STEPS_PER_MM)}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { n, d, area: 0, tris: [] }));
    group.area += area;
    group.tris.push(t);
  }
  return [...groups.values()];
}

/**
 * Read in and prepare the mesh: move to the origin, find flat faces.
 * @param {Float32Array|number[]} tris triangles as a flat list (9 numbers per triangle)
 * @returns {{ tris: Float32Array, size: number[], faces: Face[] }}
 * @throws {Error} (status 400) for an empty, too fine, too large or too small model
 */
export function analyze(tris) {
  if (!tris || tris.length < FLOATS_PER_TRIANGLE * MIN_TRIANGLES) throw badModel('Im Modell wurden keine Dreiecke gefunden');
  const triangleCount = Math.floor(tris.length / FLOATS_PER_TRIANGLE);
  if (triangleCount > MAX_TRIS) {
    throw badModel(`Modell zu fein (${triangleCount} Dreiecke, höchstens ${MAX_TRIS}). Exportiere im Slicer oder CAD gröber`);
  }
  const { lo, hi } = modelBounds(tris, triangleCount);
  const size = hi.map((h, k) => h - lo[k]);
  if (Math.max(...size) > MAX_MODEL_SIZE) throw badModel(`Modell zu groß (${size.map((x) => Math.round(x)).join(' × ')} mm). Ist die Einheit mm?`);
  if (Math.max(...size) < MIN_MODEL_SIZE) throw badModel('Modell kleiner als 5 mm. Ist die Einheit mm (nicht m oder Zoll)?');
  const out = new Float32Array(triangleCount * FLOATS_PER_TRIANGLE);
  for (let i = 0; i < triangleCount * FLOATS_PER_TRIANGLE; i++) out[i] = tris[i] - lo[i % 3];
  const faces = groupPlanes(out, triangleCount).filter((g) => g.area >= MIN_FACE_AREA).sort((x, y) => y.area - x.area).slice(0, MAX_CANDIDATE_GROUPS)
    .map((g) => faceInfo(out, g)).filter((f) => f && f.side >= MIN_FACE_SIDE).sort((x, y) => y.side - x.side).slice(0, MAX_FACES)
    .map((f, i) => ({ ...f, id: i }));
  return { tris: out, size: size.map(roundTwoDecimals), faces };
}

/**
 * Axes of the face: vertical faces → v points up (code stands upright), horizontal → v backward.
 * @param {Vec3} n normal
 * @returns {{ u: Vec3, v: Vec3 }} u × v = n
 */
function base(n) {
  const up = Math.abs(n[2]) < UPRIGHT_LIMIT ? [0, 0, 1] : [0, 1, 0];
  const v = normalize(sub(up, n.map((x) => x * dot(up, n))));
  const u = cross(v, n); // u × v = n
  return { u, v };
}

/**
 * Direction of a face as a visible German text (facing a main direction, or slanted towards the nearest one).
 * @param {Vec3} n normal
 * @returns {string}
 */
const directionText = (n) => {
  /** @type {Array<[string, string, Vec3]>} [text when facing straight, text when slanted, direction] (visible texts, kept whole) */
  const mainDirections = [['zeigt nach oben', 'schräg (eher oben)', [0, 0, 1]], ['zeigt nach unten', 'schräg (eher unten)', [0, 0, -1]],
    ['zeigt nach vorne', 'schräg (eher vorne)', [0, -1, 0]], ['zeigt nach hinten', 'schräg (eher hinten)', [0, 1, 0]],
    ['zeigt nach rechts', 'schräg (eher rechts)', [1, 0, 0]], ['zeigt nach links', 'schräg (eher links)', [-1, 0, 0]]];
  const best = mainDirections.map(([straight, slanted, d]) => /** @type {[string, string, number]} */ ([straight, slanted, dot(n, d)])).sort((x, y) => y[2] - x[2])[0];
  return best[2] > STRAIGHT_LIMIT ? best[0] : best[1];
};

/**
 * Rectangle enclosing all points [[x, y], …] of the triangles.
 * @param {Array<Array<Vec2>>} projected
 * @returns {{ a0: number, b0: number, a1: number, b1: number }}
 */
function bounds2d(projected) {
  let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
  for (const [x, y] of projected.flat()) { a0 = Math.min(a0, x); b0 = Math.min(b0, y); a1 = Math.max(a1, x); b1 = Math.max(b1, y); }
  return { a0, b0, a1, b1 };
}

/**
 * One grid row: mark cells whose center lies in the triangle (barycentric coordinates).
 * @param {FaceGrid} faceGrid
 * @param {number} iy row
 * @param {number} x0 first column
 * @param {number} x1 last column
 * @param {Array<Vec2>} triangle
 * @param {number} the denominator of the barycentric coordinates
 * @returns {void}
 */
function rasterizeRow(faceGrid, iy, x0, x1, [p, q, r], the) {
  const { grid, nx, cell, a0, b0 } = faceGrid;
  const cy = b0 + (iy + 0.5) * cell;
  for (let ix = x0; ix <= x1; ix++) {
    const cx = a0 + (ix + 0.5) * cell;
    const l1 = ((q[1] - r[1]) * (cx - r[0]) + (r[0] - q[0]) * (cy - r[1])) / the;
    const l2 = ((r[1] - p[1]) * (cx - r[0]) + (p[0] - r[0]) * (cy - r[1])) / the;
    if (l1 >= -GRID_EPSILON && l2 >= -GRID_EPSILON && l1 + l2 <= 1 + GRID_EPSILON) grid[iy * nx + ix] = 1;
  }
}

/**
 * Mark the cells of the grid whose center lies in the triangle.
 * @param {FaceGrid} grid
 * @param {Array<Vec2>} triangle corners in face coordinates
 * @returns {void}
 */
function rasterizeTriangle(grid, triangle) {
  const [p, q, r] = triangle;
  const { nx, ny, cell, a0, b0 } = grid;
  const x0 = Math.max(0, Math.floor((Math.min(p[0], q[0], r[0]) - a0) / cell)), x1 = Math.min(nx - 1, Math.ceil((Math.max(p[0], q[0], r[0]) - a0) / cell));
  const y0 = Math.max(0, Math.floor((Math.min(p[1], q[1], r[1]) - b0) / cell)), y1 = Math.min(ny - 1, Math.ceil((Math.max(p[1], q[1], r[1]) - b0) / cell));
  const the = (q[1] - r[1]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[1] - r[1]);
  if (Math.abs(the) < VECTOR_EPSILON) return; // degenerate triangle
  for (let iy = y0; iy <= y1; iy++) rasterizeRow(grid, iy, x0, x1, triangle, the);
}

/**
 * Largest square of filled cells (dynamic programming, cells traversed row by row).
 * @param {FaceGrid} faceGrid
 * @returns {{ best: number, bx: number, by: number }} edge length in cells and upper right cell
 */
function largestSquare({ grid, nx, ny }) {
  const dp = new Uint16Array(nx * ny);
  let best = 0, bx = 0, by = 0;
  for (let i = 0; i < nx * ny; i++) {
    if (!grid[i]) continue;
    const ix = i % nx, iy = Math.floor(i / nx);
    const s = ix && iy ? 1 + Math.min(dp[i - 1], dp[i - nx], dp[i - nx - 1]) : 1;
    dp[i] = s;
    if (s > best) { best = s; bx = ix; by = iy; }
  }
  return { best, bx, by };
}

/** Grid of a face from its triangles (in face coordinates). @param {Array<Array<Vec2>>} projected @returns {FaceGrid & { W: number, H: number }} */
function faceGrid(projected) {
  const { a0, b0, a1, b1 } = bounds2d(projected);
  const W = a1 - a0, H = b1 - b0;
  const cell = Math.max(MIN_GRID_CELL, Math.max(W, H) / MAX_GRID_CELLS);
  const nx = Math.max(1, Math.ceil(W / cell)), ny = Math.max(1, Math.ceil(H / cell));
  const grid = { grid: new Uint8Array(nx * ny), nx, ny, cell, a0, b0, W, H };
  for (const tri of projected) rasterizeTriangle(grid, tri);
  return grid;
}

/**
 * Largest square in the face (grid) → position of the code.
 * @param {Float32Array} tris
 * @param {{ n: Vec3, d: number, area: number, tris: number[] }} g planar group
 * @returns {Face|null} null if no square fits in
 */
function faceInfo(tris, g) {
  const { u, v } = base(g.n);
  const projected = g.tris.map((t) => [0, 1, 2].map((k) => { const p = vertexOf(tris, t, k); return [dot(p, u), dot(p, v)]; }));
  const grid = faceGrid(projected);
  const { cell, a0, b0, W, H } = grid;
  const { best, bx, by } = largestSquare(grid);
  if (!best) return null;
  const side = best * cell - 2 * EDGE;
  // lower left corner of the square (in face coordinates), with margin
  const squareA = a0 + (bx - best + 1) * cell + EDGE, squareB = b0 + (by - best + 1) * cell + EDGE;
  return {
    n: g.n.map((x) => +x.toFixed(5)), d: +g.d.toFixed(4), u: u.map((x) => +x.toFixed(5)), v: v.map((x) => +x.toFixed(5)),
    a: roundTwoDecimals(squareA), b: roundTwoDecimals(squareB), side: roundTwoDecimals(side),
    area: Math.round(g.area), extent: [roundTwoDecimals(W), roundTwoDecimals(H)], dir: directionText(g.n),
  };
}

/**
 * Error "face too small" with available and required size.
 * @param {number} side edge length of the square (mm, without margin)
 * @param {number} cells modules of the code including quiet zone
 * @returns {Error & { status: number }}
 */
function faceTooSmallError(side, cells) {
  const formatMm = (x) => x.toFixed(1).replace('.', ','); // German notation with a comma
  const available = formatMm(side + 2 * EDGE), required = formatMm(cells * MIN_MODULE + 2 * EDGE);
  return badModel(`Fläche zu klein: Platz für ${available} × ${available} mm, der Code braucht mindestens ${required} × ${required} mm`);
}

// The mapping (x, −y, z) mirrors, therefore the order of the corners is reversed
const INLAY_BOX_TRIANGLES = BOX_TRIANGLES.map(([a, b, c]) => [a, c, b]);

/**
 * Mapping of local coordinates onto the face: x to the right (u), y downward (−v), z outward (n);
 * origin is the upper left corner of the square.
 * @param {Face} face face
 * @returns {(x: number, y: number, z: number) => Vec3}
 */
function faceMapper(face) {
  const { u, v } = face, normal = face.n;
  const top = face.b + face.side; // upper edge of the square in v
  const origin = [0, 1, 2].map((k) => u[k] * face.a + v[k] * top + normal[k] * face.d);
  return (x, y, z) => [0, 1, 2].map((k) => origin[k] + u[k] * x - v[k] * y + normal[k] * z);
}

/**
 * Cuboid of the inlay (0.6 mm into the face) as a mesh.
 * @param {(x: number, y: number, z: number) => Vec3} toWorld mapping onto the face
 * @param {number} x0 left edge
 * @param {number} y0 upper edge
 * @param {number} x1 right edge
 * @param {number} y1 lower edge
 * @returns {{ kind: 'mesh', V: Vec3[], T: number[][] }}
 */
function inlayBox(toWorld, x0, y0, x1, y1) {
  const z0 = -INLAY, z1 = 0;
  const V = [
    toWorld(x0, y0, z0), toWorld(x1, y0, z0), toWorld(x1, y1, z0), toWorld(x0, y1, z0),
    toWorld(x0, y0, z1), toWorld(x1, y0, z1), toWorld(x1, y1, z1), toWorld(x0, y1, z1),
  ];
  return { kind: 'mesh', V, T: INLAY_BOX_TRIANGLES.map((t) => [...t]) };
}

/**
 * The uploaded model as one mesh (filament 1) and its largest coordinates.
 * @param {Float32Array} tris triangles
 * @returns {{ mesh: { kind: 'mesh', V: Vec3[], T: number[][] }, hi: Vec3 }}
 */
function modelMesh(tris) {
  const triangleCount = tris.length / FLOATS_PER_TRIANGLE, V = new Array(triangleCount * 3), T = new Array(triangleCount);
  for (let t = 0; t < triangleCount; t++) {
    for (let k = 0; k < 3; k++) V[t * 3 + k] = vertexOf(tris, t, k);
    T[t] = [t * 3, t * 3 + 1, t * 3 + 2];
  }
  const hi = [0, 0, 0];
  for (const p of V) for (let k = 0; k < 3; k++) hi[k] = Math.max(hi[k], p[k]);
  return { mesh: { kind: 'mesh', V, T }, hi };
}

/**
 * Inlays of the dark code modules (contiguous runs per row).
 * @param {boolean[][]} qr code matrix (true = dark)
 * @param {(x: number, y: number, z: number) => Vec3} toWorld mapping onto the face
 * @param {number} offX left edge of the block
 * @param {number} offY upper edge of the block
 * @param {number} moduleSize module size (mm)
 * @returns {object[]}
 */
function codeInlays(qr, toWorld, offX, offY, moduleSize) {
  const n = qr.length, boxes = [];
  for (let r = 0; r < n; r++) {
    const top = offY + (r + QUIET) * moduleSize, bottom = offY + (r + QUIET + 1) * moduleSize;
    for (const [c, e] of filledRuns(qr[r], n)) boxes.push(inlayBox(toWorld, offX + (c + QUIET) * moduleSize, top, offX + (e + QUIET) * moduleSize, bottom));
  }
  return boxes;
}

/**
 * Inlays of the slot number (pixel lettering) below the code.
 * @param {string} label
 * @param {number} px pixel size (mm)
 * @param {(x: number, y: number, z: number) => Vec3} toWorld
 * @param {number} tx left edge
 * @param {number} ty upper edge
 * @returns {object[]}
 */
function labelInlays(label, px, toWorld, tx, ty) {
  const boxes = [];
  for (let r = 0; r < FONT_ROWS; r++) {
    const row = labelPixelRow(label, r);
    for (const [c, e] of filledRuns(row, row.length)) boxes.push(inlayBox(toWorld, tx + c * px, ty + r * px, tx + e * px, ty + (r + 1) * px));
  }
  return boxes;
}

/**
 * Parts for model3mf (lib/library/model-3mf.js): body (filament 1) + code as inlay (filament 2).
 * @param {Float32Array} tris triangles of the model
 * @param {Face} face face from analyze()
 * @param {{ url: string, text?: string }} content content of the code and slot number
 * @returns {{ white: object[], black: object[], size: Vec3, module: number, withText: boolean }}
 * @throws {Error} (status 400) if the code does not fit on the face
 */
export function clipParts(tris, face, { url, text }) {
  const qr = qrMatrix(url), cells = qr.length + 2 * QUIET;
  const side = face.side;
  const label = clipFontText(text);
  // slot number below the code if there is room – otherwise only the code
  const fit = layout(side, cells, label);
  if (!fit) throw faceTooSmallError(side, cells);
  const q = Math.min(fit.q, MAX_CODE_SIZE), px = fit.px;
  const moduleSize = q / cells;
  const blockH = q + (px ? FONT_ROWS * px + TEXT_GAP : 0);
  // center the block in the square
  const offX = (side - q) / 2, offY = (side - blockH) / 2;
  const toWorld = faceMapper(face);
  const black = codeInlays(qr, toWorld, offX, offY, moduleSize);
  if (px) black.push(...labelInlays(label, px, toWorld, offX + (q - labelWidthPixels(label) * px) / 2, offY + q + TEXT_GAP / 2));
  const { mesh, hi } = modelMesh(tris);
  return { white: [mesh], black, size: hi, module: moduleSize, withText: !!px };
}

/**
 * Triangles that face the viewer, in face coordinates (for the preview), plus their extent.
 * @param {Float32Array} tris triangles of the model
 * @param {Face} face face
 * @returns {{ polys: { pr: Array<Vec2>, z: number, onFace: boolean, shade: number }[], bounds: { a0: number, b0: number, a1: number, b1: number } }}
 */
function visibleTriangles(tris, face) {
  const { u, v } = face, normal = face.n;
  const triangleCount = tris.length / FLOATS_PER_TRIANGLE;
  const step = Math.max(1, Math.floor(triangleCount / SVG_MAX_TRIANGLES));
  const polys = [];
  for (let t = 0; t < triangleCount; t += step) {
    const p = [0, 1, 2].map((k) => vertexOf(tris, t, k));
    const triangleNormal = normalize(cross(sub(p[1], p[0]), sub(p[2], p[0])));
    if (!triangleNormal || dot(triangleNormal, normal) <= FACING_LIMIT) continue; // only triangles that face the viewer
    const onFace = Math.abs(dot(p[0], normal) - face.d) < ON_FACE_DISTANCE && dot(triangleNormal, normal) > ON_FACE_ALIGNMENT;
    const depth = (dot(p[0], normal) + dot(p[1], normal) + dot(p[2], normal)) / 3;
    polys.push({ pr: p.map((q) => [dot(q, u), dot(q, v)]), z: depth, onFace, shade: dot(triangleNormal, normal) });
  }
  return { polys, bounds: bounds2d(polys.map((p) => p.pr)) };
}

/**
 * Code as dark polygons above the face – if it does not fit, only the face is shown.
 * @param {Face} face face
 * @param {{ url?: string, text?: string }} content content of the code and slot number
 * @param {(point: Vec2) => string} toSvg conversion to SVG coordinates
 * @returns {string} SVG group or ''
 */
function codeOverlaySvg(face, content, toSvg) {
  if (!content.url) return '';
  let parts;
  try {
    parts = clipParts(new Float32Array(0), face, /** @type {{ url: string, text?: string }} */ (content)); // url is checked above
  } catch { return ''; /* too small – only the face */ }
  const polygons = parts.black.map((b) => {
    const pts = [b.V[4], b.V[5], b.V[6], b.V[7]].map((q) => [dot(q, face.u), dot(q, face.v)]);
    return `<polygon points="${pts.map(toSvg).join(' ')}"/>`;
  });
  return `<g fill="#111">${polygons.join('')}</g>`;
}

/**
 * Visible triangles as SVG polygons (face colored, rest shaded gray).
 * @param {{ pr: Array<Vec2>, onFace: boolean, shade: number }[]} polys visible triangles
 * @param {(point: Vec2) => string} toSvg conversion to SVG coordinates
 * @returns {string}
 */
function trianglesSvg(polys, toSvg) {
  return polys.map((p) => {
    const gray = Math.round(SHADE_BASE + SHADE_RANGE * p.shade); // steeper triangles darker, frontal ones lighter
    const color = p.onFace ? FACE_COLOR : `rgb(${gray},${gray},${gray})`;
    return `<polygon points="${p.pr.map(toSvg).join(' ')}" fill="${color}" stroke="${color}" stroke-width="0.05"/>`;
  }).join('');
}

/**
 * View of a face as SVG: model seen from outside onto the face, face highlighted, code drawn in.
 * @param {Float32Array} tris triangles of the model
 * @param {Face} face face
 * @param {{ url?: string, text?: string }} [content] content of the code and slot number (without url: no code)
 * @returns {string}
 */
export function faceSvg(tris, face, { url, text } = {}) {
  const { polys, bounds } = visibleTriangles(tris, face);
  if (!polys.length) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>';
  polys.sort((x, y) => x.z - y.z);
  const { a0, b0, a1, b1 } = bounds;
  const pad = SVG_PADDING, W = a1 - a0 + 2 * pad, H = b1 - b0 + 2 * pad;
  const X = (x) => (x - a0 + pad).toFixed(2), Y = (y) => (b1 - y + pad).toFixed(2); // v upward → SVG downward
  const toSvg = (/** @type {Vec2} */ [x, y]) => `${X(x)},${Y(y)}`;
  let body = trianglesSvg(polys, toSvg);
  body += codeOverlaySvg(face, { url, text }, toSvg);
  const strokeWidth = Math.max(MIN_FRAME_STROKE, W / FRAME_STROKE_DIVISOR).toFixed(2);
  body += `<rect x="${X(face.a)}" y="${Y(face.b + face.side)}" width="${face.side.toFixed(2)}" height="${face.side.toFixed(2)}" `
    + `fill="none" stroke="#e0a030" stroke-width="${strokeWidth}" stroke-dasharray="1 0.6"/>`;
  const px = SVG_SIZE_PX / Math.max(W, H);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" width="${Math.round(W * px)}" height="${Math.round(H * px)}">${body}</svg>`;
}
