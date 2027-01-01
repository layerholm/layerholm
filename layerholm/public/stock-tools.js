'use strict';
/* Layerholm – Stock tools: leftover use, find a spool by color, compare varieties, cleanup,
   price trend, lent spools, material guide; plus batch and lending on the spool card. */
// Prefix: stockTool (stock tools) – global names in this file are named stockTool… or STOCK_TOOL_… (checked by tools/global-names.mjs)

/**
 * nearly empty spool from lagerplus/reste
 * @typedef {object} StockToolRest
 * @property {string} label
 * @property {string} [color]
 * @property {string} [color_hex]
 * @property {number} rest  remainder in g
 * @property {string|null} [location]
 * @property {Array<{ name: string, grams: number, copies: number }>} fits  previously printed parts that fit into the remainder
 */
/**
 * Variety from lagerplus/sorten (key = „manufacturer|material|color“)
 * @typedef {{ key: string, label: string }} StockToolSortOption
 */
/**
 * Key figures of a variety from lagerplus/vergleich
 * @typedef {object} StockToolCompareSort
 * @property {string} [color]
 * @property {string} [hex]
 * @property {string} [more]
 * @property {number|null} [per_kg_avg]
 * @property {number|null} [per_kg_min]
 * @property {number} [spools]
 * @property {number} [used_g]
 * @property {number} [prints]
 * @property {number|null} [fail_pct]
 * @property {string} [nozzle_temp]
 * @property {string} [bed_temp]
 * @property {number|null} [k_value]
 * @property {number|null} [flow_ratio]
 * @property {number|null} [td]
 * @property {string|null} [last_bought]
 */
/**
 * Color in several spellings
 * @typedef {{ manufacturer: string, material: string, target: string, variants: Array<{ color: string, n: number }> }} StockToolDupColor
 */
/**
 * Data sheet without spool
 * @typedef {{ key: string, label: string, min_stock?: number|null }} StockToolOldSort
 */
/**
 * Response of
 * @typedef {{ dupColors: StockToolDupColor[], dupMakers: string[][], oldSorts: StockToolOldSort[], emptyLocs: Array<{ id: number, name: string }> }} StockToolCleanup
 * lagerplus/aufraeumen */
/**
 * Price point (k: 'paid' or 'chk')
 * @typedef {{ date: string, per_kg: number, shop?: string, k?: string }} StockToolPricePoint
 */
/**
 * lent spool
 * @typedef {{ id: number, label: string, color?: string, color_hex?: string, lent_to: string, lent_at?: string, lent_until?: string }} StockToolLentSpool
 */
/**
 * Variety with several opened spools (GET partial-spools)
 * @typedef {object} StockToolMergeGroup
 * @property {string} label
 * @property {string} [color_hex]
 * @property {string} [more_colors]
 * @property {number} total_g
 * @property {Array<{ id: number, remaining_g: number, location?: string }>} spools  by remainder descending
 */

// Tabs of the stock tools page: [key, label, feature]
const STOCK_TOOL_TABS = [['leftovers', 'Reste', 'leftovers'], ['color', 'Farbe suchen', 'color_search'], ['compare', 'Vergleichen', 'sort_compare'],
  ['tidy', 'Aufräumen',
  'tidy_hints'],
  ['prices', 'Preise', 'price_history'], ['lent', 'Verliehen', 'lent'], ['guide', 'Material', 'material_guide']];
/** Tabs whose function is switched on. @returns {string[][]} */
const stockToolTabsOn = () => STOCK_TOOL_TABS.filter(([key, , f]) => feat(f) && !(key === 'prices' && areaOff('prices')));
let stockToolTab = null;

/** Time of day as „hh:mm“. @param {Date} date @returns {string} */
const stockToolClockTime = (date) => date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/**
 * Tab from ?t=…, otherwise the last open one, otherwise the first enabled one.
 * @param {string[][]} tabs enabled tabs
 * @param {URLSearchParams|undefined} qs
 * @returns {void}
 */
function stockToolChooseTab(tabs, qs) {
  const isOn = (key) => tabs.some(([k]) => k === key);
  const wanted = legacyValue('stockToolsTab', qs && qs.get('t'));
  if (wanted && isOn(wanted)) stockToolTab = wanted;
  if (!stockToolTab || !isOn(stockToolTab)) stockToolTab = tabs[0][0];
}

