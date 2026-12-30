'use strict';
/*
 * Layerholm – stock page: per-spool metrics (remaining, drying, density/meters, airtight), page layout with filters
 * and hints (below minimum stock, needs drying) plus the multi-select (change several spools at once).
 * The spool list itself is rendered by stock-list.js.
 */
// Prefix: stock – global names in this file are named stock… or STOCK_… (tools/global-names.mjs checks this)

/* ---------- View: stock ---------- */
const stockUi = store.get('stockUi', { q: '', loc: '', mat: '', status: 'present', open: {} });
stockUi.status = legacyValue('stockStatus', stockUi.status);
stockUi.trait = legacyValue('stockTrait', stockUi.trait);
if (!stockUi.status) stockUi.status = stockUi.showUsed ? 'all' : 'present';
const STOCK_STATUS_FILTER = { present: 'Alle da', new: 'Neu', opened: 'Angebrochen', empty: 'Verbraucht', samples: 'Proben', all: 'Alle' };
/**
 * Does the spool match the status filter (in stock, new, opened, empty, samples, refills, all)?
 * @param {Spool} s
 * @param {string} f filter key
 * @returns {boolean}
 */
const stockStatusMatch = (s, f) => (f === 'all' ? true : f === 'present' ? s.status !== 'empty' : f === 'samples' ? !!s.is_sample && s.status !== 'empty'
  : f === 'refills' ? !!s.refill && s.status !== 'empty' : s.status === f);
/** Counts as stock: present and not a sample. @param {Spool} s @returns {boolean} */
const stockIsStock = (s) => s.status !== 'empty' && !s.is_sample; // samples do not count as stock

/**
 * Remaining weight: percent of spool weight, color green / orange (≤ 25 %) / red (≤ 10 %)
 * @param {Spool} s
 * @returns {AppRestInfo|null} null = empty or unknown
 */
function stockRemainingInfo(s) {
  if (s.status === 'empty') return null;
  const full = s.weight_g || DEFAULT_SPOOL_G;
  const known = s.remaining_g !== null && s.remaining_g !== undefined;
  // new spool without a measurement = full; opened spool without a measurement = unknown
  if (!known && s.status !== 'new') return null;
  const g = known ? s.remaining_g : full;
  const pct = Math.max(0, Math.min(100, Math.round((g / full) * 100)));
  const cls = pct <= 10 ? 'low' : pct <= 25 ? 'mid' : 'ok';
  return { pct, cls, g };
}
/**
 * Bar for the remaining weight; empty without a value.
 * @param {AppRestInfo|null} r
 * @param {boolean} [small=false] small variant
 * @returns {string} HTML
 */
const stockRemainingBar = (r, small = false) => r ? `<span class="rest${small ? ' sm' : ''}" title="${fmtNum(r.g)} g (${r.pct} %)">
  <i class="${r.cls}" data-css="width:${r.pct}%"></i></span>` :
  '';

/**
 * variety = manufacturer + material + color
 * @param {{ manufacturer?: string, material?: string, color?: string }} s spool, variety or list entry
 * @returns {string}
 */
const stockSortKeyOf = (s) => `${s.manufacturer}\u0001${s.material}\u0001${s.color || ''}`;
// Look up via one table per loaded sort list (instead of searching the whole list for every spool)
const stockSortIdx = new WeakMap();
/**
 * Profile (sort) for the spool from state.sorts; looked up via one table per loaded list.
 * @param {{ manufacturer?: string, material?: string, color?: string }} s spool or shopping list entry
 * @returns {AppSort|null}
 */
const stockSortInfo = (s) => {
  const list = state.sorts || [];
  let idx = stockSortIdx.get(list);
  if (!idx) { idx = stockAppSortIndex(list); stockSortIdx.set(list, idx); }
  // not in the table (e.g. just created): search the list
  return idx.get(stockSortKeyOf(s)) || list.find((x) => x.manufacturer === s.manufacturer && x.material === s.material && (x.color || '') === (s.color || '')) || null;
};
/** Lookup table sort key → profile (first entry wins). @param {AppSort[]} list @returns {Map<string, AppSort>} */
function stockAppSortIndex(list) {
  const idx = new Map();
  for (const x of list) { const k = stockSortKeyOf(x); if (!idx.has(k)) idx.set(k, x); }
  return idx;
}
/**
 * Traffic light by minimum stock (without a value: 1 = orange, 0 = red, 2 or more green)
 * @param {number} present spools present
 * @param {AppSort|null} sortRow
 * @returns {string} CSS class
 */
function stockTrafficLightClass(present, sortRow) {
  const min = sortRow && sortRow.min_stock !== null && sortRow.min_stock !== undefined ? sortRow.min_stock : null;
  if (min === null) return present >= 2 ? 'amp-ok' : present === 1 ? 'amp-mid' : 'amp-low';
  if (min === 0) return present > 0 ? 'amp-ok' : 'zero';
  return present > min ? 'amp-ok' : present === min ? 'amp-mid' : 'amp-low';
}
/**
 * Failed-print analysis: where does it go wrong? (failed, partial and "with defects" outcomes count as a problem)
 * @param {AppInsights} ins analysis from the server
 * @returns {string} HTML ('' without data)
 */
