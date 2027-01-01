'use strict';
/* Layerholm – print statistics (part of the analysis): selectable period (6/12 months, year, month, all – period.js; all printers or one),
   gallery of finished prints, history and print profile per model, statistics per printer and type
   (cost per hour, failed prints, utilisation, print time versus slicer), prints per person. */
// Prefix: printStats – global names of this file are called printStats… or PRINT_STATS_… (tools/global-names.mjs checks this)

/**
 * Types of the print statistics (overview, gallery, models, printers, traceback).
 * @typedef {{ month: string, hours: number, kg: number, cost: number }} PrintStatsMonth values per bar (month: 'YYYY-MM', 'YYYY-MM-DD' or 'YYYY')
 * @typedef {{ hours: number, kg: number, cost: number }} PrintStatsSum totals over the period, added unrounded (F9-06)
 * @typedef {{ months: PrintStatsMonth[], total?: PrintStatsSum, period: AppPeriod, compare: PeriodCompare,
 *   open_projects: number, queue: number, queue_hours: number, spools: number }} PrintStatsOverview
 * @typedef {{ id: number, name: string, date: string, project?: string, material?: string, success: boolean, unrated?: number, mark?: string }} PrintStatsGalleryItem
 * @typedef {{ pj: string, mat: string, ok: string }} PrintStatsGalleryFilter
 * @typedef {{ sort?: string, plate?: string, nozzle_temp?: string, bed_temp?: string, notes?: string }} PrintStatsModelProfile
 * @typedef {{ id: number, date: string, success: boolean, unrated?: number, mark?: string, spools?: string, plate?: string, grams: number, cost: number }} PrintStatsModelPrint
 * @typedef {{ name: string, times: number, ok: number, last: string, grams: number, hours: number, cost: number,
 *   profile?: PrintStatsModelProfile|null, last_ok?: { date?: string, spools?: string, plate?: string }|null, history: PrintStatsModelPrint[],
 *   unrated: number, marked?: number }} PrintStatsModel
 * @typedef {{ name: string, active: boolean, prints: number, hours: number, cost_per_h: number|null, cost_per_kg: number|null,
 *   fail_pct: number|null, util_30d_pct: number|null, time_factor: number|null, time_n: number, wear_pct: number|null, profit?: number|null }} PrintStatsPrinterStat
 * @typedef {{ label: string, prints: number, unrated?: number, failed: number, fail_pct: number, failed_g: number }} PrintStatsSortStat
 * @typedef {{ id: number, name: string, date: string, duration_s?: number, result: string, parts_ok?: number|null, parts_total?: number,
 *   fail_reason?: string, file_name?: string, person?: string, notes?: string, grams?: number, created_at: string }} PrintStatsTracePrint
 * @typedef {{ state: string, percent?: number|null, started_at: string, ended_at: string, file_name?: string }} PrintStatsTraceJob
 * @typedef {{ id: number, lot?: string, purchase_date?: string, shop?: string, opened_at?: string, dried_at?: string,
 *   color_hex?: string, more_colors?: string }} PrintStatsTraceSpool
 * @typedef {{ label?: string, grams: number, spool: PrintStatsTraceSpool|null }} PrintStatsTraceItem
 * @typedef {{ title: string, done_at: string, note?: string }} PrintStatsTraceMaintenance
 * @typedef {{ print: PrintStatsTracePrint, job: PrintStatsTraceJob|null, printer: { name: string, model?: string }|null, items: PrintStatsTraceItem[],
 *   hotends: { id: number, name?: string }[], plate: { name: string }|null, project: { name: string, customer?: string }|null,
 *   maintenance: PrintStatsTraceMaintenance[] }} PrintStatsTrace
 */

// [key, label, feature switch]
const PRINT_STATS_TABS = [['overview', 'Zeitraum', 'print_stats'], ['gallery', 'Galerie', 'gallery'], ['models', 'Modelle', 'model_history'], ['statistics',
  'Drucker & Fehldrucke', 'printer_compare'], ['persons', 'Je Person', 'per_person']];
const PRINT_STATS_BAR_MAX_PCT = 80; // tallest bar fills 80 % of the height, the value stands above it
const printStatsModelUi = { q: '' }; // search term in the models tab (kept when switching tabs)
const PRINT_STATS_FAIL_WARN_PCT = 25; // from this failed-print rate on the type is marked red
let printStatsTab = null;

/**
 * “Print statistics” page with tabs; qs: t = tab
 * @param {URLSearchParams} [qs] address parameters
 * @returns {Promise<void>}
 */
