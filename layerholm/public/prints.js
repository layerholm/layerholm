'use strict';
/* Layerholm – tab "Printers › History" (prints): list or project groups with filters, page-wise loading,
   open ratings and the dialog of one print (printsPrintDetail).
   Provides: printsRender, printsPrintDetail, PRINTS_RESULTS, PRINTS_FAIL_REASONS, printsFailReasons, printsPrintResult, printsResultPill, printsUi …
   Depends on: basics.js, pages.js; at runtime printer.js (printerNav, printerJobEventsHtml), projects.js (projectEdit),
   print-statistics.js, sales.js, feature-switches.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: prints – global names in this file are called prints… or PRINTS_… (checked by tools/global-names.mjs)

/* ================= Prints ================= */
// Result: key, name in the select, button when recording
const PRINTS_RESULTS = [['good', 'Gut', '✓ Gut'], ['flawed', 'Gut mit Mängeln', '~ Mängel'], ['partial', 'Teilweise gut (Teile verloren)', '◐ Teilweise'], ['failed', 'Fehldruck',
  '✗ Fehldruck']];
const PRINTS_FAIL_REASONS = ['Haftung', 'Stringing', 'Überhänge', 'Oberfläche', 'Maßhaltigkeit', 'Verstopfung', 'Filamentende', 'Sonstiges'];
/** fixed reasons + custom ones already present on prints @returns {Promise<string[]>} */
async function printsFailReasons() {
  try { return await api('GET', 'failreasons'); } catch { return PRINTS_FAIL_REASONS; }
}
/** Result key of a print (good, flawed, partial, failed). @param {PrintRow} p @returns {string} */
const printsPrintResult = (p) => (p.success ? (p.flawed ? 'flawed' : 'good') : p.waste_pct > 0 && p.waste_pct < 100 ? 'partial' : 'failed');
/**
 * Pill for the result or rating state of a print (empty for "good").
 * @param {PrintRow} p
 * @returns {string} HTML
 */
const printsResultPill = (p) => {
  if (p.mark && p.review === 0) return printGramsMarkPill(p);
  if (p.review === 2) return '<span class="pill new">' + iconHtml('printer') + ' läuft</span>';
  if (p.review === 1) return `<span class="pill opened">${iconHtml('wishes')} bewerten</span>${p.success ? '' : ' <span class="pill empty">abgebrochen</span>'}`;
  const r = printsPrintResult(p);
  if (r === 'good') return '';
  const reason = p.fail_reason ? ` · ${esc(p.fail_reason)}` : '';
  if (r === 'flawed') return `<span class="pill">Mit Mängeln${reason}</span>`;
  return r === 'partial' ? `<span class="pill opened">Teilfehldruck ${p.parts_ok}/${p.parts_total}${reason}</span>` : `<span class="pill defective">Fehldruck${reason}</span>`;
};
const PRINTS_MAX_STARS = 5;
/** Stars before the date line (empty without a rating or with the feature switched off). @param {PrintRow} p @returns {string} HTML */
const printsStarsHtml = (p) => (p.rating && feat('print_rating')
  ? `<span class="stars" title="${p.rating} von ${PRINTS_MAX_STARS} Sternen">${printsStars(p.rating)}</span> · ` : '');
const PRINTS_STAR_CHOICES = [0, 1, 2, 3, 4, 5];
const PRINTS_MIN_STARS = [['', 'Alle Sterne'], ['3', 'ab 3 Sternen'], ['4', 'ab 4 Sternen'], ['5', '5 Sterne']];
/** Stars as text, e.g. "★★★★☆" (empty without a rating). @param {number|null|undefined} n @returns {string} */
const printsStars = (n) => (n ? '★'.repeat(n) + '☆'.repeat(PRINTS_MAX_STARS - n) : '');
const printsUi = store.get('printsUi', { f: 'all' });
printsUi.f = legacyValue('printsFilter', printsUi.f);
printsUi.view = legacyValue('printsView', printsUi.view);
let printsKeep = 0; // this many prints were loaded last ("load more prints"); changing a filter resets it
if (!printsUi.view) printsUi.view = 'list';
if (!printsUi.open) printsUi.open = {};
if (printsUi.pj === undefined) printsUi.pj = '';
if (printsUi.r === undefined) printsUi.r = ''; // star filter: '' = all, '3' to '5' = at least that many
if (printsUi.mat === undefined) printsUi.mat = ''; // words from material and color, e.g. "PETG White"
if (printsUi.dr === undefined) printsUi.dr = ''; // printer filter: '' = all, printer ID or 'none' (without printer)
if (printsUi.q === undefined) printsUi.q = ''; // words from the name of a print or its project
let printsRun = 0, printsTyped = 0; // the newest drawing of the page wins; the pause after typing
let printsShowPrinter = false; // more than one printer: show the printer name per row and the "printer" select
// Page-wise: the server calculates the key figures and groups, the list arrives in pages of PRINTS_PAGE_SIZE prints
const PRINTS_PAGE_SIZE = 100;
const PRINTS_MAX_RELOAD = 500;   // after saving reload at most this many
const PRINTS_PER_GROUP = 200;    // expanded project group
const PRINTS_PENDING_LIMIT = 50; // running / to-be-rated prints at the top
/**
 * Remembered project filter whose project no longer exists: back to "All projects".
 * @param {Project[]} projects
 * @returns {boolean} true = filter was reset (redraw the page)
 */
function printsDropMissingProject(projects) {
  if (!printsUi.pj || printsUi.pj === 'none' || projects.some((x) => String(x.id) === String(printsUi.pj))) return false;
  printsUi.pj = '';
  store.set('printsUi', printsUi);
  return true;
}
/**
 * Take over the address query: ?id=… afterwards opens a print (QR from the parts label); the printer query parameter
 * (printer history page with printer=<id>, also "none" = without printer, empty = all) sets the printer filter and remembers it.
 * @param {URLSearchParams|null|undefined} qs Query of the address
 * @returns {void}
 */
function printsPrinterFromLink(qs) {
  if (qs && qs.get('id')) printsQs = qs;
  if (qs?.get('f') === 'nograms') { // from the help: all of them, whatever was filtered before
    printsResetFilters();
    printsUi.f = 'nograms';
    store.set('printsUi', printsUi);
  }
  const raw = legacyPrinterParam(qs);
  if (raw === null) return;
  const v = String(raw);
  printsUi.dr = v === 'none' || /^\d+$/.test(v) ? v : '';
  printsKeep = 0;
  store.set('printsUi', printsUi);
}
/**
 * Is there more than one printer (active ones per printer/list or ones occurring in the prints)? Otherwise the
 * printer name per row is dropped; a remembered printer filter is then reset (without the select there would be no way out).
 * @param {PrintStats} stats
 * @returns {boolean} true = filter was reset (redraw the page)
 */
function printsCheckPrinter(stats) {
  const used = (stats.printers || []).filter((x) => x.id != null);
  printsShowPrinter = printersReal(state.printers).length > 1 || used.length > 1;
  const known = printsUi.dr === 'none' ? (stats.printers || []).some((x) => x.id == null) : used.some((x) => String(x.id) === String(printsUi.dr));
  if (!printsUi.dr || (printsShowPrinter && known)) return false;
  printsUi.dr = '';
  store.set('printsUi', printsUi);
  return true;
}
/**
 * "Printer" select as chips: All + one per printer (with count) + "without printer"; empty with only one printer.
 * @param {PrintStats} stats
 * @returns {string} HTML
 */
