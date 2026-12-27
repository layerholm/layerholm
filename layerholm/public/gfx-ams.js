'use strict';
/* Layerholm – AMS graphic, part 2: grid (units side by side), position of the strands, paths of the spools to the switch and to the nozzle
   and the whole drawing gfxAmsType. Part file of gfx.js (which draws the individual units). Loads after gfx.js. */
// Prefix: gfx (same as gfx.js; tools/global-names.mjs treats this file as a part file)

/* ---------- Grid: on a wide screen the units sit side by side (feedback 28.11.2026) ----------
   Each cell (one row from gfxAmsRows: an AMS with 4 slots, a large AMS or a pair of AMS HT) is first drawn stacked
   as before and then moved as a whole to its place in the grid. The places follow the nozzle:
   units of the left nozzle sit on the left, those of the right nozzle on the right (gfxAmsPlans), so that their lines do not
   cross. Each column has its strand on the side facing the print head; below the grid all strands run to the switch or
   into the print head, which sits in the middle. A single column (phone) is stacked, the right nozzle on top. */
const GFX_AMS_COL_GAP = 56;       // column gap: room for the strands in between
const GFX_AMS_GRID = { cellW: GFX_AMS_WIDTH, gapX: GFX_AMS_COL_GAP, gapY: GFX_AMS_ROW_GAP };
const GFX_AMS_TRUNK_DX = 16;      // strand this far beside the unit
const GFX_AMS_EDGE_PAD = 30;      // single column: room to the right of the unit for its strand
const GFX_AMS_MAX_SCALE = 1.6;    // the drawing never scales above 1.6x (otherwise a single AMS looks huge)
const GFX_AMS_HEAD_ROOM = 50;     // switch and top edge of the print head below the grid
const GFX_AMS_DIRECT_MARGIN = 8;  // strand enters the switch from above if it lies at least this far inside its width
const GFX_AMS_SW_HALF_H = 11;     // half height of the filament switch
const GFX_AMS_SW_HALF_W = 30;     // half width of the filament switch
const GFX_AMS_SW_DY = 14;         // middle of the switch below the grid
const GFX_AMS_HEAD_DY = 36;       // top edge of the print head below the middle of the switch
const GFX_AMS_NOZ_DX = 18;        // nozzles left and right of the middle of the head
const GFX_AMS_LANE = 4;           // two paths on one strand lie this far beside its middle
const GFX_AMS_LEVEL = 6;          // without switch: two paths branch off a strand this much higher or lower
const GFX_AMS_SW_LEVEL = 4;       // with switch: two paths meet the switch this much higher or lower
// Dimensions of the strands: cell width, column gap, position of the strand right or left of the column, room on the right for a single column, middle of the switch below the grid
const GFX_AMS_PATH = { cellW: GFX_AMS_WIDTH, gapX: GFX_AMS_COL_GAP, right: GFX_AMS_WIDTH + GFX_AMS_TRUNK_DX, left: -GFX_AMS_TRUNK_DX, pad: GFX_AMS_EDGE_PAD, swDy: GFX_AMS_SW_DY };
const GFX_AMS_NOZ_PAIR_H = 54;    // height below the print head with two nozzles (names) …
const GFX_AMS_NOZ_ONE_H = 40;     // … and with one nozzle
/**
 * Height needed below the switch/print head (nozzle names with two nozzles).
 * @param {boolean} two two nozzles
 * @returns {number}
 */
const gfxAmsHeadH = (two) => (two ? GFX_AMS_NOZ_PAIR_H : GFX_AMS_NOZ_ONE_H);

/**
 * Plan with fixed places: cell i sits in column colOf[i] and row rowOf[i]. split = number of columns of the left nozzle.
 * @typedef {{ cols: number, colOf: number[], rowOf: number[], split: number }} GfxAmsPlan
 */
/**
 * Distribute cells row by row over cols columns (plan without nozzles).
 * @param {number} n number of cells
 * @param {number} cols desired number of columns (at most as many as cells, at least 1)
 * @returns {GfxAmsPlan}
 */
function gfxAmsRowMajor(n, cols) {
  const c = Math.max(1, Math.min(Math.floor(cols) || 1, n));
  const idx = Array.from({ length: n }, (_, i) => i);
  return { cols: c, colOf: idx.map((i) => i % c), rowOf: idx.map((i) => Math.floor(i / c)), split: 0 };
}
/**
 * Put cells at fixed places; each grid row is as tall as its tallest cell.
 * @param {number[]} heights height of each cell
 * @param {GfxAmsPlan} plan
 * @param {GfxAmsGridMass} m dimensions
 * @returns {GfxAmsGridLayout}
 */
