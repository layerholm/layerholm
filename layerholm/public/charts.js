'use strict';
/*
 * Layerholm – charts as own SVG (no library, nothing goes onto the network): bars, line, area and – where shares matter – pie.
 * The choice of chart type applies per chart and user (server: comfort/charttypes). Colours come from the style variables, so
 * they fit light and dark. Every chart has values on tap and a table as an alternative to the picture.
 */
// Prefix: charts – global names of this file are called charts… or CHARTS_… (tools/global-names.mjs checks this)

/**
 * Description of a chart.
 * @typedef {{ id: string, title: string, labels: string[], values: number[], format: (v: number) => string, xlabels?: string[], hrefs?: string[],
 *   share?: boolean, horizontal?: boolean, unit?: string }} ChartsSpec
 *   labels = full names (tooltip, table), xlabels = short axis labels, share = shares (pie allowed), horizontal = categories instead of a time series
 */
const CHARTS_NAMES = { bar: 'Balken', line: 'Linie', area: 'Fläche', pie: 'Torte' };
const CHARTS_PIE_SLICES = 6; // more slices are merged into "Other"
const CHARTS_COLORS = ['var(--accent)', 'var(--warn)', 'var(--ok)', 'var(--danger)', 'var(--muted)', 'color-mix(in srgb, var(--accent) 50%, var(--text))'];
const CHARTS_PAD = { left: 46, right: 10, top: 14, bottom: 30 };
const CHARTS_HEIGHT = 210;
const CHARTS_TICKS = 4, CHARTS_STEPS = [1, 2, 2.5, 5, 10], CHARTS_EPSILON = 0.001, CHARTS_ROUND = 1e6, CHARTS_PERCENT = 100;
const CHARTS_K = 1000, CHARTS_DECIMALS = 6, CHARTS_BASE = 10; // axis numbers from 1000 on as „1,2 k“
const CHARTS_LABEL_GAP = 6, CHARTS_LABEL_NUDGE = 4, CHARTS_LABEL_DROP = 17, CHARTS_LABEL_PX = 30, CHARTS_LABEL_CHARS = 9;
const CHARTS_BAR_SHARE = 0.7, CHARTS_MIN_BAR_H = 1.5, CHARTS_DOTS_MANY = 20, CHARTS_DOT_R = 3.5, CHARTS_DOT_R_SMALL = 2;
const CHARTS_PIE_R = 80, CHARTS_PIE_C = 90, CHARTS_PIE_FULL = 0.01, CHARTS_FALLBACK_W = 340, CHARTS_VIEW_PAD = 32, CHARTS_HALF = 0.5;
const CHARTS_MIN_W = 280, CHARTS_MAX_W = 680;
/** Chosen types of the logged-in user (chart → type); null = not loaded yet */
let chartsPrefs = /** @type {Record<string, string>|null} */ (null);
/** Charts of the page by number, so that a change of type can redraw */
const CHARTS_SPECS = /** @type {Map<string, ChartsSpec>} */ (new Map());

/**
 * Load the chosen types (once per page load); without an answer the defaults apply.
 * @returns {Promise<void>}
 */
async function chartsLoad() {
  try { chartsPrefs = (await api('GET', 'comfort/charttypes')).types || {}; } catch { chartsPrefs = {}; }
}
/**
 * Allowed kinds of a chart.
 * @param {ChartsSpec} spec
 * @returns {string[]}
 */
const chartsKinds = (spec) => (spec.share && spec.values.some((v) => v > 0) ? ['bar', 'line', 'area', 'pie'] : ['bar', 'line', 'area']);
/**
 * Chosen type, otherwise bars; a choice that is not (or no longer) allowed does not count.
 * @param {ChartsSpec} spec
 * @returns {string}
 */
function chartsKind(spec) {
  const chosen = chartsPrefs && chartsPrefs[spec.id];
  return chosen && chartsKinds(spec).includes(chosen) ? chosen : 'bar';
}
/**
 * Axis with round steps: smallest and largest value including ticks.
 * @param {number[]} values
 * @returns {{ lo: number, hi: number, ticks: number[] }}
 */
