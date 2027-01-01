'use strict';
/*
 * Layerholm – chart of the spool card: remaining weight over real time, one point per booking or weighing, and dashed the
 * forecast until empty. Own small SVG in the look of charts.js. The line is stepped, because the weight only changes with a
 * booking, and it breaks where the remainder is unknown. Tap or arrow keys pick a point.
 */
// Prefix: histChart – global names of this file are called histChart… or HIST_CHART_… (tools/global-names.mjs checks this)

/** Choices of the period: days, 0 = everything */
const HIST_CHART_RANGES = [[30, '30 Tage'], [90, '90 Tage'], [0, 'Alles']];
const HIST_CHART_H = 170, HIST_CHART_MIN_W = 260;
const HIST_CHART_PAD = { left: 40, right: 8, top: 10, bottom: 24 };
/** Dots only up to this many points in view, a long history is a line with the picked point */
const HIST_CHART_DOTS = 60, HIST_CHART_DOT_R = 3.5, HIST_CHART_SEL_R = 6;
/** Text: gap to the axis, baseline below a grid line and below the plot, room around „heute“ */
const HIST_CHART_TEXT = { gap: 5, nudge: 4, drop: 17, before: 90, after: 110 };
const HIST_CHART_DAY = 86400000, HIST_CHART_MIN_DAYS = 7, HIST_CHART_AHEAD_DAYS = 30, HIST_CHART_NOON = 'T12:00:00';

/**
 * Moment of a booking: the time it was written when that was on the booked day, else noon of the booked day.
 * @param {AppSpoolBooking} b
 * @returns {number} ms
 */
function histChartTime(b) {
  const written = new Date(`${String(b.created_at).replace(' ', 'T')}Z`);
  return localIsoDate(written) === b.date ? written.getTime() : Date.parse(`${b.date}${HIST_CHART_NOON}`);
}
/** Why the weight changed, in words. @param {AppSpoolBooking} b @returns {string} */
function histChartReason(b) {
  if (b.source === 'print') return b.print_id ? `Druck: ${b.name}` : 'Gelöschter Druck';
  return { scale: 'Wiegung', manual: 'von Hand', 'print-undo': 'Rückbuchung', empty: 'Verbraucht', lost: 'Verloren gebucht', spoolman: 'Spoolman' }[b.source || ''] || 'Korrektur';
}
/** Value of a point: date, grams, change and reason. @param {AppSpoolBooking} b @returns {string} */
function histChartText(b) {
  const delta = b.delta_g ? ` (${b.delta_g > 0 ? '+' : '−'}${fmtNum(Math.abs(b.delta_g), 1)} g)` : '';
  return `${fmtDate(b.date)}: ${fmtNum(b.remaining_after, 0)} g${delta}, ${histChartReason(b)}`;
}
/**
 * Period shown: from the first booking or the chosen number of days until today, plus room for the forecast.
 * @param {AppHistChart} c
 * @returns {{ from: number, to: number }}
 */
function histChartSpan(c) {
  const first = c.points.length ? c.points[0].t : c.now;
  const from = c.range ? c.now - c.range * HIST_CHART_DAY : Math.min(first, c.now - HIST_CHART_MIN_DAYS * HIST_CHART_DAY);
  const ahead = c.days > 0 ? Math.min(c.days * HIST_CHART_DAY, Math.max(c.now - from, HIST_CHART_AHEAD_DAYS * HIST_CHART_DAY)) : 0;
  return { from, to: c.now + ahead };
}
/**
 * Conversion of time and grams into the picture.
 * @param {AppHistChart} c
 * @returns {AppHistFrame}
 */
function histChartFrame(c) {
  const { from, to } = histChartSpan(c), w = Math.max(HIST_CHART_MIN_W, c.width); // one unit is one pixel: the drawing keeps its height
  const scale = chartsScale([c.full, ...c.points.map((p) => p.b.remaining_after || 0)]);
  const x0 = HIST_CHART_PAD.left, x1 = w - HIST_CHART_PAD.right, y1 = HIST_CHART_H - HIST_CHART_PAD.bottom;
  return { w, from, to, scale, x0, x1, y1, x: (t) => x0 + ((t - from) / (to - from)) * (x1 - x0), y: (g) => y1 - (g / scale.hi) * (y1 - HIST_CHART_PAD.top) };
}
/**
 * The line up to one booking and on to its value.
 * @param {AppHistFrame} f
 * @param {string} d path so far
 * @param {number|null} level value before the booking
 * @param {number} t moment of the booking
 * @param {number|null} g value of the booking
 * @returns {string}
 */
function histChartStep(f, d, level, t, g) {
  const x = f.x(t).toFixed(1), start = !d && level !== null ? `M${f.x0} ${f.y(level).toFixed(1)}` : d;
  const flat = level === null ? start : `${start}H${x}`;
  if (g === null) return flat;
  return level === null ? `${flat}M${x} ${f.y(g).toFixed(1)}` : `${flat}V${f.y(g).toFixed(1)}`;
}
/**
 * The stepped line: flat until the next booking, broken where the remainder is unknown, carried on until today.
 * @param {AppHistChart} c
 * @param {AppHistFrame} f
 * @returns {string} SVG path data
 */