function gfxAmsGridPlaced(heights, plan, m) {
  /** @type {number[]} */
  const rowH = [];
  heights.forEach((h, i) => { rowH[plan.rowOf[i]] = Math.max(rowH[plan.rowOf[i]] || 0, h); });
  /** @type {number[]} */
  const rowY = [];
  let y = 0;
  rowH.forEach((h, r) => { rowY[r] = y; y += h + m.gapY; });
  const pos = heights.map((_, i) => ({ c: plan.colOf[i], r: plan.rowOf[i], x: plan.colOf[i] * (m.cellW + m.gapX), y: rowY[plan.rowOf[i]] }));
  return { cols: plan.cols, pos, w: plan.cols * m.cellW + (plan.cols - 1) * m.gapX, h: y };
}
/**
 * Cells row by row over the columns, each grid row as tall as its tallest cell.
 * @param {number[]} heights height of each cell
 * @param {number} cols desired number of columns (at most as many as cells, at least 1)
 * @param {GfxAmsGridMass} m dimensions
 * @returns {GfxAmsGridLayout}
 */
function gfxAmsGrid(heights, cols, m) {
  return gfxAmsGridPlaced(heights, gfxAmsRowMajor(heights.length, cols), m);
}
/**
 * Used only by tests.
 * Number of columns at which the drawing appears largest in the available space (capped at GFX_AMS_MAX_SCALE;
 * on a tie the smaller number of columns wins). Without a size given (phone) one column.
 * @param {number[]} heights height of each cell
 * @param {GfxAmsGridMass} m dimensions
 * @param {number} extraH height below the grid (switch, print head)
 * @param {GfxAmsFit|null|undefined} fit available space in screen points
 * @returns {number}
 */
function gfxAmsBestCols(heights, m, extraH, fit) {
  if (!fit || !(fit.w > 0) || !(fit.h > 0) || heights.length < 2) return 1;
  let best = 1, bestScale = 0;
  for (let c = 1; c <= heights.length; c++) {
    const g = gfxAmsGrid(heights, c, m);
    const scale = Math.min(fit.w / g.w, fit.h / (g.h + extraH), GFX_AMS_MAX_SCALE);
    if (scale > bestScale + 1e-6) { best = c; bestScale = scale; }
  }
  return best;
}
/**
 * Plans for the cells of one nozzle: columns of the left nozzle on the left, columns of the right nozzle on the right. Each column has only
 * cells of one nozzle; within a group the cells fill the rows from left to right.
 * @param {number[]} noz nozzle (1 left, 0 right) of each cell
 * @returns {GfxAmsPlan[]}
 */
function gfxAmsPlans(noz) {
  const groups = [1, 0].map((z) => noz.map((n, i) => (n === z ? i : -1)).filter((i) => i >= 0)).filter((g) => g.length);
  /** @type {GfxAmsPlan[]} */
  const plans = [gfxAmsPlanStack(noz)];
  const sizes = groups.map((g) => Array.from({ length: g.length }, (_, k) => k + 1));
  for (const c1 of sizes[0] || [1]) for (const c0 of groups.length > 1 ? sizes[1] : [0]) {
    const plan = { cols: c1 + c0, colOf: /** @type {number[]} */ ([]), rowOf: /** @type {number[]} */ ([]), split: groups.length > 1 ? c1 : 0 };
    groups.forEach((g, k) => g.forEach((cell, j) => {
      const width = k ? c0 : c1;
      plan.colOf[cell] = (k ? c1 : 0) + (j % width);
      plan.rowOf[cell] = Math.floor(j / width);
    }));
    plans.push(plan);
  }
  return plans;
}
/**
 * Plan with one column: everything stacked, the units of the right nozzle first (their path stays outside, without crossing).
 * @param {number[]} noz nozzle (1 left, 0 right) of each cell
 * @returns {GfxAmsPlan}
 */