function printsPrinterChipsHtml(stats) {
  if (!printsShowPrinter) return '';
  /** One chip; on = currently chosen. @type {(key: string, label: string) => string} */
  const chip = (key, label) => `<button type="button" class="chip${String(printsUi.dr) === key ? ' on' : ''}" data-ddr="${esc(key)}">${label}</button>`;
  const items = (stats.printers || []).map((x) => (x.id == null ? ['none', `ohne Drucker ${x.n}`] : [String(x.id), `${iconHtml('printer')} ${esc(x.name || `Drucker ${x.id}`)} ${
    x.n}`]));
  const all = [['', 'Alle Drucker'], ...items];
  // Chips in one row; if the row no longer fits, printsPrinterMatching shows the select list instead
  return `<div class="chips" id="d-printer" aria-label="Drucker" data-css="flex-wrap:nowrap;overflow:hidden">${all.map(([k, l]) => chip(k, l)).join('')}</div>
    <label class="field" id="d-printer-choice" hidden>Drucker<select id="d-printer-sel">${all.map(([k, l]) =>
    `<option value="${esc(k)}"${String(printsUi.dr) === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
}
/** Printer filter: if the chips do not fit in one row (many printers, narrow window), show the select list. @returns {void} */
function printsPrinterMatching() {
  const chips = $('#d-printer'), choice = $('#d-printer-choice');
  if (!chips || !choice) return;
  chips.hidden = false;
  const tooWide = chips.scrollWidth > chips.clientWidth + 2;
  chips.hidden = tooWide; choice.hidden = !tooWide;
}
// Window narrower/wider: decide again between chips and select list (without window, e.g. in tests, this is skipped)
if (typeof window !== 'undefined') window.addEventListener('resize', () => printsPrinterMatching());
/**
 * Wire up the printer filter (chips and select list); the choice goes into the address so the filter can be shared as a link
 * (printer history page with printer=<id>).
 * @param {(apply: () => void) => void} change Change the filter, remember it and show again from the first page
 * @returns {void}
 */
function printsWirePrinter(change) {
  /** Set the printer filter. @type {(key: string) => void} */
  const setDr = (key) => change(() => {
    printsUi.dr = key;
    history.replaceState(null, '', `#printer?t=history${printsUi.dr ? `&printer=${encodeURIComponent(printsUi.dr)}` : ''}`);
  });
  $$('[data-ddr]', view).forEach((b) => b.addEventListener('click', () => setDr(b.dataset.ddr)));
  $('#d-printer-sel')?.addEventListener('change', (e) => setDr(/** @type {HTMLSelectElement} */ (e.target).value));
  printsPrinterMatching();
  foldWire(PRINTS_FILTERS, printsPrinterMatching); // a folded row has no width: chips or list is decided once it shows
}
/**
 * Returns a function that makes every print in an area clickable (opens the details; each row only once).
 * @param {Map<number, PrintRow>} loaded loaded prints by id
 * @param {Project[]} projects
 * @param {BuildPlate[]} plates
 * @returns {function(ParentNode): void}
 */
function printsPickWirer(loaded, projects, plates) {
  return (root) => {
    $$('[data-pid]', root).forEach((b) => {
      if (b.dataset.wired) return;
      b.dataset.wired = '1';
      b.addEventListener('click', () => printsPrintDetail(loaded.get(Number(b.dataset.pid)), projects, plates));
    });
    printGramsWireRows(root, loaded, projects, plates);
  };
}
/**
 * History: running prints and ones to rate at the top, below them key figures, filters and list or groups by project.
 * @param {URLSearchParams} [qs] id=… opens a print (QR /D/<id> from the parts label)
 * @returns {Promise<void>}
 */
async function printsRender(qs) {
  printsPrinterFromLink(qs);
  routerSetTitle('Drucke');
  const run = ++printsRun, at = location.hash;
  const [stats, pending, projects, plates] = await Promise.all([api('GET', `prints/stats?${printsQuery()}`),
    api('GET', `prints?review=1&limit=${PRINTS_PENDING_LIMIT}`), api('GET', 'projects?fields=pick'), api('GET', 'plates')]);
  if (printsDropMissingProject(projects) || printsCheckPrinter(stats) || printsDropDoneNograms(stats)) return printsRender();
  const loaded = new Map(); // loaded prints (for the detail dialog): list, running, expanded projects
  const keep = (arr) => { for (const p of arr) loaded.set(p.id, p); return arr; };
  keep(pending);
  // after saving/rating show as many as were loaded before (do not jump back to the first page)
  const reloadLimit = Math.min(PRINTS_MAX_RELOAD, Math.max(PRINTS_PAGE_SIZE, printsKeep));
  const list = printsUi.view === 'project' ? [] : keep(await api('GET', `prints?${printsQuery({ limit: reloadLimit, offset: 0 })}`));
  const openGroups = await printsLoadOpenGroups(stats, keep);
  if (run !== printsRun || location.hash !== at) return; // typed on, or gone to another page meanwhile
  const shownTotal = printsUi.f === 'all' ? stats.count : stats[printsUi.f];
  // running prints and ones to rate always on top (independent of the filter)
  pending.sort((a, b) => b.review - a.review || b.id - a.id);
  printsDraw({ pending, stats, projects, list, openGroups, shownTotal });
  const wirePick = printsPickWirer(loaded, projects, plates);
  printsWireMore(list, keep, shownTotal, wirePick);
  printsWireFilters();
  wirePick(view);
  await printsOpenPrintFromQr(loaded, projects, plates);
}
/** Nothing without grams is left: back to all prints, the chip is gone. @param {PrintStats} stats @returns {boolean} true = draw again */
function printsDropDoneNograms(stats) {
  if (printsUi.f !== 'nograms' || stats.nograms) return false;
  printsUi.f = 'all';
  history.replaceState(null, '', '#printer?t=history');
  store.set('printsUi', printsUi);
  return true;
}
/** Show the loaded page; the cursor stays in the search field. @param {Parameters<typeof printsPageHtml>[0]} data @returns {void} */
function printsDraw(data) {
  routerSetTopinfo('');
  pagesKeepTyping(() => { view.innerHTML = printsPageHtml(data); });
  printerNav();
}
/**
 * Opened via QR /D/<id> (parts label): show this print in detail right away.
 * @param {Map<number, PrintRow>} loaded  already loaded prints
 * @param {Project[]} projects
 * @param {BuildPlate[]} plates
 * @returns {Promise<void>}
 */
async function printsOpenPrintFromQr(loaded, projects, plates) {
  const want = printsQs && Number(printsQs.get('id'));
  printsQs = null;
  if (!want) return;
  const p = loaded.get(want) || (await api('GET', `prints?id=${want}`))[0];
  if (p) printsPrintDetail(p, projects, plates); else toast(`Druck ${want} nicht gefunden`);
}
/**
 * Query with the remembered filters (project, printer, succeeded/failed print) – the server filters, also when paging on
 * @param {Object<string, (string|number)>} [extra={}] additional parameters
 * @returns {string} Query-String
 */
const printsQuery = (extra = {}) => new URLSearchParams({ ...(printsUi.pj ? { pj: printsUi.pj } : {}), ...(printsUi.dr ? { dr: printsUi.dr } : {}),
  ...(feat('print_rating') && printsUi.r ? { r: printsUi.r } : {}), ...(feat('print_rating') && printsUi.mat ? { mat: printsUi.mat } : {}),
  ...(printsUi.f !== 'all' ? { f: printsUi.f } : {}), ...(printsUi.q.trim() ? { q: printsUi.q.trim() } : {}), ...extra }).toString();
/** Remember the settings of the "Prints" page. @returns {void} */
const printsSaveUi = () => store.set('printsUi', printsUi);
/**
 * Groups by project: load prints of the expanded groups only
 * @param {PrintStats} stats
 * @param {function(PrintRow[]): PrintRow[]} keep remembers loaded prints
 * @returns {Promise<Map<number, PrintRow[]>>}
 */
async function printsLoadOpenGroups(stats, keep) {
  const openGroups = new Map();
  if (printsUi.view !== 'project') return openGroups;
  await Promise.all(stats.groups.filter((g) => printsUi.open[g.project_id || 0]).map(async (g) => {
    openGroups.set(g.project_id || 0, keep(await api('GET', `prints?${printsQuery({ pj: g.project_id || 'none', limit: PRINTS_PER_GROUP })}`)));
  }));
  return openGroups;
}
/**
 * Thumbnail or result photo of a print in the list.
 * @param {PrintRow} p
 * @returns {string} HTML
 */
function printsThumbHtml(p) {
  if (p.photo && feat('history_photo')) return `<img class="print-thumb photo" src="/api/prints/${p.id}/photo" alt="Foto vom Ergebnis" loading="lazy">`;
  return p.thumb ? `<img class="print-thumb" src="/api/prints/${p.id}/thumb" alt="" loading="lazy">` : '';
}
/** The plate in a list row; the plate that comes with the app says nothing. @param {string} [name] @returns {string} HTML */
const printsPlateText = (name) => (name && name !== 'Druckplatte' ? ` · ${esc(name)}` : '');
/**
 * One row of the print list.
 * @param {PrintRow} p
 * @param {boolean} [showProject=true] show the project too
 * @returns {string} HTML
 */
function printsRowHtml(p, showProject = true) {
  return `
      <button class="item pick" data-pid="${p.id}">
        ${printsThumbHtml(p)}
        <span class="file-dots">${p.items.map((i) => `<i data-css="background:${colorFill(pagesSolidColor(i), i.more_colors)}"></i>`).join('')}</span>
        <span class="grow"><b>${esc(p.name).replace(/([_.])/g, '$1<wbr>')}</b> ${printsResultPill(p)}
          <div class="line2">${printsStarsHtml(p)}${fmtDate(p.date)} · ${pagesFmtDur(p.duration_s)} · ${fmtNum(p.grams, 1)} g${showProject && p.project_name ? ` · ${
            iconHtml('projects')} ${esc(
            p.project_name)}` : ''}${printsShowPrinter && p.printer_name ? ` · ${iconHtml('printer')} ${esc(p.printer_name)}` : ''}${printsPlateText(p.plate_name)}</div></span>
        <span class="price-box"><span class="price">${fmtEur(p.cost_total)}</span>${p.sale ? `<small class="muted">VK ${fmtEur(p.sale_price)}</small>` : ''}</span>
      </button>${printGramsRowHtml(p)}`;
}
/**
 * Groups by project: totals from the server, prints only on expanding
 * @param {PrintGroup} gr
 * @param {Map<number, Project>} pjById
 * @param {Map<number, PrintRow[]>} openGroups prints of the expanded groups
 * @returns {string} HTML
 */
function printsGroupHtml(gr, pjById, openGroups) {
  const k = gr.project_id || 0;
  const pj = pjById.get(k);
  const isOpen = !!printsUi.open[k];
  const prints = openGroups.get(k) || [];
  const items = isOpen ? `<div class="items">${k && pj
    ? `<div class="group-tools"><button class="linkbtn" data-pjedit="${k}">${iconHtml('costs')} Preisvorschlag & Projekt bearbeiten</button></div>` : ''}${
      prints.map((p) => printsRowHtml(p,
      false)).join('')}${gr.n > prints.length
        ? `<div class="muted small" data-css="padding:8px 12px">… ${gr.n - prints.length} ältere: in der Liste mit Projektfilter weiterblättern</div>` : ''}</div>` : '';
  return `
        <div class="card group">
          <button class="group-head" data-pjg="${k}" aria-expanded="${isOpen}">
            <span data-css="font-size:1.3rem">${k ? iconHtml('projects') : '·'}</span>
            <span class="grow"><div class="name">${k ? esc(pj ? pj.name : gr.project_name || 'Projekt') : 'Ohne Projekt'}${pj && pj.closed
              ? ' <span class="pill">abgeschlossen</span>' : ''}</div>
              <div class="sub">${gr.n} ${gr.n === 1 ? 'Druck' : 'Drucke'} · ${pagesFmtDur(gr.duration_s)} · ${fmtNum(gr.grams, 1)} g${gr.bad
                ? ` · <span class="bad-txt">${gr.bad} Fehldruck${gr.bad === 1 ? '' : 'e'}</span>` : ''}${gr.unrated
                  ? ` · ${gr.unrated} noch nicht bewertet` : ''} · ${fmtDate(gr.first)}${gr.last && gr.first !== gr.last ? ` – ${fmtDate(gr.last)}` : ''}</div></span>
            <span class="price-box"><span class="price">${fmtEur(gr.cost)}</span>${k && pj ? '<small class="muted">gesamt</small>' : ''}</span>
          </button>
          ${items}
        </div>`;
}
/**
 * List of prints with a "load more prints" button.
 * @param {PrintRow[]} list
 * @param {number} shownTotal total count according to the filter
 * @returns {string} HTML
 */
function printsListHtml(list, shownTotal) {
  return `<div class="card" id="d-list">${list.map((p) => printsRowHtml(p)).join('') || printsEmptyHtml('Noch keine Drucke erfasst.')}</div>
      <button type="button" class="btn block" id="d-more"${list.length < shownTotal ? '' : ' hidden'}>Weitere Drucke laden (${list.length} von ${shownTotal})</button>`;
}
/** Empty history: nothing recorded, or a filter that hides everything. @param {string} none text without a filter @returns {string} HTML */
const printsEmptyHtml = (none) => (printsQuery() ? pagesNoMatchHtml('Kein Druck passt zum Filter.') : illustrationsEmptyHtml(none, true));
/**
 * At the top of the history: running prints and ones to rate, with a sentence on how many are to be rated (the red number on the tab).
 * @param {PrintRow[]} pending
 * @returns {string} HTML
 */
function printsPendingHtml(pending) {
  if (!pending.length) return '';
  const open = pending.filter((p) => p.review === 1), running = pending.filter((p) => p.review !== 1);
  const count = open.length === 1 ? '1 Druck' : `${open.length} Drucke`;
  const record = open.length ? `<p class="muted small" data-css="margin:0 2px 6px">${count} zu bewerten: antippen, Rollen prüfen und
    Ergebnis wählen.</p>` : '';
  // each heading counts exactly the rows under it: running prints are not to be rated yet
  return printsPendingGroupHtml(iconHtml('wishes') + ' Zu bewerten', open, record) + printsPendingGroupHtml(iconHtml('printer') + ' Läuft', running, '');
}
/** One heading with its count and its rows; nothing without rows. @param {string} title @param {PrintRow[]} rows @param {string} note @returns {string} HTML */
function printsPendingGroupHtml(title, rows, note) {
  if (!rows.length) return '';
  return `<div class="section-title" data-css="margin-top:0"><span>${title}</span><span>${rows.length}</span></div>${note}
      <div class="card" data-css="margin-bottom:12px;border-color:var(--accent, #2a9d8f)">${rows.map((p) => printsRowHtml(p)).join('')}</div>`;
}
/** Name of the block with the filters (folds.js). */
const PRINTS_FILTERS = 'd-filters';
/** How many filters behind the button are set; the search field stays in sight and does not count. @returns {number} */
const printsFiltersSet = () => [printsUi.pj, printsUi.dr, printsUi.r, ['ok', 'bad'].includes(printsUi.f) ? printsUi.f : ''].filter(Boolean).length;
/** Filter by stars and material (only with the "rate prints" feature). @returns {string} HTML */
function printsRatingFilterHtml() {
  if (!feat('print_rating')) return `<div class="filters filt-search">${foldBtnHtml(PRINTS_FILTERS, printsFiltersSet())}</div>`;
  const opts = PRINTS_MIN_STARS.map(([v, l]) => `<option value="${v}"${String(printsUi.r) === v ? ' selected' : ''}>${l}</option>`).join('');
  return `<div class="filters filt-search" data-css="margin-top:8px"><select id="d-rating" aria-label="Sterne">${opts}</select>
    <input type="search" id="d-mat" placeholder="Material, Farbe" maxlength="60" value="${esc(printsUi.mat)}" aria-label="Material und Farbe">${
    foldBtnHtml(PRINTS_FILTERS, printsFiltersSet())}</div>`;
}
/** Field „Bewertung“ in the dialog of a print. @param {PrintRow} p @returns {string} HTML */
function printsRatingFieldHtml(p) {
  if (!feat('print_rating')) return '';
  const opts = PRINTS_STAR_CHOICES.map((n) => `<option value="${n}"${(p.rating || 0) === n ? ' selected' : ''}>${n ? `${printsStars(n)} (${n})`
    : 'nicht bewertet'}</option>`).join('');
  return `<label class="field full">Bewertung<select name="rating">${opts}</select></label>`;
}
/** Search by name above the filters, once the list is long. @param {PrintStats} stats @returns {string} HTML */
function printsSearchHtml(stats) {
  const all = (stats.printers || []).reduce((sum, x) => sum + x.n, 0);
  return all >= SETTINGS_LIST_SEARCH_FROM || printsUi.q ? `<input type="search" id="d-q" placeholder="Suchen (Name, Projekt)" aria-label="Drucke suchen" maxlength="60"
    value="${esc(printsUi.q)}" data-css="width:100%;margin-bottom:8px">` : '';
}
/** View, project, result, stars with search and printer: the filters of the page. @param {PrintStats} stats @param {Project[]} projects @returns {string} HTML */
function printsFiltersHtml(stats, projects) {
  const chips = [['all', `Alle ${stats.count}`], ['ok', `Gelungen ${stats.ok}`], ['bad', `Fehldrucke ${stats.bad}`]].map(([k, l]) => `<button class="chip${
    printsUi.f === k ? ' on' : ''}" data-df="${k}">${l}</button>`).join('');
  const options = projects.map((x) => `<option value="${x.id}"${String(x.id) === String(printsUi.pj) ? ' selected' : ''}>📁 ${esc(x.name)}</option>`).join('');
  return `<div class="${foldClass(PRINTS_FILTERS)}" id="${PRINTS_FILTERS}">
    <div class="filters" data-css="margin-bottom:8px">
      <span class="seg"><button type="button" data-dv="list" class="${printsUi.view === 'list' ? 'on' : ''}">Liste</button><button type="button" data-dv="project"
        class="${printsUi.view === 'project' ? 'on' : ''}">Nach Projekt</button></span>
      <select id="d-pj" aria-label="Projekt"><option value="">Alle Projekte</option>${options}<option value="none"${printsUi.pj === 'none' ? ' selected'
        : ''}>ohne Projekt</option></select>
    </div>
    <div class="chips wrap">${chips}</div>
    ${printsRatingFilterHtml()}
    <div>${printsPrinterChipsHtml(stats)}</div>
  </div>`;
}
/** Prints that count in the rate: rated and not marked. @param {PrintStats} stats @returns {number} */
const printsRated = (stats) => stats.count - (stats.unrated || 0) - (stats.marked || 0);
/**
 * Whole page „Drucke“: open prints, key figures, filter, list or groups.
 * @param {{ pending: PrintRow[], stats: PrintStats, projects: Project[], list: PrintRow[], openGroups: Map<number, PrintRow[]>, shownTotal: number }} options
 * @returns {string} HTML
 */
function printsPageHtml({ pending, stats, projects, list, openGroups, shownTotal }) {
  const pjById = new Map(projects.map((x) => [x.id, x]));
  const groups = () => stats.groups.map((gr) => printsGroupHtml(gr, pjById, openGroups)).join('') || printsEmptyHtml('Keine Drucke.');
  return `
    ${printsPendingHtml(pending)}
    <div class="stats-row">
      <div class="stat"><b>${stats.count}</b><span>${plural(stats.count, 'Druck', 'Drucke')} · ${pagesFmtHours(stats.hours)}</span></div>
      <div class="stat"><b>${fmtEur(stats.cost)}</b><span>Druckkosten</span></div>
      <div class="stat"><b class="${stats.bad ? 'bad-txt' : ''}">${
        printsRated(stats) ? Math.round((stats.bad / printsRated(stats)) * 100) : 0}\u00a0%</b><span>Fehldrucke</span></div>
    </div>
    ${printGramsChipHtml(stats.nograms)}
    ${printsSearchHtml(stats)}
    ${printsFiltersHtml(stats, projects)}
    ${printsUi.view === 'project' ? groups() : printsListHtml(list, shownTotal)}`;
}
/**
 * append the next page
 * @param {PrintRow[]} list is extended
 * @param {function(PrintRow[]): PrintRow[]} keep
 * @param {number} shownTotal total count according to the filter
 * @param {function(HTMLElement): void} wirePick wires up new rows
 * @returns {void}
 */
function printsWireMore(list, keep, shownTotal, wirePick) {
  $('#d-more')?.addEventListener('click', async (ev) => {
    const btn = /** @type {HTMLButtonElement} */ (ev.currentTarget);
    await withBusy(btn, async () => { // label stays (null) – it counts along here
      const more = keep(await api('GET', `prints?${printsQuery({ limit: PRINTS_PAGE_SIZE, offset: list.length })}`));
      list.push(...more);
      printsKeep = list.length;
      $('#d-list').insertAdjacentHTML('beforeend', more.map((p) => printsRowHtml(p)).join(''));
      wirePick($('#d-list'));
      btn.textContent = `Weitere Drucke laden (${list.length} von ${shownTotal})`;
      btn.hidden = !more.length || list.length >= shownTotal;
    }, null);
  });
}
/** Show all prints again: every filter off, also the printer in the address. @returns {void} */
function printsResetFilters() {
  Object.assign(printsUi, { pj: '', dr: '', r: '', mat: '', q: '', f: 'all' });
  history.replaceState(null, '', '#printer?t=history');
}
/** The search field: draw again after a short pause in typing. @param {(apply: () => void) => void} change @returns {void} */
function printsWireSearch(change) {
  $('#d-q')?.addEventListener('input', (e) => {
    printsUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    clearTimeout(printsTyped);
    printsTyped = setTimeout(() => change(() => {}), PAGES_SEARCH_DELAY_MS);
  });
}
/** Wires up filter, view, project selection, groups and „Preisvorschlag & Projekt bearbeiten“. @returns {void} */
function printsWireFilters() {
  /** Change the filter, remember it and show the list again from the first page. */
  const change = (apply) => {
    apply();
    printsKeep = 0;
    printsSaveUi();
    printsRender();
  };
  $$('[data-df]', view).forEach((b) => b.addEventListener('click', () => change(() => { printsUi.f = printsUi.f === b.dataset.df ? 'all' : b.dataset.df; })));
  $$('[data-dv]', view).forEach((b) => b.addEventListener('click', () => change(() => { printsUi.view = b.dataset.dv; })));
  // Choose printer: carry the address along so the filter can be shared as a link (printer history page with printer=<id>)
  printsWirePrinter(change);
  $('[data-resetfilter]', view)?.addEventListener('click', () => change(printsResetFilters));
  printsWireSearch(change);
  $('#d-rating')?.addEventListener('change', (e) => change(() => { printsUi.r = /** @type {HTMLInputElement} */ (e.target).value; }));
  $('#d-mat')?.addEventListener('change', (e) => change(() => { printsUi.mat = /** @type {HTMLInputElement} */ (e.target).value.trim(); }));
  projectPickWire(selectionField('#d-pj'));
  $('#d-pj').addEventListener('change', (e) => change(() => { printsUi.pj = /** @type {HTMLInputElement} */ (e.target).value; }));
  $$('[data-pjg]', view).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.pjg;
    if (printsUi.open[k]) delete printsUi.open[k]; else printsUi.open[k] = true;
    printsSaveUi(); printsRender();
  }));
  $$('[data-pjedit]', view).forEach((b) => b.addEventListener('click', () => { projectOpen(Number(b.dataset.pjedit), printsRender).catch(fail); }));
}
let printsQs = null;