async function renderPrintTools(qs) {
  routerSetTitle('Druckstatistik'); routerSetTopinfo('');
  // "view only" gets no evaluation per person (names and money): the server refuses it
  const tabs = PRINT_STATS_TABS.filter(([k, , feature]) => feat(feature) && !(k === 'persons' && (viewerOnly() || areaOff('customers') || areaOff('prices'))));
  if (!tabs.length) { view.innerHTML = '<div class="empty">Alle Teile der Druckstatistik sind ausgeschaltet.<br>' +
    `${featSwitchHtml('#settings?g=features&amp;f=set-features')}</div>`;
    return; }
  printStatsChooseTab(tabs, legacyValue('printStatisticsTab', qs && qs.get('t')));
  view.innerHTML = `<div class="chips wrap" data-css="margin-bottom:10px">${tabs.map(([k, l]) => `<button class="chip${k === printStatsTab
    ? ' on' : ''}" data-statstab="${k}">${l}</button>`).join('')}</div><div id="print-stats-box"><div class="empty">lädt …</div></div>`;
  $$('[data-statstab]', view).forEach((b) => b.addEventListener('click', () => {
    printStatsTab = b.dataset.statstab;
    renderPrintTools();
  }));
  const box = $('#print-stats-box');
  try { await printStatsTabLoader(printStatsTab)(box); }
  catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
/**
 * Requested tab from the address, otherwise the remembered one, otherwise the first one that is switched on
 * @param {Array<string[]>} tabs enabled tabs from PRINT_STATS_TABS
 * @param {string|null|undefined} wanted tab from the address
 * @returns {void}
 */
function printStatsChooseTab(tabs, wanted) {
  const isAvailable = (key) => tabs.some(([k]) => k === key);
  if (wanted && isAvailable(wanted)) printStatsTab = wanted;
  if (!printStatsTab || !isAvailable(printStatsTab)) printStatsTab = tabs[0][0];
}
/**
 * Returns the load function for the tab.
 * @param {string} tab tab key
 * @returns {function(HTMLElement): Promise<void>}
 */
function printStatsTabLoader(tab) {
  // salesStatsPersons lives in sales.js (loaded later) – so look it up only at call time
  const loaders = { overview: printStatsOverview, gallery: printStatsGallery, models: printStatsModels, statistics: printStatsStatistics, persons: (b) => salesStatsPersons(b) };
  return loaders[tab];
}
ROUTES['print-statistics'] = renderPrintTools;
// old address (print-tools route, bookmarks, saved start page) → new
ROUTES['print-tools'] = (qs) => location.replace(`#print-statistics${qs && qs.toString() ? `?${qs}` : ''}`);

const PRINT_STATS_BUCKET_WORD = { day: 'Tag', month: 'Monat', year: 'Jahr' };
// ---------- 3. Overview of a period (default: last 6 months) ----------
/**
 * “Period” tab: key figures and columns per month, day or year, optionally for one printer.
 * The period (period.js) also applies to the overview page.
 * @param {HTMLElement} box content area
 * @returns {Promise<void>}
 */
async function printStatsOverview(box) {
  // with several printers: all together or one (choice remembered)
  const unused = new Set((state.printers || []).filter((p) => p.empty && !p.printed).map((p) => p.id));
  const printers = (await api('GET', 'printers').catch(() => [])).filter((p) => p.active && !unused.has(p.id)); // without printer list: no selection, overview for all printers
  let printerId = Number(store.get('printStatsPrinter', 0)) || 0;
  if (printerId && !printers.some((p) => p.id === printerId)) printerId = 0;
  await periodLoad('6m', async (key) => {
    const overview = await api('GET', `printplus/overview?period=${encodeURIComponent(key)}${printerId ? `&printer=${printerId}` : ''}`);
    const months = overview.months, word = PRINT_STATS_BUCKET_WORD[overview.period.unit];
    box.innerHTML = `${periodSelectionHtml(overview.period.key, overview.period.years)}${printStatsPrinterChipsHtml(printers, printerId)}
      ${periodTilesHtml(overview.compare)}
      ${periodNotesHtml(overview.compare, !printerId)}
      <div data-css="display:grid;gap:10px">${printStatsMonthBarsHtml(months, 'hours', (v) => fmtNum(v, 0), `Druckstunden je ${word}`)}${printStatsMonthBarsHtml(months, 'kg',
        (v) => fmtKg(v), `Filament je ${word}`)}${printStatsMonthBarsHtml(months, 'cost', (v) => fmtNum(v, 0),
        `Druckkosten (€) je ${word}`)}</div>${printStatsOpenWorkHtml(overview)}`;
  });
  periodBind(box, () => { void printStatsOverview(box); });
  $$('[data-statsprinter]', box).forEach((b) => b.addEventListener('click', () => {
    store.set('printStatsPrinter', b.classList.contains('on') ? 0 : Number(b.dataset.statsprinter));
    printStatsOverview(box);
  }));
}
/**
 * Printer selection as chips, only with more than one printer.
 * @param {Printer[]} printers
 * @param {number} printerId chosen printer, 0 = all
 * @returns {string} HTML
 */