function stockFailAnalysis(ins) {
  /** Small table with a heading (empty if there are no rows). */
  const tbl = (title, rows, col) => (rows && rows.length ? `<div class="small" data-css="margin:10px 0 4px"><b>${title}</b></div>
    <div class="tbl-wrap"><table class="tbl"><tr><th>${col}</th><th>Drucke</th><th>mit Problem</th></tr>
    ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.n}</td><td class="${r.rate >= 25 ? 'bad-txt' : ''}">${r.bad} (${r.rate} %)</td></tr>`).join('')}</table></div>` : '');
  const mr = ins.fail_mat_reason || [];
  const out = [
    tbl('Nach Druckplatte', ins.fail_by_plate, 'Platte'),
    tbl('Nach Hotend', ins.fail_by_hotend, 'Hotend'),
    mr.length ? `<div class="small" data-css="margin:10px 0 4px"><b>Material × Grund</b></div><div class="chips wrap">${mr.map((r) => `<span class="chip">${esc(
      r.material)} · ${esc(r.reason)} <b>${r.n}×</b></span>`).join('')}</div>` : '',
  ].join('');
  return out ? `<details data-css="margin-top:10px"><summary class="small"><b>Wo hakt es?</b>${ins.flawed
    ? ` <span class="muted">· ${ins.flawed} mit Mängeln</span>` : ''}</summary>${out}</details>` : '';
}

/**
 * Material that is dried hot (> 65 °C) → heat-resistant lid (number from 901)
 * @param {string|null|undefined} mat Material
 * @param {string|null|undefined} list list of materials to dry hot (comma/semicolon)
 * @returns {boolean}
 */
const stockHotDry = (mat, list) => String(list || 'ASA, ABS, PA, PC, PPS, PPA, PET-CF, PAHT').split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
  .some((h) => String(mat || '').toLowerCase().split(/[\s/]+/).some((w) => w === h || w.startsWith(`${h}-`) || w.startsWith(`${h}6`) || w.startsWith(`${h}12`)));
// Drying: moisture-sensitive, opened, not in the drying cabinet/AMS and not dried for a while
let stockHygro = { src: null, list: [] };
/** Moisture-sensitive materials from the "hygroscopic" setting (lower-cased, cached). @returns {string[]} */
const stockHygroList = () => {
  const src = String(state.settings.hygroscopic || '');
  if (stockHygro.src !== src) stockHygro = { src, list: src.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean) };
  return stockHygro.list;
};
const stockLocIdx = new WeakMap(); // storage location by name, per loaded storage location list
/** Storage location by name, via one table per loaded location list. @param {string} name @returns {StorageLocation|undefined} */
const stockLocOfName = (name) => {
  const list = state.locations || [];
  let m = stockLocIdx.get(list);
  if (!m) {
    m = new Map(list.map((l) => [l.name, l]));
    stockLocIdx.set(list, m);
  }
  return m.get(name) || list.find((l) => l.name === name);
};
/**
 * Should the spool be dried? Moisture-sensitive, opened (or unpacked), not in the drying cabinet/AMS/airtight and not dried for a while.
 * @param {Spool} s
 * @returns {boolean}
 */
function stockNeedsDrying(s) {
  // unpacked, not yet opened spool: counts from unpacking
  const unpacked = s.status === 'new' && !s.sealed && s.unpacked_at && feat('sealed');
  if (s.status !== 'opened' && !unpacked) return false;
  const mat = String(s.material || '').toLowerCase();
  if (!stockHygroList().some((h) => mat.includes(h))) return false;
  if (s.ams_unit_id) return false;
  const loc = s.location ? stockLocOfName(s.location) : null;
  if (locationIsDry(loc)) return false;
  if (stockIsAirtight(s)) return false;
  // Weeks until re-drying per material: matWeeks from /gen/rules.js (lib/inventory/drying-rules.js, same table as the server message)
  const weeks = matWeeks(mat, Number(state.settings.drying_weeks || 4));
  const since = s.dried_at || s.opened_at || (unpacked ? String(s.unpacked_at).slice(0, 10) : null);
  if (!since) return true;
  const away = feat('airtight') ? stockAirtightDays(s, since) : 0;
  // whole calendar days like the server message (lib/inventory/drying-advice.js daysOpen) – with fractions the hint came up to a day early (F9-04)
  return Math.round((Date.parse(`${today()}T12:00:00`) - Date.parse(`${since}T12:00:00`)) / MS_PER_DAY) - away > weeks * 7;
}
// Remaining length in meters (feature length_meters): grams ÷ (density × 1.75 mm cross-section). Density from the profile, else default per material
/** @type {Array<[string, number]>} [Material, g/cm³] */
const STOCK_DENSITY = [['petg', 1.27], ['pctg', 1.23], ['asa', 1.07], ['abs', 1.04], ['tpu', 1.21], ['pa', 1.14], ['nylon', 1.14], ['pc', 1.20], ['pva', 1.23], ['hips', 1.04], [
  'pla', 1.24]];
/** Density in g/cm³: from the profile, else default per material (STOCK_DENSITY), else PLA. @param {Spool} s @returns {number} */
function stockDensityOf(s) {
  const so = stockSortInfo(s);
  if (so && so.density) return Number(so.density);
  const m = String(s.material || '').toLowerCase().split(/[^a-z]+/);
  for (const [k, d] of STOCK_DENSITY) if (m.includes(k)) return d;
  return DEFAULT_DENSITY;
}
// g ÷ (g/cm³ × cross-section in cm²) = cm, ÷ 100 = m
/**
 * Remaining length in meters (feature length_meters) from grams, density and 1.75 mm cross-section.
 * @param {Spool} s
 * @param {number} g grams
 * @returns {number} meters (rounded)
 */
const stockMetersOf = (s, g) => (g > 0 ? Math.round(g / (stockDensityOf(s) * Math.PI * FILAMENT_RADIUS_CM * FILAMENT_RADIUS_CM) / 100) : 0);
/**
 * Addition „ · ≈ n m“ (function „length_meters“); otherwise empty.
 * @param {Spool} s
 * @param {number} g grams
 * @returns {string}
 */
const stockMeterTxt = (s, g) => (feat('length_meters') && g > 0 ? ` · ≈ ${fmtNum(stockMetersOf(s, g), 0)} m` : '');
/**
 * Packed airtight (feature airtight): vacuum bag or sealed box with desiccant.
 * The drying clock is paused meanwhile; days spent packed do not count afterwards either (like lib/inventory/airtight.js).
 * @param {Spool} s
 * @returns {boolean}
 */
const stockIsAirtight = (s) => feat('airtight') && !!s.airtight_since && s.status !== 'empty' && !s.ams_unit_id;
/** May be marked airtight: opened or unpacked, not in the AMS (feature airtight). @param {Spool} s @returns {boolean} */
const stockCanAirtight = (s) => feat('airtight') && !s.ams_unit_id && (s.status === 'opened' || (s.status === 'new' && !stockIsSealed(s)));
/**
 * Days the spool was packed airtight since the drying baseline base (they do not count towards drying).
 * @param {Spool} s
 * @param {string} base date counting starts from (dried/opened)
 * @returns {number}
 */
function stockAirtightDays(s, base) {
  const ms = (d) => Date.parse(`${String(d).slice(0, 10)}T12:00:00Z`); // UTC noon like lib/inventory/airtight.js (F9d-05)
  let n = s.airtight_base === base ? Number(s.airtight_days || 0) : 0;
  if (s.airtight_since) n += Math.max(0, Math.floor((ms(today()) - Math.max(ms(s.airtight_since), ms(base))) / MS_PER_DAY));
  return n;
}

/**
 * Storage location choice in the filter: tree with occupancy, plus locations that appear only on spools (not created)
 * @param {Spool[]} all
 * @returns {Array<{ v: string, label: string }>}
 */
function stockLocationFilterOptions(all) {
  const known = new Set(state.locations.map((l) => l.name));
  const allCounts = locCounts(all);
  const strayLocs = [...new Set(all.filter((s) => !s.ams_unit_id && s.location && !known.has(s.location)).map((s) => s.location))].sort(sortAZ);
  return [...locTree().map(({ l, depth }) => ({ v: l.name, label: `${'   '.repeat(depth)}${depth ? '› ' : ''}${l.name}${capText(locUsage(l.name, all, allCounts))}` })),
    ...strayLocs.map((n) => ({ v: n, label: n }))];
}
/**
 * Sorts with a minimum stock of which less is on hand
 * @param {Spool[]} active spools in stock
 * @returns {Array<AppSort & { present: number }>}
 */
function stockUnderMinimum(active) {
  const activeBySort = new Map();
  for (const s of active) { const k = stockSortKeyOf(s); activeBySort.set(k, (activeBySort.get(k) || 0) + 1); }
  const under = [];
  for (const so of state.sorts.filter((x) => x.min_stock)) {
    const present = activeBySort.get(stockSortKeyOf(so)) || 0;
    if (present < so.min_stock) under.push({ ...so, present });
  }
  return under;
}
/** everything the stock page shows at the top: numbers, hints, filter selection @param {Spool[]} all @returns {AppStockPageData} */
function stockPageData(all) {
  const active = all.filter(stockIsStock);
  // only offer attributes that actually occur in stock
  const traits = listTraitsOn() ? [...new Set(all.flatMap(listSpoolTraits))].sort((a, b) => listTraitLabel(a).localeCompare(listTraitLabel(b), 'de')) : [];
  if (stockUi.trait && !traits.includes(stockUi.trait)) stockUi.trait = '';
  return {
    active,
    samples: all.filter((s) => s.is_sample && s.status !== 'empty'),
    locOpts: stockLocationFilterOptions(all),
    mats: [...new Set(all.map((s) => s.material))].sort(sortAZ),
    traits,
    under: stockUnderMinimum(active),
    dry: active.filter(stockNeedsDrying),
    // new spools without packaging info (neither shrink-wrapped nor unpacked) – set them all at once
    undecided: feat('sealed') ? active.filter((s) => s.status === 'new' && !s.sealed && !s.unpacked_at && !s.ams_unit_id) : [],
  };
}
/**
 * Number tiles at the top (spools present, new, opened, samples, refills); tapping sets the status filter.
 * @param {AppStockPageData} options
 * @returns {string} HTML
 */
function stockStatsHtml({ active, samples }) {
  const tile = (key, num, label) => `<button class="stat${stockUi.status === key ? ' on' : ''}" data-sf="${key}"><b>${num}</b><span>${label}</span></button>`;
  return `
      ${tile('present', active.length, plural(active.length, 'Rolle da', 'Rollen da'))}
      ${tile('new', active.filter((s) => s.status === 'new').length, 'neu')}
      ${tile('opened', active.filter((s) => s.status === 'opened').length, 'angebrochen')}
      ${samples.length ? tile('samples', samples.length, samples.length === 1 ? 'Probe' : 'Proben') : ''}
      ${active.some((s) => s.refill) ? tile('refills', active.filter((s) => s.refill).length, 'Refills') : ''}
    `;
}
/**
 * Hints: sorts below minimum stock, spools to dry, packaging still undecided
 * @param {AppStockPageData} options
 * @returns {string} HTML
 */
function stockNoticesHtml({ under, dry, undecided }) {
  return `${under.length ? `<button class="notice warn" id="n-under">⚠ ${under.length} ${under.length === 1
    ? 'Sorte' : 'Sorten'} unter Mindestbestand<span>anzeigen ›</span></button>` : ''}
    ${dry.length ? `<button class="notice info" id="n-dry">${iconHtml('drop')} ${dry.length} offene ${dry.length === 1
      ? 'Rolle sollte' : 'Rollen sollten'} getrocknet werden<span>anzeigen ›</span></button>` : ''}
    ${undecided.length ? `<button class="notice info" id="n-seal">${iconHtml('lock')} ${undecided.length} neue ${undecided.length === 1
      ? 'Rolle' : 'Rollen'}: noch eingeschweißt?<span>auf einmal festlegen ›</span></button>` : ''}`;
}
/**
 * Search field and selection for material, storage location/AMS and attribute.
 * @param {AppStockPageData} options
 * @returns {string} HTML
 */
function stockFiltersHtml({ mats, locOpts, traits }) {
  return `
      <input class="search" type="search" id="f-q" placeholder="Suchen: Farbe, Hersteller …" value="${esc(stockUi.q)}">
      <select id="f-mat" aria-label="Material">
        <option value="">Alle Materialien</option>${mats.map((m) => `<option${m === stockUi.mat ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
      <select id="f-loc" aria-label="Lagerort"><option value="">Alle Lagerorte</option>
        <option value="__ams"${stockUi.loc === '__ams' ? ' selected' : ''}>${terms('In Mehrfarb-Einheiten')} (alle)</option>
        ${state.amsUnits.map((u) => `<option value="ams:${u.id}"${stockUi.loc === `ams:${u.id}` ? ' selected' : ''}>${esc(stockUnitTitle(u))}</option>`).join('')}
        ${locOpts.map((o) => `<option value="${esc(o.v)}"${o.v === stockUi.loc ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
        <option value="__none"${stockUi.loc === '__none' ? ' selected' : ''}>ohne Lagerort</option></select>
      ${traits.length ? `<select id="f-trait" aria-label="Merkmal"><option value="">Alle Merkmale</option>${traits.map((k) => `<option value="${esc(k)}"${k === stockUi.trait
        ? ' selected' : ''}>${esc(listTraitLabel(k))}</option>`).join('')}</select>` : ''}
      ${stockKindFilterHtml()}
      ${stockProfFilterHtml()}
      ${stockColorFilterHtml()}
      ${stockFilterActive() ? '<button type="button" class="btn sm" id="f-reset">✕ Alle Filter löschen</button>' : ''}
      ${foldBtnHtml(STOCK_FILTERS, stockFiltersSet())}
    `;
}
/** Filter for an own kind, only while there is one. @returns {string} HTML */
function stockKindFilterHtml() {
  if (!ownKindsOn() || !state.ownKinds.some((k) => String(k.id) === stockUi.kind)) stockUi.kind = '';
  return ownKindsOn() ? `<select id="f-kind" aria-label="Eigene Art">${ownKindsOptionsHtml(stockUi.kind, 'Alle eigenen Arten')}</select>` : '';
}
/**
 * Filter for missing profiles (feature profile_gaps, only once profiles are imported).
 * @returns {string} HTML
 */
function stockProfFilterHtml() {
  const a = state.profileCoverage;
  if (!a || !Object.keys(a.bases).length) { stockUi.prof = ''; return ''; }
  return `<select id="f-prof" aria-label="Slicer-Profil"><option value="">Alle Profile</option>
    <option value="missing"${stockUi.prof ? ' selected' : ''}>⚠ Profil fehlt</option></select>`;
}
/**
 * Color picker of the filter row (feature color_search): shows the spools with the most similar color above the list.
 * @returns {string} HTML
 */
function stockColorFilterHtml() {
  if (!feat('color_search') || !state.spools.length) return ''; // without spools there is nothing to filter (l12-13)
  const picker = `<input type="color" id="f-col" value="${esc(stockUi.col || '#d32f2f')}" aria-label="Farbe wählen"
    class="col-pick${stockUi.col ? '' : ' col-idle'}">`;
  // active: the color clear button removes the filter like the other filter buttons; the picker next to it changes the color
  if (stockUi.col) return `<span class="btn-row" data-css="display:inline-flex;gap:2px;align-items:center"><button type="button" class="btn sm primary" id="f-col-off"
    title="Farbfilter löschen">${iconHtml('colors')} Farbe ✕</button>${picker}</span>`;
  return `<label class="btn sm" title="Rollen nach Farbe suchen (Farbcode)">${iconHtml('colors')} Farbe${picker}</label>`;
}
/** Is any filter set (search, material, location, attribute, color or a status other than the default "all present")? @returns {boolean} */
const stockFilterActive = () => !!(stockUi.q || stockUi.mat || stockUi.loc || stockUi.trait || stockUi.col || stockUi.prof || stockUi.kind
  || (stockUi.status && stockUi.status !== 'present'));
/** Name of the block with the filters (folds.js). */
const STOCK_FILTERS = 'stock-filters';
/** How many filters behind the button are set; the search field stays in sight and does not count. @returns {number} */
const stockFiltersSet = () => [stockUi.mat, stockUi.loc, stockUi.trait, stockUi.col, stockUi.prof, stockUi.kind,
  stockUi.status === 'present' ? '' : stockUi.status].filter(Boolean).length;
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
/** The tools behind „Werkzeuge ▾“ stay open over a redraw of the page. */
let stockMenuOpen = false;
/**
 * Tools of the roll list that an address can start („#stock?do=…“, used by the search and by „Lager-Werkzeuge“):
 * [value of do, button, label, may this account use it].
 * @type {[string, string, string, () => boolean][]}
 */
const STOCK_LIST_TOOLS = [
  ['space', '#b-space', 'Platz', () => true],
  ['caps', '#b-caps', 'QR-Codes', () => !viewerOnly()],
  ['mix', '#b-mix', 'Farbmischer', () => feat('color_mixer')],
  ['select', '#b-sel', 'Auswählen', () => feat('bulk_actions') && !viewerOnly()],
];
/** Buttons above the list: the two ways to add a roll, everything else behind „Werkzeuge ▾“. @returns {string} HTML */
function stockActionsHtml() {
  return `
    <div class="btn-row" data-css="margin-bottom:10px">
      ${routeOff('goods-receipt') ? ''
        : '<a class="btn primary btn-two" href="#goods-receipt">+ Ware einbuchen<span class="btn-sub">ganze Bestellung</span></a>'}
      <button class="btn btn-two" id="add-single">+ Einzelne Rolle<span class="btn-sub">ohne Bestellung</span></button>
      <button type="button" class="btn" id="b-tools" aria-expanded="${stockMenuOpen}" aria-controls="stock-tool-row">Werkzeuge ▾</button>
    </div>
    <div class="btn-row" id="stock-tool-row" data-css="margin-bottom:10px"${stockMenuOpen ? '' : ' hidden'}>
      ${routeOff('stocktaking') ? '' : '<a class="btn" href="#stocktaking">' + iconHtml('stocktaking') + ' Inventur</a>'}
      <button class="btn" id="b-space">${iconHtml('drawers')} Platz</button>
      <button class="btn" id="b-caps">${iconHtml('qr')} QR-Codes</button>
      ${feat('companion') ? '<button type="button" class="btn" id="companion-open">' + iconHtml('companion') + ' Schmales Fenster öffnen</button>' : ''}
      ${feat('color_mixer') ? '<button class="btn" id="b-mix">' + iconHtml('colors') + ' Farbmischer</button>' : ''}
      ${feat('bulk_actions') ? `<button class="btn${stockSelMode ? ' primary' : ''}" id="b-sel">${iconHtml('checkbox')} Auswählen</button>` : ''}
    </div>`;
}
/** Open or close the tools. @param {boolean} open @returns {void} */
function stockShowMenu(open) {
  stockMenuOpen = open;
  // a hidden tool cannot keep the focus, and its window would give it back to the page: the switch of the tools takes it (art A5)
  if (!open && $('#stock-tool-row').contains(document.activeElement)) $('#b-tools').focus();
  $('#stock-tool-row').hidden = !open;
  $('#b-tools').setAttribute('aria-expanded', String(open));
}
/** „Werkzeuge ▾“ opens and closes; a chosen tool closes it. @returns {void} */
function stockWireMenu() {
  $('#b-tools').addEventListener('click', () => stockShowMenu(!stockMenuOpen));
  $$('#stock-tool-row > *').forEach((b) => b.addEventListener('click', () => stockShowMenu(false)));
}
/** Start the tool an address names, once. @param {URLSearchParams|null} [qs] @returns {void} */
function stockRunTool(qs) {
  const tool = STOCK_LIST_TOOLS.find(([key]) => key === qs?.get?.('do'));
  if (!tool) return;
  history.replaceState(null, '', '#stock');
  const [key, button, , may] = tool;
  if (may() && !(key === 'select' && stockSelMode)) $(button)?.click();
}
/** Links from another page to the tools of the roll list. @returns {string} HTML */
function stockToolLinksHtml() {
  const links = STOCK_LIST_TOOLS.filter(([, , , may]) => may()).map(([key, , label]) => `<a class="btn sm" href="#stock?do=${key}">${label}</a>`);
  return `<div class="section-title"><span>Bei der Rollenliste</span></div><div class="btn-row">${links.join('')}</div>`;
}
/**
 * Skeleton of the stock page: buttons, tiles, hints, filters and room for the list.
 * @param {AppStockPageData} d
 * @returns {string} HTML
 */
function stockPageHtml(d) {
  return `
    ${stockActionsHtml()}
    <div class="stats-row stock-stats">${stockStatsHtml(d)}</div>
    <div class="stock-notes">${stockNoticesHtml(d)}
      <div id="n-shelf-slot"></div>
      <div id="n-dryer-slot"></div>
      <div id="n-merge-slot"></div>
    </div>
    <div class="${foldClass(STOCK_FILTERS)}" id="${STOCK_FILTERS}">
      <div class="chips wrap" id="f-status">${Object.entries(STOCK_STATUS_FILTER).map(([k, l]) => `<button class="chip${stockUi.status === k
        ? ' on' : ''}" data-sf="${k}">${l}</button>`).join('')}</div>
      <div class="filters filt-search">${stockFiltersHtml(d)}</div>
    </div>
    <div id="f-colhits"></div>
    <div id="stock-list"></div>
    <div id="n-late"></div>`;
}
/** Wire up the stock page filters; every change is remembered and redraws the list. @returns {void} */
function stockWireFilters() {
  const rerender = () => { store.set('stockUi', stockUi); foldCount(STOCK_FILTERS, stockFiltersSet()); listDraw(); };
  $$('[data-sf]', view).forEach((b) => b.addEventListener('click', () => {
    // clicking the active filter again → back to the default "all present" (consistent with all filter tiles)
    stockUi.status = stockUi.status === b.dataset.sf ? 'present' : b.dataset.sf;
    $$('[data-sf]', view).forEach((x) => x.classList.toggle('on', x.dataset.sf === stockUi.status));
    rerender();
  }));
  $('#f-q').addEventListener('input', (e) => {
    stockUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    rerender();
  });
  $('#f-mat').addEventListener('change', (e) => {
    stockUi.mat = /** @type {HTMLInputElement} */ (e.target).value;
    rerender();
  });
  $('#f-loc').addEventListener('change', (e) => {
    stockUi.loc = /** @type {HTMLInputElement} */ (e.target).value;
    stockUi.places = locRemember({ location: stockUi.loc }, stockUi.places);
    rerender();
  });
  $('#f-trait')?.addEventListener('change', (e) => { stockUi.trait = /** @type {HTMLInputElement} */ (e.target).value; rerender(); });
  $('#f-prof')?.addEventListener('change', (e) => { stockUi.prof = /** @type {HTMLSelectElement} */ (e.target).value; rerender(); });
  stockWireColorAndReset();
}
/** Wire up the own kind filter, the color picker and the clear-all-filters button; show color matches right away. @returns {void} */
function stockWireColorAndReset() {
  $('#f-kind')?.addEventListener('change', (e) => {
    stockUi.kind = /** @type {HTMLSelectElement} */ (e.target).value; store.set('stockUi', stockUi);
    foldCount(STOCK_FILTERS, stockFiltersSet()); listDraw();
  });
  const picker = /** @type {HTMLInputElement|null} */ ($('#f-col'));
  // show matches right away while moving in the picker (only the match box, the page stays – otherwise the picker would close)
  picker?.addEventListener('input', () => { stockUi.col = picker.value; stockColorHitSoon(); });
  // Picker closed: remember and redraw the page (color clear button, clear-all-filters button)
  picker?.addEventListener('change', () => { stockUi.col = picker.value; store.set('stockUi', stockUi); renderStock(); });
  $('#f-col-off')?.addEventListener('click', () => { stockUi.col = ''; store.set('stockUi', stockUi); renderStock(); });
  $('#f-reset')?.addEventListener('click', () => {
    Object.assign(stockUi, { q: '', mat: '', loc: '', trait: '', col: '', prof: '', kind: '', status: 'present' });
    store.set('stockUi', stockUi);
    renderStock();
  });
  stockColorHit();
  foldWire(STOCK_FILTERS);
}
/** Wire up the buttons and hints of the stock page. @param {AppStockPageData} options @returns {void} */
function stockWireButtons({ under, dry, undecided }) {
  $('#add-single').addEventListener('click', () => formEditRecord('spools', { status: 'new', weight_g: DEFAULT_SPOOL_G, purchase_date: today() }, stockRefresh));
  stockWireMenu();
  $('#b-space').addEventListener('click', locationsShowSpace);
  $('#b-caps').addEventListener('click', qrPrintCaps); $('#b-mix')?.addEventListener('click', cmixOpen);
  $('#b-sel')?.addEventListener('click', () => {
    stockSelMode = !stockSelMode;
    stockSel.clear();
    $('#b-sel').classList.toggle('primary', stockSelMode);
    listDraw();
  });
  if ($('#n-under')) $('#n-under').addEventListener('click', () => stockShowUnderMin(under));
  if ($('#n-dry')) $('#n-dry').addEventListener('click', () => stockShowDrying(dry));
  if ($('#n-seal')) $('#n-seal').addEventListener('click', () => stockShowSealMany(undecided));
}
/** Shelf warmers. @param {HTMLElement} slot @returns {Promise<void>} */
function stockShelfNotice(slot) {
  return api('GET', 'shelfwarmers').then((sw) => {
    if (!sw.spools.length) return;
    slot.innerHTML = `<button class="notice info" id="n-shelf">${iconHtml('stock')} ${sw.spools.length} angebrochene ${sw.spools.length === 1
      ? 'Rolle liegt' : 'Rollen liegen'} seit über ${sw.days} ${plural(sw.days, 'Tag', 'Tagen')} unbenutzt<span>anzeigen ›</span></button>`;
    $('#n-shelf', slot).addEventListener('click', () => stockShowShelf(sw));
  }).catch(() => { /* the hint is only an extra – the stock page works the same without it */ });
}

/**
 * Ask for the hints that stand above the filters; each fills a place of its own that is put into the page later.
 * @returns {{ slot: HTMLElement, filled: Promise<void>, done: boolean }[]}
 */
function stockAskNotices() {
  const asks = { 'n-shelf-slot': stockShelfNotice, 'n-dryer-slot': stockToolDryerNotice, 'n-merge-slot': stockToolMergeNotice };
  return Object.entries(asks).map(([id, ask]) => {
    const slot = Object.assign(document.createElement('div'), { id });
    const note = { slot, filled: Promise.resolve(ask(slot)), done: false };
    note.filled.then(() => { note.done = true; });
    return note;
  });
}
/**
 * Put the hints into the page: one that is there in time at its place, a late one below the list so that no filter or row moves.
 * @param {{ slot: HTMLElement, done: boolean }[]} notes
 * @returns {void}
 */
function stockPlaceNotices(notes) {
  for (const { slot, done } of notes) {
    const place = $(`#${slot.id}`);
    if (done) place.replaceWith(slot); else { place.remove(); $('#n-late').appendChild(slot); }
  }
}
/** Stock page: reloads the spools, draws it and starts the tool the address names. @param {URLSearchParams|null} [qs] @returns {Promise<void>} */
async function renderStock(qs) {
  routerSetTitle('Lager');
  routerSetTopinfo('');
  const notes = stockAskNotices();
  [state.spools] = await Promise.all([api('GET', 'spools'), stockLoadForecast(), xfLoad(), waitShort(notes.map((n) => n.filled))]);
  spoolsAt = Date.now();
  await stockFilterFollow();
  const pageData = stockPageData(state.spools);
  pagesKeepTyping(() => { view.innerHTML = stockPageHtml(pageData); });
  stockPlaceNotices(notes);
  stockWireFilters();
  stockWireButtons(pageData);
  listDraw();
  authShortcutSpoolOpen(); // first user: right to „Neu: Rolle“ (auth-ui.js)
  stockRunTool(qs);
}

/** The location filter follows a renamed storage location. @returns {Promise<void>} */
async function stockFilterFollow() {
  const filter = { location: stockUi.loc };
  await locCatchUp(filter, stockUi.places);
  stockUi.loc = filter.location;
}

/**
 * Content of the "still shrink-wrapped?" dialog: explanation, all/none, one checkbox per spool.
 * @param {Spool[]} list
 * @returns {string} HTML
 */
function stockSealManyBodyHtml(list) {
  return `<p class="muted small" data-css="margin-top:0">` +
      `Angehakt = steckt noch in der Folie (${iconHtml('lock')}, keine Trocknen-Hinweise). Ohne Haken = ausgepackt, ab heute zählt die Zeit fürs Trocknen.</p>
      <div class="btn-row" data-css="margin:0 0 8px"><button type="button" class="btn sm" data-all="1">Alle anhaken</button>` +
        `<button type="button" class="btn sm" data-all="0">Keine</button></div>
      <div class="card">${list.map((s) => `
      <label class="item" data-css="cursor:pointer"><input type="checkbox" data-seal="${s.id}" checked>${dot(s.color, 'sm', s.color_hex)}
        <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(stockPlaceName(s) || 'ohne Lagerort')}${s.purchase_date ? ` · gekauft ${fmtDate(
          s.purchase_date)}` : ''}</div></span>
      </label>`).join('')}</div>`;
}
/** Save the dialog's checkboxes: shrink-wrapped or unpacked as of today. @param {Spool[]} list @returns {Promise<void|false>} */
async function stockSaveSealMany(list) {
  const boxes = $$('#modal [data-seal]');
  let n = 0;
  if (!await spoolsStill(list)) return false;
  for (const c of /** @type {HTMLInputElement[]} */ (boxes)) {
    await api('PUT', `spools/${c.dataset.seal}`, c.checked ? { sealed: true, unpacked_at: null } : { sealed: false, unpacked_at: today() });
    if (c.checked) n++;
  }
  toast(`${n} eingeschweißt, ${boxes.length - n} ausgepackt`);
  await stockRefresh();
}
/**
 * Many new spools at once: checked = still shrink-wrapped, unchecked = already unpacked (the drying clock starts today)
 * @param {Spool[]} list
 * @returns {void}
 */
