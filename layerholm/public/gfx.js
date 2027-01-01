'use strict';
/* Layerholm – graphics for "AMS & printers": printer (H2C style) from the front with a clear door, moving print head,
   lowering bed and an emoji that builds up layer by layer; AMS 2 Pro / AMS HT with the real spools.
   Own drawings (no manufacturer images). Switch: Settings › Appearance. */
// Prefix: gfx (graphics) – global names in this file start with gfx… or GFX_… (tools/global-names.mjs checks this)

/**
 * Data for the printer graphic (printerTypeH2, gfxPrintObj)
 * @typedef {object} GfxPrinterOpts
 * @property {string} [plateCol]  color of the build plate
 * @property {PrNozzle[]} [nozzles]  nozzles according to the printer
 * @property {PrKindState['trayOf']} [trayOf]  loaded tray of a nozzle (method, see PrNozzle in printer-drawings.js)
 * @property {boolean} [printing]
 * @property {boolean} [paused]
 * @property {boolean} [finished]
 * @property {boolean} [heats]  the chamber is being heated: show the waves (printerType)
 * @property {number} [pct]  progress in %
 * @property {Array<[number, string]>|null} [colorLog]  color gradient [[from %, color], …]
 * @property {string} objCol  color of the printed object
 * @property {string} [model]  e.g. „H2C“
 */
/**
 * drawn print object with dimensions
 * @typedef {{ svg: string, ow: number, oh: number, vis: number, shown: number, p: number }} GfxPrintObj
 */
/**
 * a tray for the AMS graphic (from ams-graphic.js, gfx.trayData)
 * @typedef {object} GfxTrayData
 * @property {LiveAmsBlock} b  unit
 * @property {number} i  index of the tray in the unit
 * @property {LiveTray} t  slot according to the printer
 * @property {string} col  filament color
 * @property {string} [paint] all colors of the roll (spoolPaint)
 * @property {number|null} pct  fill level in %
 * @property {boolean} run  spool is currently running
 * @property {string} [warn]  warning (deviation app ↔ printer)
 * @property {string} pTxt  fill level text
 * @property {string} gTxt  grams text
 * @property {number|null} zid  nozzle the spool is loaded into
 */
/**
 * Outlet of a unit (horizontal to the strand): x0 to x1 is the collector line, ex the nozzle of the unit, c the column in the grid (missing = 0)
 * @typedef {{ y: number, x0: number, x1: number, ex?: number, c?: number }} GfxAmsExit
 */
/**
 * Path of a loaded spool
 * @typedef {{ x: number, y0: number, yOut: number, ex: number, col: string, run: boolean, c?: number }} GfxAmsLoadPath
 */
/**
 * Drawing state of the AMS graphic; colBlocks = units per grid column (only after gfxAmsPlaceCells)
 * @typedef {{ uid: string, W: number, parts: string[], exits: GfxAmsExit[], loads: GfxAmsLoadPath[], colBlocks?: LiveAmsBlock[][] }} GfxAmsDraw
 */
/**
 * Details of a unit while drawing (gfxAmsUnitInfo)
 * @typedef {object} GfxAmsUnit
 * @property {LiveAmsBlock} b  unit
 * @property {number} k  position in the row
 * @property {number} y  top edge of the row
 * @property {number} xo  x offset
 * @property {string} title
 * @property {string} left  remaining drying time
 * @property {string} hum  humidity text
 * @property {GfxTrayData[]} ts  trays of this unit
 * @property {string} nz  nozzle text
 * @property {number} extra  extra height of the labeling (further lines below the trays, same for all units of the cell)
 */
/**
 * Nozzle with loaded color
 * @typedef {{ id: number, col: string, on: boolean }} GfxNozInfo
 */
/**
 * Position of a spool in the AMS lite
 * @typedef {{ x: number, c: number, r: number, back?: boolean }} GfxLitePos
 */
/**
 * Position of the spools in the large AMS
 * @typedef {object} GfxBigLayout
 * @property {number} step
 * @property {function(number): number} xF  x center front row
 * @property {function(number): number} xB  x center rear row
 * @property {number} cyB
 * @property {number} cyF
 * @property {number} RB
 * @property {number} RF
 */
/**
 * Position of strands, switch and print head; c = column in the grid (each column has its own strand on the side facing the head)
 * @typedef {object} GfxPathGeo
 * @property {function(number=): number} TX  x of the strand of a column
 * @property {number} SW  half width of the switch
 * @property {number} CX  center of the print head
 * @property {number} swY  center of the switch
 * @property {number} headTop
 * @property {number} W  width of the drawing
 * @property {function(number): boolean} onRight  strand lies to the right of its column
 * @property {function(number): number} nozX
 * @property {function(number=): number} swIn  x at which the strand of a column enters the switch (left or right)
 * @property {function(number=): boolean} direct  strand lies above the switch and enters from above (without a side jump)
 * @property {number} swTop  top edge of the switch
 */
/**
 * Dimensions of the grid: width of a cell, spacing of the columns and rows
 * @typedef {{ cellW: number, gapX: number, gapY: number }} GfxAmsGridMass
 */
/**
 * available space for the drawing in screen points (null = phone: everything stacked)
 * @typedef {{ w: number, h: number }} GfxAmsFit
 */
/**
 * Position of a cell in the grid
 * @typedef {{ c: number, r: number, x: number, y: number }} GfxAmsGridPos
 */
/**
 * finished grid: column count, position of each cell, total width and height
 * @typedef {{ cols: number, pos: GfxAmsGridPos[], w: number, h: number, split?: number }} GfxAmsGridLayout
 */
/**
 * a cell of the drawing (one row from gfxAmsRows), initially drawn stacked at y
 * (shift = offset of the housing caused by the header rows, gfxAmsHeadShift)
 * @typedef {{ row: LiveAmsBlock[], y: number, h: number, draw: GfxAmsDraw, shift: number }} GfxAmsCell
 */

/** Whether the drawn graphics are on (the "classic" setting turns them off). @returns {boolean} */
const gfxOn = () => ((state.settings && state.settings.ui) || {}).gfx !== 'classic';
/**
 * Emoji or custom graphic (key "img:<version>")
 * @returns {string} emoji or „img:<version>“
 */
const gfxEmoji = () => {
  const u = (state.settings && state.settings.ui) || {};
  return u.use_img && u.emoji_img ? `img:${u.emoji_img}` : u.emoji || '🐸';
};
// load the custom graphic once; until it is there, the animation shows a block in filament color
let gfxCustomImg = null; // { key, img }
/** Loads the custom graphic from the settings once into gfxCustomImg. @returns {void} */
function gfxLoadCustomImage() {
  const u = (state.settings && state.settings.ui) || {};
  if (!(u.use_img && u.emoji_img)) return;
  const key = `img:${u.emoji_img}`;
  if (gfxCustomImg && gfxCustomImg.key === key) return;
  gfxCustomImg = { key, img: null };
  const im = new Image();
  im.onload = () => { if (gfxCustomImg && gfxCustomImg.key === key) gfxCustomImg.img = im; };
  im.src = `/api/ui/image?v=${u.emoji_img}`;
}
/** Whether the emoji is shown in original colors instead of filament color. @returns {boolean} */
const gfxEmojiOriginal = () => ((state.settings && state.settings.ui) || {}).emoji_color === 'original';

/* ---------- Emoji as image: tightly cropped, optionally in filament color, with fine print layers ---------- */
const gfxEmojiBase = new Map(); // Emoji → { canvas, w, h }
const gfxEmojiTinted = new Map(); // emoji|color → data URL
const GFX_EMOJI_FONT_PX = 150;                               // font size when drawing the emoji
const GFX_EMOJI_CANVAS_PX = Math.round(GFX_EMOJI_FONT_PX * 1.7); // canvas with margin so nothing is cut off
const GFX_EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
const GFX_ALPHA_MIN = 8;        // from this opacity a pixel counts as part of the emoji (ignore anti-aliasing)
const GFX_LAYER_COUNT = 60;     // this many visible print layers over the height
const GFX_LAYER_SHADE = 0.82;   // layer line slightly darker

/**
 * Paint emoji or custom graphic centered onto a large canvas
 * @param {string} e Emoji
 * @param {boolean} isImg own graphic instead of emoji
 * @returns {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D }}
 */
