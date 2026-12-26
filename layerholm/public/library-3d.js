'use strict';
/* Layerholm – model library, 3D view: own small renderer on <canvas> (no third-party libraries – so it also works
   without internet), rotate/zoom by mouse and finger, fetch the mesh from the server and render thumbnails in the browser.
   Depends on: nothing at load time (only own constants); types LibraryCamera from library.js (JSDoc).
   Provides: libraryMeshView (also print-wishes.js), libraryMesh, libraryRenderThumbBlob, libraryPutThumb, libraryMakeThumb – used by
   library.js (page and model window). */
// Prefix: library – global names of this file are called library… or LIBRARY_… (tools/global-names.mjs checks this)

/* ---------- 3D view ---------- */
const LIBRARY_MESH_START_VIEW = { yaw: -0.6, pitch: 0.45, zoom: 1 };
const LIBRARY_MESH_FILL = 0.85; // model fills 85 % of the shorter side
const LIBRARY_MESH_FAST_MAX_TRIS = 25000; // while rotating draw at most this many triangles so it stays smooth
const LIBRARY_MESH_AMBIENT = 0.3; // base brightness of every face …
const LIBRARY_MESH_DIFFUSE = 0.7; // … plus this much of the light
const LIBRARY_MESH_EDGE_WIDTH = 0.6; // edges in face colour close the hairline cracks between triangles
const LIBRARY_MESH_ZOOM_MIN = 0.3;
const LIBRARY_MESH_ZOOM_MAX = 8;
const LIBRARY_MESH_PITCH_MAX = 1.5; // just under 90°, otherwise the view flips over
const LIBRARY_MESH_ROTATE_PER_PX = 0.01;
const LIBRARY_MESH_WHEEL_STEP = 1.12;
const LIBRARY_MESH_SETTLE_MS = 250; // after rotating, draw once more in full quality
// light in camera coordinates (right, up, depth): from top left front
const LIBRARY_MESH_LIGHT = (() => {
  const l = [-0.45, 0.6, -0.75];
  const m = Math.hypot(...l);
  return l.map((x) => x / m);
})();
/** Limit the zoom to the allowed range. @param {number} zoom @returns {number} */
const libraryClampZoom = (zoom) => Math.min(LIBRARY_MESH_ZOOM_MAX, Math.max(LIBRARY_MESH_ZOOM_MIN, zoom));

/**
 * Types of the 3D view.
 * @typedef {{ order: Uint32Array, depth: Float32Array, shade: Float32Array, screen: Float32Array }} LibraryMeshBuffers
 *   buffers per triangle: draw order, depth, brightness, 6 screen coordinates
 * @typedef {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, tris: Float32Array, center: number[], radius: number,
 *   camera: LibraryCamera, color: number[], buffers: LibraryMeshBuffers }} LibraryMeshScene  everything needed to draw a mesh
 * @typedef {{ draw: (fast?: boolean) => void, reset: () => void, view: LibraryCamera }} LibraryMeshView
 *   finished 3D view: redraw, initial view, camera (changeable)
 */
/**
 * Create a 3D view of a triangle mesh on a <canvas> and draw it right away.
 * View: z is up (as on the print bed), rotate by dragging, zoom by wheel/pinch.
 * @param {HTMLCanvasElement} canvas
 * @param {Float32Array} tris 9 values per triangle (x,y,z of the three corners)
 * @param {{color?: number[], interactive?: boolean}} [options]
 * @returns {LibraryMeshView}
 */
function libraryMeshView(canvas, tris, { color = [72, 160, 200], interactive = true } = {}) {
  const triCount = tris.length / 9;
  const { center, radius } = libraryMeshBounds(tris);
  const camera = { ...LIBRARY_MESH_START_VIEW };
  const ctx = canvas.getContext('2d');
  const buffers = { order: new Uint32Array(triCount), depth: new Float32Array(triCount), shade: new Float32Array(triCount), screen: new Float32Array(triCount * 6) };
  const scene = { canvas, ctx, tris, center, radius, camera, color, buffers };
  /** Draw the model; fast = quicker, coarser pass while rotating. */
  const draw = (fast = false) => libraryMeshDraw(scene, fast);
  if (interactive) libraryMeshWireControls(canvas, camera, draw);
  draw(false);
  /** Restore the initial view and redraw. */
  const reset = () => {
    Object.assign(camera, LIBRARY_MESH_START_VIEW);
    draw(false);
  };
  return { draw, reset, view: camera };
}
/**
 * Draw the mesh once: rotate, project, sort by depth (back first), paint shaded.
 * @param {LibraryMeshScene} scene
 * @param {boolean} fast true = thinned out and without edges (while rotating)
 * @returns {void}
 */
