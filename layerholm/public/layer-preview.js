'use strict';
/* Layerholm – layer preview: a sliced file from above, one layer at a time, on a <canvas>. The button „Schichten“ stands in the queue, the
   library and the print archive (layersButton); the server reads the file and sends one layer at a time (lib/printing/layer-preview.js).
   It only shows the paths, it does not judge the file.
   Depends on: basics.js ($, $$, esc, iconHtml), feature-switches.js (feat). */
// Prefix: layers – global names of this file are called layers… or LAYERS_…

/** Kinds of line as the server numbers them (lib/printing/layer-gcode.js): [name, colour] */
const LAYERS_KINDS = [['Ohne Angabe', '#3f88c5'], ['Wand', '#e67e22'], ['Füllung', '#c0392b'], ['Decke und Boden', '#8e44ad'], ['Stütze', '#27ae60'],
  ['Primetower und Spülen', '#2980b9'], ['Skirt und Brim', '#b8890b'], ['Sonstiges', '#7f8c8d']];
const LAYERS_TRAVEL = 15;
/** bytes before the points of a piece, and bytes of one point (lib/printing/layer-store.js) */
const LAYERS_HEADER = 4, LAYERS_POINT = 4;
/** size of the drawing and of the area shown when nothing else is known */
const LAYERS_DEFAULT_PX = 300, LAYERS_DEFAULT_MM = 200;
const LAYERS_DIGITS = { minimumFractionDigits: 2, maximumFractionDigits: 3 };
/** width of the rim around a line, in screen pixels */
const LAYERS_RIM_PX = 1.5;
/** a layer with more bytes than this (about 25 000 points) is drawn without the rim: the wide stroke under dense lines costs most of the drawing time */
const LAYERS_RIM_MAX = 100 * 1024;
/** layers to step per key */
const LAYERS_KEYS = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 };
/** colours for filaments the file gives no colour */
const LAYERS_PALETTE = ['#3f88c5', '#e67e22', '#27ae60', '#c0392b', '#8e44ad', '#b8890b', '#16a085', '#d35f8d'];
/** width of a printed line in mm */
const LAYERS_WIDTH = 0.42;
const LAYERS_ZOOM_MIN = 0.5, LAYERS_ZOOM_MAX = 60, LAYERS_WHEEL_STEP = 1.2, LAYERS_FILL = 0.92;
/** layers kept after they were shown, so that stepping back and forth needs no new request */
const LAYERS_KEPT = 8;

const LAYERS_READING = 'Die App liest die Datei. Bei großen Dateien dauert das etwas.';

/** Button that opens the preview of a sliced file; '' when the feature is off or the file cannot be shown. @param {'queue'|'library'|'archive'} src */
function layersButton(src, id, file, extra = '') {
  if (!feat('layer_preview') || !file || /\.bgcode$/i.test(file)) return '';
  return `<button type="button" class="btn sm${extra}" data-layers="${src}:${Number(id)}">${iconHtml('layers')} Schichten</button>`;
}

/** The window of the preview, made once per opening. @returns {HTMLDialogElement} */
function layersWindow() {
  $('#layers-win')?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'layers-win';
  dialog.className = 'modal wide';
  dialog.innerHTML = `<div class="layers-box">
    <div class="m-head"><h2 id="layers-title">Schichten</h2><button type="button" class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <div class="m-body"><p id="layers-note" role="status">${LAYERS_READING}</p><div id="layers-main" hidden>${layersMainHtml()}</div></div></div>`;
  document.body.appendChild(dialog);
  $('[data-close]', dialog).addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}

/** Controls, drawing and slider. @returns {string} HTML */
function layersMainHtml() {
  return `<div class="layers-bar">
      <label id="layers-platebox" hidden>Platte <select id="layers-plate"></select></label>
      <label>Farbe <select id="layers-mode"><option value="filament">Filament</option><option value="kind">Art der Bahn</option></select></label>
      <label class="layers-check"><input type="checkbox" id="layers-travel"> Leerfahrten</label>
      <button type="button" class="btn sm" id="layers-fit">↺ Ansicht</button></div>
    <canvas id="layers-cv" role="img" aria-label="Druckbahnen der Schicht von oben. Ziehen verschiebt, Mausrad oder zwei Finger zoomen."></canvas>
    <div class="layers-nav"><button type="button" class="icon-btn" id="layers-prev" aria-label="Schicht zurück">‹</button>
      <input type="range" id="layers-range" min="1" value="1" aria-label="Schicht"><button type="button" class="icon-btn" id="layers-next" aria-label="Schicht vor">›</button></div>
    <p id="layers-at" aria-live="polite"></p>
    <div id="layers-legend" class="layers-legend"></div>
    <p class="small muted" id="layers-hint"></p>`;
}

