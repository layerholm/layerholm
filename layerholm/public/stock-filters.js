'use strict';
/*
 * Layerholm – the top of the stock page: key figures, search and sort, filter buttons with counts (status, material, storage
 * location), the rarer filters behind „Mehr Filter“, the set filters and the color search. The list itself is stock-list.js.
 * State: stockUi (stock.js). Key figures: GET stock-summary (lib/inventory/spool-value.js).
 */
// Prefix: stock – global names in this file are named stock… or STOCK_… (tools/global-names.mjs checks this)

/** Figures of the server for the loaded spools; null while unknown. @type {AppStockSummary|null} */
let stockSum = null;
/** Buttons a filter group shows before „+n mehr“ */
const STOCK_CHIPS_TOP = 6;
/** Groups whose buttons are all shown. @type {Set<string>} */
const stockChipsOpen = new Set();
/** „Mehr Filter“ stays open over a redraw of the page. */
let stockMoreOpen = false;
/** Euros without cents for the key figures. */
const stockWholeEur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
/** What a key figure can narrow the list to. */
const STOCK_ONLY = { low: 'Knapp oder leer', noprice: 'Ohne Preis' };

/** Load the figures (without them the page works, only value and „knapp“ are missing). @returns {Promise<void>} */
async function stockLoadSummary() {
  try { stockSum = await api('GET', 'stock-summary'); } catch { stockSum = null; }
}

/** Take every filter away (the order stays). @returns {void} */
function stockClearFilters() {
  Object.assign(stockUi, { q: '', states: [], mats: [], locs: [], only: '', trait: '', col: '', prof: '', kind: '' });
}

/** Is any filter set? @returns {boolean} */
const stockFilterActive = () => !!(stockUi.q || stockUi.states.length || stockUi.mats.length || stockUi.locs.length || stockUi.only
  || stockUi.trait || stockUi.col || stockUi.prof || stockUi.kind);
/** Is exactly this status the chosen one? @param {string} key @returns {boolean} */
const stockOnlyState = (key) => stockUi.states.length === 1 && stockUi.states[0] === key;
/** Is this status button on? @param {string} key @returns {boolean} */
const stockStateOn = (key) => (key === 'present' ? !stockUi.states.length : stockUi.states.includes(key));

/* ---------- key figures ---------- */

/**
 * One key figure; a button when it narrows the list.
 * @param {string} key value of data-kpi, '' = only a number
 * @param {string} num
 * @param {string} label
 * @returns {string} HTML
 */
const stockKpiTile = (key, num, label) => (key
  ? `<button type="button" class="stat${stockUi.only === key ? ' on' : ''}" data-kpi="${key}"><b>${num}</b><span>${label}</span></button>`
  : `<div class="stat"><b>${num}</b><span>${label}</span></div>`);

/** Spools without price or without a known remainder: they are missing in the sums, so name them. @returns {string} HTML */
function stockKpiNoteHtml() {
  const { unpriced = 0, unknown = 0 } = stockSum || {};
  const notes = [
    unpriced ? `<button type="button" class="linkbtn" data-kpi="noprice">${unpriced} ${stockSpoolsWord(unpriced)} ohne Preis ›</button>` : '',
    unknown ? `<span>${unknown}${unpriced ? '' : ` ${stockSpoolsWord(unknown)}`} ohne Restgewicht</span>` : '',
  ].filter(Boolean).join(' · ');
  return notes ? `<div class="muted small stock-kpi-note">${notes}</div>` : '';
}

/**
 * The numbers that count: spools, kilograms, remaining value (not for „Nur ansehen“), almost empty.
 * @param {AppStockPageData} d
 * @returns {string} HTML ('' for an empty stock)
 */