function chartsScale(values) {
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  if (max === 0 && min === 0) return { lo: 0, hi: 1, ticks: [0, 1] };
  const span = Math.max(max - min, CHARTS_EPSILON), raw = span / CHARTS_TICKS, mag = CHARTS_STEPS[CHARTS_STEPS.length - 1] ** Math.floor(Math.log10(raw));
  const step = CHARTS_STEPS.map((m) => m * mag).find((s) => s >= raw) || raw;
  const lo = Math.floor(min / step) * step, hi = Math.max(Math.ceil(max / step) * step, lo + step);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, k) => Math.round((lo + k * step) * CHARTS_ROUND) / CHARTS_ROUND);
  return { lo, hi, ticks };
}
/** Decimal places that write a number exactly (up to CHARTS_DECIMALS). @param {number} n @returns {number} */
function chartsDecimals(n) {
  let d = 0;
  while (d < CHARTS_DECIMALS && Math.abs(Math.round(n * CHARTS_BASE ** d) - n * CHARTS_BASE ** d) > CHARTS_EPSILON) d++;
  return d;
}
/**
 * Short number for the axis (1.2 k). The decimals follow the step, so that two grid lines never read the same.
 * @param {number} v
 * @param {number} step distance between two grid lines
 * @returns {string}
 */
function chartsAxisNumber(v, step) {
  const unit = Math.abs(v) >= CHARTS_K ? CHARTS_K : 1;
  return `${fmtNum(v / unit, chartsDecimals(step / unit))}${unit > 1 ? ' k' : ''}`;
}
/**
 * Frame of the chart: width by available space, plot area and conversion of the values.
 * @param {ChartsSpec} spec
 * @param {{ lo: number, hi: number }} scale
 * @returns {{ w: number, h: number, x0: number, x1: number, y0: number, y1: number, y: (v: number) => number, slot: number }}
 */
function chartsFrame(spec, scale) {
  const w = Math.max(CHARTS_MIN_W, Math.min(CHARTS_MAX_W, (document.querySelector('.view')?.clientWidth || CHARTS_FALLBACK_W) - CHARTS_VIEW_PAD));
  const x0 = CHARTS_PAD.left, x1 = w - CHARTS_PAD.right, y0 = CHARTS_PAD.top, y1 = CHARTS_HEIGHT - CHARTS_PAD.bottom;
  return { w, h: CHARTS_HEIGHT, x0, x1, y0, y1, y: (v) => y1 - ((v - scale.lo) / (scale.hi - scale.lo)) * (y1 - y0), slot: (x1 - x0) / Math.max(1, spec.values.length) };
}
/**
 * Grid, values on the left and labels below.
 * @param {ChartsSpec} spec
 * @param {ReturnType<typeof chartsFrame>} f
 * @param {ReturnType<typeof chartsScale>} scale
 * @returns {string} SVG
 */
function chartsAxes(spec, f, scale) {
  const step = scale.ticks[1] - scale.ticks[0];
  const grid = scale.ticks.map((t) => `<line class="ch-grid" x1="${f.x0}" x2="${f.x1}" y1="${f.y(t).toFixed(1)}" y2="${f.y(t).toFixed(1)}"/>
    <text class="ch-lbl" x="${f.x0 - CHARTS_LABEL_GAP}" y="${(f.y(t) + CHARTS_LABEL_NUDGE).toFixed(1)}" text-anchor="end">${esc(chartsAxisNumber(t, step))}</text>`).join('');
  const names = (spec.xlabels || spec.labels).map((t, i) => /** @type {[string, number]} */ ([t, i])).filter(([t]) => t);
  const every = Math.max(1, Math.ceil((names.length * CHARTS_LABEL_PX) / (f.x1 - f.x0)));
  const bottom = names.filter((_, i) => i % every === 0).map(([t, i]) => `<text class="ch-lbl" x="${(f.x0 + f.slot * (i + CHARTS_HALF)).toFixed(1)}"
    y="${f.y1 + CHARTS_LABEL_DROP}" text-anchor="middle">${esc(textCut(t, CHARTS_LABEL_CHARS))}</text>`).join('');
  return `${grid}<line class="ch-axis" x1="${f.x0}" x2="${f.x1}" y1="${f.y(0).toFixed(1)}" y2="${f.y(0).toFixed(1)}"/>${bottom}`;
}
/**
 * Tap area: rectangle or point per value with tooltip text.
 * @param {ChartsSpec} spec
 * @param {number} i
 * @param {string} shape SVG shape of the glyph
 * @returns {string} SVG
 */
