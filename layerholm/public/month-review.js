'use strict';
/* Layerholm – monthly review (page monthreview): cards for the month, each can be saved as an image. The images are created on this device. */
// Prefix: monthReview – global names in this file are called monthReview… or MONTH_REVIEW_… (tools/global-names.mjs checks this)

/* The cards hold only numbers and colour or material names. They never hold print names, customers or guests: people share these pictures. */

let monthReviewMonth = null;
const MONTH_REVIEW_HOURS_PER_DAY = 24, MONTH_REVIEW_PERCENT = 100;
const MONTH_REVIEW_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Picture layout in pixels: edge length, padding, font sizes, line distance. */
const MONTH_REVIEW_PX = { size: 600, pad: 44, title: 30, big: 112, bigMin: 44, line: 30, lineGap: 44, foot: 22, radius: 28, border: 3 };
/** Most lines of detail on one card: all cost kinds and the own power. */
const MONTH_REVIEW_MAX_LINES = 8, MONTH_REVIEW_LEADING = 4;

/** Month as text, e.g. "November 2026". @param {string} month YYYY-MM @returns {string} */
function monthReviewLabel(month) {
  const [year, mm] = month.split('-');
  return `${MONTH_REVIEW_NAMES[Number(mm) - 1] || ''} ${year}`;
}

/**
 * Cards of a month. A card without anything to show is left out.
 * @param {any} r answer of GET monthreview
 * @returns {{ id: string, title: string, big: string, lines: string[] }[]}
 */
function monthReviewCards(r) {
  if (!r.prints) return [];
  const color = r.colors[0], material = r.materials[0];
  const cards = [
    { id: 'prints', title: plural(r.prints, 'Druck', 'Drucke'), big: fmtNum(r.prints, 0),
      lines: [`${fmtNum(r.ok, 0)} davon gelungen`, ...(r.unrated ? [`${fmtNum(r.unrated, 0)} noch nicht bewertet`] : [])] },
    { id: 'hours', title: 'Druckstunden', big: pagesFmtHours(r.hours), lines: [`${countText(r.hours / MONTH_REVIEW_HOURS_PER_DAY, 1, 'Tag', 'Tage')} am Stück`] },
    { id: 'filament', title: 'Filament', big: fmtKg(r.kg, 2), lines: r.colors.map((c) => `${c.color || 'ohne Farbe'}: ${fmtNum(c.g, 1)} g`) },
    { id: 'costs', title: 'Kosten', big: fmtEur(r.cost), lines: [...pagesCostParts(r).map(([name, eur]) => `${name} ${fmtEur(eur)}`),
      ...(r.own_kwh === null ? [] : [`${fmtNum(r.own_kwh, 1)} kWh aus eigenem Strom gespart`])] },
    color ? { id: 'favourite', title: 'Beliebteste Farbe', big: color.color || 'ohne Farbe', lines: material ? [`Material: ${material.material}`] : [] } : null,
    r.longest_s ? { id: 'longest', title: 'Längster Druck', big: pagesFmtDur(r.longest_s), lines: [] } : null,
    r.prints > (r.unrated || 0) ? { id: 'success', title: 'Erfolgsquote', big: `${Math.round((r.ok / (r.prints - (r.unrated || 0))) * MONTH_REVIEW_PERCENT)} %`,
      lines: [`${fmtNum(r.ok, 0)} von ${fmtNum(r.prints - (r.unrated || 0), 0)} gelungen`] } : null,
  ];
  return cards.filter((c) => c !== null).map((c) => ({ ...c, lines: c.lines.slice(0, MONTH_REVIEW_MAX_LINES) }));
}

/** Colours of the picture from the current theme (light or dark). @returns {Record<string, string>} */
function monthReviewTheme() {
  const css = getComputedStyle(document.documentElement);
  /** One theme variable with a fallback. */
  const get = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return { bg: get('--surface', '#ffffff'), text: get('--text', '#17201e'), muted: get('--muted', '#5d6b67'), accent: get('--accent', '#0f766e'),
    line: get('--line', '#dde3e1') };
}

/**
 * Write one line, shrinking the font until it fits the width.
 * @param {CanvasRenderingContext2D} g canvas
 * @param {string} text line
 * @param {number} y baseline
 * @param {number} size start font size
 * @param {number} maxWidth available width
 * @returns {void}
 */
function monthReviewFit(g, text, y, size, maxWidth) {
  let px = size;
  g.font = `700 ${px}px system-ui, sans-serif`;
  while (px > MONTH_REVIEW_PX.bigMin && g.measureText(text).width > maxWidth) { px -= 2; g.font = `700 ${px}px system-ui, sans-serif`; }
  g.fillText(text, MONTH_REVIEW_PX.pad, y);
}