function stockKpiHtml({ active }) {
  if (!state.spools.length) return '';
  const value = stockSum?.value;
  return `<div class="stats-row stock-kpi">
    ${stockKpiTile('all', String(active.length), plural(active.length, 'Rolle', 'Rollen'))}
    ${stockSum ? stockKpiTile('all', fmtWeight(stockSum.grams, 1), 'Filament') : ''}
    ${value === undefined ? '' : stockKpiTile('', stockWholeEur.format(value), 'Restwert')}
    ${stockSum ? stockKpiTile('low', String(stockSum.low_ids.length), 'knapp oder leer') : ''}
  </div>${stockKpiNoteHtml()}`;
}

/* ---------- filter buttons ---------- */

/** Status buttons with their count; samples and refills only while there are some. @returns {[string, string, number|null][]} */
function stockStateChoices() {
  const all = state.spools, active = all.filter(stockIsStock);
  const samples = all.filter((s) => s.is_sample && s.status !== 'empty').length, refills = active.filter((s) => s.refill).length;
  /** Count of spools in stock with this status. */
  const count = (key) => active.filter((s) => s.status === key).length;
  return /** @type {[string, string, number|null][]} */ ([['present', STOCK_STATUS_FILTER.present, null], ['new', STOCK_STATUS_FILTER.new, count('new')],
    ['opened', STOCK_STATUS_FILTER.opened, count('opened')], ['empty', STOCK_STATUS_FILTER.empty, all.filter((s) => s.status === 'empty').length],
    ['samples', STOCK_STATUS_FILTER.samples, samples], ...(refills || stockUi.states.includes('refills') ? [['refills', STOCK_STATUS_FILTER.refills, refills]] : []),
    ['all', STOCK_STATUS_FILTER.all, null]]);
}

/** Materials with the spools on hand, most first. @returns {AppStockChoice[]} */
function stockMatChoices() {
  const counts = new Map(state.spools.map((s) => [s.material, 0]));
  for (const s of state.spools) if (s.status !== 'empty') counts.set(s.material, counts.get(s.material) + 1);
  for (const m of stockUi.mats) if (!counts.has(m)) counts.set(m, 0);
  return [...counts].map(([v, n]) => ({ v, label: v, n })).sort((a, b) => b.n - a.n || sortAZ(a.v, b.v));
}

/** Multicolor units and „all units“ as places. @param {Spool[]} here spools on hand @returns {AppStockChoice[]} */
function stockUnitChoices(here) {
  if (!state.amsUnits.length && !here.some((s) => s.ams_unit_id)) return [];
  return [{ v: '__ams', label: `${terms('In Mehrfarb-Einheiten')} (alle)`, n: here.filter((s) => s.ams_unit_id).length },
    ...state.amsUnits.map((u) => ({ v: `ams:${u.id}`, label: stockUnitTitle(u), n: here.filter((s) => s.ams_unit_id === u.id).length }))];
}

/** Places of the filter: units, the tree of storage locations (with what lies below), places only spools name, none. @returns {AppStockChoice[]} */
function stockLocChoices() {
  const here = state.spools.filter((s) => s.status !== 'empty');
  const known = new Set(state.locations.map((l) => l.name)), counts = locCounts(state.spools);
  const stray = [...new Set(state.spools.filter((s) => !s.ams_unit_id && s.location && !known.has(s.location)).map((s) => s.location))].sort(sortAZ);
  /** Spools on hand in this place and below. @param {string} name */
  const inside = (name) => { const set = locDescendants(name); return here.filter((s) => !s.ams_unit_id && set.has(s.location)).length; };
  return [...stockUnitChoices(here),
    ...locTree().map(({ l, depth }) => ({ v: l.name, label: l.name, depth, n: inside(l.name), cap: capText(locUsage(l.name, state.spools, counts)) })),
    ...stray.map((name) => ({ v: name, label: name, n: inside(name) })),
    { v: '__none', label: 'ohne Lagerort', n: here.filter((s) => !s.location && !s.ams_unit_id).length }];
}

/** Name of a chosen place. @param {string} v @returns {string} */
const stockLocLabel = (v) => stockLocChoices().find((c) => c.v === v)?.label || v;

/** One filter button. @param {string} attrs @param {boolean} on @param {string} text HTML @returns {string} HTML */
const stockChip = (attrs, on, text) => `<button type="button" class="chip${on ? ' on' : ''}" ${attrs} aria-pressed="${on}">${text}</button>`;