const chartsMark = (spec, i, shape) => `<g class="ch-mark" data-i="${i}"><title>${esc(spec.labels[i])}: ${esc(spec.format(spec.values[i]))}</title>${shape}</g>`;
/**
 * Vertical bars.
 * @param {ChartsSpec} spec
 * @param {ReturnType<typeof chartsFrame>} f
 * @returns {string} SVG
 */
function chartsBars(spec, f) {
  const bw = Math.max(2, f.slot * CHARTS_BAR_SHARE), zero = f.y(0);
  return spec.values.map((v, i) => {
    const top = f.y(v), x = f.x0 + f.slot * i + (f.slot - bw) / 2;
    return chartsMark(spec, i, `<rect class="ch-bar" x="${x.toFixed(1)}" y="${Math.min(top, zero).toFixed(1)}" width="${bw.toFixed(1)}"
      height="${Math.max(CHARTS_MIN_BAR_H, Math.abs(zero - top)).toFixed(1)}" rx="2"/>
      <rect class="ch-hit" x="${(f.x0 + f.slot * i).toFixed(1)}" y="${f.y0}" width="${f.slot.toFixed(1)}" height="${f.y1 - f.y0}"/>`);
  }).join('');
}
/**
 * Line or area with points.
 * @param {ChartsSpec} spec
 * @param {ReturnType<typeof chartsFrame>} f
 * @param {boolean} filled with area below
 * @returns {string} SVG
 */
function chartsLine(spec, f, filled) {
  const pts = spec.values.map((v, i) => [f.x0 + f.slot * (i + CHARTS_HALF), f.y(v)]);
  const path = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = filled && pts.length ? `<path class="ch-area"
    d="${path} L${pts[pts.length - 1][0].toFixed(1)} ${f.y(0).toFixed(1)} L${pts[0][0].toFixed(1)} ${f.y(0).toFixed(1)} Z"/>` : '';
  const dots = pts.map(([x, y], i) => chartsMark(spec, i, `<circle class="ch-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}"
    r="${pts.length > CHARTS_DOTS_MANY ? CHARTS_DOT_R_SMALL : CHARTS_DOT_R}"/>
    <rect class="ch-hit" x="${(x - f.slot / 2).toFixed(1)}" y="${f.y0}" width="${f.slot.toFixed(1)}" height="${f.y1 - f.y0}"/>`)).join('');
  return `${area}<path class="ch-line" d="${path}"/>${dots}`;
}
/**
 * Pie slices including the merge into "Other"; positive values only.
 * @param {ChartsSpec} spec
 * @returns {Array<{ label: string, value: number, index: number }>}
 */
function chartsSlices(spec) {
  const parts = spec.values.map((value, index) => ({ label: spec.labels[index], value, index })).filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  if (parts.length <= CHARTS_PIE_SLICES) return parts;
  const rest = parts.slice(CHARTS_PIE_SLICES - 1);
  return [...parts.slice(0, CHARTS_PIE_SLICES - 1), { label: 'Übrige', value: rest.reduce((s, p) => s + p.value, 0), index: -1 }];
}
/**
 * Pie with legend as a list.
 * @param {ChartsSpec} spec
 * @returns {string} HTML
 */