function stockShowSealMany(list) {
  formOpenModal({
    title: 'Neue Rollen: noch eingeschweißt?',
    body: stockSealManyBodyHtml(list),
    submitLabel: 'Übernehmen', cancelLabel: 'Abbrechen',
    onSubmit: () => stockSaveSealMany(list),
  });
  $$('#modal [data-all]').forEach((b) => b.addEventListener('click', () => /** @type {HTMLInputElement[]} */ ($$('#modal [data-seal]')).forEach((c) => {
    c.checked = b.dataset.all === '1'; })));
}

/** List of shelf warmers; tapping opens the spool card. @param {AppShelfwarmers} sw @returns {void} */
function stockShowShelf(sw) {
  formOpenModal({
    title: 'Ladenhüter',
    body: `<p class="muted small" data-css="margin-top:0">Angebrochen und seit über ${sw.days} ${plural(sw.days,
        'Tag', 'Tagen')} nicht benutzt${byRole(' (einstellbar unter Einstellungen › Preise für die Berechnung › Trocknen)', '')}.
      Aufbrauchen (z. B. für Testdrucke, Halter, Deckel) oder trocknen und gut verpackt lagern.</p>
      <div class="card">${sw.spools.map((s) => `
      <button type="button" class="item pick" data-shelf="${s.id}">${dot(s.color, 'sm', s.color_hex)}
        <span class="grow"><b>${esc(s.label)}</b><div class="line2">${s.rest != null ? `${fmtNum(s.rest, 0)} g · ` : ''}${esc(s.where)} · ${s.last_use ? `zuletzt benutzt ${fmtDate(
          String(s.last_use).slice(0, 10))}` : 'seit dem Öffnen unbenutzt'} (${s.idle} ${plural(s.idle, 'Tag', 'Tage')})</div></span>
      </button>`).join('')}</div>`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
  });
  $$('#modal [data-shelf]').forEach((b) => b.addEventListener('click', () => {
    const s = state.spools.find((x) => x.id === Number(b.dataset.shelf));
    formModal.close();
    if (s) cardShow(s);
  }));
}