/** Buttons shown of a group: the most used ones and the chosen ones, all after „mehr“. @returns {AppStockChoice[]} */
function stockShownChoices(/** @type {string} */ key, /** @type {AppStockChoice[]} */ choices) {
  if (stockChipsOpen.has(key) || choices.length <= STOCK_CHIPS_TOP) return choices;
  const chosen = stockUi[key];
  const top = choices.filter((c) => c.n > 0).sort((a, b) => b.n - a.n).slice(0, STOCK_CHIPS_TOP);
  return [...top, ...choices.filter((c) => chosen.includes(c.v) && !top.includes(c))];
}

/**
 * Filter buttons of material or storage location.
 * @param {'mats'|'locs'} key
 * @param {string} label
 * @param {AppStockChoice[]} choices
 * @returns {string} HTML ('' while there is nothing to choose between)
 */
function stockChipGroupHtml(key, label, choices) {
  if (choices.length < 2 && !stockUi[key].length) return '';
  const shown = stockShownChoices(key, choices), open = stockChipsOpen.has(key), hidden = choices.length - shown.length;
  const chips = shown.map((c) => stockChip(`data-sflt="${key}" data-v="${esc(c.v)}"${c.cap ? ` title="${esc(c.cap.trim())}"` : ''}`, stockUi[key].includes(c.v),
    `${open && c.depth ? '› '.repeat(c.depth) : ''}${esc(c.label)}<small>${c.n}${open && c.cap ? esc(c.cap) : ''}</small>`)).join('');
  const more = hidden || open ? `<button type="button" class="chip more" data-fmore="${key}" aria-expanded="${open}">${open ? 'weniger' : `+${hidden} mehr`}</button>` : '';
  return `<div class="f-group${open ? ' open' : ''}" role="group" aria-label="${label}">${chips}${more}</div>`;
}

/** All frequent filters: status, material, storage location. @returns {string} HTML */
function stockChipsHtml() {
  const states = stockStateChoices().map(([k, l, n]) => stockChip(`data-sf="${k}"`, stockStateOn(k), `${l}${n ? `<small>${n}</small>` : ''}`)).join('');
  return `<div class="f-group" id="f-status" role="group" aria-label="Status">${states}</div>
    ${stockChipGroupHtml('mats', 'Material', stockMatChoices())}${stockChipGroupHtml('locs', 'Lagerort', stockLocChoices())}`;
}

/* ---------- set filters ---------- */

/** Set filters as [key, value, label]. @returns {[string, string, string][]} */
function stockSetFilters() {
  const kind = ownKindsOn() && state.ownKinds.find((k) => String(k.id) === stockUi.kind);
  return /** @type {[string, string, string][]} */ ([
    ...stockUi.states.map((v) => ['states', v, STOCK_STATUS_FILTER[v] || v]),
    ...(stockUi.only ? [['only', stockUi.only, STOCK_ONLY[stockUi.only]]] : []),
    ...stockUi.mats.map((v) => ['mats', v, v]),
    ...stockUi.locs.map((v) => ['locs', v, stockLocLabel(v)]),
    ...(stockUi.trait ? [['trait', stockUi.trait, listTraitLabel(stockUi.trait)]] : []),
    ...(kind ? [['kind', stockUi.kind, kind.name]] : []),
    ...(stockUi.prof ? [['prof', stockUi.prof, 'Profil fehlt']] : []),
    ...(stockUi.col ? [['col', stockUi.col, 'Farbe']] : []),
  ]);
}

/** The set filters, each to take away on its own, and all at once. @returns {string} HTML */
function stockActiveHtml() {
  if (!stockFilterActive()) return '';
  const chips = stockSetFilters().map(([key, v, label]) => `<button type="button" class="chip set" data-fdel="${key}" data-v="${esc(v)}" aria-label="Filter ${
    esc(label)} entfernen">${esc(label)} ✕</button>`).join('');
  return `${chips}<button type="button" class="btn sm" id="f-reset">✕ Alle Filter löschen</button>`;
}