function gfxAmsPlanStack(noz) {
  const order = noz.map((n, i) => i).sort((a, b) => noz[a] - noz[b] || a - b);
  const rowOf = /** @type {number[]} */ ([]);
  order.forEach((cell, r) => { rowOf[cell] = r; });
  return { cols: 1, colOf: noz.map(() => 0), rowOf, split: 0 };
}
/**
 * The plan with the largest display in the available space (capped at GFX_AMS_MAX_SCALE; on a tie the smaller
 * number of columns). Without a size given (phone) everything in one column.
 * @param {number[]} heights height of each cell
 * @param {number[]} noz nozzle (1 left, 0 right) of each cell
 * @param {number} extraH height below the grid (switch, print head)
 * @param {GfxAmsFit|null|undefined} fit available space in screen points
 * @param {GfxAmsGridMass} [m] dimensions of the grid
 * @returns {GfxAmsPlan}
 */
function gfxAmsBestPlan(heights, noz, extraH, fit, m = GFX_AMS_GRID) {
  const plans = gfxAmsPlans(noz);
  if (!fit || !(fit.w > 0) || !(fit.h > 0) || heights.length < 2) return plans[0];
  let best = plans[0], bestScale = 0;
  for (const plan of plans) {
    const g = gfxAmsGridPlaced(heights, plan, m);
    const scale = Math.min(fit.w / g.w, fit.h / (g.h + extraH), GFX_AMS_MAX_SCALE);
    if (scale > bestScale + 1e-6 || (Math.abs(scale - bestScale) <= 1e-6 && plan.cols < best.cols)) { best = plan; bestScale = scale; }
  }
  return best;
}
/**
 * Addition for the svg element in the grid: marker for style.css and a maximum width (not larger than GFX_AMS_MAX_SCALE).
 * @param {GfxAmsFit|null|undefined} fit
 * @param {number} w width of the drawing (viewBox)
 * @returns {string} attribute string
 */
const gfxAmsGridAttr = (fit, w) => (fit ? ` data-grid="1" data-css="max-width:${Math.round(w * GFX_AMS_MAX_SCALE)}px"` : '');

/**
 * Nozzle of a cell (1 left, 0 right): that of the first unit; with one nozzle always 0.
 * @param {LiveAmsBlock[]} row units of the cell
 * @param {boolean} two two nozzles
 * @returns {number}
 */
const gfxAmsCellNoz = (row, two) => (two && row[0].extruder === 1 ? 1 : 0);
/**
 * Draw all cells stacked (each into its own drawing state); the y position stays unique,
 * so that the pattern IDs of the spools (`…${y}_<slot>`) do not occur twice in the grid either.
 * @param {LiveAmsBlock[]} blocks
 * @param {GfxTrayData[]} tray all slots
 * @param {function(LiveAmsBlock): string} nozzleTxt nozzle text
 * @param {boolean} [byNozzle=false] two nozzles without switch (pairs only within one nozzle)
 * @returns {GfxAmsCell[]}
 */
function gfxAmsCells(blocks, tray, nozzleTxt, byNozzle = false) {
  let y = 0;
  return gfxAmsRows(blocks, byNozzle).map((row) => {
    /** @type {GfxAmsDraw} */
    const draw = { uid: 'am', W: GFX_AMS_WIDTH, parts: [], exits: [], loads: [] };
    let h = 0;
    const units = row.map((b, k) => gfxAmsUnitInfo(b, k, y, tray, nozzleTxt)), extra = gfxAmsRowExtra(units);
    units.forEach((u) => { u.extra = extra; h = Math.max(h, gfxAmsDrawUnit(draw, u) + extra); });
    const cell = { row, y, h, draw, shift: gfxAmsHeadShift(row) };
    y += h + GFX_AMS_ROW_GAP;
    return cell;
  });
}
/**
 * By this much the header row pushes the housing of a cell down: the drying line under the title
 * (AMS with several slots; AMS HT and external spool show the drying in the picture and have no second line).
 * @param {LiveAmsBlock[]} row units of the cell
 * @returns {number}
 */
const gfxAmsHeadShift = (row) => (row.some((b) => b.drying && b.trays.length > 1) ? GFX_AMS_DRYING_SHIFT : 0);
/** Side of a nozzle in words (the printer counts the right one as 0). @param {number} extruder 1 = left @returns {string} */
function gfxSideWord(extruder) { return extruder === 1 ? 'links' : 'rechts'; }

