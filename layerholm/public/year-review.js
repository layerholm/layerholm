'use strict';
/* Layerholm – year review (page for the year review): prints, consumption and costs of a year at a glance. */
// Prefix: yearReview – global names in this file start with yearReview… or YEAR_REVIEW_… (tools/global-names.mjs checks this)

/* ================= Year review ================= */
let yearReviewYear = null;

/** Share in whole percent; 0 if the whole is 0. @param {number} part @param {number} whole @returns {number} */
const yearReviewPercent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
/** Share of the rated prints that succeeded; open ones are named. @param {number} ok @param {number} n @param {number} [open] @param {boolean} [short] @returns {string} */
function yearReviewShare(ok, n, open = 0, short = false) {
  const pct = yearReviewPercent(ok, n - open), share = n > open ? (short ? `${pct} % gut` : `${pct} % gelungen`) : '';
  return [share, open ? `${open} noch nicht bewertet` : ''].filter(Boolean).join(' · ');
}
/**
 * Key figure tile of the year review.
 * @param {string} big Big number (HTML)
 * @param {string} label Label
 * @param {string} [sub=''] Additional line
 * @returns {string} HTML
 */
const yearReviewTile = (big, label, sub = '') => `<div class="card card-pad ledger-tile"><div class="ledger-big">${big}</div><div class="small"><b>${label}</b></div>${sub
  ? `<div class="small muted">${sub}</div>` : ''}</div>`;

/**
 * Year chips; only if there is more than one year.
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewYearsHtml(r) {
  if (r.years.length <= 1) return '';
  return `<div class="chips" data-css="margin-bottom:10px">${r.years.map((y) => `<button type="button" class="chip${y === r.year
    ? ' on' : ''}" data-ledgeryear="${y}">${y}</button>`).join('')}</div>`;
}

/**
 * Tiles with the key figures; optional ones only if there is something to show.
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewTilesHtml(r) {
  const meters = reviewPictureMeters(r);
  const tiles = [
    yearReviewTile(fmtNum(r.prints, 0), plural(r.prints, 'Druck', 'Drucke'), yearReviewShare(r.ok, r.prints - (r.marked || 0), r.unrated)),
    yearReviewTile(fmtKg(r.kg), 'Filament verdruckt'),
    yearReviewTile(`ca. ${reviewPictureDistance(meters)}`, 'Strecke', reviewPictureCompare(meters)),
    yearReviewTile(pagesFmtHours(r.hours, true), 'Druckzeit', `${countText(r.hours / 24, 1, 'Tag', 'Tage')} am Stück`),
    yearReviewTile(fmtEur(r.cost), 'Druckkosten', pagesCostParts(r).map(([name, eur]) => `${name} ${fmtEur(eur)}`).join('<br>')),
    yearReviewTile(fmtNum(r.bought.n, 0), plural(r.bought.n, 'Rolle gekauft', 'Rollen gekauft'),
      r.bought.eur === undefined ? fmtKg(r.bought.kg) : `${fmtKg(r.bought.kg)} · ${fmtEur(r.bought.eur)}`),
    yearReviewTile(fmtNum(r.emptied, 0), plural(r.emptied, 'Rolle leer gedruckt', 'Rollen leer gedruckt')),
    r.dried.n ? yearReviewTile(fmtNum(r.dried.n, 0), 'mal getrocknet', r.dried.hours ? `${fmtNum(r.dried.hours, 0)} h` : '') : '',
    r.maint.n ? yearReviewTile(fmtNum(r.maint.n, 0), plural(r.maint.n, 'Wartung erledigt', 'Wartungen erledigt'), r.maint.cost ? fmtEur(r.maint.cost) : '') : '',
    r.sold ? yearReviewTile(fmtNum(r.sold, 0), plural(r.sold, 'Verkaufs-Druck', 'Verkaufs-Drucke')) : '',
  ];
  return `<div class="ledger-grid">
      ${tiles.join('\n      ')}
    </div>`;
}

/**
 * Bars "filament per month".
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewMonthsHtml(r) {
  const maxGrams = Math.max(1, ...r.months.map((x) => x.g));
  /** Column of one month. */
  const bar = (x) => `<div title="${PERIOD_MONTHS_SHORT[x.m - 1]}: ${fmtNum(x.g, 1)} g, ${x.n} ${plural(x.n,
      'Druck', 'Drucke')}"><i data-css="height:${Math.round((x.g / maxGrams) * 100)}%"></i>${
    PERIOD_MONTHS_SHORT[
    x.m - 1]}</div>`;
  return `<div class="card card-pad" data-css="margin-bottom:10px"><b>Filament je Monat</b>
      <div class="ledger-bars">${r.months.map(bar).join('')}</div></div>`;
}

/**
 * Favorite colors by printed weight.
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewColorsHtml(r) {
  const maxGrams = Math.max(1, ...r.colors.map((c) => c.g));
  /** Row of one color. */
  const row = (c) => `<div class="ledger-row">${spoolDot(c, 'sm')}<span data-css="min-width:110px">${esc(c.color
    || 'ohne Farbe')}</span><span class="bar"><i data-css="width:${Math.round((c.g / maxGrams) * 100)}%;background:${colorFill(c.color_hex
      || 'var(--accent)', c.more_colors)}"></i></span><span class="small muted" data-css="min-width:60px;text-align:right">${fmtNum(c.g, 1)} g</span></div>`;
  return `<div class="card card-pad" data-css="margin-bottom:10px"><b>Lieblingsfarben</b>
      ${r.colors.map(row).join('') || '<div class="small muted">–</div>'}</div>`;
}