function printStatsPrinterChipsHtml(printers, printerId) {
  if (printers.length <= 1) return '';
  const grid = printers.length >= AMS_PR_GRID_FROM ? ' pr-grid' : '';
  return `<div class="chips wrap${grid}" data-css="margin-bottom:10px">${[{ id: 0, name: 'Alle Drucker' }, ...printers].map((p) => `<button class="chip${p.id === printerId
    ? ' on' : ''}" data-statsprinter="${p.id}">${esc(p.name)}</button>`).join('')}</div>`;
}
/**
 * Open work and stock today, below the charts of the period.
 * @param {PrintStatsOverview} overview
 * @returns {string} HTML
 */
function printStatsOpenWorkHtml(overview) {
  return `<div class="section-title"><span>Heute</span></div>
    <div class="stats-row">
      <a class="stat"${featHref('#projects')}><b>${overview.open_projects}</b><span>${plural(overview.open_projects, 'offenes Projekt', 'offene Projekte')}</span></a>
      <a class="stat"${featHref(routeOff('queue') ? '#queue' : '#printer?t=queue')}><b>${overview.queue}</b><span>in der Warteschlange${
        overview.queue_hours ? ` · ${pagesFmtHours(
        overview.queue_hours)}` : ''}</span></a>
      <a class="stat" href="#stock"><b>${overview.spools}</b><span>${plural(overview.spools, 'Rolle', 'Rollen')} im Lager</span></a></div>`;
}
/**
 * Column chart of one value per bar (month, day or year).
 * @param {Array<object>} months one per bar { month: 'YYYY-MM' | 'YYYY-MM-DD' | 'YYYY', hours, kg, cost }
 * @param {string} key which value
 * @param {(v:number) => string} format label above the column
 * @param {string} label heading
 * @returns {string} HTML
 */
function printStatsMonthBarsHtml(months, key, format, label) {
  const max = Math.max(0.0001, ...months.map((m) => m[key])); // never divide by 0
  const many = periodManyBar(months.length); // many columns: no values above, narrow gaps, month only as a letter
  return `<div class="card card-pad"><div class="small"><b>${label}</b></div><div data-css="display:flex;gap:${many ? 1 : 6}px;align-items:flex-end;height:110px;margin-top:6px">
      ${months.map((m) => printStatsMonthBarHtml(m, m[key], max, many ? null : format)).join('')}</div></div>`;
}
/**
 * One column with value above and abbreviation below (month, day or year).
 * @param {PrintStatsMonth} month
 * @param {number} value value of the column
 * @param {number} max largest value (100 %)
 * @param {(function(number): string)|null} format label above the column; null = none (tooltip only)
 * @returns {string} HTML
 */
function printStatsMonthBarHtml(month, value, max, format) {
  return `<div title="${esc(periodBarTitle(month.month))}: ${fmtNum(value, 1)}" data-css="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;
        justify-content:flex-end;height:100%">
        <span class="small muted" data-css="font-size:.7rem">${value && format ? format(value) : ''}</span>
        <div data-css="width:70%;height:${Math.round((value / max) * PRINT_STATS_BAR_MAX_PCT)}%;min-height:${value
          ? 2 : 0}px;background:var(--accent, #00bea8);border-radius:4px 4px 0 0"></div>
        <span class="small muted" data-css="white-space:nowrap">${periodBarText(month.month, !format)}</span></div>`;
}

// ---------- 27. Gallery ----------
/**
 * “Gallery” tab: photos of finished prints with remembered filters.
 * @param {HTMLElement} box content area
 * @returns {Promise<void>}
 */
async function printStatsGallery(box) {
  const list = await api('GET', 'printplus/gallery');
  const filter = store.get('printStatsGal', { pj: '', mat: '', ok: '' });
  box.innerHTML = printStatsGalleryFiltersHtml(list, filter);
  /** Draw the gallery according to the chosen filters (filters are remembered). */
  const draw = () => {
    filter.pj = inputValue('#stats-gallery-project'); filter.mat = inputValue('#stats-gallery-material');
      filter.ok = inputValue('#stats-gallery-result'); store.set('printStatsGal', filter);
    const shown = list.filter((x) => (!filter.pj || x.project === filter.pj) && (!filter.mat || x.material === filter.mat) && (!filter.ok || (x.success && !x.unrated && !x.mark)));
    $('#stats-gallery-grid').innerHTML = shown.length ? `<div class="gal-grid">${shown.map(printStatsGalleryItemHtml).join('')}</div>`
      : printStatsGalleryEmptyHtml(list);
    $('#stats-gallery-grid [data-resetfilter]')?.addEventListener('click', () => {
      ['#stats-gallery-project', '#stats-gallery-material', '#stats-gallery-result'].forEach((s) => { selectionField(s).value = ''; });
      draw();
    });
  };
  ['#stats-gallery-project', '#stats-gallery-material', '#stats-gallery-result'].forEach((s) => $(s).addEventListener('change', draw));
  projectPickWire(selectionField('#stats-gallery-project'));
  draw();
}
/** Empty gallery: no photos at all, or none that match the filter. @param {PrintStatsGalleryItem[]} list all photos @returns {string} HTML */
function printStatsGalleryEmptyHtml(list) {
  if (list.length) return pagesNoMatchHtml('Kein Foto passt zum Filter.');
  return `<div class="empty">Noch keine Fotos. Mit verbundener Kamera macht die App am Druckende ein Foto (${byRole('', 'ein Admin richtet sie ein unter ')}` +
    `<a href="#settings?g=printer&amp;f=snapshot">${terms('Einstellungen › Drucker & Mehrfarb-Einheiten › Kamerabild bei Druckende')}</a>).</div>`;
}
/**
 * Filter selection (project, material, successful only) and empty grid.
 * @param {PrintStatsGalleryItem[]} list
 * @param {PrintStatsGalleryFilter} filter remembered selection
 * @returns {string} HTML
 */