/**
 * Data for the detail dialog: spools, hotends (if missing or the feature is off: without selection) and failure reasons.
 * @returns {Promise<{ spools: Spool[], hotends: any[], reasons: string[], wishes: WbWish[] }>}
 */
async function printsPrintDetailData() {
  let spools = [], hotends = [];
  await pfRefreshPrinters(); // for the spool lists and the printer choice
  try { spools = await api('GET', 'spools'); state.spools = spools; } catch { /* without selection */ }
  try { hotends = await api('GET', 'hotends'); } catch { /* without hotend selection */ }
  return { spools, hotends, reasons: await printsFailReasons(), wishes: await pfAssumedWishes() };
}
/**
 * Detail dialog of a print: rebook spools and hotends, rate the result, costs, delete.
 * @param {PrintRow} p
 * @param {Project[]} projects
 * @param {BuildPlate[]} plates
 * @returns {Promise<void>}
 */
async function printsPrintDetail(p, projects, plates) {
  const { spools, hotends, reasons, wishes } = await printsPrintDetailData();
  formOpenModal({
    title: p.name,
    body: printsPrintDetailHtml(p, spools, reasons, projects, plates, hotends, wishes),
    onSubmit: (d, form) => printsPrintDetailSave(p, d, form),
    /** Delete the print after confirmation, optionally refunding the filament. */
    onDelete: async () => {
      const restore = inputEl('#modal [name=restore]').checked;
      const inStock = prodaDeleteHint($('#pd-stock'));
      if (!confirm(`Druck „${p.name}“ löschen?${restore ? ' Das Filament wird zurückgebucht.' : ''}${inStock} Der Druck liegt 30 Tage im Papierkorb.`)) return false;
      const r = await api('DELETE', `prints/${p.id}${restore ? '?restore=1' : ''}`);
      printsRender(); undoToast(restore && p.items?.length ? 'Druck gelöscht · Filament zurückgebucht' : 'Druck gelöscht', r, printsRender);
      return true;
    },
  });
  printsPrintDetailLoadEvents(p);
  pfWishWire('pd', projectPickWire(selectionField('#modal [name=project_id]')));
  spoolPickWire($$('#modal [data-pi-spool], #modal [name="add_spool"]'), spools, () => Number(selectionField('#modal [name="printer_id"]')?.value) || p.printer_id);
  printGramsWireBox(p); printGramsWireOut(); printsPrintDetailWireHotends(p, hotends);
  $('#pd-label')?.addEventListener('click', () => cardPrintPartLabels([p.id]));
  $('#pd-trace')?.addEventListener('click', () => { formModal.close(); printStatsTraceDialog(p.id); });
  printsPrintDetailWireReason();
  prodaMount($('#pd-stock'), { printId: p.id, isPartial: () => selectionField('#modal [name=result]').value === 'partial' }).catch(fail);
}
/** Nozzles in the detail dialog: a tap chooses; another printer brings its own nozzles to the front. @param {PrintRow} p @param {any[]} hotends @returns {void} */
function printsPrintDetailWireHotends(p, hotends) {
  /** The buttons on the page now. @returns {void} */
  const wire = () => $$('#modal [data-pd-hid]').forEach((b) => b.addEventListener('click', () => { b.classList.toggle('on'); formTouched(); }));
  wire();
  const printer = selectionField('#modal [name="printer_id"]');
  printer?.addEventListener('change', () => {
    const field = $('#pd-hotends')?.closest('.field');
    if (!field) return;
    field.outerHTML = printsPrintDetailHotendsHtml({ ...p, printer_id: Number(printer.value) || null, hotend_ids: printsPrintDetailHotendIds() }, hotends);
    wire();
  });
}
/** Reason select in the detail dialog: "+ New reason …" shows the input field. @returns {void} */
function printsPrintDetailWireReason() {
  const reasonSelect = selectionField('#modal [name=fail_reason]'), reasonNew = $('#modal [name=fail_reason_new]');
  reasonSelect.addEventListener('change', () => {
    reasonNew.hidden = reasonSelect.value !== '__new';
    if (!reasonNew.hidden) reasonNew.focus();
  });
}
/**
 * Select: all non-empty spools + the currently booked one (even if meanwhile empty)
 * @param {Spool[]} spools
 * @param {number|null} currentId booked spool
 * @returns {string} HTML of the options
 */