/* ---------- search, sort and the rarer filters ---------- */

/** Orders of the list. „Preis je kg“ only for accounts that see amounts. @returns {string} HTML */
function stockSortHtml() {
  const orders = [['', 'Nach Farbname'], ['flow', 'Nach Farbverlauf'], ['rest', 'Wenig Rest zuerst'], ['date', 'Älteste zuerst'],
    ...(viewerOnly() ? [] : [['price', 'Preis je kg']]), ['used', 'Zuletzt benutzt']];
  return `<select id="f-sort" aria-label="Sortierung">${orders.map(([v, l]) => `<option value="${v}"${(stockUi.sort || '') === v
    ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
}

/** Filter for a material trait, only for traits that occur. @returns {string} HTML */
function stockTraitFilterHtml() {
  const traits = listTraitsOn() ? [...new Set(state.spools.flatMap(listSpoolTraits))].sort((a, b) => listTraitLabel(a).localeCompare(listTraitLabel(b), 'de')) : [];
  if (stockUi.trait && !traits.includes(stockUi.trait)) stockUi.trait = '';
  return traits.length ? `<select id="f-trait" aria-label="Merkmal"><option value="">Alle Merkmale</option>${traits.map((k) => `<option value="${esc(k)}"${k
    === stockUi.trait ? ' selected' : ''}>${esc(listTraitLabel(k))}</option>`).join('')}</select>` : '';
}
/** Filter for an own kind, only while there is one. @returns {string} HTML */
function stockKindFilterHtml() {
  if (!ownKindsOn() || !state.ownKinds.some((k) => String(k.id) === stockUi.kind)) stockUi.kind = '';
  return ownKindsOn() ? `<select id="f-kind" aria-label="Eigene Art">${ownKindsOptionsHtml(stockUi.kind, 'Alle eigenen Arten')}</select>` : '';
}
/** Filter for missing profiles (feature profile_gaps, only once profiles are imported). @returns {string} HTML */
function stockProfFilterHtml() {
  const a = state.profileCoverage;
  if (!a || !Object.keys(a.bases).length) { stockUi.prof = ''; return ''; }
  return `<select id="f-prof" aria-label="Slicer-Profil"><option value="">Alle Profile</option>
    <option value="missing"${stockUi.prof ? ' selected' : ''}>⚠ Profil fehlt</option></select>`;
}
/** Color picker (feature color_search): shows the spools with the most similar color above the list. @returns {string} HTML */
function stockColorFilterHtml() {
  if (!feat('color_search') || !state.spools.length) return ''; // without spools there is nothing to filter (l12-13)
  const picker = `<input type="color" id="f-col" value="${esc(stockUi.col || '#d32f2f')}" aria-label="Farbe wählen"
    class="col-pick${stockUi.col ? '' : ' col-idle'}">`;
  // active: the color clear button removes the filter; the picker next to it changes the color
  if (stockUi.col) return `<span class="btn-row" data-css="display:inline-flex;gap:2px;align-items:center"><button type="button" class="btn sm primary" id="f-col-off"
    title="Farbfilter löschen">${iconHtml('colors')} Farbe ✕</button>${picker}</span>`;
  return `<label class="btn sm" title="Rollen nach Farbe suchen (Farbcode)">${iconHtml('colors')} Farbe${picker}</label>`;
}

/** „Mehr Filter“ with the number of filters set in it; nothing without such a filter. @returns {string} HTML */
function stockMoreHtml() {
  const rare = [stockTraitFilterHtml(), stockKindFilterHtml(), stockProfFilterHtml(), stockColorFilterHtml()].join('');
  if (!rare) return '';
  const set = [stockUi.trait, stockUi.kind, stockUi.prof, stockUi.col].filter(Boolean).length;
  return `<details class="f-more" id="f-more"${stockMoreOpen || set ? ' open' : ''}><summary class="btn">Mehr Filter${set
    ? ` <span class="filt-n">${set}</span>` : ''}</summary><div class="f-more-box">${rare}</div></details>`;
}

/** Search, sort, „Mehr Filter“, the filter buttons and the set filters. @returns {string} HTML */
function stockFiltersHtml() {
  return `<div id="stock-filters">
    <div class="stock-find">
      <input class="search" type="search" id="f-q" aria-label="Rollen suchen" placeholder="Suchen: Farbe, Hersteller …" value="${esc(stockUi.q)}">
      ${stockSortHtml()}${stockMoreHtml()}
    </div>
    <div class="f-chips" id="f-chips">${stockChipsHtml()}</div>
    <div class="f-active" id="f-active">${stockActiveHtml()}</div>
  </div>`;
}

/* ---------- wiring ---------- */

/** Remember the filter, show its state in the buttons and redraw the list; nothing above the list is built anew. @returns {void} */
function stockFiltersChanged() {
  store.set('stockUi', stockUi);
  $$('#f-chips [data-sf]').forEach((b) => stockMark(b, stockStateOn(b.dataset.sf)));
  $$('#f-chips [data-sflt]').forEach((b) => stockMark(b, stockUi[b.dataset.sflt].includes(b.dataset.v)));
  $$('.stock-kpi [data-kpi]').forEach((b) => b.classList.toggle('on', stockUi.only === b.dataset.kpi));
  $('#f-active').innerHTML = stockActiveHtml();
  listDraw();
}
/** A filter button on or off. @param {HTMLElement} b @param {boolean} on @returns {void} */
function stockMark(b, on) {
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
}

/** The values with v added or taken away. @param {string[]} values @param {string} v @returns {string[]} */
const stockToggled = (values, v) => (values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);

/** Tap on a status button: „Alle da“ and „Alle“ stand alone, the others add up. @param {string} key @returns {void} */
function stockPickState(key) {
  if (key === 'present') stockUi.states = [];
  else if (key === 'all') stockUi.states = stockOnlyState('all') ? [] : ['all'];
  else stockUi.states = stockToggled(stockUi.states.filter((x) => x !== 'all'), key);
}

/** Tap on a key figure: spools and kilograms show all on hand, „knapp“ and „ohne Preis“ narrow to those. @param {string} key @returns {void} */
function stockPickFigure(key) {
  stockUi.only = key === 'all' || stockUi.only === key ? '' : key;
  stockUi.states = [];
}

/** Tap on a material or place. @param {HTMLElement} b @returns {void} */
function stockPickChoice(b) {
  const key = b.dataset.sflt;
  stockUi[key] = stockToggled(stockUi[key], b.dataset.v);
  if (key === 'locs') stockUi.places = locRemember(stockUi.locs.map((location) => ({ location })), stockUi.places);
}

/** All buttons of a group or only the most used; the focus stays on the switch. @param {string} key @returns {void} */
function stockToggleMore(key) {
  if (stockChipsOpen.has(key)) stockChipsOpen.delete(key); else stockChipsOpen.add(key);
  $('#f-chips').innerHTML = stockChipsHtml();
  $(`#f-chips [data-fmore="${key}"]`)?.focus();
}

/** Take one set filter away (the page is drawn again: a select behind „Mehr Filter“ may show it). @param {HTMLElement} b @returns {void} */
function stockDropFilter(b) {
  const key = b.dataset.fdel;
  stockUi[key] = Array.isArray(stockUi[key]) ? stockUi[key].filter((x) => x !== b.dataset.v) : '';
  store.set('stockUi', stockUi);
  renderStock();
}

/** Click on a button of the figures or filters. @param {MouseEvent} e @returns {void} */
function stockFilterClick(e) {
  const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-sf], [data-sflt], [data-kpi], [data-fdel], [data-fmore]'));
  if (!b) return;
  const { sf, sflt, kpi, fdel, fmore } = b.dataset;
  if (fmore) return stockToggleMore(fmore);
  if (fdel) return stockDropFilter(b);
  if (sf) stockPickState(sf);
  if (sflt) stockPickChoice(b);
  if (kpi) stockPickFigure(kpi);
  stockFiltersChanged();
}