function printStatsGalleryFiltersHtml(list, filter) {
  const distinct = (key) => [...new Set(list.map((x) => x[key]).filter(Boolean))].sort();
  const optionsHtml = (values, selected) => values.map((v) => `<option${v === selected ? ' selected' : ''}>${esc(v)}</option>`).join('');
  return `<div class="filters" data-css="margin-bottom:8px"><select id="stats-gallery-project" aria-label="Projekt filtern"><option
        value="">Alle Projekte</option>${optionsHtml(distinct('project'),
    filter.pj)}</select>
      <select id="stats-gallery-material" aria-label="Material filtern"><option value="">Alle Materialien</option>${optionsHtml(distinct('material'), filter.mat)}</select>
      <select id="stats-gallery-result" aria-label="Ergebnis filtern"><option value="">Alle</option><option value="1"${filter.ok === '1' ? ' selected' :
        ''}>nur gelungene</option></select></div><div id="stats-gallery-grid"></div>`;
}
/**
 * One photo of the gallery with name, date and material.
 * @param {PrintStatsGalleryItem} x
 * @returns {string} HTML
 */
function printStatsGalleryItemHtml(x) {
  return `<a class="gal-item" href="/api/prints/${x.id}/photo" target="_blank" rel="noopener"><img src="/api/prints/${x.id}/photo" alt="" loading="lazy">
      <span class="small"><b>${esc(x.name)}</b><br><span class="muted">${fmtDate(x.date)}${x.material ? ` · ${esc(x.material)}` : ''}
        ${x.unrated ? ' · ⭐' : x.mark ? ` · ${printGramsMarkName(x)}` : x.success ? '' : ' · ❌'}</span></span></a>`;
}

// ---------- 12 + 21. Models: history and print profile ----------
/**
 * “Models” tab: searchable list of printed models.
 * @param {HTMLElement} box content area
 * @returns {Promise<void>}
 */
async function printStatsModels(box) {
  box.innerHTML = `<input type="search" class="search" id="stats-models-query" aria-label="Modell suchen" placeholder="Modell suchen …" value="${esc(printStatsModelUi.q)}"
        data-css="margin-bottom:8px">
    <div class="card" id="stats-models-list"><div class="empty">lädt …</div></div><button type="button" class="btn block" id="stats-models-more" hidden></button>`;
  // The server does the search; only the models of the page come along with their history (all of them would exceed 1 MB after years)
  const list = pagesPagedList({ path: 'printplus/models', params: () => ({ q: printStatsModelUi.q }), box: $('#stats-models-list'), more: buttonEl('#stats-models-more'),
    row: printStatsModelItemHtml, empty: 'Noch keine Drucke.', noun: 'Modelle',
    noMatch: { text: 'Kein Modell passt zur Suche.', active: (query) => query.q,
      /** Clear the search. */
      reset: () => { printStatsModelUi.q = ''; inputEl('#stats-models-query').value = ''; } },
    // data-statsmodel is the position in the loaded models
    wire: (root, items) => pagesWireOnce(root, '[data-statsmodel]', (b) => b.addEventListener('click', () => printStatsModelDialog(items[Number(b.dataset.statsmodel)],
      () => printStatsModels(box)))) });
  pagesWireSearch(inputEl('#stats-models-query'), (v) => { printStatsModelUi.q = v; }, list);
  await list.reload();
}
/**
 * List entry of a model with print count, weight and cost.
 * @param {PrintStatsModel} m
 * @param {number} index position among the loaded models
 * @returns {string} HTML
 */