/** Ask the server; an error arrives as its German sentence. @param {string} path @returns {Promise<Response>} */
async function layersFetch(path) {
  const res = await fetch(`/api/${path}`);
  if (res.ok) return res;
  const answer = await res.json().catch(() => ({}) /* no JSON: the general sentence below */);
  throw new Error(answer.error || 'Die Schichtvorschau ist gerade nicht erreichbar.');
}

/**
 * State of one open preview.
 * @typedef {{ dialog: HTMLDialogElement, query: string, info: any, n: number, shown: number, loading: boolean, kept: Map<number, any>,
 *   layer: Map<string, Path2D>|null, view: { s: number, x: number, y: number }, fit: number }} LayersView
 */

/** Open the preview of "src:id". @param {string} what @returns {Promise<void>} */
async function layersOpen(what) {
  const [src, id] = what.split(':');
  const dialog = layersWindow();
  /** @type {LayersView} */
  const v = { dialog, query: `src=${src}&id=${id}`, info: null, n: 0, shown: -1, loading: false, kept: new Map(), layer: null,
    view: { s: 1, x: 0, y: 0 }, fit: 1 };
  layersWire(v);
  await layersLoad(v, '');
}

/** Fetch plates and heights (of one plate) and show the first layer. @param {LayersView} v @param {string} plate @returns {Promise<void>} */
async function layersLoad(v, plate) {
  const note = $('#layers-note', v.dialog);
  note.hidden = false;
  note.textContent = LAYERS_READING;
  $('#layers-main', v.dialog).hidden = true;
  try {
    v.info = await (await layersFetch(`layers?${v.query}${plate ? `&plate=${plate}` : ''}`)).json();
  } catch (e) { note.textContent = e.message; return; }
  if (!v.dialog.open) return;
  Object.assign(v, { n: 0, shown: -1, layer: null, kept: new Map() });
  layersFill(v);
  note.hidden = true;
  $('#layers-main', v.dialog).hidden = false;
  layersFit(v);
  await layersShow(v, 0);
}

/** Title, plate choice, slider range and the hint below. @param {LayersView} v */
function layersFill(v) {
  const { info, dialog } = v;
  $('#layers-title', dialog).textContent = `Schichten · ${info.name}`;
  $('#layers-platebox', dialog).hidden = info.plates.length < 2;
  $('#layers-plate', dialog).innerHTML = info.plates.map((p) => `<option value="${p}"${p === info.plate ? ' selected' : ''}>${p}</option>`).join('');
  /** @type {HTMLInputElement} */ ($('#layers-range', dialog)).max = String(info.layers.length);
  const mode = /** @type {HTMLSelectElement} */ ($('#layers-mode', dialog));
  mode.options[1].disabled = !info.types;
  if (!info.types) mode.value = 'filament';
  $('#layers-hint', dialog).textContent = `${info.types ? '' : 'Diese Datei nennt keine Arten von Bahnen. '}Die Ansicht zeigt die Bahnen aus der Datei. Sie prüft nichts.`;
}

/** Turn the bytes of a layer into one path per kind and filament (coordinates in mm). @param {ArrayBuffer} buf @param {number} step */
function layersPaths(buf, step) {
  const paths = Object.assign(new Map(), { rim: buf.byteLength <= LAYERS_RIM_MAX }), view = new DataView(buf);
  for (let at = 0; at + LAYERS_HEADER <= buf.byteLength;) {
    const key = `${view.getUint8(at)}:${view.getUint8(at + 1)}`, count = view.getUint16(at + 2, true);
    let path = paths.get(key);
    if (!path) paths.set(key, path = new Path2D());
    at += LAYERS_HEADER;
    for (let i = 0; i < count; i++, at += LAYERS_POINT) path[i ? 'lineTo' : 'moveTo'](view.getInt16(at, true) * step, view.getInt16(at + 2, true) * step);
  }
  return paths;
}

/** Go to layer n (from 0): label at once, the drawing when it has arrived; only the latest wish is fetched. @param {LayersView} v @param {number} n */
async function layersShow(v, n) {
  v.n = Math.max(0, Math.min(v.info.layers.length - 1, n));
  layersLabel(v);
  if (v.loading) return;
  v.loading = true;
  try { await layersCatchUp(v); } catch (e) { $('#layers-hint', v.dialog).textContent = e.message; }
  v.loading = false;
}

/** Draw until the layer shown is the one wished for (of the same plate, in a window still open). @param {LayersView} v */
async function layersCatchUp(v) {
  const info = v.info;
  while (v.shown !== v.n && v.dialog.open && info === v.info) {
    const want = v.n;
    const layer = await layersGet(v, want);
    if (info !== v.info) return;
    Object.assign(v, { layer, shown: want });
    layersLegend(v);
    layersDraw(v);
  }
}