function gfxDrawEmojiCanvas(e, isImg) {
  const fontPx = GFX_EMOJI_FONT_PX, size = GFX_EMOJI_CANVAS_PX;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (isImg) {
    // fit the custom graphic centered (same size as an emoji)
    const im = gfxCustomImg.img, k = Math.min((fontPx * 1.5) / im.width, (fontPx * 1.5) / im.height);
    ctx.drawImage(im, (size - im.width * k) / 2, (size - im.height * k) / 2, im.width * k, im.height * k);
    return { canvas, ctx };
  }
  ctx.font = `${fontPx}px ${GFX_EMOJI_FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(e, size / 2, size / 2);
  return { canvas, ctx };
}
/**
 * Extend the rectangle around the opaque pixels of one image row.
 * @param {Uint8ClampedArray} data  RGBA
 * @param {number} size  edge length of the square image
 * @param {number} y
 * @param {{ x0: number, y0: number, x1: number, y1: number }} box  is adjusted
 * @returns {void}
 */
function gfxGrowRow(data, size, y, box) {
  for (let x = 0; x < size; x++) {
    if (data[(y * size + x) * 4 + 3] <= GFX_ALPHA_MIN) continue;
    if (x < box.x0) box.x0 = x;
    if (x > box.x1) box.x1 = x;
    if (y < box.y0) box.y0 = y;
    if (y > box.y1) box.y1 = y;
  }
}
/**
 * smallest rectangle around all opaque pixels; x1 < 0 = nothing drawn
 * @param {Uint8ClampedArray} data RGBA data
 * @param {number} size edge length of the square image
 * @returns {{ x0: number, y0: number, x1: number, y1: number }}
 */
function gfxOpaqueBounds(data, size) {
  const box = { x0: size, y0: size, x1: -1, y1: -1 };
  for (let y = 0; y < size; y++) gfxGrowRow(data, size, y, box);
  return box;
}
/** Emoji (or "img:<version>") as a tightly cropped image; null while the graphic loads or the font cannot render the emoji.
 * @param {string} e
 * @returns {{canvas: HTMLCanvasElement, w: number, h: number} | null} */
function gfxEmojiBitmap(e) {
  if (gfxEmojiBase.has(e)) return gfxEmojiBase.get(e);
  const isImg = e.startsWith('img:');
  if (isImg && !(gfxCustomImg && gfxCustomImg.key === e && gfxCustomImg.img)) { gfxLoadCustomImage(); return null; }
  const size = GFX_EMOJI_CANVAS_PX;
  const { canvas, ctx } = gfxDrawEmojiCanvas(e, isImg);
  // crop the margins so the emoji stands exactly on the bed and is fully visible at 100 %
  const { x0, y0, x1, y1 } = gfxOpaqueBounds(ctx.getImageData(0, 0, size, size).data, size);
  let out = null; // font cannot render the emoji → small block
  if (x1 >= 0) {
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const cropped = document.createElement('canvas');
    cropped.width = w;
    cropped.height = h;
    cropped.getContext('2d').drawImage(canvas, x0, y0, w, h, 0, 0, w, h);
    out = { canvas: cropped, w, h };
  }
  gfxEmojiBase.set(e, out);
  return out;
}
/**
 * color one pixel (index k in the RGBA data) and darken it for layer lines
 * @param {Uint8ClampedArray} d RGBA data (is modified)
 * @param {number} k index of the pixel
 * @param {number[]|null} rgb filament color [r, g, b] or null for original color
 * @param {number} shade darkening (1 = none)
 * @returns {void}
 */
function gfxTintPixel(d, k, rgb, shade) {
  if (!d[k + 3]) return;
  if (!rgb) {
    d[k] *= shade;
    d[k + 1] *= shade;
    d[k + 2] *= shade;
    return;
  }
  // brightness of the original emoji as shading, color from the filament
  const lum = (0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]) / 255;
  const f = (0.38 + 0.8 * lum) * shade;
  d[k] = Math.min(255, rgb[0] * f);
  d[k + 1] = Math.min(255, rgb[1] * f);
  d[k + 2] = Math.min(255, rgb[2] * f);
}
/** Emoji in filament color (or original color without color) with fine print layers as a data URL, cached.
 * @param {string} e
 * @param {string|null} color '#rrggbb…'
 * @returns {string|null} */
function gfxEmojiUrl(e, color) {
  const key = `${e}|${color || ''}`;
  if (gfxEmojiTinted.has(key)) return gfxEmojiTinted.get(key);
  const b = gfxEmojiBitmap(e);
  if (!b) return null;
  const canvas = document.createElement('canvas');
  canvas.width = b.w;
  canvas.height = b.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(b.canvas, 0, 0);
  const img = ctx.getImageData(0, 0, b.w, b.h);
  const rgb = color && /^#[0-9a-f]{6}/i.test(color) ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : null;
  const layer = Math.max(2, Math.round(b.h / GFX_LAYER_COUNT));
  for (let y = 0; y < b.h; y++) {
    const shade = (y % layer === 0) ? GFX_LAYER_SHADE : 1;
    for (let x = 0; x < b.w; x++) gfxTintPixel(img.data, (y * b.w + x) * 4, rgb, shade);
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL('image/png');
  gfxEmojiTinted.set(key, url);
  return url;
}

/**
 * Color sections of the print: [[from %, to %, color], …] from the server's color progression
 * @param {Array<[number, string]>|null} log color gradient [[from %, color], …]
 * @param {number} pct progress in %
 * @param {string} fallback color without gradient
 * @returns {Array<[number, number, string]>} [[from %, to %, color], …]
 */
function gfxColorBands(log, pct, fallback) {
  /** @type {Array<[number, string]>} */
  const L = Array.isArray(log) && log.length ? log.filter((x) => Array.isArray(x) && x[1]) : [[0, fallback]];
  /** @type {Array<[number, number, string]>} */
  const out = [];
  for (let i = 0; i < L.length; i++) {
    const a = i === 0 ? 0 : Math.max(0, Math.min(100, L[i][0]));
    const b = i + 1 < L.length ? Math.max(a, Math.min(100, L[i + 1][0])) : 100;
    if (b > a || i === L.length - 1) out.push([a, b, L[i][1]]);
  }
  return out.length ? out : [[0, 100, fallback]];
}

/* ---------- Printer from the front ---------- */
/**
 * Print object (emoji, layer by layer in the filament colors) at height "base", centered at cx, at most H high
 * @param {string} uid prefix of the SVG identifiers
 * @param {GfxPrinterOpts} o
 * @param {number} base bottom edge (y)
 * @param {number} cx center (x)
 * @param {number} H maximum height
 * @param {number} [maxW=128] maximum width
 * @returns {GfxPrintObj}
 */
function gfxPrintObj(uid, o, base, cx, H, maxW = 128) {
  const p = Math.max(0, Math.min(100, o.pct || 0)) / 100;
  const shown = o.printing || o.paused ? p : o.finished ? 1 : 0;
  const e = gfxEmoji();
  const bm = gfxEmojiBitmap(e);
  const asp = bm ? bm.w / bm.h : 1;
  const ow = Math.min(maxW, H * asp), oh = ow / asp;
  const ox = cx - ow / 2, oy = base - oh;
  const vis = oh * shown;
  const svg = shown > 0 ? gfxPrintObjLayersSvg(uid, o, e, { ox, oy, ow, oh, base, vis }) : '';
  return { svg, ow, oh, vis, shown, p };
}
/**
 * Already printed part of the print object: per color section one colored emoji (or a rectangle), cut off
 * at the bottom to the printed height.
 * @param {string} uid prefix of the SVG identifiers
 * @param {GfxPrinterOpts} o
 * @param {string} e Emoji
 * @param {{ ox: number, oy: number, ow: number, oh: number, base: number, vis: number }} box position and size
 * @returns {string} SVG
 */
function gfxPrintObjLayersSvg(uid, o, e, { ox, oy, ow, oh, base, vis }) {
  /** @type {Array<[number, number, string|null]>} (null = emoji in original colors) */ const bands = gfxEmojiOriginal() ? [[0, 100, null]] : gfxColorBands(o.colorLog, o.pct,
    o.objCol);
  let svg = `<clipPath id="${uid}-c"><rect x="${ox - 2}" y="${(base - vis).toFixed(1)}" width="${ow + 4}" height="${(vis + 1).toFixed(
    1)}"/></clipPath><g clip-path="url(#${uid}-c)">`;
  bands.forEach(([a, b, col], i) => {
    const url = gfxEmojiUrl(e, col);
    const y1 = base - (oh * a) / 100, y0 = base - (oh * b) / 100;
    svg += url
      ? `<clipPath id="${uid}-b${i}"><rect x="${ox - 2}" y="${(y0 - (i === bands.length - 1 ? 2 : 0)).toFixed(1)}" width="${ow + 4}" height="${(y1 - y0 + 0.6 + (
        i === bands.length - 1 ? 2 : 0)).toFixed(1)}"/></clipPath>
          <image href="${url}" x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${ow.toFixed(1)}" height="${oh.toFixed(
            1)}" clip-path="url(#${uid}-b${i})" preserveAspectRatio="none"/>`
      : `<rect x="${ox}" y="${y0}" width="${ow}" height="${y1 - y0}" rx="3" fill="${col || o.objCol}" clip-path="url(#${uid}-c)"/>`;
  });
  return svg + '</g>';
}
/**
 * Nozzles of the H2 print head (one or two) with the loaded filament color; they glow while printing
 * @param {GfxPrinterOpts} o
 * @returns {string} SVG
 */
