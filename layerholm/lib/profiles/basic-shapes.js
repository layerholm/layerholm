// Basic shapes for everything created as a 3D print part: part types (box, triangle mesh, parts of an object),
// boxes, prisms, partial ring of a body of revolution, normals pointing outwards, pixel rows as runs and shared dimensions (color layer, NFC recess).
// Entry: box, prismZ, sweep, orient, pixelRuns; types Shape, MeshShape, Parts.
// Used by lib/inventory/slot-holder.js (slot holder), lib/library/lid-geometry.js (QR lid), lib/profiles/pattern-geometry.js (colour sample),
// lib/labels/preview-svg.js and lib/library/model-3mf.js (output).

/** Thickness of the color layer at the front (QR code and text), mm. */
export const COLOR_LAYER = 0.6;
// NFC sticker Ø 25 mm: round recess Ø 25.9 × 0.5 mm (slot holder from behind, lid as a ring on the inside)
export const NFC_POCKET = { r: 12.95, depth: 0.5 };

/**
 * One part: box { kind: 'box', v: [x0, y0, z0, x1, y1, z1] } or triangle mesh { kind: 'mesh', V, T }.
 * @typedef {{ kind: 'box', v: number[] } | { kind: 'mesh', V: number[][], T: number[][] }} Shape
 */
/** Triangle mesh (only this part of Shape). @typedef {Extract<Shape, { kind: 'mesh' }>} MeshShape */

/**
 * Parts of a printable object: white = filament 1, black = filament 2; size = extent (mm);
 * struts = [[x0, x1], …] of the shelf struts behind the sign and clamp = position of the clamp (shelf clamp only, for preview
 * and check).
 * @typedef {{ white: Shape[], black: Shape[], size: number[], modules?: number, module?: number, struts?: number[][],
 *   clamp?: import('../inventory/slot-holder.js').ClampPlacement }} Parts
 */

/**
 * Cuboid from (x0, y0, z0) to (x1, y1, z1).
 * @param {number} x0
 * @param {number} y0
 * @param {number} z0
 * @param {number} x1
 * @param {number} y1
 * @param {number} z1
 * @returns {Shape}
 */
export const box = (x0, y0, z0, x1, y1, z1) => ({ kind: 'box', v: [x0, y0, z0, x1, y1, z1] });

/**
 * Append a quad a-b-c-d as two triangles.
 * @param {number[][]} T list of triangles
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @param {number} d
 * @returns {void}
 */
export const quad = (T, a, b, c, d) => { T.push([a, b, c], [a, c, d]); };

/**
 * Signed volume of a mesh; negative → flip the triangles (normals outwards).
 * @param {MeshShape} s is changed
 * @returns {MeshShape}
 */
export function orient(s) {
  let vol = 0;
  for (const [a, b, c] of s.T) {
    const [p, q, r] = [s.V[a], s.V[b], s.V[c]];
    vol += p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
  }
  if (vol < 0) s.T = s.T.map(([a, b, c]) => [a, c, b]);
  return s;
}
/**
 * Prism along Z from a convex polygon [[x, y], ...].
 * @param {Array<[number, number]>} poly
 * @param {number} z0
 * @param {number} z1
 * @returns {MeshShape|null} null for a degenerate polygon
 */
export function prismZ(poly, z0, z1) {
  const pts = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
  if (pts.length < 3) return null;
  let area = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; });
  if (Math.abs(area) < 1e-6) return null;
  if (area < 0) pts.reverse();
  const n = pts.length, V = [...pts.map(([x, y]) => [x, y, z0]), ...pts.map(([x, y]) => [x, y, z1])], T = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; quad(T, i, j, n + j, n + i); }
  for (let i = 1; i + 1 < n; i++) { T.push([0, i + 1, i]); T.push([n, n + i, n + i + 1]); }
  return { kind: 'mesh', V, T };
}
/**
 * Rotate a convex profile [[r, z], ...] around (cx, cy) through the angle a0…a1 (partial ring).
 * @param {Array<[number, number]>} profile
 * @param {number} a0 start angle (rad)
 * @param {number} a1 end angle (rad)
 * @param {number} cx
 * @param {number} cy
 * @param {number} [steps]
 * @returns {MeshShape}
 */
export function sweep(profile, a0, a1, cx, cy, steps = 8) {
  const m = profile.length, V = [], T = [];
  for (let k = 0; k <= steps; k++) {
    const a = a0 + ((a1 - a0) * k) / steps, c = Math.cos(a), s = Math.sin(a);
    for (const [r, z] of profile) V.push([cx + r * c, cy + r * s, z]);
  }
  for (let k = 0; k < steps; k++) for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    quad(T, k * m + i, (k + 1) * m + i, (k + 1) * m + j, k * m + j);
  }
  for (let i = 1; i + 1 < m; i++) { T.push([0, i, i + 1]); T.push([steps * m, steps * m + i + 1, steps * m + i]); }
  return orient({ kind: 'mesh', V, T });
}

// ---------------------------------------------------------------- 5×7 pixel font and QR rows (lib/labels/pixel-font.js, lib/util/qr.js)
/**
 * Merges same-colored neighbor pixels of a row into runs (fewer boxes in the model).
 * @param {boolean[]} row
 * @param {number} x0 left edge (mm)
 * @param {number} cell pixel size (mm)
 * @returns {Array<[number, number, boolean]>} [x0, x1, dark]
 */
export function pixelRuns(row, x0, cell) {
  /** @type {Array<[number, number, boolean]>} */
  const runs = [];
  let start = 0;
  while (start < row.length) {
    let end = start;
    while (end < row.length && row[end] === row[start]) end++;
    runs.push([x0 + start * cell, x0 + end * cell, row[start]]);
    start = end;
  }
  return runs;
}

/** Number for XML/SVG: at most four decimal places. @param {number} x @returns {string} */
export const formatNumber = (x) => (Math.round(x * 1e4) / 1e4).toString();