function printsPrintDetailSpoolOptions(spools, currentId) {
  return spools.filter((s) => s.status !== 'empty' || s.id === currentId)
    .sort((a, b) => sortAZ(`${a.material} ${a.color} ${a.manufacturer}`, `${b.material} ${b.color} ${b.manufacturer}`))
    .map((s) => `<option value="${s.id}"${s.id === currentId ? ' selected' : ''}>${esc(pfSpoolLabel(s))}</option>`).join('');
}
/**
 * The select of a booked position. A roll that is gone stays its own entry, preselected: the window never picks another roll by itself.
 * Without a number there never was one (imported print).
 * @param {PrintRow['items'][number]} item booked position
 * @param {Spool[]} spools
 * @returns {string} HTML
 */
function printsItemSpoolSelectHtml(item, spools) {
  const known = spools.some((s) => s.id === item.spool_id);
  const what = item.spool_id == null ? 'keine Rolle' : 'gelöschte Rolle';
  const gone = known ? '' : `<option value="${item.spool_id ?? ''}" selected>${what}${item.label ? `: ${esc(item.label)}` : ''}</option>`;
  return `<select aria-label="Rolle" data-pi-spool="${item.id}" data-orig="${item.spool_id ?? ''}">${gone}${printsPrintDetailSpoolOptions(spools,
    item.spool_id)}</select>`;
}
/**
 * Upper part of the detail dialog: rating hint, preview, photo, time-lapse, label/traceability.
 * @param {PrintRow} p
 * @returns {string} HTML
 */