function libraryMeshDraw(scene, fast) {
  const { canvas, ctx, tris, camera, buffers } = scene;
  const W = canvas.width, H = canvas.height;
  const triCount = tris.length / 9;
  ctx.clearRect(0, 0, W, H);
  const scale = (Math.min(W, H) / 2 / scene.radius) * LIBRARY_MESH_FILL * camera.zoom;
  const rotation = { cy: Math.cos(camera.yaw), sy: Math.sin(camera.yaw), cp: Math.cos(camera.pitch), sp: Math.sin(camera.pitch) };
  const step = fast && triCount > LIBRARY_MESH_FAST_MAX_TRIS ? Math.ceil(triCount / LIBRARY_MESH_FAST_MAX_TRIS) : 1;
  const drawn = libraryMeshProjectAll(tris, step, { center: scene.center, rotation, W, H, scale }, buffers);
  const backToFront = buffers.order.subarray(0, drawn).sort((a, b) => buffers.depth[b] - buffers.depth[a]); // back to front
  libraryMeshPaint(ctx, backToFront, drawn, { screen: buffers.screen, shade: buffers.shade, color: scene.color, fast });
}
/**
 * Project every step-th triangle and write it into the buffers (shading, depth, screen corners, order).
 * @param {Float32Array} tris
 * @param {number} step  1 = all triangles, otherwise thinned out (fast rotating)
 * @param {{ center: number[], rotation: {cy: number, sy: number, cp: number, sp: number}, W: number, H: number, scale: number }} view
 * @param {{ order: Uint32Array, depth: Float32Array, shade: Float32Array, screen: Float32Array }} buffers
 * @returns {number} number of filled entries
 */
function libraryMeshProjectAll(tris, step, view, buffers) {
  const { center, rotation, W, H, scale } = view;
  const { order, depth, shade, screen } = buffers;
  const triCount = tris.length / 9;
  let drawn = 0;
  const P = new Float32Array(9);
  for (let t = 0; t < triCount; t += step) {
    libraryMeshProjectTriangle(tris, t * 9, center, rotation, P);
    shade[drawn] = libraryMeshShade(P);
    depth[drawn] = P[2] + P[5] + P[8];
    libraryMeshToScreen(P, screen, drawn * 6, W, H, scale);
    order[drawn] = drawn; drawn++;
  }
  return drawn;
}
/**
 * Extend the bounding box by a point (x, y, z from index i).
 * @param {number[]} min
 * @param {number[]} max
 * @param {Float32Array} tris
 * @param {number} i
 * @returns {void}
 */
function libraryMeshGrowBox(min, max, tris, i) {
  for (let k = 0; k < 3; k++) {
    const v = tris[i + k];
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
}
/**
 * Centre and half space diagonal of the bounding box (minimum value so that it never divides by 0)
 * @param {Float32Array} tris 9 values per triangle
 * @returns {{ center: number[], radius: number }}
 */
function libraryMeshBounds(tris) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 3) libraryMeshGrowBox(min, max, tris, i);
  const center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1e-6, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  return { center, radius };
}
/**
 * Rotate three corners from index o (first around z, then tilt) → P in camera coordinates: right, up, depth
 * @param {Float32Array} tris
 * @param {number} o index of the first coordinate
 * @param {number[]} center centre
 * @param {{ cy: number, sy: number, cp: number, sp: number }} options cos/sin of rotation and tilt
 * @param {Float32Array} P target, 9 values
 * @returns {void}
 */
function libraryMeshProjectTriangle(tris, o, center, { cy, sy, cp, sp }, P) {
  for (let k = 0; k < 3; k++) {
    const x = tris[o + k * 3] - center[0], y = tris[o + k * 3 + 1] - center[1], z = tris[o + k * 3 + 2] - center[2];
    const X = x * cy - y * sy, Y = x * sy + y * cy;
    P[k * 3] = X;
    P[k * 3 + 1] = Y * sp + z * cp;
    P[k * 3 + 2] = Y * cp - z * sp;
  }
}
/**
 * Brightness from the angle between surface normal and light (two-sided, hence the absolute value)
 * @param {Float32Array} P corners in camera coordinates
 * @returns {number} brightness 0…1
 */