/** Reload master data and stock, keep the scroll position. @returns {Promise<void>} */
async function stockRefresh() {
  const y = window.scrollY;
  await loadSuggest();
  await renderStock();
  window.scrollTo(0, y);
}
/** Sealed: new spool still in its wrap (feature sealed) @param {Spool} s @returns {boolean} */
const stockIsSealed = (s) => s.status === 'new' && !!s.sealed && feat('sealed');
// Empty forecast per spool (feature empty_forecast): { id: { days, per_week_g, date } }, loaded in the background
/** Empty forecast as short text ("tomorrow", "in ~5 days", "about 12.03.2027"). @param {AppForecast} fc @returns {string} */
const stockFcTxt = (fc) => (fc.days <= 0 ? 'jetzt' : fc.days === 1 ? 'morgen' : fc.days <= 13 ? `in ~${fc.days} Tagen` : `etwa ${fmtDate(fc.date)}`);
/** Load the empty forecast per spool into state.forecast (feature empty_forecast); null without the feature or on error. @returns {Promise<void>} */
async function stockLoadForecast() {
  if (!feat('empty_forecast')) { state.forecast = null; return; }
  try { state.forecast = await api('GET', 'forecast'); } catch { state.forecast = null; }
}

/** Varieties below minimum stock, per variety with button „+ Einkaufszettel“. @param {Array<AppSort & { present: number }>} under @returns {void} */
function stockShowUnderMin(under) {
  formOpenModal({
    title: 'Unter Mindestbestand',
    body: `<div class="card">${under.map((u, i) => `
      <div class="item">
        <span class="grow"><b>${esc(u.manufacturer)} ${esc(u.material)} ${esc(u.color)}</b>
          <div class="line2">Da: ${u.present} · Mindestbestand: ${u.min_stock}</div></span>
        <button type="button" class="btn sm" data-shop="${i}">+ Einkaufszettel</button>
      </div>`).join('')}</div>`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen',
    onSubmit() {},
  });
  /** @type {HTMLButtonElement[]} */ ($$('#modal [data-shop]')).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    const u = under[Number(b.dataset.shop)];
    b.textContent = await stockShopMissing(u) ? '✓ drauf' : '✓ genug drauf';
    purchaseUpdateShopBadge();
  }, '…', { staysBlocked: true })));
}