function gfxH2Nozzles(o) {
  const two = o.nozzles.length > 1;
  return o.nozzles.map((z) => {
    const x = !two ? 0 : z.id === 1 ? -8 : 8;
    const t = o.trayOf(z);
    const on = z.active && o.printing;
    return `<rect x="${x - 3.5}" y="34" width="7" height="8" rx="1.2" fill="${on ? '#ffb347' : '#8b9096'}"/>
      <path d="M${x - 2.4} 42 h4.8 l-1.6 4 h-1.6z" fill="${on ? '#ff8a00' : '#6d7378'}"/>
      <circle cx="${x}" cy="24" r="3.6" fill="${t && t.color ? t.color : '#555'}" stroke="rgba(0,0,0,.35)" stroke-width=".6"/>`;
  }).join('');
}
/**
 * Screen at the top left: progress in % and as a bar, without a print only the tiles
 * @param {GfxPrinterOpts} o
 * @param {number} progress progress 0…1
 * @param {boolean} showsJob show print job
 * @returns {string} SVG
 */
function gfxH2Screen(o, progress, showsJob) {
  return showsJob
    ? `<text x="84" y="58" text-anchor="middle" class="h2-scr-big">${o.finished ? '✓' : `${Math.round(progress * 100)}%`}</text>
       <rect x="62" y="66" width="44" height="3" rx="1.5" fill="#2b3036"/><rect x="62" y="66" width="${(44 * (o.finished ? 1 : progress)).toFixed(
         1)}" height="3" rx="1.5" fill="${o.objCol}"/>`
    : '<rect x="62" y="44" width="20" height="9" rx="2" fill="#262b31"/><rect x="86" y="44" width="20" height="9" rx="2" fill="#262b31"/><rect x="62" y="57" width="44" ' +
      'height="12" rx="2" fill="#262b31"/>';
}
/**
 * precomputed parts of the H2 graphic
 * @typedef {object} GfxH2Parts
 * @property {string} uid  prefix of the SVG identifiers
 * @property {number} bedTop  top edge of the plate (lowers with every layer)
 * @property {string} obj  SVG of the printed object
 * @property {string} nozzles  SVG of the nozzles
 * @property {string} move  animation of the print head (empty when it stands still)
 * @property {string} strand  filament thread nozzle → object (empty when not printing)
 * @property {string} scr  display at top left
 * @property {string} ribs  ventilation slots on the right in the interior
 */
/**
 * Position of plate, object and print head of the H2 from the print progress.
 * @param {{pct?: number, printing?: boolean, paused?: boolean, finished?: boolean, objCol: string}} o
 * @returns {GfxH2Parts}
 */
function gfxH2Parts(o) {
  const uid = 'h2'; // fixed identifier: same graphic = same text, animation keeps running on update
  const objHeight = 96;                  // height of the print object at 100 %
  const tipY = 146;                      // nozzle tip
  const p = Math.max(0, Math.min(100, o.pct || 0)) / 100;
  const active = o.printing || o.paused;
  const shown = active ? p : o.finished ? 1 : 0;
  const bedTop = active || o.finished ? tipY - 3 + objHeight * shown : 214;
  const base = bedTop + 5; // object stands in the middle of the plate (seen at an angle)
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, 150, objHeight);
  // print head moves across the width of the object while printing
  const nozzles = gfxH2Nozzles(o);
  const sweep = Math.max(8, ow / 2 - 6);
  const move = o.printing
    ? `<animateTransform attributeName="transform" type="translate" additive="sum" values="${-sweep} 0;${sweep} 0;${-sweep} 0" keyTimes="0;.5;1" calcMode="spline" ` +
      `keySplines=".45 0 .55 1;.45 0 .55 1" dur="2.6s" repeatCount="indefinite"/>` : '';
  const strand = o.printing && shown > 0 ? `<line x1="0" y1="46" x2="0" y2="${(base - vis - 100).toFixed(1)}" stroke="${o.objCol}" stroke-width="1.6" opacity=".9"/>` : '';
  const scr = gfxH2Screen(o, p, active || o.finished);
  const ribs = Array.from({ length: 9 }, (_, i) => `<rect x="${196 + i * 4.4}" y="150" width="2" height="150" rx="1" fill="#1e2226"/>`).join('');
  return { uid, bedTop, obj, nozzles, move, strand, scr, ribs };
}
/**
 * Printer of the H2 series (H2C, H2D: two nozzles; H2S: one) from the front as SVG.
 * The drawing itself deliberately stays one coherent SVG template (it reads only as a whole, from top to bottom).
 * @param {GfxPrinterOpts} o
 * @returns {string} SVG
 */
function printerTypeH2(o) {
  const { uid, bedTop, obj, nozzles, move, strand, scr, ribs } = gfxH2Parts(o);
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="Drucker von vorn">
    <defs>
      <linearGradient id="${uid}-pil" x1="0" x2="1"><stop offset="0" stop-color="#4a4f55"/><stop offset=".45" stop-color="#363a3f"/><stop offset="1" stop-color="#2a2e32"/>` +
        `</linearGradient>
      <linearGradient id="${uid}-pil2" x1="1" x2="0"><stop offset="0" stop-color="#4a4f55"/><stop offset=".45" stop-color="#363a3f"/><stop offset="1" stop-color="#2a2e32"/>` +
        `</linearGradient>
      <linearGradient id="${uid}-ch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262a2f"/><stop offset="1" stop-color="#121417"/></linearGradient>
      <linearGradient id="${uid}-gl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".10"/>` +
        `<stop offset=".28" stop-color="#fff" stop-opacity=".02"/><stop offset=".3" stop-color="#fff" stop-opacity=".09"/>` +
          `<stop offset=".36" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
      <linearGradient id="${uid}-head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9ecee"/><stop offset="1" stop-color="#b9bec3"/></linearGradient>
      <radialGradient id="${uid}-led" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>` +
        `</radialGradient>
    </defs>
    <rect x="128" y="16" width="44" height="14" rx="2" fill="#141619"/>
    <rect x="40" y="28" width="220" height="300" rx="6" fill="#1b1d20"/>
    <rect x="16" y="28" width="34" height="304" rx="11" fill="url(#${uid}-pil)"/>
    <rect x="250" y="28" width="34" height="304" rx="11" fill="url(#${uid}-pil2)"/>
    <rect x="54" y="36" width="60" height="42" rx="4" fill="#0c0e11" stroke="#30353b" stroke-width="1"/>
    ${scr}
    <text x="240" y="60" text-anchor="end" class="h2-logo"><tspan font-size="12" font-weight="700">${esc(o.model
      || 'H2C')}</tspan></text>
    <!-- Innenraum hinter klarer Tür -->
    <rect x="52" y="90" width="196" height="232" rx="4" fill="url(#${uid}-ch)"/>
    <rect x="52" y="90" width="196" height="232" rx="4" fill="url(#${uid}-led)"/>
    ${ribs}${o.heats ? gfxHeat(58, 296) : ''}
    <rect x="66" y="156" width="30" height="24" rx="3" fill="#2a2e33"/><rect x="70" y="160" width="22" height="5" rx="1" fill="#1d2024"/>
    <line x1="70" y1="112" x2="70" y2="318" stroke="#3b4046" stroke-width="3"/><line x1="230" y1="112" x2="230" y2="318" stroke="#3b4046" stroke-width="3"/>
    <!-- Bett mit Platte (senkt sich mit jeder Schicht) und Druckobjekt -->
    <g>
      <rect x="62" y="${(bedTop + 11).toFixed(1)}" width="176" height="6" rx="1.5" fill="#2f3439"/>
      <polygon points="82,${bedTop.toFixed(1)} 218,${bedTop.toFixed(1)} 232,${(bedTop + 11).toFixed(1)} 68,${(bedTop + 11).toFixed(1)}" fill="${o.plateCol}"/>
      <polygon points="82,${bedTop.toFixed(1)} 218,${bedTop.toFixed(1)} 232,${(bedTop + 11).toFixed(1)} 68,${(bedTop + 11).toFixed(1)}" class="pr-plate-tex"/>
      <rect x="140" y="${(bedTop + 17).toFixed(1)}" width="20" height="${Math.max(0, 320 - bedTop - 17).toFixed(1)}" fill="#24282c"/>
    </g>
    ${obj}
    <!-- Portal und Druckkopf -->
    <rect x="56" y="104" width="188" height="8" rx="2" fill="#3a3f45"/><rect x="56" y="110" width="188" height="1.2" fill="#22262a"/>
    <g transform="translate(150 100)"><g>${move}
      <rect x="-21" y="0" width="42" height="36" rx="6" fill="url(#${uid}-head)"/>
      <rect x="-15" y="6" width="30" height="10" rx="2.5" fill="#24282d"/>
      ${nozzles}${strand}
    </g></g>
    <rect x="52" y="90" width="196" height="232" rx="4" fill="url(#${uid}-gl)" pointer-events="none"/>
    <rect x="52" y="90" width="196" height="232" rx="4" fill="none" stroke="#3b4046" stroke-width="2"/>
    <circle cx="60" cy="98" r="2.4" fill="#0f1113"/><circle cx="70" cy="98" r="2.4" fill="#0f1113"/><circle cx="60" cy="314" r="2.4" fill="#0f1113"/>` +
      `<circle cx="70" cy="314" r="2.4" fill="#0f1113"/>
    <rect x="241" y="184" width="4" height="56" rx="2" fill="#0f1113"/>
    <rect x="40" y="322" width="220" height="12" rx="3" fill="#15171a"/>
    <rect x="50" y="334" width="16" height="4" rx="1.5" fill="#0d0e10"/><rect x="234" y="334" width="16" height="4" rx="1.5" fill="#0d0e10"/>
  </svg>`;
}