/** A layer from the few kept ones or from the server. @param {LayersView} v @param {number} n */
async function layersGet(v, n) {
  let layer = v.kept.get(n);
  if (layer) return layer;
  const res = await layersFetch(`layers/data?${v.query}&plate=${v.info.plate}&n=${n}`);
  layer = layersPaths(await res.arrayBuffer(), v.info.step);
  if (v.kept.size >= LAYERS_KEPT) v.kept.delete(v.kept.keys().next().value);
  v.kept.set(n, layer);
  return layer;
}

/** „Schicht 12 von 240, 2,40 mm“, slider and arrows. @param {LayersView} v */
function layersLabel(v) {
  const { info, n, dialog } = v;
  const height = info.layers[n].toLocaleString('de-DE', LAYERS_DIGITS);
  const cut = info.cut.includes(n) ? '. Sehr große Schicht: nur der erste Teil ist zu sehen' : '';
  $('#layers-at', dialog).textContent = `Schicht ${n + 1} von ${info.layers.length}, ${height} mm${cut}`;
  /** @type {HTMLInputElement} */ ($('#layers-range', dialog)).value = String(n + 1);
  /** @type {HTMLButtonElement} */ ($('#layers-prev', dialog)).disabled = n === 0;
  /** @type {HTMLButtonElement} */ ($('#layers-next', dialog)).disabled = n === info.layers.length - 1;
  layersUntouched(dialog);
}

/** Looking at a file is no input: closing must not ask whether to discard it (forms.js). @param {any} dialog */
function layersUntouched(dialog) {
  dialog.formBase = formBackValues(dialog);
}

/** Is the colour mode "by kind"? @param {LayersView} v */
const layersByKind = (v) => /** @type {HTMLSelectElement} */ ($('#layers-mode', v.dialog)).value === 'kind';
/** Colour of a filament: from the file, else from the palette. @param {LayersView} v @param {number} tool */
const layersFilament = (v, tool) => v.info.colors[tool] || LAYERS_PALETTE[tool % LAYERS_PALETTE.length];
/** Colour of a path "kind:filament". @param {LayersView} v @param {string} key */
function layersColor(v, key) {
  const [kind, tool] = key.split(':').map(Number);
  return layersByKind(v) ? (LAYERS_KINDS[kind] || LAYERS_KINDS[0])[1] : layersFilament(v, tool);
}

/** What the colours of this layer mean. @param {LayersView} v */
function layersLegend(v) {
  const keys = [...(v.layer || new Map()).keys()].map((k) => k.split(':').map(Number)).filter(([kind]) => kind !== LAYERS_TRAVEL);
  const numbers = [...new Set(keys.map(([kind, tool]) => (layersByKind(v) ? kind : tool)))].sort((a, b) => a - b);
  $('#layers-legend', v.dialog).innerHTML = numbers.map((n) => {
    const [name, color] = layersByKind(v) ? LAYERS_KINDS[n] || LAYERS_KINDS[0] : [`Filament ${n + 1}`, layersFilament(v, n)];
    return `<span><i class="dot" data-css="--c:${color}"></i> ${name}</span>`;
  }).join('');
}

/** Show the whole printed area (or the bed). @param {LayersView} v */
function layersFit(v) {
  const canvas = /** @type {HTMLCanvasElement} */ ($('#layers-cv', v.dialog));
  const [x1, y1, x2, y2] = v.info.box || v.info.bed || [0, 0, LAYERS_DEFAULT_MM, LAYERS_DEFAULT_MM];
  const w = canvas.clientWidth || LAYERS_DEFAULT_PX, h = canvas.clientHeight || LAYERS_DEFAULT_PX;
  const s = Math.min(w / Math.max(1, x2 - x1), h / Math.max(1, y2 - y1)) * LAYERS_FILL;
  v.fit = s;
  v.view = { s, x: w / 2 - ((x1 + x2) / 2) * s, y: h / 2 + ((y1 + y2) / 2) * s };
}

/** Draw bed and layer with the current view. @param {LayersView} v */
function layersDraw(v) {
  const canvas = /** @type {HTMLCanvasElement|null} */ ($('#layers-cv', v.dialog));
  if (!canvas || !v.layer) return;
  const ratio = window.devicePixelRatio || 1, w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  const ctx = canvas.getContext('2d'), { s, x, y } = v.view, style = getComputedStyle(canvas);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(ratio * s, 0, 0, -ratio * s, ratio * x, ratio * y);
  ctx.lineCap = ctx.lineJoin = 'round';
  layersDrawBed(ctx, v, style.getPropertyValue('--muted'));
  const travels = /** @type {HTMLInputElement} */ ($('#layers-travel', v.dialog)).checked;
  for (const [key, path] of v.layer) {
    if (key.startsWith(`${LAYERS_TRAVEL}:`)) continue;
    // a rim: white and black filament stay visible
    if (/** @type {any} */ (v.layer).rim) layersStroke(ctx, path, style.getPropertyValue('--muted'), Math.max(LAYERS_WIDTH, 1 / s) + LAYERS_RIM_PX / s);
    layersStroke(ctx, path, layersColor(v, key), Math.max(LAYERS_WIDTH, 1 / s));
  }
  if (travels) for (const [key, path] of v.layer) if (key.startsWith(`${LAYERS_TRAVEL}:`)) layersStroke(ctx, path, style.getPropertyValue('--text'), 1 / s);
}