/**
 * Printed weight per material.
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewMaterialsHtml(r) {
  return `<div class="card card-pad" data-css="margin-bottom:10px"><b>Materialien</b>
      <div class="small">${r.materials.map((x) => `${esc(x.material)} <b>${fmtWeight(x.g, 2)}</b>`).join(' · ') || '–'}</div></div>`;
}

/**
 * Most frequently printed models (empty without data).
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewDesignsHtml(r) {
  if (!r.designs.length) return '';
  /** Thumbnail of a model, without an image the ranking position. */
  const thumb = (d, i) => (d.thumb_id
    ? `<img src="/api/prints/${d.thumb_id}/thumb" alt="" width="36" height="36" data-css="border-radius:6px;object-fit:cover">` : `<span ` +
      `data-css="width:36px;text-align:center">${i + 1}.</span>`);
  return `<div class="card card-pad" data-css="margin-bottom:10px"><b>Am häufigsten gedruckt</b>
      ${r.designs.map((d, i) => `<div class="ledger-row">${thumb(d, i)}<span class="grow">${esc(d.name)}</span><b>${d.n}×</b></div>`).join('')}</div>`;
}

/**
 * Key figures per printer (empty without data).
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewPrintersHtml(r) {
  if (!r.printers.length) return '';
  /** One printer of the year. @param {any} p @returns {string} */
  const row = (p) => `<div class="ledger-row" data-css="flex-wrap:wrap"><span class="grow" data-css="flex:1 0 auto;max-width:100%"><b>${esc(p.name)}</b></span>
    <span class="small">${p.n} ${plural(p.n, 'Druck', 'Drucke')} · ${pagesFmtHours(p.hours)} · ${fmtKg(p.kg)} · ${
      yearReviewShare(p.ok, p.n - (p.marked || 0), p.unrated, true)}</span></div>`;
  return `<div class="card card-pad" data-css="margin-bottom:10px"><b>Drucker</b>
      ${r.printers.map(row).join('')}</div>`;
}

/**
 * Records: longest and heaviest print, busiest day …
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewRecordsHtml(r) {
  const longest = r.longest ? `${iconHtml('clock')} Längster Druck: <b>${esc(r.longest.name)}</b>, ${pagesFmtDur(r.longest.duration_s)} (${fmtDate(r.longest.date)})<br>` : '';
  const heaviest = r.heaviest ? `${iconHtml('balance')} Schwerster Druck: <b>${esc(r.heaviest.name)}</b>, ${fmtNum(r.heaviest.grams, 1)} g<br>` : '';
  const busiest = r.busiest && r.busiest.n > 1 ? `${iconHtml('flame')} Fleißigster Tag: <b>${fmtDate(r.busiest.date)}</b> mit ${r.busiest.n} Drucken<br>` : '';
  const power = r.kwh ? `${iconHtml('bolt')} Strom: ${fmtNum(r.kwh, 1)} kWh<br>` : '';
  const fails = r.fails.length ? `✗ Häufigste Fehlergründe: ${r.fails.map((f) => `${esc(f.r)} (${f.n})`).join(', ')}` : '';
  return `<div class="card card-pad small" data-css="margin-bottom:10px">
      ${longest}
      ${heaviest}
      ${busiest}
      ${power}
      ${fails}
    </div>`;
}

/**
 * All cards of the review or a note if nothing was printed in the year.
 * @param {WkzReview} r
 * @returns {string} HTML
 */
function yearReviewHtml(r) {
  if (!r.prints) return `<div class="card card-pad"><b>Für ${r.year} sind noch keine Drucke erfasst.</b></div>`;
  return [reviewPictureHtml(r, `Jahr ${r.year}`), yearReviewTilesHtml(r), yearReviewMonthsHtml(r), r.waste ? wasteCardHtml(r.waste) : '',
    yearReviewColorsHtml(r), yearReviewMaterialsHtml(r),
    yearReviewDesignsHtml(r), yearReviewPrintersHtml(r), yearReviewRecordsHtml(r)].join('\n    ');
}

/** "Year review" page (year review route) for the chosen year. @returns {Promise<void>} */
async function renderYearReview() {
  routerSetTitle('Jahresrückblick');
  let review;
  const address = `review${yearReviewYear ? `?year=${yearReviewYear}` : ''}`;
  try { [review, state.sorts] = await Promise.all([api('GET', address), api('GET', 'sorts')]); } catch (e) { view.innerHTML = `<div class="empty">${esc(
    e.message)}</div>`; return; }
  routerSetTopinfo(review.year);
  view.innerHTML = `
    ${yearReviewYearsHtml(review)}
    ${yearReviewHtml(review)}`;
  reviewPictureShow(review, `Jahr ${review.year}`, `layerholm-${review.year}`);
  $$('[data-ledgeryear]').forEach((b) => b.addEventListener('click', () => {
    yearReviewYear = b.dataset.ledgeryear;
    renderYearReview();
  }));
}
ROUTES['year-review'] = renderYearReview;