/**
 * Extra top spacing per cell so that the housings of a grid row line up (feedback 28.11.2026: drying
 * AMS units with a second header row sat lower than their neighbours). Each cell gets enough that its header rows are as tall
 * as the tallest of the grid row; the title then sits directly above the housing.
 * @param {number[]} shifts header-row offset per cell (gfxAmsHeadShift)
 * @param {number|GfxAmsPlan} cols columns (row by row) or a plan with fixed rows
 * @returns {number[]} extra per cell
 */
function gfxAmsHeadAlign(shifts, cols) {
  const plan = typeof cols === 'number' ? gfxAmsRowMajor(shifts.length, cols) : cols;
  return shifts.map((s, i) => Math.max(...shifts.filter((_, k) => plan.rowOf[k] === plan.rowOf[i])) - s);
}
/**
 * Grid with aligned housings: cells moved down by their extra (gfxAmsHeadAlign), row heights adjusted accordingly.
 * @param {GfxAmsCell[]} cells
 * @param {number|GfxAmsPlan} cols columns (row by row) or a plan with fixed places
 * @returns {GfxAmsGridLayout}
 */
function gfxAmsAlignedGrid(cells, cols) {
  const plan = typeof cols === 'number' ? gfxAmsRowMajor(cells.length, cols) : cols;
  const extra = gfxAmsHeadAlign(cells.map((c) => c.shift), plan);
  const grid = gfxAmsGridPlaced(cells.map((c, i) => c.h + extra[i]), plan, GFX_AMS_GRID);
  grid.pos.forEach((p, i) => { p.y += extra[i]; });
  return grid;
}
/**
 * Move cells to their place in the grid: SVG parts into a shifted group, move exits and loading paths along
 * and tag them with their column.
 * @param {GfxAmsCell[]} cells
 * @param {GfxAmsGridLayout} grid
 * @returns {GfxAmsDraw}
 */
function gfxAmsPlaceCells(cells, grid) {
  /** @type {LiveAmsBlock[][]} */
  const colBlocks = [];
  /** @type {GfxAmsDraw} */
  const draw = { uid: 'am', W: GFX_AMS_WIDTH, parts: [], exits: [], loads: [], colBlocks };
  cells.forEach((cell, i) => {
    const { c, x: dx } = grid.pos[i], dy = grid.pos[i].y - cell.y;
    const svg = cell.draw.parts.join('');
    draw.parts.push(dx || dy ? `<g transform="translate(${dx} ${dy})">${svg}</g>` : svg);
    for (const e of cell.draw.exits) draw.exits.push({ ...e, y: e.y + dy, x0: e.x0 + dx, x1: e.x1 + dx, c });
    for (const L of cell.draw.loads) draw.loads.push({ ...L, x: L.x + dx, y0: L.y0 + dy, yOut: L.yOut + dy, c });
    (colBlocks[c] = colBlocks[c] || []).push(...cell.row);
  });
  return draw;
}

/**
 * Position of strands, switch and print head below the grid (y = bottom edge of the last grid row). The print head sits in
 * the middle; each column puts its strand on the side facing the head (left of the middle to the right of the column, otherwise to its left).
 * Strands close to the middle enter the switch from above, the others from the side. Without a switch and with two
 * nozzles the head sits at the border between the columns of the left and the right nozzle (split).
 * @param {number} y
 * @param {boolean} two two nozzles
 * @param {boolean} sw filament switch present
 * @param {number} [cols=1] columns in the grid
 * @param {number} [split=0] number of columns of the left nozzle (only without switch, otherwise 0)
 * @param {typeof GFX_AMS_PATH} [m] dimensions of the strands
 * @returns {GfxPathGeo}
 */