function histChartPath(c, f) {
  let d = '', level = /** @type {number|null} */ (null);
  for (const { t, b } of c.points) {
    if (t >= f.from) d = histChartStep(f, d, level, t, b.remaining_after);
    level = b.remaining_after;
  }
  if (level !== null && c.open) d += `${d ? '' : `M${f.x0} ${f.y(level).toFixed(1)}`}H${f.x(c.now).toFixed(1)}`;
  return d;
}
/** Dashed line from today's remainder to empty, cut at the right edge. @param {AppHistChart} c @param {AppHistFrame} f @returns {string} SVG */
function histChartForecast(c, f) {
  if (!(c.days > 0) || c.rest === null) return '';
  const end = Math.min(f.to, c.now + c.days * HIST_CHART_DAY), left = c.rest * (1 - (end - c.now) / (c.days * HIST_CHART_DAY));
  return `<path class="ch-line hist-fc" d="M${f.x(c.now).toFixed(1)} ${f.y(c.rest).toFixed(1)}L${f.x(end).toFixed(1)} ${f.y(left).toFixed(1)}"/>`;
}
/** Grid with grams on the left and the dates below. @param {AppHistChart} c @param {AppHistFrame} f @returns {string} SVG */
function histChartAxes(c, f) {
  const step = f.scale.ticks[1] - f.scale.ticks[0];
  const grid = f.scale.ticks.map((g) => `<line class="ch-grid" x1="${f.x0}" x2="${f.x1}" y1="${f.y(g).toFixed(1)}" y2="${f.y(g).toFixed(1)}"/>
    <text class="ch-lbl" x="${f.x0 - HIST_CHART_TEXT.gap}" y="${(f.y(g) + HIST_CHART_TEXT.nudge).toFixed(1)}" text-anchor="end">${esc(
      chartsAxisNumber(g, step).replace(/ k$/, '\u00a0kg'))}</text>`).join('');
  /** Date of a moment in German. @param {number} t @returns {string} */
  const date = (t) => fmtDate(localIsoDate(new Date(t)));
  /** Text below the axis. @param {number} t @param {string} anchor @param {string} [word] @returns {string} */
  const label = (t, anchor, word) => `<text class="ch-lbl" x="${f.x(t).toFixed(1)}" y="${f.y1 + HIST_CHART_TEXT.drop}" text-anchor="${anchor}">${word || date(t)}</text>`;
  const today = f.to > c.now && f.x(c.now) - f.x0 > HIST_CHART_TEXT.before && f.x1 - f.x(c.now) > HIST_CHART_TEXT.after ? label(c.now, 'middle', 'heute') : '';
  return grid + label(f.from, 'start') + today + label(f.to, 'end', f.to > c.now ? '' : 'heute');
}
/** Points in view that carry a value: only these can be picked. @param {AppHistChart} c @param {AppHistFrame} f @returns {AppHistPoint[]} */
const histChartShown = (c, f) => c.points.filter((p) => p.t >= f.from && p.b.remaining_after !== null);
/**
 * The drawing; a slider over the bookings for keyboard and screen reader.
 * @param {AppHistChart} c
 * @returns {string} HTML
 */
function histChartSvg(c) {
  const f = histChartFrame(c), shown = histChartShown(c, f);
  c.frame = f;
  c.shown = shown;
  const dots = shown.length > HIST_CHART_DOTS ? '' : shown.map((p) => `<circle class="ch-dot" cx="${f.x(p.t).toFixed(1)}" cy="${f.y(Number(p.b.remaining_after)).toFixed(1)}"
    r="${HIST_CHART_DOT_R}"/>`).join('');
  const now = c.rest === null ? '' : `, jetzt ${fmtNum(c.rest, 0)} g`, ahead = c.days > 0 ? `. Gestrichelt die Prognose, leer ${stockFcTxt(c.fc)}` : '';
  const label = `Restgewicht über die Zeit, ${shown.length} ${plural(shown.length, 'Buchung', 'Buchungen')}${now}${ahead}. Pfeiltasten wählen eine Buchung`;
  return `<svg viewBox="0 0 ${f.w} ${HIST_CHART_H}" class="ch-svg hist-svg" role="slider" tabindex="0" aria-label="${esc(label)}" aria-valuemin="1"
    aria-valuemax="${Math.max(1, shown.length)}" aria-valuenow="${Math.max(1, shown.length)}">${histChartAxes(c, f)}<path class="ch-line" d="${histChartPath(c, f)}"/>${
    histChartForecast(c, f)}${dots}<circle class="ch-dot hist-sel" r="${HIST_CHART_SEL_R}" hidden/></svg>`;
}
/**
 * Data of the chart from the answer of GET spoolusage.
 * @param {Spool} s
 * @param {any} d answer of GET spoolusage
 * @returns {AppHistChart}
 */