/** Selects behind „Mehr Filter“ and the sort. @returns {void} */
function stockWireSelects() {
  for (const [id, key] of [['#f-sort', 'sort'], ['#f-trait', 'trait'], ['#f-kind', 'kind'], ['#f-prof', 'prof']]) {
    $(id)?.addEventListener('change', (e) => {
      stockUi[key] = /** @type {HTMLSelectElement} */ (e.target).value;
      stockFiltersChanged();
    });
  }
  $('#f-more')?.addEventListener('toggle', (e) => { stockMoreOpen = /** @type {HTMLDetailsElement} */ (e.target).open; });
}

/** Wire up figures and filters; every change is remembered and redraws the list. @returns {void} */
function stockWireFilters() {
  $('#stock-head').addEventListener('click', stockFilterClick);
  $('#stock-filters').addEventListener('click', stockFilterClick);
  $('#f-q').addEventListener('input', (e) => {
    stockUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    stockFiltersChanged();
  });
  // „Alle Filter löschen“ is drawn anew with the set filters
  $('#f-active').addEventListener('click', (e) => {
    if (!(/** @type {HTMLElement} */ (e.target).closest('#f-reset'))) return;
    stockClearFilters();
    store.set('stockUi', stockUi);
    renderStock();
  });
  stockWireSelects();
  stockWireColor();
}

