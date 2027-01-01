'use strict';
/* Layerholm – what the month and year review share: the distance the filament makes up and the summary picture (one big number, the colours of
   the period, a few figures). The picture is drawn and saved on this device and holds no amounts and no names of prints or customers.
   Depends on basics.js, pages.js (pagesFmtHours), stock.js (stockMetersOf), month-review.js (theme, fit, save). */
// Prefix: reviewPicture – global names in this file are called reviewPicture… or REVIEW_PICTURE_… (tools/global-names.mjs checks this)

const REVIEW_PICTURE_GRAMS_PER_KG = 1000, REVIEW_PICTURE_METERS_PER_KM = 1000;
/** Length of a football pitch and of a marathon, in metres. */
const REVIEW_PICTURE_PITCH_M = 105, REVIEW_PICTURE_MARATHON_M = 42195, REVIEW_PICTURE_MIN_PITCHES = 2;
/** Layout in pixels on the square of MONTH_REVIEW_PX: font sizes and baselines of the head, height and place of the colour bar. */
const REVIEW_PICTURE_TOP = { big: 128, sub: 26, bigAt: 206, subAt: 262, barAt: 290, bar: 56, round: 12, legendAt: 378, legend: 22, legendGap: 30 };
/** The dot of the legend, the row of figures and the foot line. */
const REVIEW_PICTURE_LOW = { dot: 7, figureAt: 508, figure: 34, label: 20, labelGap: 28, foot: 18, footAt: 576, gap: 24 };
/** The legend has two names per row; a name starts so many dot radii after its column. */
const REVIEW_PICTURE_COLUMNS = 2, REVIEW_PICTURE_TEXT_AT = 3, REVIEW_PICTURE_TEXT_CUT = 4, REVIEW_PICTURE_PERCENT = 100, REVIEW_PICTURE_TURN = 2 * Math.PI;
/** Colours named below the bar; the rest is „andere“. */
const REVIEW_PICTURE_COLORS = 4;

/**
 * Metres of 1.75 mm filament in a period, each variety with its density (as „Restlänge in Metern“ computes it), grams without a spool as PLA.
 * @param {{ kg: number, lengths?: { manufacturer?: string, material?: string, color?: string, g: number }[] }} r answer of GET review or monthreview
 * @returns {number}
 */
function reviewPictureMeters(r) {
  const known = r.lengths || [];
  const rest = r.kg * REVIEW_PICTURE_GRAMS_PER_KG - known.reduce((sum, v) => sum + v.g, 0);
  return [...known, { g: rest }].reduce((sum, v) => sum + stockMetersOf(/** @type {Spool} */ (/** @type {unknown} */ (v)), v.g), 0);
}
/** A distance as the person reads it: metres, from 1000 m on kilometres with one decimal. @param {number} meters */
const reviewPictureDistance = (meters) => (meters >= REVIEW_PICTURE_METERS_PER_KM
  ? `${fmtNum(meters / REVIEW_PICTURE_METERS_PER_KM, 1)} km` : `${fmtNum(meters, 0)} m`);
/** Something to picture the distance by; empty when it is too short for one. @param {number} meters */
function reviewPictureCompare(meters) {
  if (meters >= REVIEW_PICTURE_MARATHON_M) {
    const runs = meters / REVIEW_PICTURE_MARATHON_M;
    return `etwa ${countText(runs, 1, 'Marathonstrecke', 'Marathonstrecken')}`;
  }
  const pitches = Math.round(meters / REVIEW_PICTURE_PITCH_M);
  return pitches >= REVIEW_PICTURE_MIN_PITCHES ? `etwa ${fmtNum(pitches, 0)} Fußballfelder lang` : '';
}

/** The colours of the bar: the most used ones with their share, the rest as one. @param {any} r */
function reviewPictureColors(r) {
  const top = (r.colors || []).slice(0, REVIEW_PICTURE_COLORS).map((c) => ({ name: c.color || 'ohne Farbe', hex: spoolHex(c), more: moreColors(c.more_colors), g: c.g }));
  const rest = r.kg * REVIEW_PICTURE_GRAMS_PER_KG - top.reduce((sum, c) => sum + c.g, 0);
  return rest >= 1 && top.length ? [...top, { name: 'sonstige Farben', hex: '', g: rest }] : top;
}

/** The dot of the legend, one sector per colour. @param {CanvasRenderingContext2D} g @param {string[]} fields @param {{ x: number, y: number, r: number }} at */
function reviewPictureDot(g, fields, { x, y, r }) {
  fields.forEach((hex, i) => {
    g.fillStyle = hex; g.beginPath(); g.moveTo(x, y);
    g.arc(x, y, r, (REVIEW_PICTURE_TURN * i) / fields.length, (REVIEW_PICTURE_TURN * (i + 1)) / fields.length); g.fill();
  });
  g.beginPath(); g.arc(x, y, r, 0, REVIEW_PICTURE_TURN); g.stroke();
}