function libraryMeshShade(P) {
  const ux = P[3] - P[0], uy = P[4] - P[1], uz = P[5] - P[2], vx = P[6] - P[0], vy = P[7] - P[1], vz = P[8] - P[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const L = LIBRARY_MESH_LIGHT;
  return LIBRARY_MESH_AMBIENT + LIBRARY_MESH_DIFFUSE * Math.abs(nx * L[0] + ny * L[1] + nz * L[2]);
}
/**
 * Convert the corners of a rotated triangle to pixels (y down).
 * @param {Float32Array} P corners in camera coordinates
 * @param {Float32Array} screen target
 * @param {number} b start index in the target
 * @param {number} W width
 * @param {number} H height
 * @param {number} scale scale
 * @returns {void}
 */
function libraryMeshToScreen(P, screen, b, W, H, scale) {
  screen[b] = W / 2 + P[0] * scale; screen[b + 1] = H / 2 - P[1] * scale;
  screen[b + 2] = W / 2 + P[3] * scale; screen[b + 3] = H / 2 - P[4] * scale;
  screen[b + 4] = W / 2 + P[6] * scale; screen[b + 5] = H / 2 - P[7] * scale;
}
/**
 * Fill triangles shaded in the given order (back to front).
 * @param {CanvasRenderingContext2D} ctx
 * @param {Uint32Array} sorted order
 * @param {number} count count
 * @param {{ screen: Float32Array, shade: Float32Array, color: number[], fast: boolean }} options
 * @returns {void}
 */
function libraryMeshPaint(ctx, sorted, count, { screen, shade, color, fast }) {
  ctx.lineJoin = 'round';
  ctx.lineWidth = fast ? 0 : LIBRARY_MESH_EDGE_WIDTH;
  for (let i = 0; i < count; i++) {
    const t = sorted[i], b = t * 6, f = shade[t];
    const col = `rgb(${Math.round(color[0] * f)},${Math.round(color[1] * f)},${Math.round(color[2] * f)})`;
    ctx.beginPath();
    ctx.moveTo(screen[b], screen[b + 1]);
    ctx.lineTo(screen[b + 2], screen[b + 3]);
    ctx.lineTo(screen[b + 4], screen[b + 5]);
    ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
    if (!fast) { ctx.strokeStyle = col; ctx.stroke(); }
  }
}
/**
 * Drag = rotate, two fingers = pinch zoom, mouse wheel = zoom. Draw quickly (thinned out) during the movement.
 * @param {HTMLCanvasElement} canvas
 * @param {LibraryCamera} camera is modified
 * @param {function(boolean): void} draw draw (true = fast)
 * @returns {void}
 */
function libraryMeshWireControls(canvas, camera, draw) {
  /** @type {LibraryMeshMotion} */
  const motion = { camera, draw, drag: null, raf: 0, idle: 0, pointers: new Map() };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    libraryMeshPointerDown(motion, e);
  });
  canvas.addEventListener('pointermove', (e) => libraryMeshPointerMove(motion, e));
  canvas.addEventListener('pointerup', (e) => libraryMeshPointerUp(motion, e));
  canvas.addEventListener('pointercancel', (e) => libraryMeshPointerUp(motion, e));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camera.zoom = libraryClampZoom(camera.zoom * (e.deltaY < 0 ? LIBRARY_MESH_WHEEL_STEP : 1 / LIBRARY_MESH_WHEEL_STEP));
    libraryMeshRedraw(motion, true);
  }, { passive: false });
}
/**
 * Operating state of a 3D view (modified by the libraryMesh… functions below).
 * @typedef {{ camera: LibraryCamera, draw: function(boolean): void, drag: { x: number, y: number, d: number|null }|null,
 *   raf: number, idle: number, pointers: Map<number, number[]> }} LibraryMeshMotion
 *   drag = start point of the movement (d = finger distance when pinching), raf/idle = requested frames, pointers = pointers on the image
 */
/**
 * Request the next frame; after fast drawing (rotating) redraw cleanly once shortly afterwards.
 * @param {LibraryMeshMotion} motion
 * @param {boolean} fast
 * @returns {void}
 */