/* ---------- AMS ---------- */
/**
 * Spool from the front (axis across): flanges left/right, winding as a cylinder; height = fill level.
 * While the spool is running, the threads move (rotation).
 * @param {string} uid prefix of the SVG identifiers
 * @param {number} x x center
 * @param {number} cy y center
 * @param {number} R radius of the flanges
 * @param {string|null} color filament color, null = empty slot
 * @param {number|null} pct fill level in %
 * @param {boolean} run spool is running
 * @param {string} i suffix for the pattern identifier
 * @returns {string} SVG
 */
function gfxAmsSpool(uid, x, cy, R, color, pct, run, i) {
  const core = 20, half = 25;
  if (!color) {
    return `<rect x="${x - half - 4}" y="${cy - R}" width="4" height="${2 * R}" rx="2" fill="#9aa0a6" opacity=".35"/>
      <rect x="${x + half}" y="${cy - R}" width="4" height="${2 * R}" rx="2" fill="#9aa0a6" opacity=".35"/>
      <text x="${x}" y="${cy + 5}" text-anchor="middle" font-size="18" fill="#9aa0a6" opacity=".7">+</text>`;
  }
  const fill = pct == null ? 1 : Math.max(0, Math.min(100, pct)) / 100, wr = core + (R - 4 - core) * fill;
  const pid = `${uid}-f${i}`, split = spoolSvgPaint(uid, color); // several colours: bands below the ridges instead of one ground colour
  return `<pattern id="${pid}" width="3.2" height="14" patternUnits="userSpaceOnUse">
      ${split ? '' : `<rect width="3.2" height="14" fill="${String(color).slice(0, 7)}"/>`}<path d="M1.6 0 V9" stroke="#000" stroke-opacity=".16" stroke-width="1"/>` +
        `<path d="M0.2 9 V14" stroke="#fff" stroke-opacity=".10" stroke-width=".8"/>
      ${run ? '<animateTransform attributeName="patternTransform" type="translate" from="0 0" to="0 14" dur=".7s" repeatCount="indefinite"/>' : ''}
    </pattern>
    <rect x="${x - half}" y="${cy - core}" width="${2 * half}" height="${2 * core}" fill="#8c9298"/>
    ${split ? `${split.defs}<rect x="${x - half}" y="${(cy - wr).toFixed(1)}" width="${2 * half}" height="${(2 * wr).toFixed(1)}" ${split.attr}/>` : ''}
    <rect x="${x - half}" y="${(cy - wr).toFixed(1)}" width="${2 * half}" height="${(2 * wr).toFixed(1)}" fill="url(#${pid})"/>
    <rect x="${x - half}" y="${(cy - wr).toFixed(1)}" width="${2 * half}" height="${(2 * wr).toFixed(1)}" fill="url(#${uid}-cyl)"/>
    <rect x="${x - half - 4}" y="${cy - R}" width="4" height="${2 * R}" rx="2" fill="#d5d9dc"/>
    <rect x="${x + half}" y="${cy - R}" width="4" height="${2 * R}" rx="2" fill="#c2c7cb"/>`;
}
const GFX_AMS_LABEL_LINE = 11;   // line spacing of the label below a slot
const GFX_AMS_CHAR_W = 5.6;      // width of one character of the title line (12 px) for shortening long names
const GFX_AMS_NAME_MIN = 8;      // at least this many characters of the name remain
/**
 * Lines below the type: fill level in %, grams, then further values (e.g. "K 0.025"), each on its own line.
 * A line "85 % · K 0.025" was wider than the slot spacing and ran into the neighbors.
 * @param {Pick<GfxTrayData, "pTxt" | "gTxt">} d
 * @returns {string[]}
 */
function gfxAmsLabelLines(d) {
  const [pct, ...more] = String(d.pTxt || '').split(' · ');
  return [pct, d.gTxt, ...more].filter(Boolean);
}
/**
 * Label below a slot (type, %, g, optionally K value) – with warning as in the previous view
 * @param {GfxTrayData} d
 * @param {number} x
 * @param {number} y
 * @returns {string} SVG
 */
const gfxAmsLabel = (d, x, y) => `<g${d.warn ? ' class="lv-warn"' : ''}${d.warn ? ` data-warn="${esc(d.warn)}"` : ''}><title>${esc(d.warn || (d.t.empty
  ? 'leer' : lvTrayLabel(d.t.type, d.t.name)))}</title>
  <text x="${x}" y="${y}" text-anchor="middle" class="lv-type">${d.t.empty ? 'leer' : esc(d.t.type)}${d.warn ? ' ⚠' : ''}</text>
  ${gfxAmsLabelLines(d).map((line, i) => `<text x="${x}" y="${y + 12 + i * GFX_AMS_LABEL_LINE}" text-anchor="middle" class="lv-muted">${esc(line)}</text>`).join('')}</g>`;
/**
 * Height that the label of a unit needs beyond the two fixed lines (% and grams).
 * @param {GfxAmsUnit} u
 * @returns {number}
 */
const gfxAmsLabelExtra = (u) => Math.max(0, ...u.ts.map((d) => gfxAmsLabelLines(d).length - 2)) * GFX_AMS_LABEL_LINE;
/**
 * Extra label height for all units of a cell (same height so that their outlets are level).
 * @param {GfxAmsUnit[]} units
 * @returns {number}
 */
const gfxAmsRowExtra = (units) => Math.max(...units.map(gfxAmsLabelExtra));
/**
 * invisible area above a slot: tapping opens the spool (slot number as in the app: single slot = 1)
 * @param {LiveAmsBlock} b
 * @param {GfxTrayData} d
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {string} SVG
 */