function printsPrintDetailMediaHtml(p) {
  const reviewNote = p.review === 2
    ? `<div class="info-box small" data-css="display:block;margin-bottom:8px">${iconHtml('printer')} <b>Läuft.</b> Die App hat das Filament beim Start gebucht (laut Datei). Bei
      Abbruch passt sie die Menge an; am Ende ergänzt sie echte Zeit, Strom und ein Foto.</div>`
    : p.review === 1
      ? `<div class="info-box small" data-css="display:block;margin-bottom:8px">${iconHtml('wishes')} <b>Bewerten:</b> Rollen prüfen (falsche hier ändern), Ergebnis wählen,
        Speichern.</div>` : '';
  return `
      ${reviewNote}
      ${p.photo || p.thumb ? `<div data-css="display:flex;gap:8px;margin-bottom:8px">
        ${p.thumb ? `<figure data-css="margin:0;flex:${p.photo
          ? '0 0 35%' : '0 0 50%'}"><img src="/api/prints/${p.id}/thumb" alt="Vorschau aus der Druckdatei" ` +
            `data-css="width:100%;border-radius:8px;background:var(--card2,#222)"><figcaption class="muted small">Vorschau</figcaption></figure>` : ''}
        ${p.photo ? `<figure data-css="margin:0;flex:1"><a href="/api/prints/${p.id}/photo" target="_blank" rel="noopener"><img src="/api/prints/${p.id}/photo" alt="Foto ` +
          `vom Ergebnis" data-css="width:100%;border-radius:8px"></a><figcaption class="muted small">Ergebnis</figcaption></figure>` : ''}
      </div>` : ''}
      ${p.timelapse ? `<video src="/api/prints/${p.id}/timelapse" controls playsinline preload="metadata" data-css="width:100%;border-radius:8px;margin-bottom:8px"></video>` : ''}
      <div id="pd-events"></div>
      ${feat('part_label') || feat('part_traceback') ? `<div class="btn-row" data-css="margin-bottom:8px">${feat('part_label')
        ? '<button type="button" class="btn sm" id="pd-label" data-leave>' + iconHtml('labels') + ' Etikett fürs Teil</button>' : ''}${feat('part_traceback')
          ? '<button type="button" class="btn sm" id="pd-trace" data-leave>' + iconHtml('search') + ' Rückverfolgung</button>' : ''}</div>` : ''}`;
}
/**
 * Booked filament positions with spool select and grams for rebooking.
 * @param {PrintRow} p
 * @param {Spool[]} spools
 * @returns {string} HTML
 */