/** The colour bar with the names of its parts. @param {CanvasRenderingContext2D} g @param {any[]} colors @param {Record<string, string>} t theme */
function reviewPictureBar(g, colors, t) {
  const { pad, size } = MONTH_REVIEW_PX, P = REVIEW_PICTURE_TOP, { dot } = REVIEW_PICTURE_LOW;
  const width = size - pad - pad, column = width / REVIEW_PICTURE_COLUMNS, total = colors.reduce((sum, c) => sum + c.g, 0);
  let x = pad;
  g.save();
  g.beginPath(); g.roundRect(pad, P.barAt, width, P.bar, P.round); g.clip();
  for (const c of colors) {
    const w = (width * c.g) / total, fields = [c.hex || t.line, ...(c.more || [])]; // several colours: stripes above each other
    fields.forEach((hex, i) => { g.fillStyle = hex; g.fillRect(x, P.barAt + (P.bar * i) / fields.length, w, P.bar / fields.length); });
    x += w;
  }
  g.restore();
  g.strokeStyle = t.muted; g.lineWidth = 1; g.beginPath(); g.roundRect(pad, P.barAt, width, P.bar, P.round); g.stroke(); // white stays visible
  g.font = `500 ${P.legend}px system-ui, sans-serif`;
  colors.forEach((c, i) => {
    const left = pad + (i % REVIEW_PICTURE_COLUMNS) * column, y = P.legendAt + Math.floor(i / REVIEW_PICTURE_COLUMNS) * P.legendGap;
    reviewPictureDot(g, [c.hex || t.line, ...(c.more || [])], { x: left + dot, y: y - dot, r: dot });
    g.fillStyle = t.text;
    g.fillText(`${c.name} ${fmtNum((c.g / total) * REVIEW_PICTURE_PERCENT, 0)} %`, left + REVIEW_PICTURE_TEXT_AT * dot, y, column - REVIEW_PICTURE_TEXT_CUT * dot);
  });
}

/** Width each figure needs, its value or its label, with the values in this font size.
 * @param {CanvasRenderingContext2D} g
 * @param {[string, string][]} figures
 * @param {number} px
 * @returns {number[]} */
function reviewPictureWidths(g, figures, px) {
  const P = REVIEW_PICTURE_LOW;
  return figures.map(([value, label]) => {
    g.font = `500 ${P.label}px system-ui, sans-serif`;
    const under = g.measureText(label).width;
    g.font = `700 ${px}px system-ui, sans-serif`;
    return Math.max(under, g.measureText(value).width);
  });
}

/** The row of small figures at the bottom: thirds, and when one of them is too long for its third („12.345 h 59 min“) every figure
 * gets the width it needs, in a smaller font if all of them still do not fit.
 * @param {CanvasRenderingContext2D} g
 * @param {[string, string][]} figures
 * @param {Record<string, string>} t */
function reviewPictureFigures(g, figures, t) {
  const { pad, size } = MONTH_REVIEW_PX, P = REVIEW_PICTURE_LOW, avail = size - pad - pad, step = avail / figures.length;
  let px = P.figure, widths = reviewPictureWidths(g, figures, px);
  const even = widths.every((w) => w <= step - P.gap);
  const room = avail - P.gap * (figures.length - 1);
  /** Width all figures need together. @returns {number} */
  const need = () => widths.reduce((sum, w) => sum + w, 0);
  while (!even && px > P.label && need() > room) widths = reviewPictureWidths(g, figures, --px);
  const spare = Math.max(0, room - need()) / (figures.length - 1);
  let x = pad;
  figures.forEach(([value, label], i) => {
    g.fillStyle = t.text; g.font = `700 ${px}px system-ui, sans-serif`; g.fillText(value, x, P.figureAt);
    g.fillStyle = t.muted; g.font = `500 ${P.label}px system-ui, sans-serif`; g.fillText(label, x, P.figureAt + P.labelGap);
    x += even ? step : widths[i] + P.gap + spare;
  });
}

/** Draw the summary picture of a period. @param {HTMLCanvasElement} canvas @param {any} r @param {string} label month or year */
function reviewPictureDraw(canvas, r, label) {
  const { pad, size, title } = MONTH_REVIEW_PX, P = REVIEW_PICTURE_TOP, low = REVIEW_PICTURE_LOW;
  const t = monthReviewTheme(), g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  monthReviewFrame(canvas, g, t);
  g.fillStyle = t.muted; g.font = `600 ${title}px system-ui, sans-serif`; g.fillText(label, pad, pad + title);
  g.fillStyle = t.accent; monthReviewFit(g, fmtKg(r.kg, 2), P.bigAt, P.big, size - pad - pad);
  g.fillStyle = t.muted; g.font = `500 ${P.sub}px system-ui, sans-serif`; g.fillText('Filament verdruckt', pad, P.subAt);
  reviewPictureBar(g, reviewPictureColors(r), t);
  reviewPictureFigures(g, [[fmtNum(r.prints, 0), plural(r.prints, 'Druck', 'Drucke')], [pagesFmtHours(r.hours, true), 'Druckzeit'],
    [reviewPictureDistance(reviewPictureMeters(r)), 'Strecke (ca.)']], t);
  g.fillStyle = t.muted; g.font = `500 ${low.foot}px system-ui, sans-serif`; g.fillText('Layerholm', pad, low.footAt);
}

/** Place of the summary picture on a review page. @param {any} r @param {string} label @returns {string} HTML */
const reviewPictureHtml = (r, label) => `<figure class="mr-card mr-sum"><canvas data-sum role="img" aria-label="${esc(`${label}: ${fmtKg(r.kg, 2)
}, ${fmtNum(r.prints, 0)} ${plural(r.prints, 'Druck', 'Drucke')}`)}"></canvas>
  <button type="button" class="btn block" data-sumsave>Als Bild speichern</button></figure>`;
/** Draw it and wire its button. @param {any} r @param {string} label @param {string} file name without ending */
function reviewPictureShow(r, label, file) {
  const canvas = /** @type {HTMLCanvasElement|null} */ ($('[data-sum]'));
  if (!canvas) return;
  reviewPictureDraw(canvas, r, label);
  $('[data-sumsave]').addEventListener('click', () => monthReviewSave(canvas, file));
}