function gfxAmsPathGeometry(y, two, sw, cols = 1, split = 0, m = GFX_AMS_PATH) {
  const P = m.cellW + m.gapX, SW = GFX_AMS_SW_HALF_W;
  const W = cols * m.cellW + (cols - 1) * m.gapX + (cols === 1 ? m.pad : 0);
  const CX = two && !sw && split > 0 && split < cols ? split * P - m.gapX / 2 : W / 2;
  const swY = y + m.swDy, headTop = swY + GFX_AMS_HEAD_DY;
  /** Strand lies right of its column (the column lies left of the head). @type {(c: number) => boolean} */
  const onRight = (c) => c * P + m.cellW / 2 <= CX;
  /** x of the strand of column c. @type {(c?: number) => number} */
  const TX = (c = 0) => c * P + (onRight(c) ? m.right : m.left);
  /** Strand lies left of the print head. @type {(c: number) => boolean} */
  const left = (c) => TX(c) < CX;
  return {
    TX, SW, CX, swY, headTop, W, onRight,
    nozX: (id) => (!two ? CX : id === 1 ? CX - GFX_AMS_NOZ_DX : CX + GFX_AMS_NOZ_DX),
    swIn: (c = 0) => (left(c) ? CX - SW : CX + SW),
    direct: (c = 0) => Math.abs(TX(c) - CX) <= SW - GFX_AMS_DIRECT_MARGIN,
    swTop: swY - GFX_AMS_SW_HALF_H,
  };
}
/**
 * Position of a path without switch on the strand of its column: if a column holds units of both nozzles (single column,
 * phone), the two strands lie side by side and that of the right nozzle branches off lower; otherwise there is only one strand.
 * @param {GfxPathGeo} g
 * @param {boolean} mixed the column has units of both nozzles
 * @param {number} ex nozzle
 * @param {number} [c=0] column
 * @returns {{ x: number, level: number }} x of the strand, height at which it turns toward the head
 */
function gfxAmsLane(g, mixed, ex, c = 0) {
  if (!mixed) return { x: g.TX(c), level: g.swY };
  const sign = ex === 0 ? 1 : -1;
  return { x: g.TX(c) + sign * GFX_AMS_LANE, level: g.swY + sign * GFX_AMS_LEVEL };
}
/**
 * Does the column have units of both nozzles? (only relevant with two nozzles without switch)
 * @param {GfxAmsDraw} draw after gfxAmsPlaceCells
 * @param {number} c column
 * @returns {boolean}
 */
const gfxAmsMixedCol = (draw, c) => new Set(draw.exits.filter((e) => (e.c || 0) === c).map((e) => e.ex || 0)).size > 1;
/**
 * grey lines: from each unit to the strand of its column (on the side facing the head), strand down, over the switch or per nozzle
 * directly into the head
 * @param {GfxPathGeo} g
 * @param {GfxAmsDraw} draw after gfxAmsPlaceCells (with colBlocks)
 * @param {GfxNozInfo[]} noz
 * @param {boolean} two two nozzles
 * @param {boolean} sw filament switch present
 * @returns {string[]} paths (value of d)
 */
function gfxAmsPipes(g, draw, noz, two, sw) {
  const pipes = [];
  (draw.colBlocks || []).forEach((_, c) => {
    const mine = draw.exits.filter((e) => (e.c || 0) === c);
    if (!mine.length) return;
    const mixed = two && !sw && gfxAmsMixedCol(draw, c);
    for (const ex of new Set(mine.map((e) => (two ? e.ex || 0 : 0)))) {
      const mineEx = sw || !two ? mine : mine.filter((e) => (e.ex || 0) === ex);
      const lane = gfxAmsLane(g, mixed, ex, c), top = Math.min(...mineEx.map((e) => e.y));
      for (const e of mineEx) pipes.push(`M${g.onRight(c) ? e.x0 : e.x1} ${e.y} H${sw ? g.TX(c) : lane.x}`);
      if (sw) pipes.push(`M${g.TX(c)} ${top} ${g.direct(c) ? `V${g.swTop}` : `V${g.swY} H${g.swIn(c)}`}`);
      else pipes.push(`M${lane.x} ${top} V${lane.level} H${g.nozX(ex)} V${g.headTop}`);
      if (sw || !two) break;
    }
  });
  if (sw) for (const z of noz) pipes.push(`M${g.nozX(z.id)} ${g.swY + GFX_AMS_SW_HALF_H} V${g.headTop}`);
  return pipes;
}
/**
 * Split a path of M/V/H into segments.
 * @param {string} d
 * @returns {{ h: boolean, a: number[], b: number[] }[]}
 */
function gfxAmsSegments(d) {
  const out = [];
  let x = 0, y = 0;
  for (const t of d.match(/[MVH]-?[\d.]+(?: -?[\d.]+)?/g) || []) {
    const v = t.slice(1).trim().split(/\s+/).map(Number), from = [x, y];
    if (t[0] === 'M') { [x, y] = v; continue; }
    if (t[0] === 'V') y = v[0]; else x = v[0];
    out.push({ h: from[1] === y, a: from, b: [x, y] });
  }
  return out;
}
/**
 * Crossings (vertical over horizontal, without touching at the ends) and length over which paths run side by side
 * on the same line, between two polylines.
 * @param {ReturnType<typeof gfxAmsSegments>} p
 * @param {ReturnType<typeof gfxAmsSegments>} q
 * @returns {{ cross: number, overlap: number }}
 */