function printStatsModelItemHtml(m, index) {
  return `<button class="item pick" data-statsmodel="${index}"><span class="grow"><b>${esc(m.name)}</b>${m.profile ?
    ' <span class="pill new" title="Druckprofil gemerkt" role="img" aria-label="Druckprofil gemerkt">' + iconHtml('clipboard') + '</span>' : ''}
      <div class="line2">${m.times}× gedruckt${m.times - m.unrated - (m.marked || 0) > m.ok
        ? ` (${counted(m.times - m.unrated - (m.marked || 0) - m.ok, 'Fehldruck', 'Fehldrucke')})` : ''}
        ${m.unrated ? ` (${m.unrated} noch nicht bewertet)` : ''} · zuletzt ${fmtDate(m.last)} · ${fmtNum(m.grams, 1)} g · ${pagesFmtDur(
        m.hours * 3600)}</div></span>
      <span class="price">${fmtEur(m.cost)}</span></button>`;
}
/** Ask if the remembered profile was changed elsewhere since the window opened. @param {any} m @param {Object<string, any>} d @returns {Promise<boolean>} */
async function printStatsProfileFree(m, d) {
  /** The profile fields only. @param {any} x @returns {Object<string, string>} */
  const fields = (x) => Object.fromEntries(['sort', 'plate', 'nozzle_temp', 'bed_temp', 'notes'].map((k) => [k, x?.[k] || '']));
  const stored = fields(m.profile), load = async () => fields(await api('GET', `printplus/profile?name=${encodeURIComponent(m.name)}`));
  const current = await load().catch(() => stored); // unreadable: saving itself reports it
  return JSON.stringify(current) === JSON.stringify(stored) || JSON.stringify(current) === JSON.stringify(fields(d))
    || formChangesConfirm(['• Das Druckprofil dieses Modells']);
}
/**
 * History of a model and (with feature “print_profile”) the remembered print profile.
 * @param {object} m model from druckplus/modelle
 * @param {Function} [after] after saving
 * @returns {void}
 */