/**
 * Draw a card into a canvas.
 * @param {HTMLCanvasElement} canvas target
 * @param {{ title: string, big: string, lines: string[] }} card content
 * @param {string} label month text for the foot line
 * @returns {void}
 */
function monthReviewDraw(canvas, card, label) {
  const P = MONTH_REVIEW_PX, t = monthReviewTheme(), g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  canvas.width = P.size; canvas.height = P.size;
  g.fillStyle = t.bg; g.strokeStyle = t.line; g.lineWidth = P.border;
  g.beginPath(); g.roundRect(P.border, P.border, P.size - 2 * P.border, P.size - 2 * P.border, P.radius); g.fill(); g.stroke();
  g.textBaseline = 'alphabetic';
  g.fillStyle = t.muted; g.font = `600 ${P.title}px system-ui, sans-serif`; g.fillText(card.title, P.pad, P.pad + P.title);
  g.fillStyle = t.accent; monthReviewFit(g, card.big, P.pad + P.title + P.big + P.lineGap, P.big, P.size - 2 * P.pad);
  // many lines (all cost kinds) move closer together, so that they stay above the foot line
  const gap = Math.min(P.lineGap, Math.floor((P.size / 2 - P.pad - 2 * P.foot) / card.lines.length));
  g.fillStyle = t.text; g.font = `500 ${Math.min(P.line, gap - MONTH_REVIEW_LEADING)}px system-ui, sans-serif`;
  card.lines.forEach((line, i) => g.fillText(line, P.pad, P.size / 2 + gap * (i + 1)));
  g.fillStyle = t.muted; g.font = `500 ${P.foot}px system-ui, sans-serif`; g.fillText(`Layerholm · ${label}`, P.pad, P.size - P.pad);
}

/**
 * Save a card as PNG file (made here, nothing is sent).
 * @param {HTMLCanvasElement} canvas drawn card
 * @param {string} name file name without ending
 * @returns {void}
 */
function monthReviewSave(canvas, name) {
  canvas.toBlob((blob) => {
    if (!blob) { toast('Das Bild konnte nicht erstellt werden'); return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `${name}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(url));
  }, 'image/png');
}

/**
 * Month chips; only when there is more than one month.
 * @param {any} r answer of GET monthreview
 * @returns {string} HTML
 */
const monthReviewChipsHtml = (r) => (r.months.length <= 1 ? '' : `<div class="chips" data-css="margin-bottom:10px">${r.months.map((m) => `<button type="button" class="chip${
  m === r.month ? ' on' : ''}" data-mrm="${m}">${monthReviewLabel(m)}</button>`).join('')}</div>`);

/**
 * Page body: hint, one figure per card.
 * @param {any} r answer of GET monthreview
 * @param {{ id: string, title: string, big: string }[]} cards cards of the month
 * @returns {string} HTML
 */
function monthReviewHtml(r, cards) {
  if (!cards.length) return `<div class="card card-pad"><b>Für ${monthReviewLabel(r.month)} sind noch keine Drucke erfasst.</b></div>`;
  const note = r.complete ? '' : '<p class="muted small">Der Monat läuft noch. Die Zahlen wachsen mit jedem Druck.</p>';
  return `${note}<p class="muted small">Die Bilder entstehen auf deinem Gerät. Sie enthalten keine Namen von Drucken, Gästen oder Kunden.</p>
    <div class="mr-grid">${cards.map((c) => `<figure class="mr-card"><canvas data-mrc="${c.id}" role="img" aria-label="${esc(`${c.title}: ${c.big}`)}"></canvas>
      <button type="button" class="btn block" data-mrsave="${c.id}">Als Bild speichern</button></figure>`).join('')}</div>`;
}

/** Monthly review page for the chosen month. @returns {Promise<void>} */
async function renderMonthReview() {
  routerSetTitle('Monatsrückblick');
  let r;
  try {
    r = await api('GET', `monthreview${monthReviewMonth ? `?month=${monthReviewMonth}` : ''}`);
  } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  routerSetTopinfo(monthReviewLabel(r.month));
  const cards = monthReviewCards(r);
  view.innerHTML = `${monthReviewChipsHtml(r)}${monthReviewHtml(r, cards)}`;
  cards.forEach((c) => {
    const canvas = /** @type {HTMLCanvasElement} */ ($(`[data-mrc="${c.id}"]`));
    monthReviewDraw(canvas, c, monthReviewLabel(r.month));
    $(`[data-mrsave="${c.id}"]`).addEventListener('click', () => monthReviewSave(canvas, `layerholm-${r.month}-${c.id}`));
  });
  $$('[data-mrm]').forEach((b) => b.addEventListener('click', () => { monthReviewMonth = b.dataset.mrm; renderMonthReview(); }));
}
ROUTES['monthreview'] = renderMonthReview;
