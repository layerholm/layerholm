'use strict';
/* Layerholm – monthly review (page monthreview): cards for the month, each can be saved as an image. The images are created on this device. */
// Prefix: monthReview – global names in this file are called monthReview… or MONTH_REVIEW_… (tools/global-names.mjs checks this)

/* The cards hold only numbers and colour or material names. They never hold print names, customers or guests: people share these pictures. */

let monthReviewMonth = null;
const MONTH_REVIEW_HOURS_PER_DAY = 24, MONTH_REVIEW_PERCENT = 100;
/** Picture layout in pixels: edge length, padding, font sizes, line distance. */
const MONTH_REVIEW_PX = { size: 600, pad: 44, title: 30, big: 112, bigMin: 44, line: 30, lineGap: 44, foot: 22, radius: 28, border: 3 };
/** Most lines of detail on one card: all cost kinds and the own power. */
const MONTH_REVIEW_MAX_LINES = 8, MONTH_REVIEW_LEADING = 4;

/** Month as text, e.g. "November 2026". @param {string} month YYYY-MM @returns {string} */
function monthReviewLabel(month) {
  const [year, mm] = month.split('-');
  return `${PERIOD_MONTHS[Number(mm) - 1] || ''} ${year}`;
}

/**
 * Cards of a month. A card without anything to show is left out.
 * @param {any} r answer of GET monthreview
 * @returns {{ id: string, title: string, big: string, lines: string[] }[]}
 */
