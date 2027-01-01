'use strict';
/*
 * Layerholm – choice of the reporting period of the evaluations (pages "Overview", "Print statistics" and "Costs"): current or last
 * month, last 6 or 12 months, a year, a month of a year or all. The choice counts for all three pages (saved under "period"); without a
 * choice every page takes its default (Overview and Costs: all, Print statistics: 6 months). The server checks the value
 * (lib/util/period.js) and delivers the bars and the selectable years.
 * Words: month, last_month, all (before: three German words, still read from the saved choice, see legacy/old-names.js).
 */
// Prefix: period – the global names of this file start with period or PERIOD_ (tools/global-names.mjs checks this)

const PERIOD_MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const PERIOD_MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const PERIOD_RE = /^(?:6m|12m|all|month|last_month|\d{4}(?:-\d{2})?)$/;
const PERIOD_QUICK = { month: 0, last_month: 1 }; // quick choice "current" / "last month": this many months back
const PERIOD_MANY_BAR = 13; // from this many bars (days of a month) on: no values above the columns
const PERIOD_YEAR_CHARS = 4, PERIOD_MONTH_CHARS = 7, PERIOD_DAY_CHARS = 10; // YYYY, YYYY-MM, YYYY-MM-DD
const PERIOD_MONTH_FROM = 5, PERIOD_DAY_FROM = 8; // position of MM and DD
const PERIOD_DAY_STEP = 5; // day bars: label only the 1st, 5th, 10th ...
/** Key of the saved choice (the old key is in legacy/old-names.js) */
const PERIOD_STORE = 'period';

/**
 * The saved choice or the default of the page. A choice saved under the old key (and with an old word) is taken over once: it moves to the new key
 * with the new word, the old key is cleared.
 * @param {string} fallback default, e.g. '6m' or 'all'
 * @returns {string}
 */
function periodChosen(fallback) {
  const value = store.get(PERIOD_STORE, '') || periodTakeOver();
  return typeof value === 'string' && PERIOD_RE.test(value) ? value : fallback;
}
/**
 * Take over a choice saved under the old key: it moves to the new key with the new word, the old key is cleared.
 * @returns {string} the new word, empty when nothing was saved
 */
function periodTakeOver() {
  const old = store.get(LEGACY_STORE_KEYS.period, '');
  if (typeof old !== 'string' || !old) return '';
  const value = legacyValue('period', old);
  if (PERIOD_RE.test(value)) store.set(PERIOD_STORE, value);
  store.set(LEGACY_STORE_KEYS.period, '');
  return value;
}
/**
 * Load the page with the chosen period; if the server rejects the saved value (e.g. from another installation), the choice is forgotten
 * and the default is loaded.
 * @param {string} fallback default of the page
 * @param {(key: string) => Promise<void>} load loads and draws the page for a period
 * @returns {Promise<void>}
 */
async function periodLoad(fallback, load) {
  const key = periodChosen(fallback);
  try { await load(key); } catch (e) {
    if (key === fallback) throw e;
    store.set(PERIOD_STORE, '');
    await load(fallback);
  }
}
/**
 * Readable name of the period for headings.
 * The month for "month"/"last_month" comes from the period of the server (from, Europe/Berlin) – with the device clock the wrong month
 * stood above the numbers after midnight or in another time zone (audit run 9, F9-07); only without a period the device clock counts.
 * @param {string|{ key: string, from?: string }} range period from the server or only its key (month, last_month, 6m, 12m, all, YYYY, YYYY-MM)
 * @returns {string}
 */