/** Wire up the color picker; show color matches right away. @returns {void} */
function stockWireColor() {
  const picker = /** @type {HTMLInputElement|null} */ ($('#f-col'));
  // show matches right away while moving in the picker (only the match box, the page stays – otherwise the picker would close)
  picker?.addEventListener('input', () => { stockUi.col = picker.value; stockColorHitSoon(); });
  // Picker closed: remember and redraw the page (color clear button, set filters)
  picker?.addEventListener('change', () => { stockUi.col = picker.value; store.set('stockUi', stockUi); renderStock(); });
  $('#f-col-off')?.addEventListener('click', () => { stockUi.col = ''; store.set('stockUi', stockUi); renderStock(); });
  stockColorHit();
}

/** Frame in which the color matches are redrawn (0 = none scheduled) */
let stockColorRaf = 0;
/** Redraw color matches at most once per frame (the picker reports very often while dragging). @returns {void} */
function stockColorHitSoon() {
  if (stockColorRaf) return;
  stockColorRaf = requestAnimationFrame(() => { stockColorRaf = 0; stockColorHit(); });
}
/** Color search matches above the list: the most similar spools with color code (like the stock tools color search). @returns {void} */
function stockColorHit() {
  const box = $('#f-colhits');
  if (!box) return;
  const target = stockUi.col ? colorRgb(stockUi.col) : null;
  if (!target) { box.innerHTML = ''; return; }
  const hits = state.spools.filter((x) => x.status !== 'empty' && colorRgb(spoolHex(x)))
    .map((x) => ({ s: x, d: colorDistancePerceived(target, colorRgb(spoolHex(x))) })).sort((a, b) => a.d - b.d).slice(0, STOCK_TOOL_COLOR_HITS);
  box.innerHTML = `<div class="section-title"><span>${iconHtml('colors')} Ähnlichste Farben zu ${dot('', 'sm', stockUi.col)} ${esc(stockUi.col)}</span>
    <button type="button" class="linkbtn" id="f-col-remove">✕ Farbe aus</button></div>
    <div class="card">${hits.map(stockToolColorHitHtml).join('') || '<div class="empty">Keine Rollen mit Farbcode im Lager.</div>'}</div>`;
  $$('[data-lpcard]', box).forEach((b) => b.addEventListener('click', () => {
    const spool = state.spools.find((x) => x.id === Number(b.dataset.lpcard));
    if (spool) cardShow(spool);
  }));
  $('#f-col-remove', box).addEventListener('click', () => { stockUi.col = ''; store.set('stockUi', stockUi); renderStock(); });
}
