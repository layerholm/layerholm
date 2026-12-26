// Slot holder for the filament rack ("Filament Rack System – Spool & Filament Holder", MakerWorld 1028236):
// small plate with QR code and a molded clamp that is pushed from the front over a strut (or over two
// adjacent struts of two racks). Latches on both inner walls engage the holes of the strut(s).
// Output: Bambu Studio 3MF, body white (filament 1), QR code + lettering black (filament 2).
// Printed with the plate front facing down, so the QR code lies in the first layers.
// Further holders: clip-on clip for edges, handle clip (Panda Station), flat plate (adhesive tape, magnet, screws), rod clip.
// Entry points: holderParts (parts of a holder), holder3mf (holder as 3MF via lib/library/model-3mf.js); dimensions/choices CLIP, MAGNETS,
// ROD, STRUT_*, CLAMP_PLAY. Used by lib/labels/compartment-labels.js (routes, preview via lib/labels/preview-svg.js).
// QR lid: lib/library/lid-geometry.js · color swatch: lib/profiles/pattern-geometry.js · basic shapes and types: lib/profiles/basic-shapes.js.
import { qrMatrix, qrRowWithQuietZone } from '../util/qr.js';
import { FONT_ROWS, fontText, labelPixelRow, labelWidthPixels } from '../labels/pixel-font.js';
import { HttpError } from '../http/http-error.js';
import { COLOR_LAYER, NFC_POCKET, box, orient, pixelRuns, prismZ, quad } from '../profiles/basic-shapes.js';
import { model3mf } from '../library/model-3mf.js';

/** @typedef {import('../profiles/basic-shapes.js').Shape} Shape */
/** @typedef {import('../profiles/basic-shapes.js').MeshShape} MeshShape */
/** @typedef {import('../profiles/basic-shapes.js').Parts} Parts */

// ---------------------------------------------------------------- Dimensions (mm), print coordinates:
// X = to the right (rack x), Y = down on the rack (= -rack z), Z = from the plate front to the back
// Strut (measured from the rack file): 8 mm wide. On the compartment side a seat for an M3 nut (hexagon,
// width across flats 5.5 mm ≈ Ø 5.45 measured, 3.2 mm deep), center 10.5 mm behind the strut front. The other side
// has nothing matching. A third-party connector for two adjacent racks (only measured, nothing taken over)
// confirms the interface: inner width 16.0 mm = 2 × 8 mm, latches Ø 5 → 3 mm, 2 mm high, in the nut seats.
const HOLDER = {
  plateW: 20, plateT: 2.0, colorT: COLOR_LAYER, margin: 0.6, // plate width, thickness, color layer, margin around the lettering
};
// Rack clamp: U-shaped clip behind the plate, pushed from the front over the strut (plate back lies against
// the strut front). Both walls carry an opposing latch (truncated cone) that snaps into the nut seat
// or the hole on the other side of the strut and holds the clamp in height; the walls clamp sideways (after the
// test print: with only one latch the clamp sat too loose). Double clamp: over two struts of two racks, the latches
// engage the nut seats on both outer sides. The latch is so wide that on the strut surface it is wider
// than the seat (5.45): it rests on the hole edge, the walls stay slightly bent open (preload) and the cone
// centers the clamp in height and depth. A latch that fits entirely into the hole sits loose there – after the second
// test print all sizes wobbled that way. Printed with the plate down: walls stand
// vertical, the latch has 45° flanks, the wall ends a lead-in chamfer – all without supports.
// Third test print: the walls broke at the root already when pushing on (layers lie across the bend). Since then
// the latch is flatter (less bending open, same preload at the hole edge) and the wall gets thinner toward the back, so
// the bending is distributed over the whole wall instead of at the root. Together about half the strain at the root.
const CLAMP = {
  strutWidth: 8,          // width of a strut
  wall: 1.4,          // wall thickness at the root: springs when pushing on by latch height − play (0.6–0.8 mm)
  wallEnd: 1.0,      // wall thickness at the wall end (slanted outside, straight inside at the strut)
  wallDepth: 15.5,        // walls reach this far behind the strut front: behind the latch (up to 13.7) 1.8 mm remain
  height: 16,          // height of the walls along the strut
  fromBottom: 8,        // center of the latch above the plate bottom edge (= wall center)
  holeZ: 10.5,        // center of the nut seat behind the strut front
  naseR: 3.2,         // latch at the wall Ø 6.4: on the strut surface Ø 6.4 − 2 × play = 5.8 … 6.2 > seat 5.45
  noseTipR: 2.3,   // tip Ø 4.6 (45° flanks)
  naseH: 0.9,         // height (formerly 1.4 – walls broke when pushing on); at the hole edge (Ø 5.45) the cone is 0.475 mm high → wall preloaded by 0.475 − play
  fase: 0.8,          // lead-in chamfer at the wall ends: 0.8 mm long …
  faseX: 0.4,         // … 0.4 mm wide
  nfcGap: 0.3,    // NFC pocket: distance to the walls
};
// Play per side between strut and wall: printed inner dimensions come out about 0.1 mm narrower, the strut itself somewhat
// wider. The default is the tight fit A with 0.1 mm per side (inner width 8.2 mm): in the test print A and B sat tight,
// the owner chose A (the clamp breaks when pulled off – intentionally tight). The hold comes from the latch.
// Preload per wall (latch at the hole edge): A 0.375 mm, B 0.275 mm, C 0.175 mm.
// Test sizes: A tight (0.1, default), B medium (0.2), C loose (0.3) – with 1, 2 or 3 dots on top of the right wall.
export const CLAMP_PLAY = { A: 0.1, B: 0.2, C: 0.3 };
const CLAMP_STANDARD = 'A';
// Rod clip for racks with round rods (tube racks, e.g. feed racks): behind the plate a C-shaped bracket
// that is clipped from the front onto the horizontal rod. Printed with the plate down; the opening points up
// (back), the bracket wraps around the rod by 240°. When clipping on, the arms bend open – across the layers like with
// the rack clamp, hence little bending (opening 60° per side → per arm ≈ 13 % of the radius) and arms that get thinner
// toward the tip. Inside at the tips a small lead-in chamfer. Below the bracket a web fills the gap to the plate.
export const ROD = { d: [4, 40], std: 12 };
const ROD_FORM = {
  halfOpening: 60,          // half opening angle (degrees, measured from the center of the opening) – wrap 360 − 2 × 60 = 240°
  wall: 1.8,          // wall thickness at the front (at the plate)
  wallTip: 1.2,    // wall thickness at the tips
  fase: 0.5,          // lead-in chamfer inside at the tips (mm more radius) …
  chamferAngle: 14,     // … over this many degrees
  barLength: 16,         // length of the bracket along the rod (at most plate width − 2)
  segments: 36,       // segments of the arc
};