function gfxAmsConflicts(p, q) {
  let cross = 0, overlap = 0;
  for (const s of p) for (const t of q) {
    if (s.h === t.h) overlap += gfxAmsOverlap(s, t);
    else cross += gfxAmsCrosses(s.h ? s : t, s.h ? t : s) ? 1 : 0;
  }
  return { cross, overlap };
}
/**
 * Does the vertical segment v cross the horizontal h (truly, without touching at the ends)?
 * @param {{ a: number[], b: number[] }} h
 * @param {{ a: number[], b: number[] }} v
 * @returns {boolean}
 */
function gfxAmsCrosses(h, v) {
  /** does x lie strictly between a and b? @type {(x: number, a: number, b: number) => boolean} */
  const between = (x, a, b) => x > Math.min(a, b) && x < Math.max(a, b);
  return between(v.a[0], h.a[0], h.b[0]) && between(h.a[1], v.a[1], v.b[1]);
}
/**
 * Length over which two segments of the same direction lie side by side on the same line.
 * @param {{ h: boolean, a: number[], b: number[] }} s
 * @param {{ a: number[], b: number[] }} t
 * @returns {number}
 */
function gfxAmsOverlap(s, t) {
  const k = s.h ? 1 : 0, o = s.h ? 0 : 1;
  if (s.a[k] !== t.a[k]) return 0;
  const lo = Math.max(Math.min(s.a[o], s.b[o]), Math.min(t.a[o], t.b[o])), hi = Math.min(Math.max(s.a[o], s.b[o]), Math.max(t.a[o], t.b[o]));
  return Math.max(0, hi - lo);
}
/**
 * Path of a loaded spool to the nozzle via the switch; dx and dy shift it on the strand and before the switch.
 * @param {GfxPathGeo} g
 * @param {GfxAmsLoadPath} L loaded spool
 * @param {number} dx offset beside the middle of the strand
 * @param {number} dy offset of the height at which the path arrives at the switch
 * @returns {string} SVG path
 */
function gfxAmsFlowViaSwitch(g, L, dx, dy) {
  const c = L.c || 0, tx = g.TX(c) + dx;
  const rein = g.direct(c) ? `V${g.swTop}` : `V${g.swY + dy} H${g.swIn(c)}`;
  return `M${L.x} ${L.y0} V${L.yOut} H${tx} ${rein} M${g.nozX(L.ex)} ${g.swY + GFX_AMS_SW_HALF_H} V${g.headTop}`;
}
/**
 * Lay paths with switch: the lowest first; each further one takes the offset (on the strand and before the switch) at which it
 * crosses or overlaps no path already laid (and stays as short and close to the middle as possible).
 * @param {GfxPathGeo} g
 * @param {GfxAmsLoadPath[]} loads
 * @param {string[]} grey grey lines (paths)
 * @returns {string[]} paths in the order of loads
 */
function gfxAmsRoutesViaSwitch(g, loads, grey) {
  const offsets = [0, -GFX_AMS_LANE, GFX_AMS_LANE], levels = [0, -GFX_AMS_SW_LEVEL, GFX_AMS_SW_LEVEL];
  const base = grey.map((d) => gfxAmsSegments(d));
  /** @type {string[]} */
  const out = [];
  /** @type {ReturnType<typeof gfxAmsSegments>[]} */
  const placed = [];
  loads.map((L, i) => i).sort((a, b) => loads[b].yOut - loads[a].yOut).forEach((i) => {
    let best = '', bestCost = Infinity;
    for (const dx of offsets) for (const dy of levels) {
      const d = gfxAmsFlowViaSwitch(g, loads[i], dx, dy), segs = gfxAmsSegments(d);
      const mine = placed.reduce((s, o) => { const k = gfxAmsConflicts(segs, o); return { cross: s.cross + k.cross, overlap: s.overlap + k.overlap }; }, { cross: 0, overlap: 0 });
      const greyCross = base.reduce((n, o) => n + gfxAmsConflicts(segs, o).cross, 0);
      const cost = mine.cross * 1e4 + greyCross * 100 + mine.overlap * 2 + Math.abs(dx) + Math.abs(dy);
      if (cost < bestCost) { best = d; bestCost = cost; }
    }
    out[i] = best;
    placed.push(gfxAmsSegments(best));
  });
  return out;
}
/**
 * coloured paths of the loaded spools into their nozzle (visibly running while filament is being fed)
 * @param {GfxPathGeo} g
 * @param {GfxAmsDraw} draw
 * @param {boolean} sw filament switch present
 * @param {string[]} [grey=[]] grey lines (paths), so that the paths with switch avoid them
 * @param {boolean} [two=false] two nozzles
 * @returns {string[]} SVG paths
 */