const gfxAmsHit = (b, d, x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent" class="lv-hit" data-lu="${b.appU.id}" data-ls="${b.trays.length === 1
  ? 1 : d.t.slot}" tabindex="0" role="button" aria-label="Fach ${d.t.slot}: Rolle anzeigen oder wechseln"><title>Rolle anzeigen / wechseln</title></rect>`;
/**
 * Three rising heat waves as a sign for "heating".
 * @param {number} x
 * @param {number} y
 * @returns {string} SVG
 */
const gfxHeat = (x, y) => [0, 1, 2].map((i) => `<path d="M${x + i * 9} ${y + 14} q3 -3 0 -6 q-3 -3 0 -6" class="lv-heat" data-css="animation-delay:${i * 0.35}s"/>`).join('');

// Sunlu heater counts as "heating" from 40 °C (measured by the AMS)
const GFX_SUNLU_HOT_C = 40;
/** Whether the Sunlu heater is heating right now according to the AMS temperature. @param {LiveAmsBlock} b @returns {boolean} */
const gfxSunluHot = (b) => b.temp != null && b.temp >= GFX_SUNLU_HOT_C;
/**
 * Display of the Sunlu heater: temperature and humidity as the AMS measures them (the heater itself reports nothing to the printer)
 * @param {number} x
 * @param {number} y
 * @param {LiveAmsBlock} b
 * @returns {string} SVG
 */
function gfxSunluDisplay(x, y, b) {
  const hot = gfxSunluHot(b);
  return `<rect x="${x}" y="${y}" width="80" height="14" rx="2" fill="#07090b" stroke="#3a3f45"/>
    <text x="${x + 20}" y="${y + 10.5}" text-anchor="middle" class="ams-lcd${hot ? ' hot' : ''}" data-css="font-size:8.5px">${b.temp != null ? `${fmtNum(b.temp,
      0)}°C` : '--°C'}</text>
    <text x="${x + 58}" y="${y + 10.5}" text-anchor="middle" class="ams-lcd" data-css="font-size:8.5px">${b.humidity != null ? `${b.humidity}%` : b.humidity_level != null
      ? `${b.humidity_level}/5` : '--%'}</text>`;
}

/* ---------- AMS drawing: units stacked, on the right the filament path to the switch and into the print head ----------
   Each drawing function for a unit gets the drawing state `draw` and the unit's data `u` and returns
   the height it needs in its row.
   draw: { uid, W, parts: SVG parts, exits: [{ y, x0 }] exit per unit (horizontal to the strand),
           loads: [{ x, y0, yOut, ex, col, run }] loaded spools (colored path up to the nozzle) }
   u:    { b: unit, k: position in the row, y: top edge of the row, xo: x offset, title, left: remaining drying time,
           hum: humidity text, ts: trays of this unit, nz: nozzle text } */
const GFX_AMS_WIDTH = 340;
const GFX_AMS_PAIR_OFFSET = 170;  // AMS HT / external spool: second unit of the row this far to the right
const GFX_AMS_ROW_GAP = 8;
const GFX_AMS_SLOT_X0 = 50;       // AMS with 4 trays: center of the first tray …
const GFX_AMS_SLOT_PITCH = 80;    // … and spacing of the trays
const GFX_AMS_DRYING_SHIFT = 14;  // the "drying …" line pushes the graphic down
/**
 * x center of tray no. i for AMS with 4 trays.
 * @param {number} i index of the slot
 * @returns {number}
 */
const gfxAmsSlotX = (i) => GFX_AMS_SLOT_X0 + i * GFX_AMS_SLOT_PITCH;

/**
 * remember loaded spool: its path is drawn in color up to the nozzle later
 * @param {GfxAmsDraw} draw
 * @param {GfxTrayData} d
 * @param {number} x
 * @param {number} y0
 * @param {number} yOut height of the outlet
 * @returns {void}
 */
function gfxAmsLoad(draw, d, x, y0, yOut) {
  if (d.zid != null) draw.loads.push({ x, y0, yOut, ex: d.zid, col: d.col, run: d.run });
}
/**
 * Shorten the name so that name and details fit the width (otherwise long names run into the neighboring unit).
 * @param {string} name
 * @param {number} width available width in SVG units
 * @param {string} detail details after the name
 * @returns {string}
 */
function gfxAmsClip(name, width, detail) {
  const room = Math.max(GFX_AMS_NAME_MIN, Math.floor(width / GFX_AMS_CHAR_W) - detail.length);
  return name.length > room ? `${textCut(name, room - 1)}…` : name;
}
/**
 * Title line of a unit (name, temperature, humidity, nozzle)
 * @param {GfxAmsUnit} u
 * @returns {string} SVG
 */
const gfxAmsTitle = (u) => {
  const detail = `${u.b.temp != null ? ` · ${fmtNum(u.b.temp, 0)} °C` : ''}${u.hum}${u.nz}`;
  return `<text x="4" y="${u.y + 13}" class="lv-title"><title>${esc(u.title + detail)}</title>` +
    `${esc(gfxAmsClip(u.title, GFX_AMS_WIDTH - 8, detail))}<tspan class="lv-muted">${detail}</tspan></text>`;
};
/**
 * second line while drying (remaining time, power)
 * @param {GfxAmsUnit} u
 * @param {string} label text, e.g. „trocknet“
 * @returns {string} SVG
 */
const gfxAmsDryingLine = (u, label) => `<text x="4" y="${u.y + 27}" class="lv-hottxt">🔥 ${label}${u.left ? ` · noch ${u.left}` : ''}${u.b.power_w != null ? ` · ${fmtNum(
  u.b.power_w, 0)} W` : ''}</text>`;

/**
 * AMS HT and external spool side by side in pairs, everything else one per row. With two nozzles without a switch, only
 * units of the same nozzle go into one row (otherwise their lines would run to different sides).
 * @param {LiveAmsBlock[]} blocks
 * @param {boolean} [byNozzle=false] two nozzles without a switch
 * @returns {LiveAmsBlock[][]}
 */
function gfxAmsRows(blocks, byNozzle = false) {
  /** @type {LiveAmsBlock[][]} */
  const rows = [];
  for (const b of blocks) {
    const last = rows[rows.length - 1];
    const pairs = b.trays.length === 1 && last && last.length === 1 && last[0].trays.length === 1 && (!byNozzle || last[0].extruder === b.extruder);
    if (pairs) last.push(b); else rows.push([b]);
  }
  return rows;
}

/**
 * Data of a unit that all drawings need
 * @param {LiveAmsBlock} b
 * @param {number} k position in the row
 * @param {number} y top edge of the row
 * @param {GfxTrayData[]} tray all trays
 * @param {function(LiveAmsBlock): string} nozzleTxt nozzle text
 * @returns {GfxAmsUnit}
 */
function gfxAmsUnitInfo(b, k, y, tray, nozzleTxt) {
  const left = b.dry_min ? (b.dry_min >= 60 ? `${Math.floor(b.dry_min / 60)}\u00a0h\u00a0${String(b.dry_min % 60).padStart(2, '0')}` : `${b.dry_min}\u00a0min`) : '';
  const hum = b.humidity != null ? ` · 💧 ${b.humidity} %` : b.humidity_level != null ? ` · 💧 ${b.humidity_level}/5` : '';
  return { b, k, y, xo: k * GFX_AMS_PAIR_OFFSET, title: b.appU ? b.appU.name : b.name, left, hum, ts: tray.filter((d) => d.b === b), nz: nozzleTxt(b), extra: 0 };
}

/**
 * which drawing fits a unit
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawUnit(draw, u) {
  const b = u.b;
  if (b.ext) return gfxAmsDrawExternal(draw, u);
  if (b.trays.length > 4) return gfxAmsDrawBig(draw, u);
  if (b.trays.length <= 1) return gfxAmsDrawSingle(draw, u);
  const type = (b.appU && b.appU.type) || '';
  if (b.appU && /lite/i.test(type)) return gfxAmsDrawLite(draw, u);
  if (/^AMS(\s*\(|\s*\+|\s*$)/i.test(type) && !/2 Pro|lite|3H|HT/i.test(type)) return gfxAmsDrawGen1(draw, u);
  return gfxAmsDrawPro2(draw, u);
}

// ---- Large AMS on top of the tool changer: AMS 3H (H3C, 9 trays: 1-3-5-7-9 at the front, 2-4-6-8 at the back, 6 and 8 in the
// dryer compartment; the 3H layout is not checked on a device) or AMS 3P (P3C, 7 trays: 1-3-5-7 at the front, 2-4-6 at the back,
// dryer only as an accessory). A slightly translucent housing, one shared feed on the right.
// Other AMS units on the printer are drawn by the other functions.
/** Place of tray i (from 0) in the large AMS: the rows take turns, column k of its row. @param {number} i @returns {{ back: boolean, k: number }} */
const gfxAmsBigPlace = (i) => ({ back: i % 2 === 1, k: Math.floor(i / 2) });
/**
 * Position of the spools in the large AMS: the front row, the back ones offset in between.
 * @param {number} W width
 * @param {number} top top edge
 * @param {number} nF spools in the front row
 * @returns {GfxBigLayout}
 */
function gfxAmsBigLayout(W, top, nF) {
  const step = (W - 20) / nF;
  return {
    step,
    xF: (i) => 14 + step / 2 + i * step,  // front row
    xB: (i) => 14 + step + i * step,      // rear row, offset
    cyB: top + 52, cyF: top + 118, RB: 40, RF: 50,
  };
}
/**
 * Label: front row below the housing, below it the back row (offset, as in the AMS); trays tappable
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @param {GfxBigLayout} layout
 * @param {number} top top edge
 * @returns {void}
 */
function gfxAmsBigLabels(draw, u, layout, top) {
  const { b, ts } = u;
  const { step, xF, xB, cyB, cyF, RB, RF } = layout;
  const back = ts.filter((d) => gfxAmsBigPlace(d.i).back), front = ts.filter((d) => !gfxAmsBigPlace(d.i).back);
  /** Column of a tray in its row. */
  const k = (/** @type {GfxTrayData} */ d) => gfxAmsBigPlace(d.i).k;
  front.forEach((d) => draw.parts.push(gfxAmsLabel(d, xF(k(d)), top + 214)));
  draw.parts.push(`<text x="6" y="${top + 262}" class="lv-muted" data-css="font-size:9px">hinten:</text>`);
  back.forEach((d) => draw.parts.push(gfxAmsLabel(d, xB(k(d)), top + 262)));
  if (!b.appU) return;
  front.forEach((d) => draw.parts.push(gfxAmsHit(b, d, xF(k(d)) - step / 2, cyB + RB + 14, step, cyF + RF - cyB - RB - 10)));
  back.forEach((d) => draw.parts.push(gfxAmsHit(b, d, xB(k(d)) - step / 2, top, step, cyB + RB + 14 - top)));
}
/**
 * Frame of the dryer compartment at the back right (AMS 3H: trays 6 and 8).
 * @param {function(number): number} xB  x center of rear spool no. i
 * @param {number} top  top edge of the unit
 * @returns {string} SVG
 */
function gfxAmsBigDryerFrame(xB, top) {
  return `<rect x="${xB(2) - 32}" y="${top + 6}" width="${xB(3) - xB(2) +
    64}" height="94" rx="8" fill="none" stroke="#f08c00" stroke-width="1.5" stroke-dasharray="4 3" opacity=".8"/>
          <text x="${(xB(2) + xB(3)) / 2}" y="${top + 18}" text-anchor="middle" class="lv-hottxt" data-css="font-size:9px">Trockner</text>`;
}
/**
 * Base with shared feed at the bottom right and name of the unit.
 * @param {{ W: number, top: number, fx: number, fy: number }} at  width, top edge, position of the feeder
 * @param {GfxTrayData[]} ts  trays (glows stronger when one is running)
 * @param {string} title  e.g. "AMS 3H · 10 trays"
 * @returns {string} SVG
 */
function gfxAmsBigIntake({ W, top, fx, fy }, ts, title) {
  return `<rect x="4" y="${top + 172}" width="${W - 8}" height="26" rx="8" class="ams-body"/>
          <rect x="${fx - 18}" y="${fy - 6}" width="36" height="16" rx="4" fill="#e8890c" opacity="${ts.some((d) => d.run) ? 1 : 0.7}"/>
          <text x="20" y="${top + 189}" class="ams-name" data-css="text-anchor:start">${title}</text>`;
}
/**
 * Large AMS (3H/3P) with two spool rows, dryer compartment and shared feed.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawBig(draw, u) {
  const { uid, W, parts } = draw;
  const { b, y, ts } = u;
  const nT = b.trays.length, nF = Math.ceil(nT / 2), is3H = b.name === 'AMS 3H'; // named by printer model, else by number of slots
  const top = y + 22 + (b.drying ? GFX_AMS_DRYING_SHIFT : 0);
  parts.push(gfxAmsTitle(u));
  if (b.drying) parts.push(gfxAmsDryingLine(u, 'Trockner-Fach heizt'));
  const layout = gfxAmsBigLayout(W, top, nF);
  const { xF, xB, cyB, cyF, RB, RF } = layout;
  parts.push(`<rect x="4" y="${top}" width="${W - 8}" height="190" rx="12" class="ams-lid"/>`);
  if (is3H) parts.push(gfxAmsBigDryerFrame(xB, top));
  const back = ts.filter((d) => gfxAmsBigPlace(d.i).back), front = ts.filter((d) => !gfxAmsBigPlace(d.i).back);
  /** Column of a tray in its row. */
  const k = (/** @type {GfxTrayData} */ d) => gfxAmsBigPlace(d.i).k;
  back.forEach((d) => parts.push(`<g opacity=".8">${gfxAmsSpool(uid, xB(k(d)), cyB, RB, d.t.empty ? null : d.paint || d.col, d.pct, d.run, `${y}_b${d.i}`)}</g>`));
  front.forEach((d) => parts.push(gfxAmsSpool(uid, xF(k(d)), cyF, RF, d.t.empty ? null : d.paint || d.col, d.pct, d.run, `${y}_f${d.i}`)));
  // shared feeder (selection mechanism) at bottom right
  const fx = W - 30, fy = top + 176;
  parts.push(gfxAmsBigIntake({ W, top, fx, fy }, ts, `${is3H ? 'AMS 3H' : 'AMS 3P'} · ${nT} Fächer`));
  if (b.drying) parts.push(`<g>${back.filter((d) => (is3H ? k(d) >= 2 : true) && !d.t.empty).map((d) => gfxHeat(xB(k(d)) - 9, cyB - RB - 6)).join('')}</g>`);
  draw.exits.push({ y: top + 196, x0: fx, x1: fx, ex: u.b.extruder });
  ts.forEach((d) => gfxAmsLoad(draw, d, fx, fy + 10, top + 196));
  gfxAmsBigLabels(draw, u, layout, top);
  return top - y + 300;
}