function chartsPie(spec) {
  const slices = chartsSlices(spec), total = slices.reduce((s, p) => s + p.value, 0), r = CHARTS_PIE_R, c = CHARTS_PIE_C;
  let angle = -Math.PI / 2;
  const arcs = slices.map((p, k) => {
    const next = angle + (p.value / total) * Math.PI * 2, big = next - angle > Math.PI ? 1 : 0;
    const d = slices.length === 1 ? `M${c} ${c - r} A${r} ${r} 0 1 1 ${c - CHARTS_PIE_FULL} ${c - r} Z`
      : `M${c} ${c} L${(c + r * Math.cos(angle)).toFixed(2)} ${(c + r * Math.sin(angle)).toFixed(2)} A${r} ${r} 0 ${big} 1 ${(c + r * Math.cos(next)).toFixed(2)} ${(c + r
        * Math.sin(next)).toFixed(2)} Z`;
    angle = next;
    return `<g class="ch-mark" data-i="${p.index}" data-k="${k}"><title>${esc(p.label)}: ${esc(spec.format(p.value))} (${fmtNum((p.value / total) * CHARTS_PERCENT, 0)} %)</title>
      <path class="ch-slice" d="${d}" data-css="fill:${CHARTS_COLORS[k % CHARTS_COLORS.length]}"/></g>`;
  }).join('');
  const legend = slices.map((p, k) => `<li><span class="ch-key" data-css="background:${CHARTS_COLORS[k % CHARTS_COLORS.length]}"></span><span class="grow">${esc(p.label)}</span>
    <b>${esc(spec.format(p.value))}</b> <span class="muted small">${fmtPct(fmtNum((p.value / total) * CHARTS_PERCENT, 0))}</span></li>`).join('');
  return `<div class="ch-pie"><svg viewBox="0 0 180 180" class="ch-svg" role="img" aria-label="${esc(chartsSummary(spec, 'pie'))}">${arcs}</svg><ul
    class="ch-legend">${legend}</ul></div>`;
}
/**
 * Horizontal bars for categories (categories, materials): name on the left, value on the right, tappable as before.
 * @param {ChartsSpec} spec
 * @returns {string} HTML
 */
function chartsRows(spec) {
  const max = Math.max(CHARTS_EPSILON, ...spec.values.map((v) => Math.max(0, v)));
  return `<div class="bars ch-rows">${spec.values.map((v, i) => `<${spec.hrefs && spec.hrefs[i] ? `a href="${spec.hrefs[i]}"` : 'div'} class="bar-row ch-mark" data-i="${i}">
    <span>${esc(spec.labels[i])}</span><span class="track"><span class="fill"
      data-css="display:block;width:${(Math.max(0, v) / max) * CHARTS_PERCENT}%"></span></span><span class="val">${esc(spec.format(v))}</span>
    </${spec.hrefs && spec.hrefs[i] ? 'a' : 'div'}>`).join('')}</div>`;
}
/**
 * Sentence for screen readers: what the chart shows.
 * @param {ChartsSpec} spec
 * @param {string} kind
 * @returns {string}
 */
function chartsSummary(spec, kind) {
  if (!spec.values.length) return `${spec.title}: keine Werte`;
  const top = spec.values.indexOf(Math.max(...spec.values));
  return `${spec.title}, ${CHARTS_NAMES[kind]}diagramm mit ${spec.values.length} ${plural(spec.values.length,
      'Wert', 'Werten')}. Höchster Wert: ${spec.labels[top]}, ${spec.format(spec.values[top])}. Die Werte
    stehen auch in der Tabelle darunter.`;
}
/**
 * Drawing for the chosen type.
 * @param {ChartsSpec} spec
 * @param {string} kind bar, line, area or pie
 * @returns {string} HTML
 */
function chartsDraw(spec, kind) {
  if (kind === 'pie') return chartsPie(spec);
  if (kind === 'bar' && spec.horizontal) return chartsRows(spec);
  const scale = chartsScale(spec.values), f = chartsFrame(spec, scale);
  const marks = kind === 'bar' ? chartsBars(spec, f) : chartsLine(spec, f, kind === 'area');
  return `<svg viewBox="0 0 ${f.w} ${f.h}" class="ch-svg" role="img" aria-label="${esc(chartsSummary(spec, kind))}">${chartsAxes(spec, f, scale)}${marks}</svg>`;
}
/**
 * Table with all values as an alternative to the picture.
 * @param {ChartsSpec} spec
 * @returns {string} HTML
 */