function gfxAmsFlows(g, draw, sw, grey = [], two = false) {
  const paths = sw ? gfxAmsRoutesViaSwitch(g, draw.loads, grey) : draw.loads.map((L) => {
    const c = L.c || 0, lane = gfxAmsLane(g, two && gfxAmsMixedCol(draw, c), L.ex, c);
    return `M${L.x} ${L.y0} V${L.yOut} H${lane.x} V${lane.level} H${g.nozX(L.ex)} V${g.headTop}`;
  });
  return draw.loads.map((L, i) => `<path d="${paths[i]}" class="lv-flow${L.run ? ' run' : ''}" data-css="stroke:${cssCol(String(L.col).slice(0, 7))}"/>`);
}
/**
 * Switch (only with two nozzles with switch) and print head with the nozzles
 * @param {GfxPathGeo} g
 * @param {GfxNozInfo[]} noz
 * @param {boolean} two two nozzles
 * @param {boolean} sw filament switch present
 * @returns {string[]} SVG parts
 */
function gfxAmsHead(g, noz, two, sw) {
  const { CX, SW, swY, headTop } = g;
  const head = [...(sw ? [`<rect x="${CX - SW}" y="${swY - 11}" width="${2 * SW}" height="22" rx="5" class="lv-switch"><title>Filamentweiche</title></rect>`,
    `<path d="M${CX - 9} ${swY - 3} h18 m-4 -4 l4 4 l-4 4 M${CX + 9} ${swY + 4} h-18 m4 -4 l-4 4 l4 4" class="lv-switch-ico"/>`] : []),
    `<rect x="${CX - 42}" y="${headTop}" width="84" height="34" rx="7" class="lv-head"><title>Druckkopf</title></rect>`];
  for (const z of noz) {
    head.push(`<circle cx="${g.nozX(z.id)}" cy="${headTop + 17}" r="8" class="lv-noz${z.on ? ' on' : ''}" data-css="fill:${cssCol(z.col)}"/>`);
    if (two) head.push(`<text x="${g.nozX(z.id)}" y="${headTop + 48}" text-anchor="middle" class="lv-muted">${gfxSideWord(z.id)}</text>`);
  }
  return head;
}

/** AMS units with their spools and the filament path into the print head as SVG; with a size given (PC, tablet landscape)
 *    the units stand side by side in the grid (those of the left nozzle on the left, those of the right on the right), without (phone) stacked.
 * @param {LiveAmsBlock[]} blocks units from lvLiveAmsHtml (with .trays, .appU, .drying …)
 * @param {GfxTrayData[]} tray slots: { b, i, t, col, pct, run, warn, pTxt, gTxt, zid }
 * @param {function(LiveAmsBlock): string} nozzleTxt addition to the title (at which nozzle the unit hangs)
 * @param {GfxNozInfo[]} noz nozzles with loaded colour
 * @param {boolean} [sw=true] filament switch present (only with two nozzles)
 * @param {GfxAmsFit|null} [fit=null] available space in screen points (determines the number of columns)
 * @returns {string} SVG
 */