/**
 * Head of the units with 4 trays: title, optionally drying line; returns the position of the hood (ly) and spool center (cy)
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {{ cy: number, ly: number, R: number }}
 */
function gfxAmsQuadHeader(draw, u) {
  const shift = u.b.drying ? GFX_AMS_DRYING_SHIFT : 0;
  draw.parts.push(gfxAmsTitle(u));
  if (u.b.drying) draw.parts.push(gfxAmsDryingLine(u, 'trocknet'));
  return { cy: u.y + 100 + shift, ly: u.y + 22 + shift, R: 66 };
}

/**
 * Spool of the AMS lite from the side: flange, winding (fill level), hub with spokes (turns while running)
 * @param {GfxLitePos} p
 * @param {GfxTrayData} d
 * @returns {string} SVG
 */
function gfxLiteSpoolFace(p, d) {
  if (d.t.empty) return `<circle cx="${p.x}" cy="${p.c}" r="${p.r}" class="lv-empty"/><circle cx="${p.x}" cy="${p.c}" r="9" fill="#3a3f45"/>`;
  const fill = d.pct == null ? 1 : Math.max(0, Math.min(100, d.pct)) / 100;
  const hub = 14, wr = hub + (p.r - 4 - hub) * fill;
  const split = spoolSvgPaint(`lite${p.x}-${p.c}`, d.paint || d.col);
  const spokes = [0, 1, 2, 3, 4].map((k) => {
    const a = (k * 2 * Math.PI) / 5 - Math.PI / 2;
    return `<line x1="${p.x}" y1="${p.c}" x2="${(p.x + Math.cos(a) * (hub - 2)).toFixed(
    1)}" y2="${(p.c + Math.sin(a) * (hub - 2)).toFixed(1)}"/>`; }).join('');
  return `<g class="lv-spool${d.zid != null ? ' loaded' : ''}"${p.back ? ' opacity=".8"' : ''}>
              <circle cx="${p.x}" cy="${p.c}" r="${p.r}" class="lv-flange front"/>
              ${split?.defs || ''}<circle cx="${p.x}" cy="${p.c}" r="${wr.toFixed(1)}" ${split ? split.attr : `data-css="fill:${cssCol(String(d.col).slice(0, 7))}"`}/>
              <circle cx="${p.x}" cy="${p.c}" r="${wr.toFixed(1)}" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="${Math.max(1, (wr - hub) / 3).toFixed(
                1)}" stroke-dasharray="1 3"/>
              <circle cx="${p.x}" cy="${p.c}" r="${hub}" class="lv-hub"/><g class="lv-spokes">${spokes}${d.run
                ? `<animateTransform attributeName="transform" type="rotate" from="0 ${p.x} ${p.c}" to="-360 ${p.x} ${p.c}" dur="2.4s" repeatCount="indefinite"/>` : ''}</g>
              <circle cx="${p.x}" cy="${p.c}" r="${p.r}" class="lv-rim"/></g>`;
}
/**
 * Capsule at the front (transparent) and white base of the Sunlu Lite Heater with SUNLU, display and four buttons at the front left
 * @param {number} W width
 * @param {number} cx center of the column
 * @param {number} cyL height of the spool center
 * @param {LiveAmsBlock} b
 * @returns {string} SVG
 */