// Single clamp: on which strut of the compartment (right = compartment side left of the strut, left = mirrored) and where the plate
// sits: "flush" = plate inner edge flush with the outside of the wall on the compartment side (only wall and
// play protrude into the compartment), "centered" = plate center exactly in front of the strut center. Double clamp: plate always centered over both struts.
export const STRUT_PAGES = ['right', 'left'];
export const STRUT_LAYERS = ['flush', 'centered'];
export const STRUT_COUNT = [1, 2];
/** Side and position in words (titles, object names). */
export const STRUT_WORDS = { right: 'rechts', left: 'links', flush: 'bündig', centered: 'mittig' };
/** Same words for file names (no umlauts). */
export const STRUT_FILE_WORDS = { right: 'rechts', left: 'links', flush: 'buendig', centered: 'mittig' };

/**
 * Truncated cone along X (latch): base 0.05 mm in the wall (so that it fuses), tip
 * by h in direction dir; closed, normals outward.
 * @param {number} xFace inner side of the wall
 * @param {1|-1} dir +1 = latch points toward +X, -1 = toward -X
 * @param {number} cy center y
 * @param {number} cz center z
 * @param {{ r0: number, r1: number, h: number }} form radius at the wall, at the tip and height
 * @param {number} [n] corners per ring
 * @returns {MeshShape}
 */
function noseX(xFace, dir, cy, cz, { r0, r1, h }, n = 24) {
  const V = [], T = [];
  /** Append a ring of n points with radius r at x, returns the first index. @type {(x: number, r: number) => number} */
  const ring = (x, r) => {
    const base = V.length;
    for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; V.push([x, cy + r * Math.cos(a), cz + r * Math.sin(a)]); }
    return base;
  };
  // base ring 0.05 mm in the wall, flank continues equally steep (45°)
  const a = ring(xFace - dir * 0.05, r0 + ((r0 - r1) / h) * 0.05), b = ring(xFace + dir * h, r1);
  for (let i = 0; i < n; i++) quad(T, a + i, a + ((i + 1) % n), b + ((i + 1) % n), b + i);
  const ca = V.length; V.push([xFace - dir * 0.05, cy, cz]); const cb = V.length; V.push([xFace + dir * h, cy, cz]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; T.push([ca, a + j, a + i], [cb, b + i, b + j]); }
  return orient({ kind: 'mesh', V, T });
}

// Returns the parts of a holder: { white: [...], black: [...] } in print coordinates (mm)
// mount: 'strut' (rack clamp over one or two struts) | 'handle' (clip-on clip onto a 1.81 mm handle, Panda Station)
//        | 'flat' (flat plate to stick on with double-sided tape, e.g. Kallax; 30 mm wide)
// nfc: recess Ø 25.9 × 0.5 mm on the back for an NFC sticker (Ø 25 mm, NFC_POCKET) – plate then 30 mm wide
const NFC_EDGE = 0.5;             // NFC pocket: distance to the top plate edge (rack clamp)
// Clip-on clip for any edges (shelf board, crate rim, handle): thickness of the edge and depth of the jaws adjustable
export const CLIP = { thick: [0.8, 25], depth: [5, 30], stdThick: 2, stdDepth: 10 };
// Magnets for the flat plate (diameter × height in mm) – pocket at the back, magnet is glued in
export const MAGNETS = { '6x2': [6, 2], '8x2': [8, 2], '10x2': [10, 2], '10x3': [10, 3], '12x3': [12, 3] };
const WIDE_PLATE_W = 30;          // flat plate and plates with NFC
const HOLDER_QUIET = 2;           // quiet zone around the QR code (modules)
const POCKET_STEPS = 36;          // circle approximation of the pockets in strips

/**
 * Round pocket from behind.
 * @typedef {{ cx: number, cy: number, r: number, depth: number }} Pocket
 */

/**
 * Back W × H (z0…z1) with round pockets from behind. Circles are approximated in strips (always at least as
 * large as the circle, so that magnet/sticker fits).
 * @param {number} W
 * @param {number} H
 * @param {number} z0
 * @param {number} z1
 * @param {Pocket[]} pockets
 * @returns {Shape[]}
 */