function printStatsModelDialog(m, after) {
  const withProfile = feat('print_profile');
  formOpenModal({
    title: m.name,
    body: `<p class="small" data-css="margin-top:0">${m.times}× gedruckt, ${m.ok}× gelungen · im Schnitt ${fmtNum(m.grams, 1)} g, ${pagesFmtHours(m.hours)}, ${fmtEur(
      m.cost)}</p>
      <div class="card">${m.history.map(printStatsModelHistoryItemHtml).join('')}</div>
      ${withProfile ? printStatsModelProfileHtml(m) : ''}`,
    submitLabel: withProfile ? 'Profil speichern' : 'Fertig', cancelLabel: 'Schließen',
    /**
     * Remember the print profile of the model (only with feature “print_profile”).
     * @param {Object<string, any>} d form values
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(d) {
      if (!feat('print_profile')) return;
      if (!await printStatsProfileFree(m, d)) return false;
      await api('PUT', 'printplus/profile', { name: m.name, ...d });
      toast('Druckprofil gemerkt');
      if (after) after();
    },
  });
}
/**
 * A past print in the model history.
 * @param {PrintStatsModelPrint} h
 * @returns {string} HTML
 */
function printStatsModelHistoryItemHtml(h) {
  return `<a class="item" href="#prints" data-statsmodelprint="${h.id}"><span class="grow">${fmtDate(h.date)} ${
    h.unrated ? '⭐' : h.mark ? printGramsMarkName(h) : h.success ? '✅' : '❌'}
    <div class="line2">${esc([h.spools,
    h.plate].filter(
    Boolean).join(' · '))}</div></span><span class="price">${fmtNum(h.grams, 1)} g · ${fmtEur(h.cost)}</span></a>`;
}
/**
 * Without a remembered profile the last successful print suggests spool and plate
 * @param {PrintStatsModel} m
 * @returns {string} HTML
 */
function printStatsModelProfileHtml(m) {
  const profile = m.profile || {};
  const suggestion = m.last_ok || {};
  return `<div class="section-title"><span>${iconHtml('clipboard')} Druckprofil merken</span></div>
      <p class="muted small" data-css="margin:0 0 6px">Was bei diesem Modell funktioniert, erscheint beim nächsten Einplanen und Erfassen.${!m.profile && suggestion.date
        ? ' Vorschlag aus dem letzten gelungenen Druck.' : ''}</p>
      <div class="form-grid">
        <label class="field full">Rolle / Sorte<input name="sort" value="${esc(profile.sort ?? suggestion.spools ?? '')}" placeholder="z. B. Bambu Lab PETG HF Schwarz"></label>
        <label class="field">Druckplatte<input name="plate" value="${esc(profile.plate ?? suggestion.plate ?? '')}"></label>
        <label class="field">Düse<input name="nozzle_temp" value="${esc(profile.nozzle_temp ?? '')}" placeholder="z. B. 245 °C"></label>
        <label class="field">Bett<input name="bed_temp" value="${esc(profile.bed_temp ?? '')}" placeholder="z. B. 70 °C"></label>
        <label class="field full">Notiz<textarea name="notes" placeholder="z. B. mit Brim, Stützen nur vom Bett, 4 Wände">${esc(profile.notes ?? '')}</textarea></label>
      </div>`;
}

// ---------- 6 + 61 + 45. Statistics ----------
/** Percentage or dash if there is none. @param {number|null} v @returns {string} */
const printStatsPercent = (v) => (v == null ? '–' : fmtPct(v));
/** Euro amount or dash if there is none. @param {number|null} v @returns {string} */
const printStatsEurOrDash = (v) => (v == null ? '–' : fmtEur(v));
/**
 * “Printers & failed prints” tab: comparison table of the printers and failed prints per type.
 * @param {HTMLElement} box content area
 * @returns {Promise<void>}
 */
async function printStatsStatistics(box) {
  const stats = await api('GET', 'printplus/stats');
  box.innerHTML = `<div class="section-title"><span>Drucker im Vergleich</span></div>
    <div class="card card-pad pstat-card">${printStatsPrintersHtml(stats)}
      <p class="muted small" data-css="margin:6px 0 0">` +
        `${printStatsProfitNoteHtml(stats)}` +
        `„Zeit vs. Slicer“: so viel länger (+) bzw. kürzer braucht der Drucker als vom Slicer geschätzt. Der Wert fließt in den Zeitplan der Warteschlange ein. Lebensdauer: ` +
          `verbrauchte Druckstunden von der eingetragenen Lebensdauer.</p></div>
    ${feat('failure_stats') ? printStatsSortFailuresHtml(stats.sorts) : ''}`;
}
/** Column heads after the name; on the phone each value of a printer stands under its head. */
const PRINT_STATS_COLUMNS = ['Drucke', 'Stunden', '€ / Std.', '€ / kg', 'Fehldruck', 'Auslastung 30 T.', 'Zeit vs. Slicer', 'Lebensdauer', 'Gewinn'];
/** Printers shown before the rest is folded away; a fold for one or two printers is not worth it. */
const PRINT_STATS_PRINTERS_SHOWN = 6;
const PRINT_STATS_PRINTERS_UNFOLDED = 8;
/** The comparison of the printers: only the table scrolls, the rest of a long list is folded. @param {any} stats @returns {string} HTML */
function printStatsPrintersHtml(stats) {
  const heads = PRINT_STATS_COLUMNS.slice(0, printStatsProfitShown(stats) ? undefined : -1);
  const shown = stats.printers.length > PRINT_STATS_PRINTERS_UNFOLDED ? PRINT_STATS_PRINTERS_SHOWN : stats.printers.length;
  const rows = stats.printers.map((p, i) => printStatsPrinterRowHtml(p, i >= shown)).join('');
  const more = stats.printers.length - shown;
  return `<div class="tbl-wrap"><table class="tbl pstat"><tr><th>Drucker</th>${heads.map((h) => `<th>${h}</th>`).join('')}</tr>
      ${rows}</table></div>${more ? foldKeptHtml('stats-printers', `Noch ${more} Drucker`, '') : ''}`;
}
/** Does the server send a profit (there are paid projects and the reader may see prices)? @param {any} stats @returns {boolean} */
const printStatsProfitShown = (stats) => stats.printers.some((p) => 'profit' in p);
/** How the profit column is worked out, and the revenue no printer gets. @param {any} stats @returns {string} HTML */
const printStatsProfitNoteHtml = (stats) => (printStatsProfitShown(stats)
  ? `„Gewinn“: Netto-Erlös bezahlter Projekte ohne Kanalgebühr und Verpackung. Die App verteilt ihn nach Kosten auf Drucker und Teile aus dem Bestand und zieht ` +
    `die Druckkosten ab, Arbeit und Zubehör aber nicht.${
    stats.profit_unassigned > 0 ? ` <b>${fmtEur(stats.profit_unassigned)}</b> Erlös gehören zu keinem Drucker.` : ''} ` : '');
/** Number of prints; open outcomes stand apart, no rate counts them. @param {{ prints: number, unrated?: number }} x @returns {string} HTML */
const printStatsPrintsCell = (x) => `${x.prints}${x.unrated ? `<br><span class="muted small">+${x.unrated} noch nicht bewertet</span>` : ''}`;
/**
 * Table row of a printer in the comparison.
 * @param {PrintStatsPrinterStat} p
 * @param {boolean} [folded] belongs to the folded rest of a long list
 * @returns {string} HTML
 */
function printStatsPrinterRowHtml(p, folded) {
  const cells = [printStatsPrintsCell(p), fmtNum(p.hours, 0), printStatsEurOrDash(p.cost_per_h), printStatsEurOrDash(p.cost_per_kg),
    printStatsPercent(p.fail_pct), printStatsPercent(p.util_30d_pct), printStatsTimeFactorHtml(p), printStatsPercent(p.wear_pct),
    ...('profit' in p ? [printStatsEurOrDash(p.profit)] : [])];
  const classes = [p.active ? '' : 'muted', folded ? 'pstat-extra' : ''].join(' ').trim();
  return `<tr${classes ? ` class="${classes}"` : ''}><td><b>${esc(p.name)}</b></td>${cells.map((c, i) =>
    `<td data-label="${PRINT_STATS_COLUMNS[i]}">${c}</td>`).join('')}</tr>`;
}
/**
 * Factor 1.12 → “+12 %”: that much longer than estimated by the slicer
 * @param {PrintStatsPrinterStat} p
 * @returns {string} HTML
 */
function printStatsTimeFactorHtml(p) {
  if (p.time_factor == null) return `<span class="muted small">zu wenig Daten</span>`;
  return `${p.time_factor > 1 ? '+' : ''}${Math.round((p.time_factor - 1) * 100)} % <span class="muted small">(${p.time_n})</span>`;
}
/**
 * Table of failed prints per filament type.
 * @param {PrintStatsSortStat[]} sorts
 * @returns {string} HTML
 */
function printStatsSortFailuresHtml(sorts) {
  /** Table row of a type. */
  const rowHtml = (x) => `<tr><td>${esc(x.label)}</td><td>${printStatsPrintsCell(x)}</td><td class="${x.fail_pct >= PRINT_STATS_FAIL_WARN_PCT
    ? 'bad-txt' : ''}">${x.failed} (${fmtPct(x.fail_pct)})</td><td>${fmtNum(x.failed_g, 1)} g</td></tr>`;
  const tableHtml = `<table class="tbl"><tr><th>Sorte</th><th>Drucke</th><th>Fehldrucke</th><th>verloren</th></tr>${sorts.map(rowHtml).join('')}</table>`;
  return `<div class="section-title"><span>Fehldrucke je Sorte</span></div>
    <div class="card card-pad">${sorts.length ? `<div class="tbl-wrap">${tableHtml}</div>`
      : '<div class="empty small">Noch zu wenig Drucke je Sorte (ab 2).</div>'}
      <p class="muted small" data-css="margin:6px 0 0">Mehr zu Fehldrucken (Gründe, Platten, Hotends): Mehr › Auswertung.</p></div>`;
}

// ---------- Traceback per part (feature “part_traceback”) ----------
// Everything about one print on one page: printer, spools with batch, purchase and drying, nozzle, plate, job from the printer,
// maintenance before the print, project/customer, person. Reachable from the print (traceback button).
const PRINT_STATS_TRACE_RESULTS = { good: 'gut', flawed: 'gut mit Mängeln', partial: 'teilweise gut', failed: 'Fehldruck', unrated: 'noch nicht bewertet',
  test: 'Testdruck', aborted: 'absichtlich abgebrochen' };
/** Date (from a date or timestamp) or dash. @param {string|null|undefined} s @returns {string} */
const printStatsTraceDate = (s) => (s ? fmtDate(String(s).slice(0, 10)) : '–');
/**
 * Date with time or dash.
 * @param {string|null|undefined} s ISO timestamp
 * @returns {string}
 */
const printStatsTraceTime = (s) => fmtDateTime(s, { replacement: '–' });
/**
 * Table row only if there is a value
 * @param {string} label label
 * @param {string|null|undefined} value value as HTML
 * @returns {string} HTML
 */
const printStatsTraceRow = (label, value) => (value === null || value === undefined || value === '' ? '' : `<tr><td class="muted">${label}</td><td>${value}</td></tr>`);

/** “Traceback” dialog for a print. @param {number} printId @returns {Promise<void>} */
async function printStatsTraceDialog(printId) {
  let trace;
  try { trace = await api('GET', `traceback/${printId}`); } catch (e) {
    fail(e);
    return;
  }
  const print = trace.print;
  formOpenModal({
    title: `Rückverfolgung: ${print.name}`, submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
    body: `${printStatsTraceTableHtml(trace)}
      <div class="section-title"><span>Filament</span><span class="small muted">${fmtNum(print.grams || 0, 1)} g</span></div>
      <div class="card">${trace.items.map(printStatsTraceSpoolHtml).join('') || '<div class="empty small">Kein Filament gebucht</div>'}</div>
      ${trace.printer ? printStatsTraceMaintenanceHtml(trace.maintenance) : ''}
      ${print.notes ? `<div class="section-title"><span>Notiz</span></div><p class="small" data-css="white-space:pre-wrap;margin:0">${esc(print.notes)}</p>` : ''}
      <div class="btn-row" data-css="margin-top:10px"><button type="button" class="btn sm" id="tr-copy">${iconHtml('copy')} Als Text kopieren</button></div>`,
  });
  printStatsWireTraceDialog(print);
}
/**
 * Header table of the traceback (print, printer, file, nozzle, project …).
 * @param {PrintStatsTrace} trace
 * @returns {string} HTML
 */
function printStatsTraceTableHtml(trace) {
  const { print, job } = trace;
  const file = print.file_name || (job && job.file_name) || null;
  return `<table class="tbl">
        ${printStatsTraceRow('Druck', `#${print.id} · ${printStatsTraceDate(print.date)}${print.duration_s ? ` · ${pagesFmtDur(print.duration_s)}` : ''}`)}
        ${printStatsTraceRow('Ergebnis', printStatsTraceResultHtml(print))}
        ${printStatsTraceRow('Drucker', trace.printer ? esc([trace.printer.name, trace.printer.model].filter(Boolean).join(' · ')) : '<span class="muted">nicht zugeordnet</span>')}
        ${job ? printStatsTraceRow('Vom Drucker', printStatsTraceJobHtml(job)) : ''}
        ${printStatsTraceRow('Datei', file ? esc(file) : null)}
        ${printStatsTraceRow('Düse', trace.hotends.length ? trace.hotends.map((h) => esc(h.name || `#${h.id}`)).join(', ') : null)}
        ${printStatsTraceRow('Druckplatte', trace.plate ? esc(trace.plate.name) : null)}
        ${printStatsTraceRow('Projekt', trace.project ? `${esc(trace.project.name)}${trace.project.customer ? ` · ${esc(trace.project.customer)}` : ''}` : null)}
        ${printStatsTraceRow('Für', print.person ? esc(print.person) : null)}
        ${printStatsTraceRow('Erfasst', printStatsTraceTime(print.created_at))}
      </table>`;
}
/**
 * Result of the print with part count and failure reason.
 * @param {PrintStatsTracePrint} print
 * @returns {string} HTML
 */
function printStatsTraceResultHtml(print) {
  const partsText = print.parts_total && print.parts_ok != null ? ` (${print.parts_ok} von ${print.parts_total} ${plural(print.parts_total, 'Teil', 'Teilen')} gut)` : '';
  const reasonText = print.fail_reason ? ` · ${esc(print.fail_reason)}` : '';
  return esc(PRINT_STATS_TRACE_RESULTS[print.result] || print.result) + partsText + reasonText;
}
/**
 * Runtime of the job according to the printer, with abort point if applicable.
 * @param {PrintStatsTraceJob} job
 * @returns {string} HTML
 */
function printStatsTraceJobHtml(job) {
  const abortText = job.state === 'FAILED' ? ` · abgebrochen${job.percent != null ? ` bei ${fmtPct(Math.round(job.percent))}` : ''}` : '';
  const unseen = job.state === 'UNKNOWN' ? ' · Ende nicht gesehen' : '';
  return `${printStatsTraceTime(job.started_at)} – ${printStatsTraceTime(job.ended_at)}${abortText}${unseen}`;
}
/**
 * Origin of the spool: batch, purchase, opened, dried
 * @param {PrintStatsTraceSpool|null} spool
 * @returns {string} HTML
 */
function printStatsTraceSpoolInfo(spool) {
  if (!spool) return '';
  return [spool.lot ? ` · <b>Charge ${esc(spool.lot)}</b>` : ' · Charge unbekannt',
    spool.purchase_date ? ` · gekauft ${printStatsTraceDate(spool.purchase_date)}${spool.shop ? ` (${esc(spool.shop)})` : ''}` : '',
    spool.opened_at ? ` · offen seit ${printStatsTraceDate(spool.opened_at)}` : '',
    spool.dried_at ? ` · getrocknet ${printStatsTraceDate(spool.dried_at)}` : ''].join('');
}
/**
 * One booked spool with quantity and origin.
 * @param {PrintStatsTraceItem} item
 * @returns {string} HTML
 */
function printStatsTraceSpoolHtml(item) {
  const spool = item.spool;
  return `<div class="item"><span class="file-dots"><i data-css="background:${colorFill(spool && spool.color_hex, spool?.more_colors)}"></i></span><span class="grow">
          <b>${esc(item.label || 'Rolle gelöscht')}</b>${spool ? ` <span class="muted small">Rolle #${spool.id}</span>` : ''}
          <div class="line2">${fmtNum(item.grams, 1)} g${printStatsTraceSpoolInfo(spool)}</div></span>
          ${spool ? `<a class="btn sm" href="#spool?id=${spool.id}">Rolle ›</a>` : ''}</div>`;
}
/**
 * Maintenance on the printer before the print.
 * @param {PrintStatsTraceMaintenance[]} maintenance
 * @returns {string} HTML
 */
function printStatsTraceMaintenanceHtml(maintenance) {
  return `<div class="section-title"><span>Wartung vor dem Druck</span></div>
        <div class="card">${maintenance.map((x) => `<div class="item"><span class="grow">${esc(x.title)}<div class="line2">${printStatsTraceDate(x.done_at)}${x.note ? ` · ${esc(
          x.note)}` : ''}</div></span></div>`).join('') || '<div class="empty small">Keine Wartung eingetragen</div>'}</div>`;
}
/** Attaches spool links (they close the dialog) and the copy button. @param {PrintStatsTracePrint} print @returns {void} */
function printStatsWireTraceDialog(print) {
  $$('#modal a[href^="#spool"]').forEach((a) => a.addEventListener('click', () => formModal.close()));
  $('#tr-copy')?.addEventListener('click', async () => {
    // text from the dialog, without the labels of the buttons
    const text = `Rückverfolgung: ${print.name}\n${($('#modal .m-body') || {}).innerText || ''}`.replace(/Als Text kopieren/, '').replace(/Rolle ›/g, '').trim();
    // clipboard blocked (e.g. without HTTPS): a hint is enough
    try {
      await navigator.clipboard.writeText(text);
      toast('Kopiert');
    } catch { toast('Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn selbst.'); }
  });
}