function periodText(range) {
  const key = legacyValue('period', typeof range === 'string' ? range : range.key);
  if (Object.hasOwn(PERIOD_QUICK, key) && typeof range === 'object' && range.from) return periodText(range.from.slice(0, PERIOD_MONTH_CHARS));
  if (Object.hasOwn(PERIOD_QUICK, key)) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - PERIOD_QUICK[key]);
    return `${PERIOD_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  if (key === '6m') return 'letzte 6 Monate';
  if (key === '12m') return 'letzte 12 Monate';
  if (key === 'all') return 'gesamt';
  if (key.length === PERIOD_MONTH_CHARS) return `${PERIOD_MONTHS[Number(key.slice(PERIOD_MONTH_FROM)) - 1]} ${key.slice(0, PERIOD_YEAR_CHARS)}`;
  return key;
}
/**
 * Label under a column: day (only the 1st, 5th, 10th ... so that 31 columns stay readable), month or year.
 * @param {string} bucket YYYY-MM-DD, YYYY-MM or YYYY
 * @param {boolean} [short] month only as its first letter
 * @returns {string}
 */
function periodBarText(bucket, short = false) {
  if (bucket.length === PERIOD_DAY_CHARS) {
    const day = Number(bucket.slice(PERIOD_DAY_FROM));
    return day === 1 || day % PERIOD_DAY_STEP === 0 ? String(day) : '';
  }
  if (bucket.length === PERIOD_MONTH_CHARS) {
    const month = PERIOD_MONTHS_SHORT[Number(bucket.slice(PERIOD_MONTH_FROM)) - 1];
    return short ? month.charAt(0) : month;
  }
  return bucket;
}
/**
 * Long name of a column for the tooltip (title).
 * @param {string} bucket YYYY-MM-DD, YYYY-MM or YYYY
 * @returns {string}
 */
function periodBarTitle(bucket) {
  if (bucket.length === PERIOD_DAY_CHARS) return fmtDate(bucket);
  if (bucket.length === PERIOD_MONTH_CHARS) return periodText(bucket);
  return bucket;
}
/** Many columns (days)? Then without values above them. @param {number} count @returns {boolean} */
const periodManyBar = (count) => count > PERIOD_MANY_BAR;
/**
 * Selection: period (6/12 months, years, all) and, for a year, the month.
 * @param {string} key chosen period
 * @param {string[]} years selectable years from the server, newest first
 * @returns {string} HTML
 */
function periodSelectionHtml(key, years) {
  key = legacyValue('period', key);
  const year = /^\d{4}/.test(key) ? key.slice(0, PERIOD_YEAR_CHARS) : '', month = key.length === PERIOD_MONTH_CHARS ? key.slice(PERIOD_MONTH_FROM) : '';
  const list = year && !years.includes(year) ? [year, ...years] : years;
  /** One option line. @param {string} value @param {string} text @param {boolean} chosen @returns {string} */
  const option = (value, text, chosen) => `<option value="${esc(value)}"${chosen ? ' selected' : ''}>${esc(text)}</option>`;
  const months = PERIOD_MONTHS.map((name, i) => option(String(i + 1).padStart(2, '0'), name, String(i + 1).padStart(2, '0') === month)).join('');
  return `<div class="filters" data-css="margin-bottom:10px">
      <select id="period-kind" aria-label="Zeitraum">${option('month', 'Aktueller Monat', key === 'month')}${option('last_month', 'Letzter Monat',
        key === 'last_month')}${option('6m', 'Letzte 6 Monate', key === '6m')}${option('12m', 'Letzte 12 Monate', key === '12m')}${list.map((j) =>
        option(j, `Jahr ${j}`, j === year)).join('')}${option('all', 'Alles', key === 'all')}</select>
      ${year ? `<select id="period-month" aria-label="Monat">${option('', 'ganzes Jahr', !month)}${months}</select>` : ''}</div>`;
}
/**
 * Bind the selection: save the new choice (counts for all pages) and reload the page.
 * @param {HTMLElement} box area with the selection
 * @param {() => void} reload reload the page
 * @returns {void}
 */
function periodBind(box, reload) {
  const kind = /** @type {HTMLSelectElement|null} */ ($('#period-kind', box)), month = /** @type {HTMLSelectElement|null} */ ($('#period-month', box));
  if (!kind) return;
  kind.addEventListener('change', () => { store.set(PERIOD_STORE, kind.value); reload(); });
  if (month) month.addEventListener('change', () => { store.set(PERIOD_STORE, month.value ? `${kind.value}-${month.value}` : kind.value); reload(); });
}

/* ---------- Key figures of a period with the comparison to the stretch before (lib/billing/period-compare.js) ---------- */
/**
 * @typedef {{ prints: number, hours: number, grams: number, cost: number, rated: number, ok: number, emptied: number }} PeriodFigures
 * @typedef {{ now: PeriodFigures, before: PeriodFigures|null, previous: { from: string, last: string }|null, weeks: number|null }} PeriodCompare
 */
const PERIOD_PERCENT = 100, PERIOD_GRAMS_PER_KG = 1000;
/** The change in percent as a short sentence; nothing without a value before. @param {number} now @param {number|undefined} before @returns {string} */
function periodChange(now, before) {
  if (!(before > 0)) return '';
  const pct = Math.round(((now - before) / before) * PERIOD_PERCENT);
  return pct ? `${fmtPct(fmtNum(Math.abs(pct), 0))} ${pct > 0 ? 'mehr' : 'weniger'} als davor` : 'wie davor';
}
/** Success rate in percent; null while nothing is rated. @param {PeriodFigures|null} f @returns {number|null} */
const periodRate = (f) => (f && f.rated ? Math.round((f.ok / f.rated) * PERIOD_PERCENT) : null);
/** The rate is compared in points, not in percent of a percentage. @param {number|null} now @param {number|null} before @returns {string} */
function periodRateChange(now, before) {
  if (now === null || before === null) return '';
  const points = now - before;
  return points ? `${Math.abs(points)} ${plural(Math.abs(points), 'Punkt', 'Punkte')} ${points > 0 ? 'mehr' : 'weniger'} als davor` : 'wie davor';
}
/** One large tile. @param {string} value @param {string} label @param {string} change @returns {string} HTML */
const periodTileHtml = (value, label, change) => `<div class="stat"><b>${value}</b><span>${label}</span>${change ? `<span class="stat-change">${change}</span>` : ''}</div>`;
/**
 * The five tiles of the prints; `first` goes before them (spending on the overview page).
 * @param {PeriodCompare} c
 * @param {string} [first] HTML of a tile in front
 * @returns {string} HTML
 */
function periodTilesHtml(c, first = '') {
  const { now, before } = c, rate = periodRate(now);
  return `<div class="stats-row stats-main">${first}${periodTileHtml(String(now.prints), plural(now.prints, 'Druck', 'Drucke'), periodChange(now.prints, before?.prints))}${
    periodTileHtml(pagesFmtHours(now.hours, true), 'Druckzeit', periodChange(now.hours, before?.hours))}${
    periodTileHtml(fmtKg(now.grams / PERIOD_GRAMS_PER_KG), 'Filament gedruckt', periodChange(now.grams, before?.grams))}${
    periodTileHtml(fmtEur(now.cost), 'Druckkosten', periodChange(now.cost, before?.cost))}${
    periodTileHtml(rate === null ? '–' : fmtPct(rate), 'Erfolgsquote', periodRateChange(rate, periodRate(before)))}</div>`;
}
/**
 * Below the tiles: the average per week, the used-up rolls and what "davor" is.
 * @param {PeriodCompare} c
 * @param {boolean} rolls show the used-up rolls (they belong to no printer)
 * @returns {string} HTML
 */
function periodNotesHtml(c, rolls) {
  const { now, weeks, previous } = c;
  const perWeek = weeks ? fmtNum(now.prints / weeks, 1) : '';
  const lines = [weeks && `Im Schnitt je Woche: ${perWeek} ${plural(perWeek === '1' ? 1 : 0, 'Druck', 'Drucke')} · ${
    pagesFmtHours(now.hours / weeks)} · ${fmtKg(now.grams / weeks / PERIOD_GRAMS_PER_KG)}`,
    rolls && `${counted(now.emptied, 'Rolle', 'Rollen')} leer geworden`, previous && `„Davor“: ${fmtDate(previous.from)} bis ${fmtDate(previous.last)}`];
  return `<div class="muted small stats-notes">${lines.filter(Boolean).map((l) => `<div>${l}</div>`).join('')}</div>`;
}