/** One path in a colour and width. @param {CanvasRenderingContext2D} ctx @param {Path2D} path @param {string} color @param {number} width */
function layersStroke(ctx, path, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

/** Outline of the bed, if the file says how large it is. @param {CanvasRenderingContext2D} ctx @param {LayersView} v @param {string} color */
function layersDrawBed(ctx, v, color) {
  if (!v.info.bed) return;
  const [x1, y1, x2, y2] = v.info.bed;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1 / v.view.s;
  ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
}

/** Zoom by a factor around a point of the canvas (CSS pixels). @param {LayersView} v @param {number} factor @param {number} cx @param {number} cy */
function layersZoom(v, factor, cx, cy) {
  const { s, x, y } = v.view;
  const next = Math.max(v.fit * LAYERS_ZOOM_MIN, Math.min(v.fit * LAYERS_ZOOM_MAX, s * factor));
  v.view = { s: next, x: cx - ((cx - x) * next) / s, y: cy - ((cy - y) * next) / s };
}

/** Drag to move, wheel or two fingers to zoom. @param {LayersView} v @param {HTMLCanvasElement} canvas */
function layersPointer(v, canvas) {
  const fingers = new Map();
  /** Position of a pointer on the canvas. */
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  /** A finger left. */
  const drop = (e) => fingers.delete(e.pointerId);
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, at(e)); });
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('pointermove', (e) => {
    const before = fingers.get(e.pointerId);
    if (!before) return;
    const now = at(e), other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    fingers.set(e.pointerId, now);
    if (other) layersPinch(v, before, now, other);
    else v.view = { ...v.view, x: v.view.x + now[0] - before[0], y: v.view.y + now[1] - before[1] };
    layersDraw(v);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = at(e);
    layersZoom(v, e.deltaY < 0 ? LAYERS_WHEEL_STEP : 1 / LAYERS_WHEEL_STEP, x, y);
    layersDraw(v);
  }, { passive: false });
}

/** One of two fingers moved: zoom around the middle between them and move with it. @param {LayersView} v */
function layersPinch(v, before, now, other) {
  const was = Math.hypot(before[0] - other[0], before[1] - other[1]), is = Math.hypot(now[0] - other[0], now[1] - other[1]);
  v.view = { ...v.view, x: v.view.x + (now[0] - before[0]) / 2, y: v.view.y + (now[1] - before[1]) / 2 };
  if (was > 0 && is > 0) layersZoom(v, is / was, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
}

/** Buttons, slider, keys, drawing surface. @param {LayersView} v */
function layersWire(v) {
  const { dialog } = v, part = (id) => /** @type {any} */ ($(`#layers-${id}`, dialog));
  /** Colours changed. */
  const redraw = () => { layersLegend(v); layersDraw(v); };
  part('prev').addEventListener('click', () => layersShow(v, v.n - 1));
  part('next').addEventListener('click', () => layersShow(v, v.n + 1));
  part('range').addEventListener('input', (e) => layersShow(v, Number(e.target.value) - 1));
  part('mode').addEventListener('change', redraw);
  part('travel').addEventListener('change', redraw);
  part('plate').addEventListener('change', (e) => layersLoad(v, e.target.value));
  part('fit').addEventListener('click', () => { layersFit(v); layersDraw(v); });
  dialog.addEventListener('change', () => layersUntouched(dialog));
  dialog.addEventListener('keydown', (e) => layersKey(v, e));
  layersPointer(v, part('cv'));
  new ResizeObserver(() => layersDraw(v)).observe(part('cv'));
}

/** Arrow and page keys step through the layers (the slider does that by itself). @param {LayersView} v @param {KeyboardEvent} e */
function layersKey(v, e) {
  const step = LAYERS_KEYS[e.key];
  if (!step || !v.info || /** @type {Element} */ (e.target).matches('input, select')) return;
  e.preventDefault();
  layersShow(v, v.n + step);
}

document.addEventListener('click', (e) => {
  const button = /** @type {Element} */ (e.target).closest?.('[data-layers]');
  if (button) layersOpen(button.getAttribute('data-layers'));
});