/** Spools of the variety already on the shopping list or on their way (the wish list does not count). @param {AppSort} u @returns {Promise<number>} */
async function stockOrdered(u) {
  const [list, incoming] = await Promise.all([api('GET', 'shopping'), api('GET', 'incoming').catch(() => [])]); // without the goods receipt nothing is on its way
  const lines = [...list.filter((i) => !i.wish), ...incoming.flatMap((x) => x.draft?.items || [])].filter((i) => i.kind === 'spool');
  const key = stockSortKeyOf(u).toLowerCase();
  return lines.filter((i) => stockSortKeyOf(i).toLowerCase() === key).reduce((n, i) => n + Math.max(1, Math.round(Number(i.qty) || 1)), 0);
}
/** Put what is still missing to the minimum onto the list, like the order suggestion. @param {AppSort & { present: number }} u */
async function stockShopMissing(u) {
  const qty = u.min_stock - u.present - await stockOrdered(u);
  if (qty <= 0) return false;
  await api('POST', 'shopping', { kind: 'spool', manufacturer: u.manufacturer, material: u.material, color: u.color, qty });
  return true;
}

/** Spools that should be dried, one per spool with a "dried today" button. @param {Spool[]} list @returns {void} */
function stockShowDrying(list) {
  formOpenModal({
    title: 'Trocknen empfohlen',
    body: `<p class="muted small" data-css="margin-top:0">Feuchteempfindliches Filament (${esc(state.settings.hygroscopic
      || '')}), angebrochen, nicht im Trockenschrank oder ${terms('in einer Mehrfarb-Einheit')} und seit mehr als ${countText(state.settings.drying_weeks || 4,
          0, 'Woche', 'Wochen')} nicht getrocknet.</p>
      <div class="card">${list.map((s) => `
      <div class="item">${dot(s.color, 'sm', s.color_hex)}
        <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(stockPlaceName(s) || 'ohne Lagerort')} · getrocknet: ${s.dried_at ? fmtDate(
          s.dried_at) : 'nie'}</div></span>
        <button type="button" class="btn sm" data-dried="${s.id}">Heute getrocknet</button>
      </div>`).join('')}</div>`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen',
    async onSubmit() { await stockRefresh(); },
  });
  /** @type {HTMLButtonElement[]} */ ($$('#modal [data-dried]')).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    const shown = list.find((s) => String(s.id) === b.dataset.dried);
    if (!await spoolStill(shown, spoolDone({ dried_at: today() }))) return false;
    await api('PUT', `spools/${b.dataset.dried}`, { dried_at: today() });
    b.textContent = '✓';
    b.setAttribute('aria-label', 'Als getrocknet eingetragen');
    return true;
  }, '…', { staysBlocked: true })));
}