function libraryMeshRedraw(motion, fast) {
  cancelAnimationFrame(motion.raf);
  motion.raf = requestAnimationFrame(() => motion.draw(fast));
  clearTimeout(motion.idle);
  if (fast) motion.idle = setTimeout(() => motion.draw(false), LIBRARY_MESH_SETTLE_MS);
}
/** Two-finger zoom from the distance between the two pointers. @param {LibraryMeshMotion} motion @returns {void} */
function libraryMeshPinch(motion) {
  const [a, b] = [...motion.pointers.values()];
  const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (motion.drag.d) motion.camera.zoom = libraryClampZoom(motion.camera.zoom * (distance / motion.drag.d));
  motion.drag.d = distance;
  libraryMeshRedraw(motion, true);
}
/** Dragging rotates the view (rotate and tilt, tilt limited). @param {LibraryMeshMotion} motion @param {PointerEvent} e @returns {void} */
function libraryMeshRotate(motion, e) {
  const { camera, drag } = motion;
  camera.yaw += (e.clientX - drag.x) * LIBRARY_MESH_ROTATE_PER_PX;
  camera.pitch = Math.min(LIBRARY_MESH_PITCH_MAX, Math.max(-LIBRARY_MESH_PITCH_MAX, camera.pitch + (e.clientY - drag.y) * LIBRARY_MESH_ROTATE_PER_PX));
  drag.x = e.clientX;
  drag.y = e.clientY;
  libraryMeshRedraw(motion, true);
}
/** Pointer down: remember it and start the movement from here. @param {LibraryMeshMotion} motion @param {PointerEvent} e @returns {void} */
function libraryMeshPointerDown(motion, e) {
  motion.pointers.set(e.pointerId, [e.clientX, e.clientY]);
  motion.drag = { x: e.clientX, y: e.clientY, d: null };
}
/** Pointer moved: zoom with two fingers, otherwise rotate. @param {LibraryMeshMotion} motion @param {PointerEvent} e @returns {void} */
function libraryMeshPointerMove(motion, e) {
  if (!motion.pointers.has(e.pointerId)) return;
  motion.pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (motion.pointers.size === 2) libraryMeshPinch(motion);
  else libraryMeshRotate(motion, e);
}
/** Pointer released: forget it; if it was the last one, redraw cleanly. @param {LibraryMeshMotion} motion @param {PointerEvent} e @returns {void} */
function libraryMeshPointerUp(motion, e) {
  motion.pointers.delete(e.pointerId);
  if (!motion.pointers.size) {
    motion.drag = null;
    libraryMeshRedraw(motion, false);
  }
}
/**
 * Fetch the triangle mesh of a model from the server; an error message of the server is thrown.
 * @param {number} id model number
 * @returns {Promise<Float32Array>}
 */
async function libraryMesh(id) {
  const r = await fetch(`/api/library/${id}/mesh`);
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { msg = (await r.json()).error || msg; } catch { /* response without JSON – then the HTTP status stays as the message */ }
    throw new Error(msg);
  }
  return new Float32Array(await r.arrayBuffer());
}
const LIBRARY_THUMB_SIZE = 400;
/**
 * Draw the mesh onto an invisible canvas and return it as PNG
 * @param {Float32Array} tris
 * @param {LibraryCamera|null} [camera=null] view, null = initial view
 * @returns {Promise<Blob|null>}
 */
async function libraryRenderThumbBlob(tris, camera = null) {
  const canvas = document.createElement('canvas');
  canvas.width = LIBRARY_THUMB_SIZE;
  canvas.height = LIBRARY_THUMB_SIZE;
  const meshView = libraryMeshView(canvas, tris, { interactive: false });
  if (camera) { Object.assign(meshView.view, camera); meshView.draw(false); }
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}
/** Save the thumbnail of a model on the server. @param {number} id @param {Blob|null} blob @returns {Promise<Response>} */
const libraryPutThumb = (id, blob) => fetch(`/api/library/${id}/thumb`, { method: 'PUT', body: blob, headers: { 'Content-Type': 'image/png' } });
/**
 * Render the thumbnail in the browser and save it (for STL/OBJ and 3MF without built-in image)
 * @param {number} id model number
 * @param {Float32Array|null} [tris=null] already loaded mesh
 * @returns {Promise<boolean>} false = file without triangles
 */
async function libraryMakeThumb(id, tris = null) {
  tris = tris || await libraryMesh(id);
  if (!tris.length) return false;
  await libraryPutThumb(id, await libraryRenderThumbBlob(tris));
  return true;
}