function gfxLiteSunluFront(W, cx, cyL, b) {
  return `<rect x="6" y="${cyL - 70}" width="${W - 12}" height="126" rx="63" class="ams-lid"/>
              <line x1="${cx}" y1="${cyL - 66}" x2="${cx}" y2="${cyL + 52}" stroke="rgba(160,170,178,.45)" stroke-width="1"/>
              <rect x="10" y="${cyL + 50}" width="${W - 20}" height="22" rx="8" fill="#e9ecef"/>
              <rect x="18" y="${cyL - 6}" width="74" height="78" rx="10" fill="#f1f3f5"/>
              <text x="55" y="${cyL +
                10}" text-anchor="middle" font-size="11" font-weight="800" data-css="fill:#37b24d;font-size:11px;letter-spacing:.04em" font-family="system-ui, sans-serif">` +
                  `SUNLU</text>
              <rect x="27" y="${cyL + 18}" width="56" height="20" rx="3" fill="#07090b"/>
              <text x="41" y="${cyL + 32}" text-anchor="middle" class="ams-lcd${gfxSunluHot(b) ? ' hot' : ''}" data-css="font-size:8.5px">${b.temp != null ? `${fmtNum(b.temp,
                0)}°` : '--°'}</text>
              <text x="69" y="${cyL + 32}" text-anchor="middle" class="ams-lcd" data-css="font-size:8.5px">${b.humidity != null ? `${b.humidity}%` : '--%'}</text>
              ${[0, 1, 2, 3].map((k) => `<circle cx="${33 + k * 14}" cy="${cyL + 50}" r="4" fill="#2b2f33"/>`).join('')}`;
}
// ---- AMS lite (A1 / A1 mini / A2L): column in the middle with the feed on top, two spools each on the left and right
// (side face to the front, rear spool slightly offset). With Sunlu Lite Heater: horizontal, transparent capsule on a white base.
/**
 * Draw AMS lite (optionally with Sunlu Lite Heater).
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawLite(draw, u) {
  const { W, parts } = draw;
  const { b, y, ts } = u;
  const { cy } = gfxAmsQuadHeader(draw, u);
  const hood = /sunlu/i.test(b.appU.type || '');
  const cx = W / 2, cyL = cy + 10;
  // order from left to right: tray 1 rear left, 2 front left, 3 front right, 4 rear right
  const pos = [{ x: cx - 118, c: cyL - 14, r: 44, back: true }, { x: cx - 64, c: cyL, r: 52 }, { x: cx + 64, c: cyL, r: 52 }, { x: cx + 118, c: cyL - 14, r: 44, back: true }];
  // capsule (slightly tinted behind the spools)
  if (hood) parts.push(`<rect x="6" y="${cyL - 70}" width="${W - 12}" height="126" rx="63" fill="#cdd4da" fill-opacity=".10"/>`);
  // rear spools, column, front spools
  ts.filter((d) => pos[d.i] && pos[d.i].back).forEach((d) => parts.push(gfxLiteSpoolFace(pos[d.i], d)));
  parts.push(`<rect x="${cx - 9}" y="${cyL - 70}" width="18" height="128" rx="4" fill="#5b6066"/>`);
  ts.filter((d) => pos[d.i] && !pos[d.i].back).forEach((d) => parts.push(gfxLiteSpoolFace(pos[d.i], d)));
  // feed on top of the column (4 inputs), sticks out at the top of the capsule
  parts.push(`<rect x="${cx - 34}" y="${cyL - 96}" width="68" height="28" rx="6" fill="#3a3f45" stroke="#50565c"/>
            ${[0, 1, 2, 3].map((k) => `<rect x="${cx - 27 + k * 15}" y="${cyL - 91}" width="9" height="6" rx="2" fill="${ts[k] && ts[k].run
              ? 'var(--accent)' : '#8b9096'}"/>`).join('')}`);
  if (hood) gfxLiteHoodFront(draw, u, pos, { cx, cyL });
  else parts.push(gfxLiteBaseHtml(cx, cyL));
  gfxLiteExit(draw, u, pos, { cx, cyL });
  return cyL - y + 132;
}
/**
 * Front of the Sunlu Lite Heater, with heat symbols above the spools while heating.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @param {GfxLitePos[]} pos  position of the spools per slot
 * @param {{ cx: number, cyL: number }} at  center of the column, height of the spool center
 * @returns {void}
 */
function gfxLiteHoodFront(draw, u, pos, { cx, cyL }) {
  const { W, parts } = draw;
  const { b, ts } = u;
  parts.push(gfxLiteSunluFront(W, cx, cyL, b));
  if (gfxSunluHot(b)) parts.push(`<g>${ts.filter((d) => !d.t.empty && pos[d.i]).map((d) => gfxHeat(pos[d.i].x - 9, pos[d.i].c - pos[d.i].r - 14)).join('')}</g>`);
}
/**
 * Base of the AMS lite without hood.
 * @param {number} cx
 * @param {number} cyL
 * @returns {string} SVG
 */
function gfxLiteBaseHtml(cx, cyL) {
  return `<rect x="${cx - 120}" y="${cyL + 52}" width="240" height="14" rx="6" class="ams-body"/>
              <text x="${cx}" y="${cyL + 63}" text-anchor="middle" class="ams-name" data-css="font-size:9px">AMS lite</text>`;
}
/**
 * Filament path from the feed at the top right along to the strand, plus labels and tap areas of the trays.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @param {GfxLitePos[]} pos
 * @param {{ cx: number, cyL: number }} at
 * @returns {void}
 */
function gfxLiteExit(draw, u, pos, { cx, cyL }) {
  const { W, parts } = draw;
  const { b, ts } = u;
  const exY = cyL - 82;
  parts.push(`<path d="M${cx + 34} ${exY} H${W - 2} V${cyL + 80}" class="lv-pipe"/>`);
  draw.exits.push({ y: cyL + 80, x0: W - 2, x1: W - 2, ex: b.extruder });
  ts.forEach((d) => gfxAmsLoad(draw, d, cx + 34, exY, exY));
  ts.forEach((d) => { if (pos[d.i]) parts.push(gfxAmsLabel(d, pos[d.i].x, cyL + 92)); });
  if (b.appU) ts.forEach((d) => { if (pos[d.i]) parts.push(gfxAmsHit(b, d, pos[d.i].x - pos[d.i].r, pos[d.i].c - pos[d.i].r, 2 * pos[d.i].r, 2 * pos[d.i].r)); });
}

/**
 * Outlet at the bottom of the housing and loaded spools (path starts loadY0 below the spool center) – AMS 1st generation and 2 Pro
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @param {number} cy y of the spool center
 * @param {number} loadY0 distance of the path start below the spool center
 * @returns {void}
 */
function gfxAmsQuadExit(draw, u, cy, loadY0) {
  draw.exits.push({ y: cy + 88, x0: GFX_AMS_SLOT_X0, x1: gfxAmsSlotX(u.ts.length - 1), ex: u.b.extruder });
  u.ts.forEach((d) => gfxAmsLoad(draw, d, gfxAmsSlotX(d.i), cy + loadY0, cy + 88));
}
/**
 * Label below the trays; the whole slot column is tappable → show / change spool
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @param {number} cy y of the spool center
 * @param {number} ly top edge of the hood
 * @returns {void}
 */
function gfxAmsQuadLabels(draw, u, cy, ly) {
  const { b, ts } = u;
  ts.forEach((d) => draw.parts.push(gfxAmsLabel(d, gfxAmsSlotX(d.i), cy + 108)));
  if (b.appU) ts.forEach((d) => draw.parts.push(gfxAmsHit(b, d, gfxAmsSlotX(d.i) - 38, ly, 76, cy + 94 - ly)));
}
// ---- AMS 1st generation (P1S, X1C …), optionally with Sunlu heater as lid ----
/**
 * Draw the AMS 1st generation, optionally with Sunlu hood.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawGen1(draw, u) {
  const { uid, W, parts } = draw;
  const { b, y, ts } = u;
  const { cy, ly, R } = gfxAmsQuadHeader(draw, u);
  const sunlu = /sunlu/i.test(b.appU.type);
  // lid: original smoke-glass colored, domed; Sunlu: taller, rectangular hood with display at the front right
  if (sunlu) {
    parts.push(`<rect x="6" y="${ly - 6}" width="${W - 12}" height="${cy - ly + 10}" rx="6" fill="#1f2326" fill-opacity=".55" stroke="#4a5057" stroke-width="1.2"/>`);
  } else {
    parts.push(`<path d="M8 ${cy} V${ly + 22} Q8 ${ly} 30 ${ly} H${W - 30} Q${W - 8} ${ly} ${W - 8} ${ly +
      22} V${cy} Z" fill="#1c1f22" fill-opacity=".62" stroke="#3a3f45" stroke-width="1.2"/>`);
  }
  ts.forEach((d) => parts.push(gfxAmsSpool(uid, gfxAmsSlotX(d.i), cy, R, d.t.empty ? null : d.paint || d.col, d.pct, d.run, `${y}_${d.i}`)));
  if (sunlu) {
    parts.push(`<rect x="6" y="${ly - 6}" width="${W - 12}" height="16" rx="6" fill="#2b2f33"/>
              <text x="16" y="${ly + 5}" class="ams-name" data-css="font-size:8px">SUNLU</text>${gfxSunluDisplay(W - 96, ly - 4, b)}`);
    if (gfxSunluHot(b)) parts.push(`<g>${ts.filter((d) => !d.t.empty).map((d) => gfxHeat(gfxAmsSlotX(d.i) - 9, ly + 12)).join('')}</g>`);
  }
  gfxAmsGen1Housing(draw, ts, cy);
  gfxAmsQuadExit(draw, u, cy, 50);
  gfxAmsQuadLabels(draw, u, cy, ly);
  return cy - y + 140;
}
/**
 * Housing at the bottom: dark gray, four feeds with glow dot, hinge at the back (hinted at the top)
 * @param {GfxAmsDraw} draw
 * @param {GfxTrayData[]} ts
 * @param {number} cy y of the spool center
 * @returns {void}
 */