function printsPrintDetailItemsHtml(p, spools) {
  return `${printGramsBoxHtml(p)}
      <div class="section-title" data-css="margin-top:0"><span>Filament</span><span class="small muted">falsche Rolle? hier ändern</span></div>
      <div class="card">${p.items.map((i) => `
        <div class="item pi-row">
          <span class="file-dots"><i data-css="background:${colorFill(pagesSolidColor(i), i.more_colors)}"></i></span>
          <span class="grow">
            ${printsItemSpoolSelectHtml(i, spools)}
            <span class="pi-g"><input type="text" inputmode="decimal" aria-label="Verbrauch in Gramm"
              data-pi-g="${i.id}" data-orig="${i.grams}" value="${esc(String(i.grams).replace('.', ','))}"> g · ${fmtEur(
              i.cost)}${viewerOnly() ? '' : ` <button type="button"
              class="btn sm pi-out" data-pi-out="${i.id}">Entfernen</button>`}</span>${wasteFieldsHtml(i)}${printsWasEmptyHtml(i)}
          </span>
        </div>`).join('') || '<div class="empty small">Kein Filament gebucht</div>'}</div>
      ${wastePrintHtml(p)}
      <p class="muted small" data-css="margin:4px 2px 10px">Beim Speichern bucht die App die Menge auf die alte Rolle zurück, belastet die neue und berechnet die Kosten neu.</p>
      ${viewerOnly() ? '' : printsAddItemHtml(spools)}`;
}
/** Note on a position whose spool had nothing left when it was booked. @param {{ deducted_g?: number|null, grams: number }} item @returns {string} HTML */
const printsWasEmptyHtml = (item) => (item.deducted_g === 0 && item.grams > 0
  ? '<span class="small warn-txt">Die Rolle war laut App schon leer. Der Verbrauch zählt trotzdem.</span>' : '');
/** Row to add filament that was forgotten when the print was recorded. @param {Spool[]} spools @returns {string} HTML */
function printsAddItemHtml(spools) {
  return `<div class="form-grid" data-css="margin-top:6px">
      <label class="field">Filament nachtragen<select name="add_spool"><option value="">– Rolle wählen –</option>${printsPrintDetailSpoolOptions(spools, null)}</select></label>
      <label class="field">Gramm<input type="text" inputmode="decimal" name="add_grams"></label></div>`;
}
/** The added position; {} = nothing typed, null = incomplete (a notice was shown). @returns {{ spool_id?: number, grams?: number }|null} */
function printsAddedItem() {
  const spool = inputValue('#modal [name="add_spool"]'), text = inputValue('#modal [name="add_grams"]').trim();
  if (!spool && !text) return {};
  const grams = typedNumber(text);
  if (!spool || typeof grams !== 'number' || !(grams > 0)) { toast('Wähl die Rolle und gib die Gramm an'); return null; }
  return { spool_id: Number(spool), grams };
}
/** After adding filament: notice with the way back. @param {number} printId @param {{ spool_id?: number, grams?: number }} added @returns {void} */
function printsOfferUndo(printId, { spool_id, grams }) {
  actionToast('Filament nachgetragen und abgebucht', 'Rückgängig', async () => {
    await api('PUT', `prints/${printId}`, { items: [{ spool_id, remove: true, added_g: grams }] });
    toast('Zurückgebucht'); printsRender();
  });
}
/**
 * Cost breakdown of a booked print.
 * @param {PrintRow} p
 * @returns {string} HTML
 */
function printsPrintDetailCostHtml(p) {
  const row = (l, v) => `<tr><td>${l}</td><td>${fmtEur(v)}</td></tr>`;
  return `
      <table class="tbl">
        ${row('Material', p.cost_material)}
        ${row('Anteil Druckerpreis', p.cost_depreciation)}${row('Verbrauchsmaterial', p.cost_consumables)}${row(p.energy_wh > 0 ? `Strom <span class="muted small">${fmtNum(
          p.energy_wh / 1000, 2)} kWh gemessen</span>` : 'Strom', p.cost_power)}
        ${p.cost_parts ? row('Kleinteile', p.cost_parts) : ''}
        ${p.cost_markup ? row('Fehldruck-Aufschlag', p.cost_markup) : ''}
        ${pagesCostParts({ cost: p.cost_total, material: p.cost_material, power: p.cost_power, depreciation: p.cost_depreciation, consumables: p.cost_consumables,
          parts: p.cost_parts, markup: p.cost_markup }).filter(([name]) => name === 'Sonstiges').map(([name, eur]) => row(name, eur)).join('')}
        <tr><td><b>Summe</b></td><td><b>${fmtEur(p.cost_total)}</b></td></tr>
        ${p.sale ? `<tr><td>Verkaufspreis <span class="muted small">+ ${fmtNum(p.margin_pct, 2)} % Marge</span></td><td><b>${fmtEur(p.sale_price)}</b></td></tr>` : ''}
      </table>${unpricedSpoolsHtml(p.items, UNPRICED_BOOKED)}${p.sale && typeof licenseBox === 'function' ? licenseBox({ print: p.id }) : ''}`;
}
/**
 * "For whom?" field with suggestions (only with the "per_person" feature).
 * @param {PrintRow} p
 * @returns {string} HTML
 */