/** Display name of a spool: manufacturer material color. @param {Spool} s @returns {string} */
const stockSpoolTitle = (s) => [s.manufacturer, s.material, s.color].filter(Boolean).join(' ');

// Bulk actions (feature bulk_actions): tick spools, a bar with actions appears at the bottom
const stockSel = new Set();
let stockSelMode = false;
/** Is the roll list the page shown (not „Inventur“ or „Lager-Werkzeuge“, whose addresses start the same)? @returns {boolean} */
const stockShown = () => /^#?(stock)?(\?|$)/.test(location.hash);
window.addEventListener('hashchange', () => {
  if (!stockShown() && stockSelMode) {
    stockSelMode = false;
    stockSel.clear();
    stockDrawSelBar();
  }
});
/** Show or update the action bar for the bulk selection, or remove it (outside selection mode). @returns {void} */
function stockDrawSelBar() {
  let bar = $('#sel-bar');
  if (!stockSelMode) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = Object.assign(document.createElement('div'), { id: 'sel-bar', className: 'sel-bar card' });
    document.body.appendChild(bar);
  }
  const n = stockSel.size;
  bar.innerHTML = `<div class="sel-head small"><span><b>${n}</b> ${n === 1
    ? 'Rolle' : 'Rollen'} ausgewählt <button type="button" class="linkbtn" data-sa="all">alle sichtbaren</button> · <button type="button" class="linkbtn" data-sa="none">` +
      `keine</button></span>
    <button type="button" class="btn sm primary" data-sa="end">✕ Auswählen beenden</button></div>
    <div class="btn-row" data-css="flex-wrap:wrap">
      <button type="button" class="btn sm" data-sa="move"${n ? '' : ' disabled'}>${iconHtml('pin')} Umlagern</button>
      <button type="button" class="btn sm" data-sa="dry"${n ? '' : ' disabled'}>${iconHtml('drop')} Heute getrocknet</button>
      ${feat('dryer') ? `<button type="button" class="btn sm" data-sa="dryer"${n ? '' : ' disabled'}>${iconHtml('plug')} In den Trockner</button>` : ''}
      ${feat('airtight') ? `<button type="button" class="btn sm" data-sa="air"${n ? '' : ' disabled'}>${iconHtml('airtight')} Luftdicht</button>` : ''}
      ${ownKindsOn() ? `<button type="button" class="btn sm" data-sa="kind"${n ? '' : ' disabled'}>${iconHtml('labels')} Eigene Art</button>` : ''}
      <button type="button" class="btn sm" data-sa="shop"${n ? '' : ' disabled'}>${iconHtml('purchase')} Einkaufszettel</button>
      <button type="button" class="btn sm danger" data-sa="empty"${n ? '' : ' disabled'}>Verbraucht</button>
    </div>`;
  $$('[data-sa]', bar).forEach((b) => b.addEventListener('click',
    lockedClick(() => stockSelAction(/** @type {Parameters<typeof stockSelAction>[0]} data-sa from the selection bar */ (b.dataset.sa)))));
}
/** "Spool" or "spools" depending on the count. @param {number} n @returns {string} */
const stockSpoolsWord = (n) => (n === 1 ? 'Rolle' : 'Rollen');
/**
 * Bulk change on spools: one request for all (server changes all or nothing), then offer undo
 * @param {Spool[]} list
 * @param {object|function(Spool): object} body change for all or per spool
 * @param {string} msg hint text
 * @returns {Promise<void|false>} false = another device changed a spool and the user did not go on
 */