const chartsTable = (spec) => `<details class="ch-table"><summary class="small">Als Tabelle</summary><div class="tbl-wrap"><table class="tbl"><caption
  class="sr-only">${esc(spec.title)}</caption>
  <tr><th scope="col">${spec.horizontal ? 'Name' : 'Zeitraum'}</th><th scope="col">${esc(spec.unit || 'Wert')}</th></tr>${spec.labels.map((l, i) => `<tr><th
    scope="row">${esc(l)}</th>
  <td>${esc(spec.format(spec.values[i]))}</td></tr>`).join('')}</table></div></details>`;
/**
 * Buttons for choosing the type.
 * @param {ChartsSpec} spec
 * @param {string} kind chosen type
 * @returns {string} HTML
 */
const chartsChooser = (spec, kind) => `<div class="seg ch-seg" role="group" aria-label="Diagrammart: ${esc(spec.title)}">${chartsKinds(spec).map((k) => `<button
  type="button" data-ch-kind="${k}"
  aria-pressed="${k === kind}" class="${k === kind ? 'on' : ''}">${CHARTS_NAMES[k]}</button>`).join('')}</div>`;
/**
 * Content of a chart (choice, picture, value display, table) for the chosen type.
 * @param {ChartsSpec} spec
 * @param {string} kind
 * @returns {string} HTML
 */
const chartsInner = (spec, kind) => `${spec.values.length ? chartsChooser(spec, kind) : ''}<div>${spec.values.length ? chartsDraw(spec, kind) :
  '<span class="muted">Noch keine Daten</span>'}</div>
  <div class="ch-readout small" aria-live="polite"></div>${spec.values.length ? chartsTable(spec) : ''}`;
/**
 * Chart as HTML; call chartsBind(view) afterwards.
 * @param {ChartsSpec} spec
 * @returns {string} HTML
 */
function chartsHtml(spec) {
  CHARTS_SPECS.set(spec.id, spec);
  return `<div class="ch" data-chart="${spec.id}">${chartsInner(spec, chartsKind(spec))}</div>`;
}
/**
 * Show the value on tap or hover.
 * @param {HTMLElement} box chart
 * @param {ChartsSpec} spec
 * @param {Element} mark tapped area
 * @returns {void}
 */
function chartsShowValue(box, spec, mark) {
  const i = Number(/** @type {HTMLElement} */ (mark).dataset.i), out = box.querySelector('.ch-readout');
  if (!out || !(i >= 0) || i >= spec.values.length) return;
  const link = spec.hrefs && spec.hrefs[i] ? ` <a href="${spec.hrefs[i]}">Öffnen ›</a>` : '';
  out.innerHTML = `<b>${esc(spec.labels[i])}</b>: ${esc(spec.format(spec.values[i]))}${link}`;
}
/**
 * Switch kind: save (per user) and redraw.
 * @param {HTMLElement} box chart
 * @param {ChartsSpec} spec
 * @param {string} kind
 * @returns {Promise<void>}
 */
async function chartsChoose(box, spec, kind) {
  if (chartsPrefs?.[spec.id] === kind) return; // the second tap of a double tap saves nothing again
  chartsPrefs = { ...(chartsPrefs || {}), [spec.id]: kind };
  box.innerHTML = chartsInner(spec, kind);
  /** @type {HTMLElement|null} */ (box.querySelector(`[data-ch-kind="${kind}"]`))?.focus();
  try { await api('PUT', 'comfort/charttypes', { chart: spec.id, type: kind }); } catch { /* comfort only: without saving the choice applies until reload */ }
}
/**
 * Attach the operation of all charts below one element (one listener, the charts may redraw).
 * @param {HTMLElement} root
 * @returns {void}
 */
function chartsBind(root) {
  if (root.dataset.chBound) return;
  root.dataset.chBound = '1';
  root.addEventListener('click', (ev) => {
    const target = /** @type {Element} */ (ev.target), box = /** @type {HTMLElement|null} */ (target.closest('.ch'));
    const spec = box && CHARTS_SPECS.get(box.dataset.chart || '');
    if (!box || !spec) return;
    const button = target.closest('[data-ch-kind]'), mark = target.closest('.ch-mark');
    if (button) void chartsChoose(box, spec, /** @type {HTMLElement} */ (button).dataset.chKind || 'bar');
    else if (mark && !target.closest('a')) chartsShowValue(box, spec, mark);
  });
}