function monthReviewCards(r) {
  const rated = r.prints - (r.unrated || 0) - (r.marked || 0); // prints that count in the success rate
  if (!r.prints) return [];
  const color = r.colors[0], material = r.materials[0], meters = reviewPictureMeters(r);
  const cards = [
    { id: 'prints', title: plural(r.prints, 'Druck', 'Drucke'), big: fmtNum(r.prints, 0),
      lines: [`${fmtNum(r.ok, 0)} davon gelungen`, ...(r.unrated ? [`${fmtNum(r.unrated, 0)} noch nicht bewertet`] : [])] },
    { id: 'hours', title: 'Druckstunden', big: pagesFmtHours(r.hours, true), lines: [`${countText(r.hours / MONTH_REVIEW_HOURS_PER_DAY, 1, 'Tag', 'Tage')} am Stück`] },
    { id: 'filament', title: 'Filament', big: fmtKg(r.kg, 2), lines: r.colors.map((c) => `${c.color || 'ohne Farbe'}: ${fmtNum(c.g, 1)} g`) },
    { id: 'distance', title: 'Strecke', big: `ca. ${reviewPictureDistance(meters)}`, lines: [reviewPictureCompare(meters)].filter(Boolean) },
    { id: 'costs', title: 'Kosten', big: fmtEur(r.cost), lines: [...pagesCostParts(r).map(([name, eur]) => `${name} ${fmtEur(eur)}`),
      ...(r.own_kwh === null ? [] : [`${fmtNum(r.own_kwh, 1)} kWh aus eigenem Strom gespart`])] },
    r.waste ? wasteReviewCard(r.waste) : null,
    color ? { id: 'favourite', title: 'Beliebteste Farbe', big: color.color || 'ohne Farbe', lines: material ? [`Material: ${material.material}`] : [] } : null,
    r.longest_s ? { id: 'longest', title: 'Längster Druck', big: pagesFmtDur(r.longest_s), lines: [] } : null,
    rated ? { id: 'success', title: 'Erfolgsquote', big: fmtPct(Math.round((r.ok / rated) * MONTH_REVIEW_PERCENT)),
      lines: [`${fmtNum(r.ok, 0)} von ${fmtNum(rated, 0)} gelungen`] } : null,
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

/** The empty square with its frame, as every picture of a review starts. @param {HTMLCanvasElement} canvas @param {CanvasRenderingContext2D} g @param {any} t */
function monthReviewFrame(canvas, g, t) {
  const P = MONTH_REVIEW_PX;
  canvas.width = P.size; canvas.height = P.size;
  g.fillStyle = t.bg; g.strokeStyle = t.line; g.lineWidth = P.border;
  g.beginPath(); g.roundRect(P.border, P.border, P.size - 2 * P.border, P.size - 2 * P.border, P.radius); g.fill(); g.stroke();
  g.textBaseline = 'alphabetic';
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
  monthReviewFrame(canvas, g, t);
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

/** One card as a tile: title, number, one line under it. A tap opens its picture. @param {{ id: string, title: string, big: string, lines: string[] }} c */
const monthReviewTileHtml = (c) => `<button type="button" class="card mr-tile" data-mropen="${c.id}" aria-haspopup="dialog">
    <span class="mr-tile-title">${esc(c.title)}</span> <b class="mr-tile-big">${esc(c.big)}</b> <span class="mr-tile-line">${esc(c.lines.join(' · '))}</span>
    <span class="mr-tile-open">Bild ansehen ›</span></button>`;

/**
 * The picture of one card in a window, with the button that saves it.
 * @param {{ id: string, title: string, big: string, lines: string[] }} card content
 * @param {string} month YYYY-MM
 * @returns {void}
 */
function monthReviewOpen(card, month) {
  const about = esc([`${card.title}: ${card.big}`, ...card.lines].join(', '));
  formOpenModal({ title: card.title, submitLabel: 'Schließen', onSubmit: () => true,
    body: `<figure class="mr-card mr-sum"><canvas data-mrc="${card.id}" role="img" aria-label="${about}"></canvas>
      <button type="button" class="btn block" data-mrsave="${card.id}">Als Bild speichern</button></figure>` });
  const canvas = /** @type {HTMLCanvasElement} */ ($(`[data-mrc="${card.id}"]`));
  monthReviewDraw(canvas, card, monthReviewLabel(month));
  $(`[data-mrsave="${card.id}"]`).addEventListener('click', () => monthReviewSave(canvas, `layerholm-${month}-${card.id}`));
}

/**
 * Page body: hint, the summary picture, one tile per card.
 * @param {any} r answer of GET monthreview
 * @param {{ id: string, title: string, big: string, lines: string[] }[]} cards cards of the month
 * @returns {string} HTML
 */
function monthReviewHtml(r, cards) {
  if (!cards.length) return `<div class="card card-pad"><b>Für ${monthReviewLabel(r.month)} sind noch keine Drucke erfasst.</b></div>`;
  const note = r.complete ? '' : '<p class="muted small">Der Monat läuft noch. Die Zahlen wachsen mit jedem Druck.</p>';
  return `${note}<p class="muted small">Die Bilder entstehen auf deinem Gerät. Sie enthalten keine Namen von Drucken, Gästen oder Kunden.</p>
    ${reviewPictureHtml(r, monthReviewLabel(r.month))}
    <div class="mr-grid">${cards.map(monthReviewTileHtml).join('')}</div>`;
}

/** Monthly review page for the chosen month. @returns {Promise<void>} */
async function renderMonthReview() {
  routerSetTitle('Monatsrückblick');
  let r;
  try {
    [r, state.sorts] = await Promise.all([api('GET', `monthreview${monthReviewMonth ? `?month=${monthReviewMonth}` : ''}`), api('GET', 'sorts')]);
  } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  routerSetTopinfo(monthReviewLabel(r.month));
  const cards = monthReviewCards(r);
  view.innerHTML = `${monthReviewChipsHtml(r)}${monthReviewHtml(r, cards)}`;
  reviewPictureShow(r, monthReviewLabel(r.month), `layerholm-${r.month}`);
  cards.forEach((c) => $(`[data-mropen="${c.id}"]`).addEventListener('click', () => monthReviewOpen(c, r.month)));
  $$('[data-mrm]').forEach((b) => b.addEventListener('click', () => { monthReviewMonth = b.dataset.mrm; renderMonthReview(); }));
}
ROUTES['monthreview'] = renderMonthReview;