function printsPrintDetailPersonHtml(p) {
  if (!feat('per_person')) return '';
  const names = [...new Set([...(state.users || []).map((u) => u.name), ...(salesCustCache || []).map((c) => c.name)])];
  return `<label class="field full">Für wen? <small class="muted">Verbrauch je Person</small><input name="person" value="${esc(p.person
    || '')}" list="dl-person" autocomplete="off" placeholder="z. B. Max, Verein, Werkstatt"></label>
          <datalist id="dl-person">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
}
/**
 * Purpose of a print. Without "Ich verkaufe" no sales words appear; a print already marked as sale keeps the field so it stays readable.
 * @param {PrintRow} p
 * @returns {string} HTML
 */
function printsPurposeFieldHtml(p) {
  if (featSlim() && !p.sale) return '<input type="hidden" name="sale" value="0">';
  return `<label class="field full">Zweck<select name="sale"><option value="0"${p.sale ? '' : ' selected'}>Privat (ohne Marge)</option><option value="1"${p.sale
    ? ' selected' : ''}>Verkauf (mit Marge)</option></select></label>`;
}
/** Printer of a recorded print, only with several printers. A printer that is retired stays selectable. @param {PrintRow} p @returns {string} HTML */
function printsPrinterFieldHtml(p) {
  const printers = printersShown(state.printers, p.printer_id);
  if (printers.length < 2) return '';
  return `<label class="field full">Drucker<select name="printer_id">${p.printer_id ? '' : '<option value="">unbekannt</option>'}${printers.map((x) => `<option value="${
    x.id}"${x.id === p.printer_id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}${formPrinterKept(p.printer_id)}</select></label>`;
}
/** The whole print in percent */
const PRINTS_WHOLE_PCT = 100;
/**
 * A booked print still to rate, from which parts were left out on the printer: the window proposes "partly good", saving confirms it.
 * @param {any} p print
 * @returns {any} the print as the window shows it
 */
const printsSkipShown = (p) => (p.review === 1 && p.success && p.parts_skipped && p.parts_total == null && p.parts_count
  ? { ...p, success: 0, flawed: 0, proposed: true, waste_pct: (PRINTS_WHOLE_PCT * p.parts_skipped) / p.parts_count,
    parts_ok: p.parts_count - p.parts_skipped, parts_total: p.parts_count } : p);
/** Result the detail window starts with; '' while nobody saw how the print ended. @param {PrintRow} p @returns {string} */
const printsFormResult = (p) => (p.unrated ? '' : printsPrintResult(p));
/** Result select of the detail window. @param {PrintRow} p @returns {string} HTML */
const printsResultFieldHtml = (p) => `<label class="field">Ergebnis<select name="result">${p.unrated ? '<option value="" selected>–</option>' : ''}${PRINTS_RESULTS
  .map(([v, l]) => `<option value="${v}"${printsFormResult(p) === v ? ' selected' : ''}>${l}</option>`).join('')}</select>${p.unrated ? PF_UNSEEN_HINT : ''}</label>`;
/** Print time in hours and minutes, as when recording; the whole minutes of the stored seconds. @param {number} s @returns {string} HTML */
function printsDurationFieldHtml(s) {
  const whole = printsWholeMinutes(s) / PRINTS_SECONDS_PER_MINUTE, per = PRINTS_SECONDS_PER_MINUTE;
  return `<div class="field">Druckzeit<span class="hexrow"><input type="number" name="hours" min="0" inputmode="numeric" value="${Math.floor(whole / per)}"
    aria-label="Stunden"><span class="unit">h</span><input type="number" name="minutes" min="0" max="59" inputmode="numeric" value="${whole % per}"
    aria-label="Minuten"><span class="unit">min</span></span></div>`;
}
/**
 * Form fields of the detail dialog (name, purpose, date, result, plate, project, note …).
 * @param {PrintRow} p
 * @param {string[]} reasons Failure reasons
 * @param {Project[]} projects
 * @param {BuildPlate[]} plates
 * @param {string} [hotendsHtml] "Hotends" field (see printsPrintDetailHotendsHtml)
 * @param {string} [wishHtml] "For print wish" field (see pfWishFieldHtml in print-form.js)
 * @returns {string} HTML
 */
function printsPrintDetailFieldsHtml(p, reasons, projects, plates, hotendsHtml = '', wishHtml = '') {
  const reasonList = [...new Set([...reasons, ...(p.fail_reason ? [p.fail_reason] : [])])], plateIds = plates.map((x) => x.id);
  return `
      <div class="form-grid" data-css="margin-top:12px">
        <label class="field full">Name<input type="text" name="name" value="${esc(p.name)}"></label>
        ${printsPurposeFieldHtml(p)}
        <label class="field">Datum<input type="date" name="date" value="${esc(p.date)}"${dateAttrs()}></label>
        ${printsPrinterFieldHtml(p)}
        ${printsDurationFieldHtml(p.duration_s)}
        ${printsResultFieldHtml(printsSkipShown(p))}
        ${printGramsMarkHtml('name="mark"', p.mark)}
        <label class="field">Grund<select name="fail_reason"><option value="">–</option>${reasonList.map((r) => `<option${p.fail_reason === r ? ' selected' : ''}>${esc(
          r)}</option>`).join('')}<option value="__new">+ Neuer Grund …</option></select>
          <input type="text" name="fail_reason_new" placeholder="Neuer Grund" maxlength="60" hidden data-css="margin-top:6px"></label>
        <label class="field">Teile gut<input type="number" name="parts_ok" inputmode="numeric" min="0" value="${printsSkipShown(p).parts_ok ?? ''}"></label>
        <label class="field">Teile gesamt<input type="number" name="parts_total" inputmode="numeric" min="0" value="${printsSkipShown(p).parts_total ?? ''}"></label>${
          printsSkipNoteHtml(p)}<label class="field">Druckplatte<select name="plate_id"><option value="">–</option>${plates.map((x) => `<option value="${x.id}"${x.id === p.plate_id
          ? ' selected' : ''}>${esc(pfPlateName(x))}</option>`).join('')}${formKeptOption(p.plate_id, plateIds, 'gelöschte Druckplatte')}</select></label>${hotendsHtml}
        <label class="field full">Projekt<select name="project_id"><option value="">kein Projekt</option>${projects.map((x) => `<option value="${x.id}"${x.id === p.project_id
          ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}${formKeptOption(p.project_id, projects.map((x) => x.id), 'gelöschtes Projekt')}</select></label>
        ${wishHtml}${printsPrintDetailPersonHtml(p)}${printsRatingFieldHtml(p)}
        <label class="field full">Notiz<textarea name="notes">${esc(p.notes || '')}</textarea></label>
        <label class="check full"><input type="checkbox" name="restore" checked> Beim Löschen das Filament auf die Rollen zurückbuchen</label>
      </div>`;
}
/**
 * Entire content of a print's detail dialog.
 * @param {PrintRow} p
 * @param {Spool[]} spools
 * @param {string[]} reasons Failure reasons
 * @param {Project[]} projects
 * @param {BuildPlate[]} plates
 * @param {any[]} [hotends] all hotends (empty = feature off or none recorded)
 * @param {WbWish[]} [wishes] accepted print wishes (empty = no select)
 * @returns {string} HTML
 */
function printsPrintDetailHtml(p, spools, reasons, projects, plates, hotends = [], wishes = []) {
  return `${printsPrintDetailMediaHtml(p)}${printsPrintDetailItemsHtml(p, spools)}${printsPrintDetailCostHtml(p)}${printsPrintDetailFieldsHtml(p, reasons, projects, plates,
    printsPrintDetailHotendsHtml(p, hotends), pfWishFieldHtml(wishes, 'pd') + prodaBoxHtml('pd'))}`;
}
/**
 * Hotend select in the detail dialog: correct a wrongly chosen nozzle afterwards (wear and abrasive warning
 * count with this assignment). Choices are installed and stored hotends as when recording, plus the ones already
 * entered, even if they have meanwhile been retired.
 * @param {PrintRow} p
 * @param {any[]} hotends all hotends
 * @returns {string} HTML
 */
function printsPrintDetailHotendsHtml(p, hotends) {
  const chosen = p.hotend_ids || [];
  // installed ones with a place in the printer (left/right, tool n, changer slot) – see pfHotendChipText
  const chips = pfHotendChipsHtml(hotends, p.printer_id ?? null, chosen, 'data-pd-hid') + printsGoneHotendsHtml(chosen, hotends);
  return `<div class="field full">Hotends <small class="muted">(für Verschleiß und Abrasiv-Warnung)</small>
    <div class="chips wrap" id="pd-hotends">${chips || '<span class="muted small">Keine Hotends erfasst</span>'}</div>${
      pfHotendSideHtml(hotends, p.printer_id ?? null)}</div>`;
}
/**
 * A deleted hotend stays chosen: saving would otherwise drop it from the print.
 * @param {number[]} chosen hotends of the print
 * @param {any[]} hotends all hotends; empty = the list could not be read, then nothing is called deleted
 * @returns {string} HTML
 */
const printsGoneHotendsHtml = (chosen, hotends) => (hotends.length ? chosen.filter((id) => !hotends.some((h) => h.id === id))
  .map((id) => `<button type="button" class="chip on" data-pd-hid="${id}">gelöschtes Hotend</button>`).join('') : '');
/** Chosen hotends in the detail dialog. @returns {number[]} */
const printsPrintDetailHotendIds = () => $$('#modal [data-pd-hid].on').map((b) => Number(/** @type {HTMLElement} */ (b).dataset.pdHid));
/** changed filament positions; null = invalid input (a notice was shown) @returns {{ id: number, spool_id?: number, grams?: number, remove?: boolean }[]|null} */
function printsPrintDetailChangedItems() {
  const items = [];
  for (const sel of /** @type {HTMLInputElement[]} */ ($$('#modal [data-pi-spool]'))) {
    const id = Number(sel.dataset.piSpool);
    if (sel.closest('.pi-row')?.classList.contains('pi-gone')) { items.push({ id, remove: true }); continue; }
    const gramsInput = inputEl(`#modal [data-pi-g="${id}"]`);
    const grams = typedNumber(gramsInput.value) ?? 0;
    if (typeof grams !== 'number' || !(grams >= 0)) { toast('Gramm als Zahl angeben'); return null; }
    if (!grams && Number(gramsInput.dataset.orig) > 0) { items.push({ id, remove: true }); continue; } // 0 g: the roll was not used
    if (Number(sel.value) !== Number(sel.dataset.orig) || Math.abs(grams - Number(gramsInput.dataset.orig)) >= 0.01) items.push({ id, spool_id: Number(sel.value), grams });
  }
  return items;
}
/**
 * Saves the detail dialog including rebooked spools; false = invalid input, dialog stays open.
 * @param {PrintRow} p
 * @param {Object<string, string>} d Formularwerte
 * @param {HTMLFormElement} form
 * @returns {Promise<boolean|void>}
 */
async function printsPrintDetailSave(p, d, form) {
  if (!d.result) { toast('Wähle zuerst das Ergebnis.'); return false; }
  const stockBox = $('#pd-stock'), stock = prodaRead(stockBox);
  if (stock === false) return false;
  const items = printsPrintDetailChangedItems(), added = items && printsAddedItem();
  if (!items || !added) return false;
  // Print wish chosen: the print goes into the wish's project (costs per wish); printed only with the "done" checkbox
  const wish = pfWishChosen('pd'), done = pfWishDoneChosen('pd');
  const body = await printsPrintDetailBody(p, d, items, added, form);
  if (!body) return false;
  if (wish) body.project_id = await pfWishProject(wish);
  const r = Object.keys(body).length ? await api('PUT', `prints/${p.id}`, body) : {};
  if (stock && prodaChanged(stockBox, stock) && await prodaStill(stockBox, p.id)) await api('PUT', `products/print/${p.id}`, { rows: stock });
  const emptied = r.emptied && r.emptied.length ? ` · ${r.emptied.map((e) => e.label).join(', ')} leer?` : '';
  toast(items.length || added.spool_id ? `Gespeichert · Filament umgebucht${emptied}` : 'Gespeichert');
  await pfWishDoneReport(wish, done, d.result);
  if (body.result) void reprintAsk(p.id); // lost parts: back into the queue? (reprint.js)
  printsRender();
  if (added.spool_id) printsOfferUndo(p.id, added);
}
/** The simple fields of the detail window as the server takes them. @param {Object<string, string>} d @returns {Object<string, any>} */
function printsPrintDetailFields(d) {
  const failReason = (d.fail_reason === '__new' ? String(d.fail_reason_new || '').trim() : d.fail_reason) || null;
  return { ...(d.printer_id ? { printer_id: Number(d.printer_id) } : {}),
    name: d.name, sale: d.sale === '1', date: d.date, duration_s: ((Number(d.hours) || 0) * PRINTS_SECONDS_PER_MINUTE + (Number(d.minutes) || 0)) * PRINTS_SECONDS_PER_MINUTE,
    result: d.result, mark: d.mark || null,
    ...(d.rating !== undefined ? { rating: Number(d.rating) || null } : {}), fail_reason: failReason, parts_ok: d.parts_ok, parts_total: d.parts_total,
    plate_id: d.plate_id || null, project_id: d.project_id || null, notes: d.notes, ...('person' in d ? { person: d.person } : {}) };
}
const PRINTS_SECONDS_PER_MINUTE = 60;
/** Seconds, rounded to the whole minutes the window shows. @param {number} s @returns {number} */
const printsWholeMinutes = (s) => Math.round(s / PRINTS_SECONDS_PER_MINUTE) * PRINTS_SECONDS_PER_MINUTE;
/** The print as the server holds it now, in the terms of the window. @param {number} id @returns {Promise<any>} */
async function printsPrintDetailCurrent(id) {
  const [row] = await api('GET', `prints?id=${id}`);
  return row && { ...row, result: printsFormResult(row), duration_s: printsWholeMinutes(row.duration_s), hotend_ids: [...row.hotend_ids].sort() };
}
/** Hotends chosen in the window, if they differ from those of the print. @param {PrintRow} p @returns {{ hotend_ids?: number[] }} */
function printsPrintDetailHotendChange(p) {
  if (!$('#pd-hotends [data-pd-hid]')) return {};
  const ids = printsPrintDetailHotendIds().sort();
  return String(ids) === String([...(p.hotend_ids || [])].sort()) ? {} : { hotend_ids: ids };
}
/** Fields that go along although nobody touched them: an unrated print is confirmed by saving. @param {PrintRow} p @returns {string[]} */
const printsForced = (p) => [...(p.review === 1 ? ['result'] : []), ...(printsSkipShown(p).proposed ? ['parts_ok', 'parts_total'] : [])];
/** Why the window proposes "partly good". @param {any} p @returns {string} HTML */
const printsSkipNoteHtml = (p) => (printsSkipShown(p).proposed
  ? `<p class="info-box small field full">Am Drucker abgewählte Teile: ${p.parts_skipped} von ${p.parts_count}. Prüfe die Zahl und speichere.</p>` : '');
/**
 * What the detail window sends: the changed fields only. An unrated print is confirmed by saving, so its result goes along.
 * @param {PrintRow} p
 * @param {Object<string, string>} d
 * @param {object[]} items rebooked positions
 * @param {{ spool_id?: number }} added forgotten filament
 * @param {HTMLFormElement} form
 * @returns {Promise<Object<string, any>|null>} null = stay in the window
 */
async function printsPrintDetailBody(p, d, items, added, form) {
  const all = [...items, ...(added.spool_id ? [added] : [])];
  const seen = { ...p, result: printsFormResult(p), duration_s: printsWholeMinutes(p.duration_s), hotend_ids: [...(p.hotend_ids || [])].sort() };
  const edit = await formChangesCheck(form, { build: printsPrintDetailFields, seen, load: () => printsPrintDetailCurrent(p.id), force: printsForced(p) });
  if (!edit) return null;
  const waste = wasteChanged();
  return { ...edit.body, ...printsPrintDetailHotendChange(p), ...(all.length ? { items: all } : {}), ...(waste.length ? { waste } : {}) };
}
/** Timeline from the printer (start, pauses, messages, end) – collapsed, with a notice for messages @param {PrintRow} p @returns {void} */
function printsPrintDetailLoadEvents(p) {
  api('GET', `prints/${p.id}/events`).then((ev) => {
    const box = $('#pd-events');
    if (!box || !ev.length) return;
    const issues = ev.some((e) => ['warn', 'pause', 'fail'].includes(e.kind));
    box.innerHTML = `<details class="job-ev" data-css="margin-bottom:10px"${issues
      ? ' open' : ''}><summary class="small"><b>${iconHtml('clock')} Verlauf vom Drucker</b> <span class="muted">(${ev.length})</span>${issues
        ? ' <span class="warn-txt">⚠ mit Meldungen</span>' : ''}</summary>${printerJobEventsHtml(ev)}</details>`;
  }).catch(() => {}); // without a history the area stays empty
}