function gfxAmsType(blocks, tray, nozzleTxt, noz, sw = true, fit = null) {
  noz = noz && noz.length ? noz : [{ id: 0, col: 'none', on: false }];
  const two = noz.length > 1;
  if (!two) sw = false; // one nozzle: no switch, the strand goes straight into the head
  const cells = gfxAmsCells(blocks, tray, nozzleTxt, two && !sw);
  const plan = gfxAmsBestPlan(cells.map((c) => c.h), cells.map((c) => gfxAmsCellNoz(c.row, two)), GFX_AMS_HEAD_ROOM + gfxAmsHeadH(two), fit);
  const grid = gfxAmsAlignedGrid(cells, plan);
  const draw = gfxAmsPlaceCells(cells, grid);
  const g = gfxAmsPathGeometry(grid.h, two, sw, grid.cols, plan.split);
  const grey = gfxAmsPipes(g, draw, noz, two, sw);
  const layers = `${draw.parts.join('')}<g class="lv-pipe" pointer-events="none">${grey.map((d) => `<path d="${d}"/>`).join('')}</g><g pointer-events="none">${
    gfxAmsFlows(g, draw, sw, grey, two).join('')}</g>${gfxAmsHead(g, noz, two, sw).join('')}`;
  return `<svg class="lv-svg ams-svg"${gfxAmsGridAttr(fit, g.W)} viewBox="0 0 ${g.W} ${g.headTop + gfxAmsHeadH(two)}" role="img" aria-label="${terms('Mehrfarb-Einheit')} und
  Druckkopf">
    <defs><linearGradient id="${draw.uid}-cyl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".28"/>` +
      `<stop offset=".22" stop-color="#fff" stop-opacity=".16"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/>` +
        `<stop offset="1" stop-color="#000" stop-opacity=".38"/></linearGradient></defs>
    ${layers}</svg>`;
}

/* ---------- External spools: no housing, each on its own holder (H2 series: one spool per nozzle) ---------- */
/** Dimensions of a holder, from the top edge (y), the middle of the spool (x, cy) and its radius */
const GFX_EXT = { x: 85, cy: 88, r: 58, titleX: 4, titleY: 13, titleGap: 8, poleW: 8, poleTop: 22, poleMore: 70, footW: 80, footH: 10, footDy: 20,
  label: 112, hitTop: 20, hitW: 112, hitBottom: 96, pipeX: 46, pipeTop: 88, pipeEnd: 142, height: 150 };
/**
 * Pole and foot of a holder.
 * @param {number} x middle of the spool
 * @param {number} y top edge of the unit
 * @returns {string} SVG
 */
function gfxAmsHolder(x, y) {
  const m = GFX_EXT;
  return `<rect x="${x - m.poleW / 2}" y="${y + m.poleTop}" width="${m.poleW}" height="${m.r + m.poleMore}" rx="3" fill="#5b6066"/>` +
    `<rect x="${x - m.footW / 2}" y="${y + m.cy + m.r + m.footDy}" width="${m.footW}" height="${m.footH}" rx="4" fill="#3a3f45"/>`;
}
/**
 * Draw external spools.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawExternal(draw, u) {
  const { b, k, y, xo, ts } = u, { parts } = draw, m = GFX_EXT;
  const cy = y + m.cy, top = cy + m.pipeTop, exitY = cy + m.pipeEnd + u.extra;
  const nz = u.nz.replace('→ Düse ', '→ '), width = Math.max(1, ts.length) * GFX_AMS_PAIR_OFFSET - m.titleGap;
  parts.push(`<text x="${xo + m.titleX}" y="${y + m.titleY}" class="lv-title"><title>${esc(u.title + u.nz)}</title>` +
    `${esc(gfxAmsClip(u.title, width, nz))}<tspan class="lv-muted">${nz}</tspan></text>`);
  /** Middle of spool i. @type {(i: number) => number} */
  const xOf = (i) => xo + m.x + i * GFX_AMS_PAIR_OFFSET;
  ts.forEach((d, i) => {
    const x = xOf(i), ox = x + m.pipeX;
    parts.push(gfxAmsHolder(x, y), gfxAmsSpool(draw.uid, x, cy, m.r, d.t.empty ? null : d.col, d.pct, d.run, `${y}_e${k}${i || ''}`), gfxAmsLabel(d, x, cy + m.label));
    if (b.appU) parts.push(gfxAmsHit(b, d, x - m.hitW / 2, y + m.hitTop, m.hitW, m.cy + m.hitBottom - m.hitTop));
    parts.push(`<path d="M${ox} ${top} V${exitY}" class="lv-pipe"/>`);
    gfxAmsLoad(draw, d, ox, top, exitY);
  });
  draw.exits.push({ y: exitY, x0: xOf(0) + m.pipeX, x1: xOf(Math.max(0, ts.length - 1)) + m.pipeX, ex: b.extruder });
  return m.cy + m.height;
}