/** Stock tools page with tabs; each tab fills #lp-box. @param {URLSearchParams} [qs] @returns {Promise<void>} */
async function renderStockTools(qs) {
  routerSetTitle('Lager-Werkzeuge'); routerSetTopinfo('');
  const tabs = stockToolTabsOn();
  if (!tabs.length) { view.innerHTML = '<div class="empty">Alle Lager-Werkzeuge sind ausgeschaltet.<br>' +
    `${featSwitchHtml('#settings?g=features&amp;f=set-features')}</div>${stockToolLinksHtml()}`; return; }
  stockToolChooseTab(tabs, qs);
  view.innerHTML = `<div class="chips wrap" data-css="margin-bottom:10px">${tabs.map(([k, l]) => `<button class="chip${k === stockToolTab
    ? ' on' : ''}" data-lpt="${k}">${l}</button>`).join('')}</div><div id="lp-box"><div class="empty">lädt …</div></div>${stockToolLinksHtml()}`;
  $$('[data-lpt]', view).forEach((b) => b.addEventListener('click', () => {
    stockToolTab = b.dataset.lpt;
    renderStockTools();
  }));
  // Without the spool list the tabs simply show less (e.g. no color search)
  if (!state.spools || !state.spools.length) { try { state.spools = await api('GET', 'spools'); } catch { /* empty */ } }
  const box = $('#lp-box');
  const renderers = { leftovers: stockToolLeftovers, color: stockToolColor, compare: stockToolCompare, tidy: stockToolTidy, prices: stockToolPrices,
    lent: stockToolLent, guide: stockToolGuide };
  try { await renderers[stockToolTab](box); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

// ---------- 7. Using up leftovers ----------
const STOCK_TOOL_REMAINING_MAX_G = 250;

/**
 * Row of an almost empty spool with matching earlier prints.
 * @param {StockToolRest} rest
 * @returns {string} HTML
 */
function stockToolRemainingRowHtml(rest) {
  const fits = rest.fits.length
    ? rest.fits.map((f) => `${esc(f.name)} <span class="muted">(${fmtNum(f.grams, 0)} g${f.copies > 1 ? `, ${f.copies}×` : ''})</span>`).join(' · ')
    : '<span class="muted">Noch nichts Passendes gedruckt. Testwürfel, Kalibrierdrucke oder Farbmuster passen fast immer.</span>';
  return `<div class="item" data-css="align-items:flex-start">${spoolDot(rest, 'sm')}
      <span class="grow"><b>${esc(rest.label)}</b> <span class="muted small">${fmtNum(rest.rest, 0)} g · ${esc(rest.location || 'ohne Lagerort')}</span>
      <div class="line2">${fits}</div></span></div>`;
}

/** Tab "Reste": opened spools with little left. @param {HTMLElement} box @returns {Promise<void>} */
async function stockToolLeftovers(box) {
  const list = await api('GET', `stockplus/remnants?max=${STOCK_TOOL_REMAINING_MAX_G}`);
  box.innerHTML = `<p class="muted small" data-css="margin:0 2px 8px">Angebrochene Rollen mit höchstens ${STOCK_TOOL_REMAINING_MAX_G} g Rest und was du früher mit so
    wenig gedruckt hast (gleiche Materialart, gelungen). Gut für Halter, Clips, Testdrucke.</p>
    <div class="card">${list.map(stockToolRemainingRowHtml).join('')
      || illustrationsEmptyHtml('Keine fast leeren Rollen.')}</div>`;
}

// ---------- 37. Search spool by color ----------
const STOCK_TOOL_COLOR_HITS = 15;
// Color distance (perceived, “redmean”) and the thresholds “almost identical”/“similar” come from the server (/gen/rules.js from
// lib/inventory/color-rules.js) – the same rule as “in stock” for the guest request

/**
 * Hit row of the color search.
 * @param {{ s: Spool, d: number }} options
 * @returns {string} HTML
 */
function stockToolColorHitHtml({ s, d }) {
  const rest = stockRemainingInfo(s);
  const similarity = d < COLOR_SAME_DISTANCE ? 'fast gleich' : d < COLOR_SIMILAR_DISTANCE ? 'ähnlich' : 'entfernt';
  const guess = spoolHexGuessed(s) ? ` · ${SPOOL_HEX_GUESS_TEXT}` : '';
  return `<button class="item pick" data-lpcard="${s.id}">${spoolDot(s)}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b>
      <div class="line2">${esc(stockSpoolNo(s))} · ${esc(stockPlaceName(s) ? locPath(stockPlaceName(s)) : 'ohne Lagerort')} ·
        ${s.status}${rest ? ` · ${fmtNum(rest.g, 0)} g` : ''}${guess}</div></span>
      <span class="muted small">${similarity}</span></button>`;
}

/**
 * Show the most similar (non-empty) spools for the color.
 * @param {string} hex Color code
 * @returns {void}
 */
function stockToolShowColorHits(hex) {
  const target = colorRgb(hex);
  if (!target) return;
  store.set('lpColor', hex);
  const hits = state.spools
    .filter((s) => s.status !== 'empty' && colorRgb(spoolHex(s)) && !(feat('lent') && s.lent_to)) // a lent spool is not on the shelf
    .map((s) => ({ s, d: colorDistancePerceived(target, colorRgb(spoolHex(s))) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, STOCK_TOOL_COLOR_HITS);
  $('#lp-hits').innerHTML = `<div class="card">${hits.map(stockToolColorHitHtml).join('') || '<div class="empty">Keine Rollen mit Farbcode im Lager.</div>'}</div>`;
  $$('[data-lpcard]').forEach((b) => b.addEventListener('click', () => {
    const spool = state.spools.find((x) => x.id === Number(b.dataset.lpcard));
    if (spool) cardShow(spool);
  }));
}

/** Find-by-color tab: color picker and result list. @param {HTMLElement} box @returns {void} */
function stockToolColor(box) {
  const last = store.get('lpColor', '#d32f2f');
  box.innerHTML = `<p class="muted small" data-css="margin:0 2px 8px">Farbe wählen oder Farbcode einfügen (z. B. aus dem Slicer). Die App zeigt die ähnlichsten
    Rollen im Lager.</p>
    <div class="card card-pad" data-css="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><input type="color" id="lp-col" aria-label="Farbe wählen" value="${esc(
      last)}" data-css="width:52px;height:40px">
      <input type="text" id="lp-hex" aria-label="Farbcode" value="${esc(last)}" placeholder="#RRGGBB" data-css="width:8em" autocomplete="off" spellcheck="false"></div>
    <div id="lp-hits" data-css="margin-top:10px"></div>`;
  $('#lp-col').addEventListener('input', (e) => {
    inputEl('#lp-hex').value = /** @type {HTMLInputElement} */ (e.target).value;
    stockToolShowColorHits(
    /** @type {HTMLInputElement} */ (e.target).value); });
  $('#lp-hex').addEventListener('input', (e) => {
    const typed = /** @type {HTMLInputElement} */ (e.target).value.trim();
    const hex = typed.startsWith('#') ? typed : `#${typed}`;
    if (!colorRgb(hex)) return;
    inputEl('#lp-col').value = hex.slice(0, 7);
    stockToolShowColorHits(hex.slice(0, 7));
  });
  stockToolShowColorHits(last);
}

// ---------- 38. Compare two varieties ----------
const STOCK_TOOL_BETTER_STYLE = ' data-css="color:var(--ok, #2e9e4f);font-weight:600"';

/**
 * Highlight for the better value: [style A, style B].
 * @param {number|null|undefined} valueA
 * @param {number|null|undefined} valueB
 * @param {boolean} lowerIsBetter
 * @returns {string[]}
 */
function stockToolBetterStyles(valueA, valueB, lowerIsBetter) {
  if (valueA == null || valueB == null || valueA === valueB) return ['', ''];
  const aIsBetter = lowerIsBetter ? valueA < valueB : valueA > valueB;
  return aIsBetter ? [STOCK_TOOL_BETTER_STYLE, ''] : ['', STOCK_TOOL_BETTER_STYLE];
}

/**
 * Comparison table of two varieties (a or b can be null).
 * @param {StockToolCompareSort|null} a
 * @param {StockToolCompareSort|null} b
 * @returns {string} HTML
 */
function stockToolCompareTableHtml(a, b) {
  const shown = (variety, field) => (variety && variety[field] != null && variety[field] !== '' ? variety[field] : '–');
  const orDash = (format) => (z) => (z === '–' ? z : format(z));
  // lowerIsBetter: null = do not highlight, true = smaller is better
  /** Table row; lowerIsBetter: null = do not highlight, true = smaller is better. */
  const row = (label, field, format = (z) => esc(z), lowerIsBetter = null) => {
    const [styleA, styleB] = lowerIsBetter === null ? ['', ''] : stockToolBetterStyles(a && a[field], b && b[field], lowerIsBetter);
    return `<tr><td>${label}</td><td${styleA}>${format(shown(a, field))}</td><td${styleB}>${format(shown(b, field))}</td></tr>`;
  };
  const eur = orDash(fmtEur);
  return `<div class="card card-pad" data-css="overflow-x:auto"><table class="tbl"><tr><th></th><th>${a ? dot(a.color, 'sm', a.hex, a.more) : ''} A</th><th>${b ? dot(b.color, 'sm',
    b.hex, b.more) : ''} B</th></tr>
      ${row('Preis je kg (Schnitt)', 'per_kg_avg', eur, true)}${row('günstigster Kauf je kg', 'per_kg_min', eur, true)}
      ${row('Rollen gekauft / im Lager', 'spools')}${row('verdruckt (g)', 'used_g', orDash((z) => fmtNum(z, 0)))}
      ${row('Drucke, bewertet', 'prints')}${row('Noch nicht bewertet', 'unrated')}${row('Fehldrucke', 'fail_pct', orDash((z) => fmtPct(z)), true)}
      ${row('Düse', 'nozzle_temp')}${row('Bett', 'bed_temp')}${row('K-Wert', 'k_value')}${row('Flow', 'flow_ratio')}${row('TD-Wert', 'td')}
      ${row('zuletzt gekauft', 'last_bought', orDash(fmtDate))}</table>
      <p class="muted small" data-css="margin:6px 0 0">Grün = besser (günstiger bzw. weniger Fehldrucke). Als Fehldruck zählt nur ein Druck, bei dem du eine Rolle dieser
        Sorte gebucht hast.</p></div>`;
}

/** Load and show the comparison of the two chosen varieties. @returns {Promise<void>} */
async function stockToolShowComparison() {
  const keyA = inputValue('#lp-a'), keyB = inputValue('#lp-b');
  store.set('lpCmp', [keyA, keyB]);
  if (!keyA || !keyB) { $('#lp-cmp').innerHTML = '<div class="empty small">Zwei Sorten wählen.</div>'; return; }
  const [a, b] = await api('GET', `stockplus/compare?a=${encodeURIComponent(keyA)}&b=${encodeURIComponent(keyB)}`);
  $('#lp-cmp').innerHTML = stockToolCompareTableHtml(a, b);
}

/** Compare tab: choose two varieties. @param {HTMLElement} box @returns {Promise<void>} */
async function stockToolCompare(box) {
  const sorts = await whenShown(box, api('GET', 'stockplus/sorts'));
  const preselected = store.get('lpCmp', []);
  /** Select field with all varieties. */
  const select = (id, value) => `<select id="${id}" aria-label="Sorte"><option value="">Sorte wählen</option>${sorts.map((s) => `<option value="${esc(s.key)}"${s.key === value
    ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select>`;
  box.innerHTML = `<div class="form-grid"><label class="field">Sorte A${select('lp-a', preselected[0])}</label><label class="field">Sorte B${select('lp-b', preselected[
    1])}</label></div><div id="lp-cmp" data-css="margin-top:10px"></div>`;
  $('#lp-a').addEventListener('change', stockToolShowComparison); $('#lp-b').addEventListener('change', stockToolShowComparison);
  stockToolShowComparison();
}

// ---------- 39. Cleanup ----------
/**
 * Section with heading and count.
 * @param {string} title
 * @param {number} count
 * @param {string} body HTML
 * @returns {string} HTML
 */
const stockToolSectionHtml = (title, count, body) => `<div class="section-title"><span>${title}</span><span>${count}</span></div>${body}`;

/**
 * Section „Gleiche Farbe, andere Schreibweise“.
 * @param {StockToolDupColor[]} dupColors
 * @returns {string} HTML
 */
function stockToolDupColorsHtml(dupColors) {
  /** Row of one variety with its variants. */
  const row = (d, i) => `<div class="item"><span class="grow"><b>${esc(d.manufacturer)} ${esc(d.material)}</b><div class="line2">${d.variants.map((v) => `„${esc(v.color
    || '(leer)')}“ ×${v.n}`).join(' · ')}</div></span>
      <button class="btn sm" data-lpmerge="${i}">→ „${esc(d.target || '(leer)')}“</button></div>`;
  return stockToolSectionHtml('Gleiche Farbe, andere Schreibweise', dupColors.length, `<div class="card">${dupColors.map(row).join('')
    || '<div class="empty small">Nichts doppelt.</div>'}</div>`);
}

/**
 * Section for manufacturers with several spellings (empty if there are none).
 * @param {string[][]} dupMakers
 * @returns {string} HTML
 */
function stockToolDupMakersHtml(dupMakers) {
  if (!dupMakers.length) return '';
  return stockToolSectionHtml('Hersteller in mehreren Schreibweisen', dupMakers.length, `<div class="card card-pad small">${dupMakers.map((g) => esc(g.join(' · '))).join(
    '<br>')}<p class="muted" data-css="margin:6px 0 0">Zum Vereinheitlichen bearbeitest du die Rollen (oder wählst sie im Lager mit „Werkzeuge ▾ › Auswählen“). Bei Leerspulen
      erkennt die App die Schreibweisen als gleich.</p></div>`);
}

/**
 * Section data sheets without spool.
 * @param {StockToolOldSort[]} oldSorts
 * @returns {string} HTML
 */
function stockToolOldSortsHtml(oldSorts) {
  /** Row of one variety. */
  const row = (s, i) => `<div class="item"><span class="grow"><b>${esc(s.label)}</b>${s.min_stock
    ? `<div class="line2 warn-txt">Mindestbestand ${s.min_stock}, erzeugt Nachkauf-Hinweise</div>` : ''}</span>` +
      `<button class="btn sm danger" data-lpsort="${i}">Löschen</button></div>`;
  return stockToolSectionHtml('Steckbriefe ohne Rolle (über ein Jahr)', oldSorts.length, `<div class="card">${oldSorts.map(row).join('')
    || '<div class="empty small">Keine.</div>'}</div>`);
}

/**
 * Section empty storage locations.
 * @param {Array<{ id: number, name: string }>} emptyLocs
 * @returns {string} HTML
 */
function stockToolEmptyLocsHtml(emptyLocs) {
  const row = (l) => `<div class="item"><span class="grow">${esc(l.name)}</span><button class="btn sm danger" data-lploc="${l.id}">Löschen</button></div>`;
  return stockToolSectionHtml('Leere Lagerorte', emptyLocs.length, `<div class="card">${emptyLocs.map(row).join('') || '<div class="empty small">Keine.</div>'}</div>`);
}

/**
 * Rename all deviating spellings one after another to the target spelling (throws on the first error).
 * @param {{ manufacturer: string, material: string, target: string, variants: Array<{ color: string }> }} dup
 * @returns {Promise<void>}
 */
async function stockToolRenameColorVariants(dup) {
  for (const variant of dup.variants) {
    if (variant.color === dup.target) continue;
    await api('POST', 'sorts/rename', { manufacturer: dup.manufacturer, material: dup.material, color: variant.color, new_color: dup.target });
  }
}
/** Rename all spellings of a color to the target spelling. @param {StockToolDupColor} dup @param {HTMLElement} box @returns {Promise<void>} */
async function stockToolMergeColorVariants(dup, box) {
  try {
    await stockToolRenameColorVariants(dup);
    toast('Zusammengeführt');
    state.spools = await api('GET', 'spools');
    stockToolTidy(box);
  } catch (e) { fail(e); }
}

/** Delete a profile after confirmation and redraw the tab. @param {StockToolOldSort} variety @param {HTMLElement} box @returns {Promise<void>} */
async function stockToolDeleteSortSheet(variety, box) {
  if (!confirm(`Steckbrief „${variety.label}“ löschen (Mindestbestand, Druckwerte, Notizen)? Das geht nicht rückgängig.`)) return;
  try {
    await api('DELETE', `stockplus/sort?key=${encodeURIComponent(variety.key)}`);
    toast('Gelöscht');
    stockToolTidy(box);
  } catch (e) { fail(e); }
}

/**
 * Delete an empty storage location after confirmation and redraw the tab.
 * @param {string} locationId ID from data-lploc
 * @param {HTMLElement} box
 * @returns {Promise<void>}
 */
async function stockToolDeleteLocation(locationId, box) {
  if (!confirm('Lagerort löschen? Er liegt 30 Tage im Papierkorb.')) return;
  try {
    await api('DELETE', `locations/${locationId}`);
    toast('Gelöscht');
    // The list of storage locations is only a cache – if reloading fails, the app loads it later
    try { locationsSet(await api('GET', 'locations')); } catch { /* never mind */ }
    stockToolTidy(box);
  } catch (e) { fail(e); }
}

/** Cleanup tab: load suggestions and wire up the buttons. @param {HTMLElement} box @returns {Promise<void>} */
async function stockToolTidy(box) {
  const cleanup = await api('GET', 'stockplus/tidy');
  box.innerHTML = `<p class="muted small" data-css="margin:0 2px 8px">Vorschläge zum Aufräumen. Die App ändert nur, was du antippst.</p>
    ${stockToolDupColorsHtml(cleanup.dupColors)}
    ${stockToolDupMakersHtml(cleanup.dupMakers)}
    ${stockToolOldSortsHtml(cleanup.oldSorts)}
    ${stockToolEmptyLocsHtml(cleanup.emptyLocs)}`;
  $$('[data-lpmerge]', box).forEach((b) => b.addEventListener('click', lockedClick(() => stockToolMergeColorVariants(cleanup.dupColors[Number(b.dataset.lpmerge)], box))));
  $$('[data-lpsort]', box).forEach((b) => b.addEventListener('click', lockedClick(() => stockToolDeleteSortSheet(cleanup.oldSorts[Number(b.dataset.lpsort)], box))));
  $$('[data-lploc]', box).forEach((b) => b.addEventListener('click', lockedClick(() => stockToolDeleteLocation(b.dataset.lploc, box))));
}

// ---------- 55. Price development ----------
/**
 * Prices tab; key preselects the variety (otherwise the last chosen one).
 * @param {HTMLElement} box
 * @param {string} [key] Variety key “manufacturer|material|color”
 * @returns {Promise<void>}
 */
async function stockToolPrices(box, key) {
  const sorts = await api('GET', 'stockplus/sorts');
  const current = key || store.get('lpPriceKey', '') || (sorts[0] && sorts[0].key) || '';
  box.innerHTML = `<label class="field full">Sorte<select id="lp-sort">${sorts.map((s) => `<option value="${esc(s.key)}"${s.key === current ? ' selected' : ''}>${esc(
    s.label)}</option>`).join('')}</select></label><div id="lp-pc" data-css="margin-top:10px"></div>`;
  /** Load and draw the price history of the chosen variety. */
  const draw = async () => {
    const selected = inputValue('#lp-sort'), chart = $('#lp-pc', box);
    store.set('lpPriceKey', selected);
    const prices = await whenShown(chart, api('GET', `stockplus/prices?key=${encodeURIComponent(selected)}`));
    chart.innerHTML = stockToolPriceChart(prices);
  };
  $('#lp-sort').addEventListener('change', draw);
  if (current) draw();
}

// Chart: size and margins (for the axis labels) in SVG units
const STOCK_TOOL_CHART_W = 600;
const STOCK_TOOL_CHART_H = 200;
const STOCK_TOOL_CHART_LEFT = 40;
const STOCK_TOOL_CHART_RIGHT = 20;
const STOCK_TOOL_CHART_TOP = 20;
const STOCK_TOOL_CHART_BOTTOM = 25;
// A little room above and below the prices
const STOCK_TOOL_PRICE_LOW_FACTOR = 0.9;
const STOCK_TOOL_PRICE_HIGH_FACTOR = 1.1;

/**
 * Scale: date → x, price per kg → y.
 * @param {StockToolPricePoint[]} points
 * @returns {{ t0: number, t1: number, lo: number, hi: number, X: function(string): number, Y: function(number): number }}
 */
function stockToolPriceScale(points) {
  const time = (day) => Date.parse(`${day}T12:00:00`);
  const t0 = Math.min(...points.map((x) => time(x.date)));
  const t1 = Math.max(...points.map((x) => time(x.date)), t0 + MS_PER_DAY);
  const lo = Math.min(...points.map((x) => x.per_kg)) * STOCK_TOOL_PRICE_LOW_FACTOR;
  const hi = Math.max(...points.map((x) => x.per_kg)) * STOCK_TOOL_PRICE_HIGH_FACTOR || 1;
  const X = (day) => STOCK_TOOL_CHART_LEFT + ((time(day) - t0) / (t1 - t0)) * (STOCK_TOOL_CHART_W - STOCK_TOOL_CHART_LEFT - STOCK_TOOL_CHART_RIGHT);
  const Y = (value) => STOCK_TOOL_CHART_H - STOCK_TOOL_CHART_BOTTOM - ((value - lo) / (hi - lo || 1)) * (STOCK_TOOL_CHART_H - STOCK_TOOL_CHART_BOTTOM - STOCK_TOOL_CHART_TOP);
  return { t0, t1, lo, hi, X, Y };
}

/**
 * Price history as SVG: points = paid, line = price checks.
 * @param {{paid:{date:string,per_kg:number,shop?:string}[], checked:{date:string,per_kg:number}[], only_samples?:boolean}} p
 * @returns {string} HTML
 */
function stockToolPriceChart(p) {
  const points = [...p.paid.map((x) => ({ ...x, k: 'paid' })), ...p.checked.map((x) => ({ ...x, k: 'chk' }))];
  if (!points.length) return `<div class="empty small">${p.only_samples ? 'Von dieser Sorte hat nur eine Probe einen Preis. Proben zählen beim Preis je kg nicht mit.'
    : 'Für diese Sorte gibt es noch keine Preise (Kaufpreis an den Rollen oder Preisprüfung auf dem Einkaufszettel).'}</div>`;
  const { t0, t1, lo, hi, X, Y } = stockToolPriceScale(points);
  const W = STOCK_TOOL_CHART_W, H = STOCK_TOOL_CHART_H;
  const line = p.checked.length > 1 ? `<polyline fill="none" stroke="var(--muted)" stroke-width="1.5" points="${p.checked.map((x) => `${X(x.date)},${Y(x.per_kg)}`).join(
    ' ')}"/>` : '';
  const dots = p.paid.map((x) => `<circle cx="${X(x.date)}" cy="${Y(x.per_kg)}" r="5" fill="var(--accent, #00bea8)"><title>${fmtDate(x.date)}: ${fmtEur(x.per_kg)}/kg ${esc(x.shop
    || '')}</title></circle>`).join('');
  const average = p.paid.length ? p.paid.reduce((sum, x) => sum + x.per_kg, 0) / p.paid.length : null;
  const maxPrice = hi / STOCK_TOOL_PRICE_HIGH_FACTOR, minPrice = lo / STOCK_TOOL_PRICE_LOW_FACTOR;
  const day = (t) => fmtDate(new Date(t).toISOString().slice(0, 10));
  return `<div class="card card-pad"><svg viewBox="0 0 ${W} ${H}" data-css="width:100%;height:auto">
      <text x="4" y="${Y(maxPrice) + 4}" font-size="12" fill="var(--muted)">${fmtEur(maxPrice)}</text>${fmtEur(minPrice) === fmtEur(maxPrice) ? '' : `<text x="4" y="${
        Y(minPrice) + 4}" font-size="12" fill="var(--muted)">${fmtEur(minPrice)}</text>`}
      ${line}${dots}<text x="${STOCK_TOOL_CHART_LEFT}" y="${H - 6}" font-size="12" fill="var(--muted)">${day(
        t0)}</text><text x="${W - STOCK_TOOL_CHART_RIGHT}" y="${H - 6}" font-size="12" text-anchor="end" fill="var(--muted)">${day(t1)}</text></svg>
    <div class="small muted">● bezahlt je kg${average ? ` (Schnitt ${fmtEur(average)})` : ''}${p.checked.length ? ' · Linie = Preisprüfung' : ''}</div></div>`;
}

// ---------- 19. Lent spools ----------
/**
 * Row of a lent spool with a “Return” button.
 * @param {StockToolLentSpool} s
 * @returns {string} HTML
 */
function stockToolLentRowHtml(s) {
  const since = s.lent_at ? ` · seit ${fmtDate(s.lent_at)}` : '';
  const until = s.lent_until ? ` · <span class="${s.lent_until < today() ? 'warn-txt' : ''}">zurück bis ${fmtDate(s.lent_until)}</span>` : '';
  return `<div class="item">${spoolDot(s, 'sm')}<span class="grow"><b>${esc(s.label)}</b><div class="line2">an ${esc(s.lent_to)}${since}${until}</div></span>
      <button class="btn sm" data-lpback="${s.id}">Zurück</button></div>`;
}

/** Lent tab: list and “Return” buttons. @param {HTMLElement} box @returns {Promise<void>} */
async function stockToolLent(box) {
  const list = await api('GET', 'stockplus/lent');
  box.innerHTML = `<p class="muted small" data-css="margin:0 2px 8px">Verleihen auf der Rollenkarte („Verleihen“). Ist das Rückgabedatum vorbei, erinnert die App morgens.</p>
    <div class="card">${list.map(stockToolLentRowHtml).join('') || '<div class="empty">Nichts verliehen.</div>'}</div>`;
  $$('[data-lpback]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try {
      const shown = list.find((x) => String(x.id) === b.dataset.lpback);
      if (!await spoolStill(shown, (x) => !x.lent_to, ['lent_to'], () => stockToolLent(box))) return;
      await api('PUT', `spools/${b.dataset.lpback}`, { lent_to: null, lent_at: null, lent_until: null });
      toast('Zurück im Lager');
      stockToolLent(box);
    } catch (e) {
      fail(e); }
  })));
}

/** Save "lent to"; for a spool the app still has in a slot it asks first. @returns {Promise<boolean>} false = nothing saved */
async function stockToolLend(id, body) {
  try { await api('PUT', `spools/${id}`, body); } catch (e) {
    if (!e.in_slot) throw e;
    if (!confirm(e.message)) return false;
    await api('PUT', `spools/${id}`, { ...body, taken_out: true });
  }
  return true;
}
/** Mark a spool as lent (spool card › „Verleihen“). @param {Spool} s @returns {void} */
function stockToolLendDialog(s) {
  formOpenModal({
    title: `Verleihen: ${stockSpoolTitle(s)}`,
    body: `<div class="form-grid"><label class="field full">An wen?<input name="to" required autocomplete="off" placeholder="z. B. Max (Verein)"></label>
      <label class="field">Zurück bis <small class="muted">optional</small><input type="date" name="until"${dateAttrs()}></label></div>
      <p class="small warn-txt" data-past hidden>Das Datum liegt vor heute. Die App führt die Rolle damit als überfällig.</p>`,
    submitLabel: 'Verleihen',
    /**
     * Mark a spool as lent (to whom, until when).
     * @param {Object<string, any>} d Formularwerte (to, until)
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      if (!await spoolStill(s, null, ['status', 'lent_to'])) return;
      if (!await stockToolLend(s.id, { lent_to: d.to.trim(), lent_at: today(), lent_until: d.until || null })) return;
      toast('Als verliehen markiert');
      stockRefresh();
    },
  });
  stockToolLendPastHint();
}
/** A return date in the past is allowed (booked afterwards), the window says what it means. @returns {void} */
function stockToolLendPastHint() {
  const until = /** @type {HTMLInputElement} */ ($('[name=until]', formModal)), hint = /** @type {HTMLElement} */ ($('[data-past]', formModal));
  until.addEventListener('input', () => { hint.hidden = !until.value || until.value >= today(); });
}

// ---------- 54. Charge ----------
/** All spools of the same batch (spool card › batch). @param {Spool} s @returns {Promise<void>} */
async function stockToolShowLot(s) {
  let list = [];
  try { list = await api('GET', `stockplus/batch?lot=${encodeURIComponent(s.lot)}`); } catch (e) {
    fail(e);
    return;
  }
  /** Row of a lent spool. */
  const row = (x) => `<div class="item">${spoolDot(x, 'sm')}<span class="grow"><b>${esc(x.label)}</b><div class="line2">${esc([x.status, x.location, x.purchase_date
    ? fmtDate(x.purchase_date) : '', x.shop].filter(Boolean).join(' · '))}</div></span></div>`;
  formOpenModal({
    title: `Charge ${s.lot}`,
    body: `<p class="muted small" data-css="margin-top:0">${list.length} ${list.length === 1
      ? 'Rolle' : 'Rollen'} mit dieser Charge. Hat eine Rolle Probleme, prüfe die anderen.</p>
      <div class="card">${list.map(row).join('')}</div>`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
  });
}

ROUTES['stock-tools'] = renderStockTools;

// ---------- 25. Filament dryer via smart plug ----------
/**
 * Switch the dryer plug on for a duration.
 * @param {Spool[]} spools Spools being dried (for the log)
 * @returns {void}
 */
function stockToolDryerDialog(spools) {
  formOpenModal({
    title: 'In den Trockner',
    body: `<p class="small" data-css="margin-top:0">${spools.length ? spools.map((s) => esc(stockSpoolTitle(s))).join('<br>') : 'Ohne Rollenzuordnung'}</p>
      <div class="form-grid"><label class="field">Dauer (Stunden)<input type="text" inputmode="decimal" name="hours" value="6" required></label>
      <label class="field">Temperatur <small class="muted">nur fürs Protokoll</small><input type="text" inputmode="numeric" name="temp" placeholder="z. B. 55"></label></div>
      <p class="muted small">Die App schaltet die Steckdose „Filamenttrockner“ ein und nach Ablauf wieder aus. Die Temperatur stellst du am Trockner selbst
        ein. Danach steht das Trocknen mit Strom im Protokoll und die Rollen gelten als getrocknet.</p>
      <p class="muted small">${TERMS_UNCHECKED_OWN_DRYER}</p>`,
    submitLabel: 'Trockner einschalten',
    /**
     * Switch the dryer plug on for the chosen spools.
     * @param {Object<string, any>} d Form values (hours, temp)
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      const result = await api('POST', 'safety/dryer', { spool_ids: spools.map((s) => s.id), hours: d.hours, temp: d.temp });
      toast(`Trockner an bis ${stockToolClockTime(new Date(result.until))}`);
      stockRefresh();
    },
  });
}

/** Notice in the stock while the dryer is running. @param {HTMLElement|null} slot @returns {Promise<void>} */
async function stockToolDryerNotice(slot) {
  if (!slot || !feat('dryer')) return;
  let status;
  // Without a response there is simply no notice – the stock page works anyway
  try { status = await api('GET', 'safety/status'); } catch { return; }
  if (!status.dryer) { slot.innerHTML = ''; return; }
  const spools = status.dryer.spools.length ? ` · ${status.dryer.spools.map((x) => esc(x.label)).join(', ')}` : '';
  slot.innerHTML = `<div class="notice info" data-css="display:flex;align-items:center;gap:8px">${iconHtml('plug')} Trockner läuft bis ${
    stockToolClockTime(new Date(status.dryer.until))}${spools}
    <span class="grow"></span><button type="button" class="btn sm" id="dryer-stop">Jetzt aus</button></div>`;
  $('#dryer-stop', slot).addEventListener('click', lockedClick(async () => {
    if (!confirm('Trockner jetzt ausschalten?')) return;
    try {
      await api('POST', 'safety/dryer/stop');
      toast('Trockner aus');
      stockToolDryerNotice(slot);
    } catch (e) { fail(e); }
  }));
}

// ---------- 30. Material guide ----------
// [material, short description, nozzle, bed, drying, enclosure needed, UV/outdoor, tip]
const STOCK_TOOL_MATERIALS = [
  ['PLA', 'Leicht zu drucken, steif, riecht kaum: der Alltagskunststoff.', '190–220 °C', '50–60 °C', '45–50 °C · 6 h', 'nein', 'mäßig',
    'wird ab ca. 55–60 °C weich: nicht ins Auto im Sommer, nicht für heißes Wasser'],
  ['PLA+ / PLA Pro', 'Zäher als PLA, ähnlich leicht zu drucken.', '200–230 °C', '55–65 °C', '45–50 °C · 6 h', 'nein', 'mäßig', 'Wärme wie PLA'],
  ['PETG', 'Zäh, etwas biegsam, wetterfester als PLA.', '230–250 °C', '70–85 °C', '60–65 °C · 6–8 h', 'nein', 'gut',
    'bis ca. 70–75 °C; zieht leicht Fäden; haftet sehr stark auf glattem PEI, dafür Trennmittel (Kleber) nutzen'],
  ['ABS', 'Zäh und hitzefester, lässt sich glätten (Aceton).', '240–260 °C', '90–110 °C', '70–80 °C · 4 h', 'ja (verzieht sonst)', 'schlecht',
    'bis ca. 95–100 °C; gibt Dämpfe ab, Raum lüften'],
  ['ASA', 'Wie ABS, aber UV- und wetterbeständig, ideal für draußen.', '240–260 °C', '90–110 °C', '70–80 °C · 4 h', 'ja', 'sehr gut', 'bis ca. 95 °C; Dämpfe, lüften'],
  ['TPU (flexibel)', 'Gummiartig, dämpfend: Puffer, Dichtungen, Hüllen.', '210–230 °C', '30–60 °C', '50–55 °C · 8 h', 'nein', 'gut',
    'langsam drucken; in der Mehrfarb-Einheit oft nur harte Sorten (≥ 95A), sonst externe Spule; sehr feuchteempfindlich'],
  ['PA / Nylon', 'Zäh und verschleißfest: Zahnräder, Scharniere.', '250–290 °C', '80–100 °C', '80 °C · 8–12 h', 'ja', 'mäßig',
    'extrem feuchteempfindlich, direkt aus dem Trockner drucken'],
  ['PC', 'Fest und hitzebeständig.', '260–300 °C', '100–120 °C', '80 °C · 8 h', 'ja', 'mäßig', 'bis ca. 110–120 °C; neigt zum Verziehen'],
  ['PVA / BVOH', 'Wasserlösliches Stützmaterial.', '190–220 °C', '50–60 °C', '45–55 °C · 6 h', 'nein', '–', 'extrem feuchteempfindlich, luftdicht lagern'],
  ['…-CF / …-GF', 'Mit Kohle- bzw. Glasfaser: steifer, matt.', 'wie Grundmaterial', 'wie Grundmaterial', 'wie Grundmaterial', 'je nach Grundmaterial', '–',
    'braucht eine gehärtete Düse: Messing nutzt schnell ab'],
];

/**
 * Collapsible entry of a material in the guide.
 * @param {string[]} options row from STOCK_TOOL_MATERIALS
 * @returns {string} HTML
 */
function stockToolMaterialHtml([name, description, nozzle, bed, drying, enclosure, outdoor, tip]) {
  return `<details class="card" data-css="margin-bottom:8px"><summary data-css="padding:12px;cursor:pointer"><b>${name}</b><span class="muted small">` +
    `: ${description}</span></summary>
      <div class="card-pad" data-css="padding-top:0"><table class="tbl"><tr><td>Düse</td><td>${nozzle}</td></tr><tr><td>Bett</td><td>${bed}</td></tr><tr><td>Trocknen</td>` +
        `<td>${drying}</td></tr>
      <tr><td>Gehäuse nötig</td><td>${enclosure}</td></tr><tr><td>UV / draußen</td><td>${outdoor}</td></tr></table><p class="small" data-css="margin:6px 0 0">` +
        `${iconHtml('bulb')} ${terms(tip)}</p></div></details>`;
}

/** Tab Material-Ratgeber. @param {HTMLElement} box @returns {void} */
function stockToolGuide(box) {
  box.innerHTML = `<p class="muted small" data-css="margin:0 2px 8px">Richtwerte. Maßgeblich sind das Datenblatt des Herstellers bzw. der Steckbrief deiner Sorte.
    <b>Lebensmittel:</b> Druckteile haben Rillen, in denen sich Keime halten. Nur mit ausdrücklich zugelassenem Filament und Beschichtung, im Zweifel nicht.</p>
    ${STOCK_TOOL_MATERIALS.map(stockToolMaterialHtml).join('')}`;
}

// ---------- Merge partial spools (feature “merge_partial”) ----------
// Only admin and workshop may merge (without login data: everyone)
const STOCK_TOOL_MERGE_ROLES = ['admin', 'workshop'];
/** Whether the logged-in person may merge partial spools. @returns {boolean} */
const stockToolMayMergeSpools = () => !me || STOCK_TOOL_MERGE_ROLES.includes(me.role);

/**
 * Notice on the stock page when a variety has several opened spools (not in the AMS, remainder known).
 * @param {HTMLElement|null} slot
 * @returns {Promise<void>}
 */
async function stockToolMergeNotice(slot) {
  if (!slot || !feat('merge_partial') || !stockToolMayMergeSpools()) return;
  let groups;
  // Just a notice – without a response simply none
  try { groups = await api('GET', 'partial-spools'); } catch { return; }
  if (!groups.length) return;
  slot.innerHTML = `<button class="notice info" id="n-merge">${iconHtml('stock')} ${groups.length} ${groups.length === 1
    ? 'Sorte hat' : 'Sorten haben'} mehrere angebrochene Rollen. Zusammenführen?<span>ansehen ›</span></button>`;
  $('#n-merge', slot).addEventListener('click', () => stockToolMergeDialog(groups));
}

/**
 * Card of a variety with its opened spools to tick.
 * @param {StockToolMergeGroup} group
 * @param {number} groupIndex
 * @returns {string} HTML
 */
function stockToolMergeGroupHtml(group, groupIndex) {
  // pre-ticked: the two largest remainders; the first spool is the target
  /** Selection row of a spool. */
  const spoolRow = (s, i) => `<label class="check small" data-css="margin:4px 0">
        <input type="checkbox" data-mg="${groupIndex}" value="${s.id}"${i < 2 ? ' checked' : ''}>
        <span>#${s.id} · <b>${fmtNum(s.remaining_g, 0)} g</b>${stockPlaceName(s) ? ` · ${esc(stockPlaceName(s))}` : ''}${i === 0
          ? ' <span class="pill new">Ziel (größter Rest)</span>' : ''}</span></label>`;
  return `<div class="card card-pad" data-css="margin-bottom:8px">
      <div data-css="display:flex;align-items:center;gap:8px"><i data-css="display:inline-block;width:14px;height:14px;border-radius:50%;background:${colorFill(group.color_hex
        || '#888', group.more_colors)};border:1px solid var(--dot-ring)"></i>
        <b class="grow">${esc(group.label)}</b><span class="muted small">zusammen ${fmtNum(group.total_g, 0)} g</span></div>
      ${group.spools.map(spoolRow).join('')}
      <div class="btn-row"><button type="button" class="btn sm primary" data-mgo="${groupIndex}">${iconHtml('compare')} Angehakte zusammenführen</button></div>
    </div>`;
}

/**
 * Merge the ticked spools of a group onto the one with the most remainder.
 * @param {HTMLButtonElement} button
 * @param {StockToolMergeGroup[]} groups
 * @returns {Promise<void>}
 */
async function stockToolMergeChecked(button, groups) {
  const group = groups[Number(button.dataset.mgo)];
  const ids = /** @type {HTMLInputElement[]} */ ($$(`#modal [data-mg="${button.dataset.mgo}"]:checked`)).map((x) => Number(x.value));
  if (ids.length < 2) { toast('Mindestens zwei Rollen anhaken'); return; }
  const target = group.spools.filter((s) => ids.includes(s.id)).sort((a, c) => c.remaining_g - a.remaining_g)[0];
  const close = formOwnWindow();
  await withBusy(button, async () => {
    const result = await api('POST', 'partial-spools', { target_id: target.id, source_ids: ids.filter((i) => i !== target.id) });
    toast(`Zusammengeführt: Rolle #${target.id} hat ${fmtNum(result.remaining_g, 0)} g${result.over ? ' (mehr als auf die Spule passt, wiege nach)' : ''}`);
    close();
    stockRefresh();
  }, '…', { staysBlocked: true });
}

/**
 * Window: merge opened spools of the same variety into one spool.
 * @param {object[]} groups response of GET partial-spools
 * @returns {void}
 */
function stockToolMergeDialog(groups) {
  formOpenModal({
    title: 'Teilrollen zusammenführen', submitLabel: 'Fertig', cancelLabel: 'Schließen',
    body: `<p class="muted small" data-css="margin-top:0">Spulst du Reste derselben Sorte auf eine Rolle um, bucht die App den Rest auf die Rolle mit dem meisten
      Rest und markiert die anderen als <b>leer</b> (mit Notiz, wohin der Rest ging). Das zählt nicht als Verbrauch.
      Rollen ${terms('in einer Mehrfarb-Einheit')} erst herausnehmen. Verliehene Rollen fehlen hier, bis sie zurück sind.</p>
      ${groups.map(stockToolMergeGroupHtml).join('')}`,
    onSubmit() {},
  });
  /** @type {HTMLButtonElement[]} */ ($$('#modal [data-mgo]')).forEach((b) => b.addEventListener('click', () => stockToolMergeChecked(b, groups)));
}