function histChartData(s, d) {
  const points = (d.history || []).map((b) => ({ b, t: histChartTime(b) })).sort((a, b) => a.t - b.t);
  const rest = stockRemainingInfo(s)?.g ?? null, fc = d.forecast || null;
  return { points, rest, fc, days: fc ? fc.days : 0, open: s.status !== 'empty', full: s.weight_g || DEFAULT_SPOOL_G, now: Math.max(Date.now(), ...points.map((p) => p.t)),
    range: Number(store.get('lpHistRange', 0)) || 0, width: 0, shown: [], frame: null, at: -1 };
}
/** Choice of the period and the drawing with the line that names the picked point. @param {AppHistChart} c @returns {string} HTML */
const histChartInner = (c) => `<div class="seg hist-range" role="group" aria-label="Zeitraum">${HIST_CHART_RANGES.map(([days, name]) => `<button type="button"
  data-hist="${days}" aria-pressed="${days === c.range}" class="${days === c.range ? 'on' : ''}">${name}</button>`).join('')}</div>${histChartSvg(c)}
  <div class="hist-read small muted">${c.shown.length ? 'Punkt antippen zeigt Datum und Grund' : 'In diesem Zeitraum keine Buchung'}</div>`;
/**
 * Show one booking: mark it and name it, with the way to its print.
 * @param {HTMLElement} box
 * @param {AppHistChart} c
 * @param {number} i index in c.shown
 * @returns {void}
 */
function histChartPick(box, c, i) {
  if (!c.shown.length || !c.frame) return;
  c.at = Math.max(0, Math.min(c.shown.length - 1, i));
  const { b, t } = c.shown[c.at], svg = /** @type {SVGElement} */ (box.querySelector('.hist-svg')), mark = /** @type {SVGElement} */ (box.querySelector('.hist-sel'));
  mark.removeAttribute('hidden');
  mark.setAttribute('cx', c.frame.x(t).toFixed(1));
  mark.setAttribute('cy', c.frame.y(Number(b.remaining_after)).toFixed(1));
  svg.setAttribute('aria-valuenow', String(c.at + 1));
  svg.setAttribute('aria-valuetext', histChartText(b));
  const out = /** @type {HTMLElement} */ (box.querySelector('.hist-read'));
  out.classList.remove('muted');
  out.innerHTML = `<span>${esc(histChartText(b))}</span>${b.print_id ? ` <a class="linkbtn" href="#printer?t=history&id=${b.print_id}">Zum Druck ›</a>` : ''}`;
  out.querySelector('a')?.addEventListener('click', () => formModal.close());
}
/** Nearest booking to a tap. @param {HTMLElement} box @param {AppHistChart} c @param {MouseEvent} ev @returns {void} */
function histChartTap(box, c, ev) {
  const svg = box.querySelector('.hist-svg'), f = c.frame;
  if (!svg || !f) return;
  const r = svg.getBoundingClientRect(), x = ((ev.clientX - r.left) / r.width) * f.w;
  const near = c.shown.reduce((best, p, i) => (Math.abs(f.x(p.t) - x) < Math.abs(f.x(c.shown[best].t) - x) ? i : best), 0);
  histChartPick(box, c, near);
}
/** Arrows, Home and End walk along the bookings, Enter opens the print. @param {HTMLElement} box @param {AppHistChart} c @param {KeyboardEvent} ev @returns {void} */
function histChartKey(box, c, ev) {
  if (!(/** @type {Element} */ (ev.target)).matches('.hist-svg')) return;
  const last = c.shown.length - 1, from = c.at < 0 ? last + 1 : c.at;
  const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: c.at < 0 ? last : from + 1, ArrowUp: c.at < 0 ? last : from + 1, Home: 0, End: last }[ev.key];
  if (ev.key === 'Enter') {
    ev.preventDefault(); // Enter would press „Fertig“ of the window
    /** @type {HTMLElement|null} */ (box.querySelector('.hist-read a'))?.click();
    return;
  }
  if (to === undefined) return;
  ev.preventDefault();
  histChartPick(box, c, to);
}
/**
 * Draw the chart into its place and attach tap, keys and the choice of the period (remembered).
 * @param {HTMLElement} box
 * @param {Spool} s
 * @param {any} d answer of GET spoolusage
 * @returns {void}
 */
function histChartMount(box, s, d) {
  const c = histChartData(s, d);
  if (!c.points.some((p) => p.b.remaining_after !== null)) {
    box.innerHTML = '<p class="muted small hist-none">Noch keine Buchung mit bekanntem Rest. Nach dem ersten Druck oder Wiegen siehst du hier den Verlauf.</p>';
    return;
  }
  c.width = box.clientWidth;
  box.innerHTML = histChartInner(c);
  box.addEventListener('keydown', (ev) => histChartKey(box, c, ev));
  box.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target), range = /** @type {HTMLElement|null} */ (target.closest('[data-hist]'));
    if (range) {
      Object.assign(c, { range: Number(range.dataset.hist), at: -1 });
      store.set('lpHistRange', c.range);
      box.innerHTML = histChartInner(c);
      /** @type {HTMLElement|null} */ (box.querySelector(`[data-hist="${c.range}"]`))?.focus();
    } else if (target.closest('.hist-svg')) histChartTap(box, c, ev);
  });
}