async function stockBulkUpdate(list, body, msg) {
  if (!await spoolsStill(list)) return false;
  const items = list.map((s) => ({ id: s.id, body: { ...(typeof body === 'function' ? body(s) : body), _undo: true } }));
  const saved = await api('POST', 'spools/bulk', { items });
  stockSel.clear();
  await stockRefresh();
  undoChange(msg, saved.flatMap((/** @type {any} */ row) => row.undo));
}
/**
 * What the chosen place does not allow: too few free places or a material outside its rule. Moving stays possible.
 * @param {Spool[]} chosen
 * @param {string} name storage location
 * @returns {string} plain text, empty if everything fits
 */
function stockMoveWarnText(chosen, name) {
  const place = name && feat('storage_rules') ? locByName(name) : null;
  if (!place) return '';
  const moving = chosen.filter((s) => s.location !== name || s.ams_unit_id), { free } = locUsage(name), { mats } = locationsRules(place);
  const wrong = [...new Set(moving.filter((s) => mats.length && !mats.some((m) => locationsMaterialFits(s.material, m))).map((s) => s.material))];
  const full = free !== null && moving.length > free;
  return [
    full ? `In „${name}“ ist ${free > 0 ? `nur noch Platz für ${free}` : 'kein Platz frei'}, du lagerst ${moving.length} um.` : '',
    wrong.length ? `„${name}“ ist nur für ${mats.join(', ')} gedacht, nicht für ${wrong.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
}
/** Show the hint of the chosen place in the move window. @param {Spool[]} chosen @returns {void} */
function stockMoveWireWarning(chosen) {
  const select = inputEl('#modal select[name=loc]');
  select.addEventListener('change', () => { $('#move-warn').textContent = stockMoveWarnText(chosen, select.value); });
}
/** The same hint in the edit window of a spool, only once its place is changed. @param {Spool} s spool being edited @returns {void} */
function stockEditWireWarning(s) {
  const select = inputEl('#modal select[name=location]');
  if (!select) return;
  select.closest('label').insertAdjacentHTML('afterend', '<p class="small warn-txt field full" id="move-warn" role="alert"></p>');
  select.addEventListener('change', () => { $('#move-warn').textContent = select.value === (s.location || '') ? '' : stockMoveWarnText([s], select.value); });
}
/** Move selected spools to a new storage location (spools in the AMS are taken out). @param {Spool[]} chosen @returns {void} */
function stockSelMove(chosen) {
  formOpenModal({
    title: `${chosen.length} ${stockSpoolsWord(chosen.length)} umlagern`,
    body: `<label class="field full">Neuer Lagerort${locPickWrap(`<select name="loc">${locationOptions('')}</select>`)}</label>
          <p class="small warn-txt" id="move-warn" role="alert"></p>
          <p class="muted small">Rollen ${terms('in einer Mehrfarb-Einheit')} werden dabei herausgenommen.</p>`,
    submitLabel: 'Umlagern',
    onSubmit: (d) => stockBulkUpdate(chosen, { location: d.loc || null }, `${chosen.length} umgelagert`),
  });
  stockMoveWireWarning(chosen);
}
/** Mark selected spools as packed airtight from today (only those where that is possible). @param {Spool[]} chosen @returns {Promise<void>} */
async function stockSelAirtight(chosen) {
  const ok = chosen.filter((s) => stockCanAirtight(s));
  if (!ok.length) { toast('Keine der Rollen kann luftdicht markiert werden (nur angebrochene/ausgepackte, nicht ' + terms('in einer Mehrfarb-Einheit') + ')'); return; }
  await stockBulkUpdate(ok, { airtight_since: today() }, `${ok.length} luftdicht verpackt`);
}
/** one shopping list entry per sort, quantity = number of ticked spools of that sort @param {Spool[]} chosen @returns {Promise<void>} */
async function stockSelShopping(chosen) {
  const sorts = new Map();
  for (const s of chosen) {
    const k = stockSortKeyOf(s);
    if (!sorts.has(k)) sorts.set(k, { s, n: 0 });
    sorts.get(k).n++;
  }
  for (const { s, n } of sorts.values()) await api('POST', 'shopping', { kind: 'spool', manufacturer: s.manufacturer, material: s.material, color: s.color, qty: n });
  toast(`${sorts.size} ${sorts.size === 1 ? 'Sorte' : 'Sorten'} auf den Einkaufszettel`); purchaseUpdateShopBadge();
}
/** Mark selected spools as used up after confirmation. @param {Spool[]} chosen @returns {Promise<void>} */
async function stockSelEmpty(chosen) {
  if (!confirm(`${chosen.length} ${stockSpoolsWord(chosen.length)} als verbraucht markieren?`)) return;
  await stockBulkUpdate(chosen, { status: 'empty' }, `${chosen.length} als verbraucht markiert`);
}
const STOCK_SEL_ACTIONS = {
  move: stockSelMove,
  dry: (chosen) => stockBulkUpdate(chosen, { dried_at: today() }, `${chosen.length} als getrocknet markiert`),
  dryer: (chosen) => { stockToolDryerDialog(chosen); },
  air: stockSelAirtight,
  /** Own kind for the chosen spools. */
  kind: (chosen) => { ownKindsBulk(chosen); },
  shop: stockSelShopping,
  empty: stockSelEmpty,
};
/** Button in the selection bar. @param {'all'|'none'|'end'|'move'|'dry'|'dryer'|'air'|'kind'|'shop'|'empty'} a @returns {Promise<void>} */
async function stockSelAction(a) {
  if (a === 'all') {
    $$('#stock-list [data-sel]').forEach((c) => stockSel.add(Number(c.dataset.sel)));
    listDraw();
    return;
  }
  if (a === 'none') {
    stockSel.clear();
    listDraw();
    return;
  }
  if (a === 'end') {
    stockSelMode = false;
    stockSel.clear();
    listDraw();
    return;
  }
  const handler = STOCK_SEL_ACTIONS[a];
  if (!handler) return;
  const chosen = state.spools.filter((s) => stockSel.has(s.id));
  try { await handler(chosen); } catch (e) { fail(e); }
}