function gfxAmsGen1Housing(draw, ts, cy) {
  const { W, parts } = draw;
  parts.push(`<rect x="4" y="${cy}" width="${W - 8}" height="94" rx="8" fill="#2b2f33" stroke="#3a3f45"/>
            <rect x="4" y="${cy}" width="${W - 8}" height="6" fill="#000" opacity=".35"/>
            <rect x="16" y="${cy + 66}" width="${W - 32}" height="18" rx="4" fill="#22262a"/>
            <text x="${W / 2}" y="${cy + 79}" text-anchor="middle" class="ams-name" data-css="font-size:9px">AMS</text>`);
  ts.forEach((d) => {
    const x = gfxAmsSlotX(d.i);
    parts.push(`<rect x="${x - 13}" y="${cy + 16}" width="26" height="40" rx="6" fill="#1a1d20" stroke="#3a3f45"/>
              <circle cx="${x}" cy="${cy + 25}" r="3" fill="${d.run ? 'var(--accent)' : d.t.empty ? '#4a5057' : '#e9ecef'}"/>
              <rect x="${x - 2}" y="${cy + 34}" width="4" height="16" rx="2" fill="#0e1012"/>`);
  });
}
// ---- AMS 2 Pro: clear hood on top, tinted window at the bottom, four feeds ----
/**
 * Draw AMS 2 Pro.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawPro2(draw, u) {
  const { uid, W, parts } = draw;
  const { b, y, ts } = u;
  const { cy, ly, R } = gfxAmsQuadHeader(draw, u);
  parts.push(`<path d="M8 ${cy} V${ly + 16} Q8 ${ly} 24 ${ly} H${W - 24} Q${W - 8} ${ly} ${W - 8} ${ly + 16} V${cy} Z" class="ams-lid"/>`);
  ts.forEach((d) => parts.push(gfxAmsSpool(uid, gfxAmsSlotX(d.i), cy, R, d.t.empty ? null : d.paint || d.col, d.pct, d.run, `${y}_${d.i}`)));
  for (let s = 1; s < 4; s++) parts.push(`<rect x="${8 + s * 80 - 1}" y="${ly + 4}" width="3" height="${cy - ly - 4}" fill="#c9ced2" opacity=".55"/>`);
  parts.push(`<rect x="4" y="${cy}" width="${W - 8}" height="94" rx="10" class="ams-body"/>`);
  parts.push(`<rect x="4" y="${cy}" width="${W - 8}" height="5" fill="#000" opacity=".35"/>`);
  ts.forEach((d) => {
    const x = gfxAmsSlotX(d.i);
    parts.push(`<rect x="${x - 14}" y="${cy + 14}" width="28" height="18" rx="4" fill="#e8890c" opacity="${d.run ? 1 : 0.75}"/>
            <rect x="${x - 10}" y="${cy + 17}" width="20" height="3" rx="1" fill="#ffd08a" opacity=".7"/>
            <rect x="${x - 15}" y="${cy + 32}" width="30" height="50" rx="8" class="ams-feeder"/>
            ${d.run ? `<rect x="${x - 15}" y="${cy + 32}" width="30" height="50" rx="8" fill="none" stroke="var(--accent)" stroke-width="2"/>` : ''}`);
  });
  parts.push(`<circle cx="170" cy="${cy + 22}" r="7" fill="#26292d" stroke="#454a50"/>`);
  // collector line at the bottom of the housing, out to the right
  gfxAmsQuadExit(draw, u, cy, 82);
  if (b.drying) parts.push(`<g>${ts.filter((d) => !d.t.empty).map((d) => gfxHeat(gfxAmsSlotX(d.i) - 9, ly + 2)).join('')}</g>`);
  gfxAmsQuadLabels(draw, u, cy, ly);
  return cy - y + 140;
}

/**
 * Display of the AMS HT: humidity, temperature, remaining time while drying
 * @param {LiveAmsBlock} b
 * @param {number} x x center
 * @param {number} cy y of the spool center
 * @returns {string} SVG
 */
function gfxHtDisplay(b, x, cy) {
  const dTxt = [b.humidity != null ? `${b.humidity}%` : '–', b.temp != null ? `${fmtNum(b.temp, 0)}°C` : '–', b.drying && b.dry_min ? `${String(Math.floor(
    b.dry_min / 60)).padStart(2, '0')}:${String(b.dry_min % 60).padStart(2, '0')}` : '--:--'];
  return `<rect x="${x - 42}" y="${cy + 34}" width="84" height="24" rx="3" fill="#07090b"/>
            <text x="${x - 28}" y="${cy + 50}" text-anchor="middle" class="ams-lcd">${dTxt[0]}</text><text x="${x}" y="${cy + 50}" text-anchor="middle" class="ams-lcd">${dTxt[
              1]}</text><text x="${x + 28}" y="${cy + 50}" text-anchor="middle" class="ams-lcd${b.drying ? ' hot' : ''}">${dTxt[2]}</text>
            <text x="${x}" y="${cy + 80}" text-anchor="middle" class="ams-name">AMS HT</text>`;
}
// ---- AMS HT: one spool under a high hood, display below ----
/**
 * AMS HT: hood, spool, housing with display, heat waves while drying.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @param {{ x: number, y: number, cy: number, R: number }} at center of the spool (x, cy), top edge y, radius R
 * @returns {void}
 */
function gfxAmsDrawHt(draw, u, { x, y, cy, R }) {
  const { uid, parts } = draw;
  const { b, k, ts } = u;
  const d = ts[0];
  parts.push(`<path d="M${x - 52} ${cy + 24} V${y + 40} Q${x - 52} ${y + 22} ${x - 34} ${y + 22} H${x + 34} Q${x + 52} ${y + 22} ${x + 52} ${y + 40} V${cy +
    24} Z" class="ams-lid"/>`);
  if (d) parts.push(gfxAmsSpool(uid, x, cy, R, d.t.empty ? null : d.paint || d.col, d.pct, d.run, `${y}_h${k}`));
  parts.push(`<rect x="${x - 54}" y="${cy + 24}" width="108" height="70" rx="8" class="ams-body"/>`);
  parts.push(gfxHtDisplay(b, x, cy));
  if (b.drying) parts.push(`<g>${gfxHeat(x - 9, y + 24)}</g>`);
}
/**
 * Draw an AMS HT.
 * @param {GfxAmsDraw} draw
 * @param {GfxAmsUnit} u
 * @returns {number} height needed
 */
function gfxAmsDrawSingle(draw, u) {
  const { parts } = draw;
  const { b, y, xo, ts } = u;
  const d = ts[0];
  const x = xo + 85, cy = y + 88, R = 58;
  // narrow unit: half width, so "→ nozzle left" is written shorter than "→ left"
  const nz = u.nz.replace('→ Düse ', '→ ');
  parts.push(`<text x="${xo + 4}" y="${y + 13}" class="lv-title"><title>${esc(u.title + u.nz)}</title>` +
    `${esc(gfxAmsClip(u.title, GFX_AMS_PAIR_OFFSET - 8, nz))}<tspan class="lv-muted">${nz}</tspan></text>`);
  gfxAmsDrawHt(draw, u, { x, y, cy, R });
  if (d) parts.push(gfxAmsLabel(d, x, cy + 112));
  if (d && b.appU) parts.push(gfxAmsHit(b, d, x - 56, y + 20, 112, cy + 96 - y - 20));
  // line at the bottom right out of the housing, along below the labels to the strand
  const ox = x + 46, top = cy + 94, exitY = cy + 142 + u.extra;
  parts.push(`<path d="M${ox} ${top} V${exitY}" class="lv-pipe"/>`);
  draw.exits.push({ y: exitY, x0: ox, x1: ox, ex: b.extruder });
  if (d) gfxAmsLoad(draw, d, ox, top, exitY);
  return cy - y + 150;
}