function pocketBacking(W, H, z0, z1, pockets) {
  const ys = new Set([0, H]);
  for (const p of pockets) {
    const a = Math.max(0, p.cy - p.r), b = Math.min(H, p.cy + p.r);
    for (let i = 0; i <= POCKET_STEPS; i++) ys.add(a + ((b - a) * i) / POCKET_STEPS);
  }
  const Y = [...ys].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < Y.length; i++) {
    if (Y[i + 1] - Y[i] < 1e-6) continue;
    out.push(...pocketBackingStrip(W, Y[i], Y[i + 1], z0, z1, pockets));
  }
  return out;
}
/**
 * One horizontal strip of the back: full thickness where there is no pocket, otherwise thinner by its depth.
 * @param {number} W
 * @param {number} ya
 * @param {number} yb
 * @param {number} z0
 * @param {number} z1
 * @param {Pocket[]} pockets
 * @returns {Shape[]}
 */
function pocketBackingStrip(W, ya, yb, z0, z1, pockets) {
  const cuts = [];
  for (const p of pockets) {
    if (yb <= p.cy - p.r + 1e-9 || ya >= p.cy + p.r - 1e-9) continue;
    const far = ya <= p.cy && yb >= p.cy ? 0 : Math.min(Math.abs(ya - p.cy), Math.abs(yb - p.cy));
    const hw = Math.sqrt(Math.max(0, p.r * p.r - far * far));
    cuts.push([Math.max(0, p.cx - hw), Math.min(W, p.cx + hw), p.depth]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  const out = [];
  let x = 0;
  for (const [c0, c1, d] of cuts) {
    if (c0 > x + 0.01) out.push(box(x, ya, z0, c0, yb, z1));
    out.push(box(Math.max(x, c0), ya, z0, c1, yb, z1 - d));
    x = Math.max(x, c1);
  }
  if (x < W - 0.01) out.push(box(x, ya, z0, W, yb, z1));
  return out;
}

/**
 * Magnet size for the flat plate – checks impermissible combinations.
 * @param {{ mount: string, fix: string, magnet: string, nfc: boolean }} options
 * @returns {[number, number]|null} [diameter, height] or null without magnet
 * @throws {Error} (status 400) for an unknown size or magnet together with NFC
 */
function holderMagnet({ mount, fix, magnet, nfc }) {
  if (mount !== 'flat' || fix !== 'magnet') return null;
  const size = MAGNETS[magnet];
  if (!size) throw new HttpError(400, 'Unbekannte Magnetgröße');
  if (nfc) throw new HttpError(400, 'Magnet und NFC-Aufkleber gehen nicht zusammen. Wähle eins von beiden');
  return size;
}

/**
 * Dimensions of the clip-on clip.
 * @typedef {{ thick: number, slot: number, jaw: number, depth: number, bump: number, bumpLen: number, x0: number, x1: number }} ClipGeometry
 */

/**
 * Clip-on clip: limit edge thickness and jaw depth to the allowed ranges and dimension the jaws.
 * @param {number} plateW
 * @param {unknown} thick
 * @param {unknown} depth
 * @returns {ClipGeometry}
 */
function clipGeometry(plateW, thick, depth) {
  const t = Math.min(CLIP.thick[1], Math.max(CLIP.thick[0], Number(thick) || CLIP.stdThick));
  const d = Math.min(CLIP.depth[1], Math.max(CLIP.depth[0], Number(depth) || CLIP.stdDepth));
  const jaw = t > 8 ? 2.4 : t > 3 ? 2.0 : 1.6;
  return { thick: t, slot: t + 0.12, jaw, depth: d, bump: t < 1.5 ? 0.25 : 0.3, bumpLen: Math.min(1.5, d / 4), x0: 1, x1: plateW - 1 };
}

/**
 * Lay pixel rows as runs into the color layer (dark → black, light → white).
 * @param {boolean[][]} rows
 * @param {number} x0
 * @param {number} y0
 * @param {number} cell
 * @param {Shape[]} white
 * @param {Shape[]} black
 * @returns {void}
 */
function pushPixelRows(rows, x0, y0, cell, white, black) {
  rows.forEach((row, r) => {
    for (const [xa, xb, isDark] of pixelRuns(row, x0, cell)) (isDark ? black : white).push(box(xa, y0 + r * cell, 0, xb, y0 + (r + 1) * cell, HOLDER.colorT));
  });
}

/**
 * Color layer of the plate: QR code on top, below it the number, rest white.
 * @param {{ layout: HolderLayout, white: Shape[], black: Shape[] }} target
 * @returns {void}
 */
function holderFaceLayer({ layout, white, black }) {
  const { qr, moduleSize, label, px, plateW, plateH, baseH, qrSize } = layout;
  const colorT = HOLDER.colorT;
  const qrRows = Array.from({ length: qr.length + 2 * HOLDER_QUIET }, (_, y) => qrRowWithQuietZone(qr, HOLDER_QUIET, y));
  pushPixelRows(qrRows, 0, 0, moduleSize, white, black);
  if (!label) {
    if (plateH > baseH) white.push(box(0, baseH, 0, plateW, plateH, colorT));
    return;
  }
  // text block: width, left and top edge
  const textW = labelWidthPixels(label) * px, textX = (plateW - textW) / 2, textY = qrSize + HOLDER.margin;
  const textRows = Array.from({ length: FONT_ROWS }, (_, r) => labelPixelRow(label, r));
  white.push(box(0, qrSize, 0, textX, plateH, colorT), box(textX + textW, qrSize, 0, plateW, plateH, colorT));
  white.push(box(textX, qrSize, 0, textX + textW, textY, colorT), box(textX, textY + FONT_ROWS * px, 0, textX + textW, plateH, colorT));
  pushPixelRows(textRows, textX, textY, px, white, black);
}

/**
 * Magnet pockets at the back: two on top of each other if there is room, otherwise one in the middle.
 * @param {HolderLayout} layout
 * @param {[number, number]} magnetSize
 * @returns {Shape[]}
 */
function magnetBacking({ plateW, plateH, plateT }, magnetSize) {
  const r = (magnetSize[0] + 0.3) / 2, d = magnetSize[1] + 0.1;
  const fitsTwo = plateH >= 4 * r + 5;
  const centersY = fitsTwo ? [plateH * 0.27, plateH * 0.73].map((y) => Math.min(plateH - r - 1, Math.max(r + 1, y))) : [plateH / 2];
  return pocketBacking(plateW, plateH, HOLDER.colorT - 0.01, plateT, centersY.map((cy) => ({ cx: plateW / 2, cy, r, depth: d })));
}

/**
 * Center of the NFC pocket without a rack arm: at the handle under the jaws, at the clip-on clip and rod clip below, otherwise centered.
 * @param {HolderLayout} layout
 * @returns {{ x: number, y: number }}
 */
function nfcPocketCenter({ plateW, plateH, qrSize, mount, clip, rod }) {
  const pocketR = NFC_POCKET.r;
  const minY = mount === 'handle' ? 5.5 + pocketR : clip ? 2 * clip.jaw + clip.slot + 0.3 + pocketR : rod ? 2 * rod.dims.ro + 0.6 + pocketR : 0;
  return { x: plateW / 2, y: Math.min(plateH - pocketR - 0.5, Math.max(minY, qrSize / 2)) };
}
/**
 * Center of the NFC pocket at the rack clamp: centered above the clamp walls, as far as possible behind the QR code. The plate
 * is tall enough for that (holderLayout), so the pocket never touches the walls.
 * @param {HolderLayout} layout
 * @returns {{ x: number, y: number }}
 */
function strutNfcPocketCenter({ plateW, plateH, qrSize }) {
  const pocketR = NFC_POCKET.r, wallTop = plateH - CLAMP.height;
  return { x: plateW / 2, y: Math.max(NFC_EDGE + pocketR, Math.min(qrSize / 2, wallTop - CLAMP.nfcGap - pocketR)) };
}

/** Back with a round recess for the NFC sticker (steps instead of a circle – sticker fits safely). @param {HolderLayout} layout @returns {Shape[]} */
function nfcBacking(layout) {
  const { plateW, plateH } = layout;
  const { r: pocketR, depth: pocketDepth } = NFC_POCKET, pocketFloor = HOLDER.plateT - pocketDepth;
  const { x: pocketX, y: pocketY } = layout.clamp ? strutNfcPocketCenter(layout) : nfcPocketCenter(layout);
  const out = [box(0, 0, HOLDER.colorT, plateW, plateH, pocketFloor)];
  const top = Math.max(0, pocketY - pocketR), bottom = Math.min(plateH, pocketY + pocketR);
  if (top > 0) out.push(box(0, 0, pocketFloor - 0.01, plateW, top, HOLDER.plateT));
  if (bottom < plateH) out.push(box(0, bottom, pocketFloor - 0.01, plateW, plateH, HOLDER.plateT));
  for (let i = 0; i < POCKET_STEPS; i++) {
    const ya = top + ((bottom - top) * i) / POCKET_STEPS, yb = top + ((bottom - top) * (i + 1)) / POCKET_STEPS;
    const far = Math.min(Math.abs(ya - pocketY), Math.abs(yb - pocketY)); // wider spot of the strip
    const halfWidth = Math.sqrt(Math.max(0, pocketR * pocketR - far * far));
    if (pocketX - halfWidth > 0.05) out.push(box(0, ya, pocketFloor - 0.01, pocketX - halfWidth, yb, HOLDER.plateT));
    if (pocketX + halfWidth < plateW - 0.05) out.push(box(pocketX + halfWidth, ya, pocketFloor - 0.01, plateW, yb, HOLDER.plateT));
  }
  return out;
}

/**
 * Plate back depending on the fixing: magnet pockets, NFC recess or continuous.
 * @param {HolderLayout} layout
 * @param {[number, number]|null} magnetSize
 * @param {boolean} nfc
 * @returns {Shape[]}
 */
function holderBacking(layout, magnetSize, nfc) {
  if (magnetSize) return magnetBacking(layout, magnetSize);
  if (!nfc) return [box(0, 0, HOLDER.colorT, layout.plateW, layout.plateH, HOLDER.plateT)];
  return nfcBacking(layout);
}

/**
 * Flat plate; with screws a strip with two holes 3.4 × 3.4 mm below it (for screws up to 3 mm).
 * @param {HolderLayout} layout
 * @param {string} fix 'adhesive' | 'magnet' | 'screw'
 * @param {Shape[]} white
 * @returns {number[]} extent [x, y, z]
 */
function flatMount({ plateW, plateH, plateT }, fix, white) {
  if (fix !== 'screw') return [plateW, plateH, plateT];
  // strip 8 mm high under the plate; holes 2.3 mm below its top edge, 5 mm from the edge
  const stripTop = plateH, getSize = 3.4, getTop = stripTop + 2.3, getBottom = getTop + getSize;
  const leftGetX = 5, rightGetX = plateW - 5;
  white.push(box(0, stripTop - 0.01, 0, plateW, getTop, plateT), box(0, getBottom, 0, plateW, stripTop + 8, plateT));
  white.push(
    box(0, getTop, 0, leftGetX - getSize / 2, getBottom, plateT),
    box(leftGetX + getSize / 2, getTop, 0, rightGetX - getSize / 2, getBottom, plateT),
    box(rightGetX + getSize / 2, getTop, 0, plateW, getBottom, plateT),
  );
  return [plateW, stripTop + 8, plateT];
}

/**
 * Clip-on clip for any edge: the edge (thickness clip.thick) is pushed from the front between the jaws,
 * the latch at the end of the lower jaw holds. When printing both jaws stand vertical – no overhang.
 * @param {HolderLayout} layout dimensions of the plate
 * @param {Shape[]} white list of the white parts (is extended)
 * @returns {number[]} extent [x, y, z]
 */
function clipMount({ plateW, plateH, clip }, white) {
  const y0 = clip.jaw, y1 = y0 + clip.slot, jawEnd = HOLDER.plateT + clip.depth;
  white.push(box(clip.x0, 0, HOLDER.plateT - 0.01, clip.x1, y0, jawEnd));                    // upper jaw
  white.push(box(clip.x0, y1, HOLDER.plateT - 0.01, clip.x1, y1 + clip.jaw, jawEnd));        // lower jaw
  white.push(box(clip.x0, y1 - clip.bump, jawEnd - clip.bumpLen, clip.x1, y1 + 0.01, jawEnd)); // latch
  return [plateW, plateH, jawEnd];
}

/**
 * Clip-on clip for a horizontal handle (Panda Station): the handle (1.81 mm) is pushed from the front into a
 * horizontal slot. When printing both jaws stand vertical – no overhang.
 * @param {HolderLayout} layout
 * @param {Shape[]} white
 * @returns {number[]} extent [x, y, z]
 */
function handleMount({ plateW, plateH }, white) {
  // dimensions for the handle of the Panda Station (slot 1.85 mm for a 1.81 mm handle)
  const grip = { slotTop: 1.6, slot: 1.85, jaw: 1.6, depth: 9, bump: 0.25, bumpLen: 1.5, x0: 1, x1: plateW - 1 };
  const y0 = grip.slotTop, y1 = y0 + grip.slot, jawEnd = HOLDER.plateT + grip.depth;
  white.push(box(grip.x0, y0 - grip.jaw, HOLDER.plateT - 0.01, grip.x1, y0, jawEnd));          // upper jaw
  white.push(box(grip.x0, y1, HOLDER.plateT - 0.01, grip.x1, y1 + grip.jaw, jawEnd));          // lower jaw
  white.push(box(grip.x0, y1 - grip.bump, jawEnd - grip.bumpLen, grip.x1, y1 + 0.01, jawEnd)); // latch
  return [plateW, plateH, jawEnd];
}

/**
 * Prism along Y from a convex polygon [[x, z], …] (cross section of the clamp walls).
 * @param {Array<[number, number]>} poly
 * @param {number} y0
 * @param {number} y1
 * @returns {MeshShape}
 */
function prismY(poly, y0, y1) {
  const m = prismZ(poly, y0, y1);
  return orient({ kind: 'mesh', V: m.V.map(([x, z, y]) => [x, y, z]), T: m.T });
}

/**
 * One wall of the clamp (x0 … x1, y0 … y1, z0 … z1) with a lead-in chamfer at the wall end on the inside.
 * @param {number} x0
 * @param {number} x1
 * @param {'left'|'right'} wallSide left wall: inner side at x1, right wall: at x0
 * @param {number[]} y [y0, y1]
 * @param {number[]} z [z0, z1]
 * @returns {MeshShape}
 */
function clampToWall(x0, x1, wallSide, [y0, y1], [z0, z1]) {
  const { fase, faseX } = CLAMP, slanted = CLAMP.wall - CLAMP.wallEnd;
  /** @type {Array<[number, number]>} */
  const poly = wallSide === 'left'
    ? [[x0, z0], [x1, z0], [x1, z1 - fase], [x1 - faseX, z1], [x0 + slanted, z1]]
    : [[x0, z0], [x1, z0], [x1 - slanted, z1], [x0 + faseX, z1], [x0, z1 - fase]];
  return prismY(poly, y0, y1);
}

const CLAMP_POINT = { b: 0.5, l: 1.2, h: 0.6, gap: 2.6 }; // dots of the test sizes: width, length, height, spacing
/**
 * Test sizes: 1, 2 or 3 dots on top of the wall end (outside, next to the lead-in chamfer), so that A, B and C can be told apart
 * after printing – on the right wall.
 * @param {ClampPlacement} clamp
 * @param {number} y0 top edge of the walls
 * @param {number} z1 wall end
 * @returns {Shape[]}
 */
function clampTestPoints(clamp, y0, z1) {
  const { b, l, h, gap } = CLAMP_POINT;
  const xa = clamp.x1 - (CLAMP.wall - CLAMP.wallEnd) - 0.05 - b;
  return Array.from({ length: clamp.points }, (_, i) => box(xa, y0 + 2 + i * gap, z1 - 0.01, xa + b, y0 + 2 + i * gap + l, z1 + h));
}

/**
 * Rack clamp: two walls behind the plate that grip over the strut(s), each with a latch inside (opposite).
 * The walls sit at the bottom of the plate, the latches 8 mm above the plate bottom edge.
 * @param {HolderLayout} layout
 * @param {Shape[]} white
 * @returns {number[]} extent [x, y, z]
 */
function strutMount({ plateW, plateH, plateT, clamp }, white) {
  const y = [Math.max(0, plateH - CLAMP.height), plateH], z = [plateT - 0.01, plateT + CLAMP.wallDepth];
  white.push(clampToWall(clamp.x0, clamp.inner0, 'left', y, z), clampToWall(clamp.inner1, clamp.x1, 'right', y, z));
  const nose = { r0: CLAMP.naseR, r1: CLAMP.noseTipR, h: CLAMP.naseH }, noseY = plateH - CLAMP.fromBottom, noseZ = plateT + CLAMP.holeZ;
  white.push(noseX(clamp.inner0, 1, noseY, noseZ, nose), noseX(clamp.inner1, -1, noseY, noseZ, nose));
  white.push(...clampTestPoints(clamp, y[0], z[1]));
  return [plateW, plateH, z[1] + (clamp.points ? CLAMP_POINT.h : 0)];
}

/**
 * Prism along X from a convex polygon [[y, z], …] (segment of the rod bracket).
 * @param {Array<[number, number]>} poly
 * @param {number} x0
 * @param {number} x1
 * @returns {MeshShape|null}
 */
function prismX(poly, x0, x1) {
  const m = prismZ(poly, x0, x1);
  return m && orient({ kind: 'mesh', V: m.V.map(([y, z, x]) => [x, y, z]), T: m.T });
}
/**
 * Dimensions of the rod bracket: inner and outer radius, center (y downward, z backward) and length along the rod.
 * @param {number} d rod diameter
 * @param {number} play per side
 * @param {number} plateW
 * @returns {{ ri: number, ro: number, yc: number, zc: number, x0: number, x1: number }}
 */
function rodMass(d, play, plateW) {
  const ri = d / 2 + play, ro = ri + ROD_FORM.wall, barLength = Math.min(ROD_FORM.barLength, plateW - 2);
  return { ri, ro, yc: ro, zc: HOLDER.plateT + ro, x0: (plateW - barLength) / 2, x1: (plateW + barLength) / 2 };
}
/**
 * Inner and outer radius of the bracket at angle t (degrees, 0 = center of the opening at the back, 180 = front at the plate): wall toward
 * the tip thinner, inside at the tip the lead-in chamfer.
 * @param {{ ri: number }} m
 * @param {number} t
 * @returns {[number, number]}
 */
function rodRadii({ ri }, t) {
  const { halfOpening, wall, wallTip: tipWall, fase, chamferAngle: faseAngle } = ROD_FORM;
  const toTip = Math.abs(180 - t) / (180 - halfOpening); // 0 at the front, 1 at the tip
  const fromTip = Math.min(t - halfOpening, 360 - halfOpening - t);
  const inside = ri + fase * Math.max(0, 1 - fromTip / faseAngle);
  return [inside, ri + wall - (wall - tipWall) * toTip];
}
/**
 * Rod bracket: arc from segments (each a convex quadrilateral), plus the web between plate and arc.
 * @param {HolderLayout} layout
 * @param {Shape[]} white
 * @returns {number[]} extent [x, y, z]
 */
function rodMount({ plateW, plateH, rod }, white) {
  const { halfOpening, segments: steps } = ROD_FORM, m = rod.dims;
  /** Point [y, z] on the arc: radius r, angle t (degrees). @type {(r: number, t: number) => [number, number]} */
  const point = (r, t) => [m.yc + r * Math.sin((t * Math.PI) / 180), m.zc + r * Math.cos((t * Math.PI) / 180)];
  for (let i = 0; i < steps; i++) {
    const ta = halfOpening + ((360 - 2 * halfOpening) * i) / steps, tb = halfOpening + ((360 - 2 * halfOpening) * (i + 1)) / steps;
    const [ia, oa] = rodRadii(m, ta), [ib, ob] = rodRadii(m, tb);
    const part = prismX([point(ia, ta), point(oa, ta), point(ob, tb), point(ib, tb)], m.x0, m.x1);
    if (part) white.push(part);
  }
  // web: fills below the arc up to just below the bore (overlaps the wall, never touches the rod)
  const zWeb = m.zc - m.ri - 0.05, w = Math.sqrt(Math.max(0, m.ro * m.ro - (m.ri + 0.05) ** 2));
  white.push(box(m.x0, Math.max(0, m.yc - w), HOLDER.plateT - 0.01, m.x1, m.yc + w, zWeb));
  white.push(...rodTestPoints(rod, plateH));
  return [plateW, Math.max(plateH, 2 * m.ro), m.zc + m.ro];
}
/**
 * Test sizes on the rod clip: 1, 2 or 3 dots at the back bottom left on the plate, below the bracket (freely visible there).
 * @param {{ points: number }} rod
 * @param {number} plateH
 * @returns {Shape[]}
 */
function rodTestPoints({ points }, plateH) {
  const { b, l, h, gap } = CLAMP_POINT;
  return Array.from({ length: points }, (_, i) => box(1 + i * gap, plateH - 1 - l, HOLDER.plateT - 0.01, 1 + i * gap + b, plateH - 1, HOLDER.plateT + h));
}
/**
 * Rod clip: check the diameter, play of the test size (A tight = default) and dimensions of the bracket.
 * @param {number} plateW
 * @param {{ d?: unknown, fitClass: string|null, test?: boolean }} choice test = test print (then dots 1/2/3 for A/B/C)
 * @returns {{ d: number, play: number, points: number, dims: ReturnType<typeof rodMass> }}
 * @throws {Error} (status 400) for a diameter outside the range or an unknown fit
 */
function rodPosition(plateW, { d, fitClass, test = false }) {
  const diameter = Number(d);
  if (!Number.isFinite(diameter) || diameter < ROD.d[0] || diameter > ROD.d[1]) throw new HttpError(400, `Stangendurchmesser: ${ROD.d[0]} bis ${ROD.d[1]} mm`);
  if (fitClass && !Object.hasOwn(CLAMP_PLAY, fitClass)) throw new HttpError(400, 'Passung: A, B oder C');
  const play = CLAMP_PLAY[fitClass || CLAMP_STANDARD];
  return { d: diameter, play, points: test && fitClass ? { A: 1, B: 2, C: 3 }[fitClass] : 0, dims: rodMass(diameter, play, plateW) };
}

/**
 * Position of the clamp in the plate (x from the left plate edge). Single clamp on the right strut: inner flush = left wall
 * (compartment side) at the plate edge; left strut: mirrored; centered: strut center = plate center. Double clamp: always centered.
 * @param {number} plateW label width
 * @param {{ struts: number, side: string, placement: string, fitClass: string|null }} choice
 * @returns {ClampPlacement}
 * @throws {Error} (status 400) for an unknown strut count, side, position or fit
 */
function clampPosition(plateW, { struts: strutCount, side: page, placement, fitClass }) {
  if (!STRUT_COUNT.includes(strutCount)) throw new HttpError(400, 'Klemme: über 1 oder 2 Streben');
  if (!STRUT_PAGES.includes(page)) throw new HttpError(400, 'Strebe: rechts oder links');
  if (!STRUT_LAYERS.includes(placement)) throw new HttpError(400, 'Lage des Schilds: bündig oder mittig');
  if (fitClass && !Object.hasOwn(CLAMP_PLAY, fitClass)) throw new HttpError(400, 'Passung: A, B oder C');
  const play = CLAMP_PLAY[fitClass || CLAMP_STANDARD], double = strutCount === 2, centered = double || placement === 'centered';
  const width = strutCount * CLAMP.strutWidth + 2 * play + 2 * CLAMP.wall;
  const x0 = centered ? (plateW - width) / 2 : page === 'right' ? 0 : plateW - width;
  const s0 = x0 + CLAMP.wall + play;
  const struts = Array.from({ length: strutCount }, (_, i) => [s0 + i * CLAMP.strutWidth, s0 + (i + 1) * CLAMP.strutWidth]);
  return { strutCount, side: double ? 'both' : page, placement: centered ? 'centered' : 'flush', play, x0, x1: x0 + width, inner0: x0 + CLAMP.wall,
    inner1: x0 + width - CLAMP.wall, struts, points: fitClass ? { A: 1, B: 2, C: 3 }[fitClass] : 0 };
}

/**
 * Dimensions of a label.
 * @typedef {object} HolderLayout
 * @property {string} mount
 * @property {boolean[][]} qr
 * @property {number} moduleSize
 * @property {string} label
 * @property {number} px pixel size of the lettering (0 = none)
 * @property {number} plateW
 * @property {number} plateT
 * @property {number} plateH
 * @property {number} baseH height of QR field and lettering
 * @property {number} qrSize
 * @property {ClipGeometry|null} clip
 * @property {ClampPlacement|null} clamp position of the rack clamp (filament rack only)
 * @property {ReturnType<typeof rodPosition>|null} rod diameter, play and bracket dimensions (rod clip only)
 * @property {boolean} withoutCode test print without QR code and lettering (rack clamp only)
 */
/**
 * Rack clamp in the plate, x from the left plate edge (mm): outer edges x0 … x1, inner sides of the walls inner0 … inner1,
 * struts struts, play per side, dots of the test size (0 = none).
 * @typedef {{ strutCount: number, side: string, placement: string, play: number, x0: number, x1: number, inner0: number, inner1: number,
 *   struts: number[][], points: number }} ClampPlacement
 */

/**
 * Plate height: QR field and lettering; clip-on clip at least as tall as the jaws, rack clamp at least as tall as the
 * walls – each with the NFC pocket next to it (clip-on clip below, rack clamp above).
 * @param {number} baseH
 * @param {ClipGeometry|null} clip
 * @param {boolean} strut rack clamp
 * @param {boolean} nfc
 * @param {{ dims: { ro: number }, points: number }|null} [rod] rod clip: bracket at the top of the plate, NFC pocket or test dots below
 * @returns {number}
 */
function holderHeight(baseH, clip, strut, nfc, rod = null) {
  const pocket = nfc ? 2 * NFC_POCKET.r : 0;
  if (rod) return Math.max(baseH, 2 * rod.dims.ro + (nfc ? pocket + 1.1 : 0) + (rod.points ? 3 : 0)); // test dots below the bracket
  if (clip) return Math.max(baseH, 2 * clip.jaw + clip.slot + 0.8 + (nfc ? pocket + 0.6 : 0));
  if (strut) return Math.max(baseH, CLAMP.height + (nfc ? pocket + NFC_EDGE + CLAMP.nfcGap : 0));
  return baseH;
}

/**
 * Dimensions of the plate (QR field, lettering size, height incl. clip jaws or clamp walls).
 * @param {{ url: string, text?: string, mount: string, nfc: boolean, thick: unknown, depth: unknown, magnetSize: [number, number]|null,
 *   choice: { struts: number, side: string, placement: string, fitClass: string|null, d?: unknown }, withoutCode?: boolean }} options
 *   withoutCode: test print of the rack clamp – plain plate without QR code and lettering, only as tall as the walls
 * @returns {HolderLayout}
 */
function holderLayout({ url, text, mount, nfc, thick, depth, magnetSize, choice, withoutCode = false }) {
  const plateW = mount === 'flat' || nfc ? WIDE_PLATE_W : HOLDER.plateW;
  // plate thickness: with a magnet so thick that 0.8 mm remain in front of the pocket
  const plateT = magnetSize ? Math.round((HOLDER.colorT + 0.8 + magnetSize[1] + 0.1) * 100) / 100 : HOLDER.plateT;
  const qr = qrMatrix(url);
  const cells = qr.length + 2 * HOLDER_QUIET;
  const moduleSize = plateW / cells;
  const label = withoutCode ? '' : fontText(text || '');
  const qrSize = cells * moduleSize;
  // lettering under the QR code, scaled to plate width (max. 0.8 mm per pixel, flat 1.2 mm)
  const px = label ? Math.min(mount === 'flat' ? 1.2 : 0.8, (plateW - 2 * HOLDER.margin) / labelWidthPixels(label)) : 0;
  const textH = label ? FONT_ROWS * px + HOLDER.margin : 0;
  const baseH = withoutCode ? 0 : qrSize + textH + (label ? HOLDER.margin : 0);
  const clip = mount === 'clip' ? clipGeometry(plateW, thick, depth) : null;
  const clamp = mount === 'strut' ? clampPosition(plateW, choice) : null;
  const rod = mount === 'rod' ? rodPosition(plateW, { ...choice, test: withoutCode }) : null;
  const plateH = holderHeight(baseH, clip, !!clamp, nfc, rod);
  return { mount, qr, moduleSize, label, px, plateW, plateT, plateH, baseH, qrSize, clip, clamp, rod, withoutCode };
}

/**
 * Parts of a slot holder (plate with QR code + fixing).
 * @param {{ url: string, text?: string, mount?: 'strut'|'handle'|'clip'|'flat'|'rod', nfc?: boolean, d?: number,
 *   thick?: number, depth?: number, fix?: 'adhesive'|'magnet'|'screw', magnet?: string, struts?: number, side?: string, placement?: string,
 *   fitClass?: string|null, withoutCode?: boolean }} options
 *   struts/side/placement/fitClass only for the rack clamp: over 1 or 2 struts, right or left strut, plate inside flush
 *   or centered (double clamp always centered), test size A/B/C with dots (without = default A without dots),
 *   withoutCode = test print with a plain plate without QR code and lettering (single color; rack clamp and rod clip);
 *   d = rod diameter for the rod clip (4–40 mm), fitClass the same A/B/C there
 * @returns {Parts}
 * @throws {Error} (status 400) for an impermissible magnet/NFC combination, strut count, side, position or fit
 */
export function holderParts({ url, text, mount = 'strut', nfc = false, thick = CLIP.stdThick, depth = CLIP.stdDepth, fix = 'adhesive', magnet = '8x2', struts = 1,
  side: page = 'right', placement = 'flush', fitClass = null, withoutCode = false, d = ROD.std }) {
  const magnetSize = holderMagnet({ mount, fix, magnet, nfc });
  const layout = holderLayout({ url, text, mount, nfc, thick, depth, magnetSize, choice: { struts: Number(struts), side: page, placement, fitClass, d },
    withoutCode: withoutCode && (mount === 'strut' || mount === 'rod') });
  const white = [], black = [];
  if (layout.withoutCode) white.push(box(0, 0, 0, layout.plateW, layout.plateH, HOLDER.colorT));
  else holderFaceLayer({ layout, white, black });
  white.push(...holderBacking(layout, magnetSize, nfc));
  let size;
  if (mount === 'flat') size = flatMount(layout, fix, white);
  else if (layout.clip) size = clipMount(layout, white);
  else if (mount === 'handle') size = handleMount(layout, white);
  else if (layout.rod) size = rodMount(layout, white);
  else size = strutMount(layout, white);
  const strut = layout.clamp ? { struts: layout.clamp.struts, clamp: layout.clamp } : {};
  return { white, black, size, modules: layout.qr.length, module: layout.moduleSize, ...strut };
}

/**
 * Slot holder as Bambu Studio 3MF: create the parts per holder (holderParts) and put them on one build plate via model3mf.
 * Object name: name, otherwise the slot number, otherwise "Halter n".
 * @param {Array<Record<string, any>>} items details as with holderParts, plus name (values from the request, checked there)
 * @param {{ title?: string, safe?: { x0: number, x1: number, y0: number, y1: number } }} [options]
 * @returns {Buffer}
 * @throws {HttpError} (status 400) for impermissible details of a holder or if not everything fits on the plate
 */
export function holder3mf(items, { title = 'Fach-Halter', safe } = {}) {
  const parts = items.map((it, i) => ({ name: it.name || it.text || `Halter ${i + 1}`,
    parts: holderParts(/** @type {Parameters<typeof holderParts>[0]} */ (it)) }));
  return model3mf(parts, { title, safe });
}
