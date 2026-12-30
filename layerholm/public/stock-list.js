'use strict';
/*
 * Layerholm – stock list: material traits (CF, matte, silk …), search and filters, grouping by material and
 * sort, rendering of the groups and clicks in the list.
 */
// Prefix: list (stock list) – global names in this file are named list… or LIST_… (tools/global-names.mjs checks this)

let listAllEmpty = false; // the show-older-used-up-spools option was tapped (applies until reload)
// Material traits (feature material_traits): detected from material, color, manufacturer and note – no dedicated field needed
/** @type {Array<[string, string, RegExp]>} [key, label, pattern] */
const LIST_SPOOL_TRAITS = [
  ['cf', 'Carbon (CF)', /(^|[^a-z])cf([^a-z]|$)|carbon|kohlefaser/i],
  ['gf', 'Glasfaser (GF)', /(^|[^a-z])gf([^a-z]|$)|glass ?fib|glasfaser/i],
  ['matt', 'Matt', /(^|[^a-z])matte?([^a-z]|$)/i],
  ['silk', 'Seide / Silk', /silk|seide/i],
  ['hs', 'Schnell (HS/HF)', /(^|[^a-z])(hs|hf)([^a-z]|$)|high.?speed|hyper|rapid/i],
  ['glow', 'Leuchtend', /glow|leucht|nachleucht/i],
  ['clear', 'Transparent', /transpar|translu|klar|clear/i],
  ['multi', 'Mehrfarbig', /rainbow|regenbogen|dual.?colou?r|tri.?colou?r|multi.?colou?r|gradient|farbverlauf/i],
  ['d285', '2,85 mm', /2[,.]85|3[,.]0 ?mm/i],
];
/** Text searched for material traits (material, color, manufacturer, note). @param {Spool} s @returns {string} */
const listSpoolTraitText = (s) => [s.material, s.color, s.manufacturer, s.notes].filter(Boolean).join(' ');
/**
 * TPU hardness (Shore): "TPU 95A", "TPE 85A", "Shore 64D"
 * @param {Spool} s
 * @returns {string|null} z. B. „95A“
 */
const listSpoolShore = (s) => {
  const m = listSpoolTraitText(s).match(/(?:shore\s*)?(\d{2})\s?([AD])(?![a-z])/i);
  return m && /tpu|tpe|flex|shore/i.test(listSpoolTraitText(s)) ?
  `${m[1]}${m[
  2].toUpperCase()}` : null; };
/** Detected traits of the spool (keys from LIST_SPOOL_TRAITS, plus "shore:95A"). @param {Spool} s @returns {string[]} */
function listSpoolTraits(s) {
  const t = listSpoolTraitText(s), out = LIST_SPOOL_TRAITS.filter(([, , re]) => re.test(t)).map(([k]) => k);
  const sh = listSpoolShore(s); if (sh) out.push(`shore:${sh}`);
  return out;
}
/** Is the material_traits feature on (without feat(): yes)? @returns {boolean} */
const listTraitsOn = () => feat('material_traits');
/** Display name of a trait key. @param {string} k @returns {string} */
const listTraitLabel = (k) => (k.startsWith('shore:') ? `TPU ${k.slice(6)}` : (LIST_SPOOL_TRAITS.find((x) => x[0] === k) || [k, k])[1]);
/**
 * Storage location filter: '' = all, '__none' = no location, '__ams' = in the AMS, 'ams:<id>' = a specific AMS, otherwise location including sub-locations
 * @param {Spool} s
 * @param {string} loc filter value
 * @param {Set<string>|null} locSet place including sub-places (locDescendants)
 * @returns {boolean}
 */
function listLocationMatch(s, loc, locSet) {
  if (!loc) return true;
  if (loc === '__none') return !s.location;
  if (loc === '__ams') return !!s.ams_unit_id;
  if (loc.startsWith('ams:')) return s.ams_unit_id === Number(loc.slice(4));
  return !s.ams_unit_id && locSet.has(s.location);
}
/** A search for a spool number as the labels print it: "255", "#255", with the label's word before it or not. */
const LIST_NUMBER_QUERY = /^(?:(\p{L}+)\s*)?#?\s*(\d+)$/u;
/** The words the labels print before a number: before the spool number, before the lid number. */
const LIST_NUMBER_WORDS = { id: 'Rolle', cap_no: 'Deckel' };
/**
 * Is this the spool with exactly the number that was searched?
 * @param {Spool} s
 * @param {string} q search in lower case
 * @returns {boolean}
 */
function listNumberMatch(s, q) {
  const [, word, digits] = LIST_NUMBER_QUERY.exec(q) || [];
  return !!digits && Object.entries(LIST_NUMBER_WORDS).some(([field, label]) => (!word || word === label.toLowerCase()) && Number(s[field]) === Number(digits));
}
/**
 * The spools with the searched number, above the groups and each with its sort.
 * @param {Spool[]} spools
 * @returns {string} HTML
 */
const listNumberHtml = (spools) => (spools.length ? `<div class="section-title"><span>Gesuchte Nummer</span></div><div class="card">${
  spools.map((s) => `<div class="muted small" data-css="padding:8px 12px 0"><b>${esc(stockSpoolTitle(s))}</b></div>${spoolRowHtml(s)}`).join('')}</div>` : '');
/**
 * Does the spool contain all search words? The same search as in every list of spools (spool-picker.js), here also in shop, note and extra fields.
 * @param {Spool} s
 * @param {string} q search in lower case
 * @returns {boolean}
 */
function listSearchMatch(s, q) {
  return !q || spoolPickHit(s, q, s.shop, s.notes, xfText('spool', s.extra));
}
/**
 * Spools after the filters above (status, material, trait, storage location, search)
 * @param {string} q search in lower case
 * @returns {Spool[]}
 */
function listFilteredSpools(q) {
  const loc = stockUi.loc;
  const locSet = loc && !loc.startsWith('__') && !loc.startsWith('ams:') ? locDescendants(loc) : null;
  return state.spools.filter((s) => stockStatusMatch(s, stockUi.status)
    && (!stockUi.mat || s.material === stockUi.mat)
    && (!stockUi.trait || !listTraitsOn() || listSpoolTraits(s).includes(stockUi.trait))
    && (!stockUi.prof || !!profGap(stockSortInfo(s)))
    && (!stockUi.kind || String(s.custom_kind) === stockUi.kind)
    && listLocationMatch(s, loc, locSet)
    && listSearchMatch(s, q));
}
/** Hint for an empty result list or empty stock, for admins with a sample data button. @param {HTMLElement} box @returns {void} */
function listDrawEmpty(box) {
  // completely empty stock: admins can try it out with sample data first (can be removed cleanly later)
  const tryDemo = !state.spools.length && me && me.role === 'admin';
  const where = byRole('legst du unter Einstellungen › Lager an', 'legt ein Admin unter Einstellungen › Lager an');
  const firstItem = state.spools.length || viewerOnly() ? '' : `<div id="stock-first-block"><p>So fängst du an:</p><div class="btn-row" data-css="justify-content:center">
      <button type="button" class="btn primary" id="stock-first">+ Erste Rolle anlegen</button>${
        routeOff('goods-receipt') ? '' : '<a class="btn" href="#goods-receipt">Ware einbuchen (mehrere Rollen)</a>'}</div>
      <p class="muted small">Lagerorte (Regal, Box …) ${where}, sobald du sie brauchst.</p></div>`;
  box.innerHTML = `<div class="empty">${state.spools.length ? 'Nichts gefunden.' : '<b>Dein Lager ist noch leer.</b>'}
      ${firstItem}${tryDemo ? `<p class="muted small">Zum Ausprobieren legt die App erfundene Drucker (Attrappen), Rollen, Drucke, Projekte und Wünsche an.
        Du entfernst sie mit einem Klick unter
        <a href="#settings?g=backup&amp;f=demo-settings">Einstellungen › Datensicherung &amp; Export</a>.</p>
      <button type="button" class="btn" id="stock-demo">${iconHtml('flask')} Beispieldaten laden</button>` : ''}</div>`;
  $('#stock-first', box)?.addEventListener('click', () => $('#add-single')?.click());
  $('#stock-demo', box)?.addEventListener('click', (e) => demoSeed(/** @type {HTMLButtonElement} */ (e.target)));
}
/**
 * Used-up spools accumulate over the years: show only the newest first (all expanded would be thousands of rows)
 * @param {Spool[]} list
 * @param {string} q search
 * @returns {{ list: Spool[], hiddenEmpty: number }}
 */
function listLimitEmpty(list, q) {
  if (stockUi.status !== 'empty' || listAllEmpty || q || list.length <= STOCK_EMPTY_PAGE) return { list, hiddenEmpty: 0 };
  const newest = [...list].sort((a, b) => (b.emptied_at || '').localeCompare(a.emptied_at || '') || b.id - a.id).slice(0, STOCK_EMPTY_PAGE);
  return { list: newest, hiddenEmpty: list.length - STOCK_EMPTY_PAGE };
}
/**
 * Count stock once per sort (instead of going through all spools for each group); samples separately
 * @returns {Map<string, number>} key: sample (0/1) + sort
 */
function listStockCounts() {
  const presentCount = new Map();
  for (const x of state.spools) {
    if (x.status === 'empty') continue;
    const k = `${x.is_sample ? 1 : 0}\u0001${stockSortKeyOf(x)}`;
    presentCount.set(k, (presentCount.get(k) || 0) + 1);
  }
  return presentCount;
}
// Structure: one section per material, in it one group per manufacturer + color. Samples get their own
// section at the end (￿ sorts after all material names).
const LIST_SAMPLES = '￿Proben';
/** Section of a spool in the stock list: material, samples collected in LIST_SAMPLES. @param {Spool} s @returns {string} */
const listSectionOf = (s) => (s.is_sample ? LIST_SAMPLES : s.material);
/** Group within the section: manufacturer + color (samples: + material). @param {Spool} s @returns {string} */
const listGroupKeyOf = (s) => (s.is_sample ? `${s.manufacturer}\u0001${s.material}\u0001${s.color || ''}` : `${s.manufacturer}\u0001${s.color || ''}`);
/** Unique group identifier (section + group), e.g. for the expand/collapse state. @param {Spool} s @returns {string} */
const listGroupIdOf = (s) => `${listSectionOf(s)}\u0001${listGroupKeyOf(s)}`;
/** Arrange spools by section and group. @param {Spool[]} list @returns {Map<string, Map<string, Spool[]>>} */
function listGroupSpools(list) {
  const byMat = new Map();
  for (const s of list) {
    if (!byMat.has(listSectionOf(s))) byMat.set(listSectionOf(s), new Map());
    const m = byMat.get(listSectionOf(s));
    if (!m.has(listGroupKeyOf(s))) m.set(listGroupKeyOf(s), []);
    m.get(listGroupKeyOf(s)).push(s);
  }
  return byMat;
}
/**
 * Order within a group: status (opened first), then least remaining first, then older purchase date.
 * @param {Spool} a
 * @param {Spool} b
 * @returns {number}
 */
const listSpoolOrder = (a, b) => SPOOL_STATUS_ORDER[a.status] - SPOOL_STATUS_ORDER[b.status]
  || ((a.remaining_g ?? 1e9) - (b.remaining_g ?? 1e9))
  || (a.purchase_date || '').localeCompare(b.purchase_date || '');
/**
 * Counter on the right: total in stock (samples: samples of this sort) – when a search or filter shows only part of it, "here von total"
 * @param {Spool[]} spools
 * @param {boolean} isP sample section
 * @param {AppSort|null} so
 * @param {AppStockCtx} ctx
 * @returns {string} HTML
 */
function listGroupCountHtml(spools, isP, so, ctx) {
  const first = spools[0];
  const present = ctx.presentCount.get(`${isP ? 1 : 0}\u0001${stockSortKeyOf(first)}`) || 0;
  // a hit by number stands above the groups and still belongs to its sort
  const here = [...spools, ...ctx.exact.filter((x) => listGroupIdOf(x) === listGroupIdOf(first))].filter((x) => x.status !== 'empty').length;
  const showHere = ctx.filtered && stockUi.status !== 'empty' && here !== present;
  return `<span class="count-wrap"><span class="count ${isP ? 'amp-ok' : stockTrafficLightClass(present, so)}" title="${
    showHere ? `${here} hier · ` : ''}${present} ${isP ? 'Proben' : 'im Lager'}${
    !isP
    && so && so.min_stock != null ? ` · Mindestbestand ${so.min_stock}` : ''}">${showHere ? here : present}</span>${
    showHere ? `<small class="muted">von ${present}</small>` : ''}</span>`;
}
/**
 * Marker ⚖ in the header row of a sort if one of its spools should be weighed (empty according to the app, printer kept pulling).
 * @param {Spool[]} spools
 * @returns {string} HTML
 */
const listWeighHtml = (spools) => (spools.some((x) => Number(x.weigh_g) > 0 && x.status !== 'empty')
  ? ' <span title="Rolle wiegen: Bestand stimmt nicht" role="img" aria-label="Rolle wiegen: Bestand stimmt nicht">' + iconHtml('balance') + '</span>' : '');
/**
 * one group (manufacturer + color) with a header row; expanded with all spools
 * @param {Spool[]} spools
 * @param {boolean} isP sample section
 * @param {AppStockCtx} ctx
 * @returns {string} HTML
 */
function listGroupHtml(spools, isP, ctx) {
  spools.sort(listSpoolOrder);
  const { first, hex, gid, isOpen, so, wet, sub, rests, title } = listAppGroupInfo(spools, isP, ctx);
  return `
        <div class="card group">
          <button class="group-head" data-gid="${esc(gid)}" aria-expanded="${isOpen}">
            ${dot(first.color, '', hex)}
            <span class="grow"><div class="name">${esc(title)}${wet ? ' <span title="sollte getrocknet werden" role="img" aria-label="sollte getrocknet werden">' +
            iconHtml('drop') + '</span>' : ''}${listWeighHtml(spools)}${
              profGapHtml(so)}${so
              && (so.nozzle_temp || so.studio_profile || so.notes) ? ' <span class="muted small" title="Steckbrief vorhanden" role="img" aria-label="Steckbrief vorhanden">' +
            iconHtml('clipboard') + '</span>' : ''}</div>
              <div class="sub">${esc(sub)}</div>${rests.length
                ? stockRemainingBar(rests[0], true) : ''}</span>
            ${listGroupCountHtml(spools, isP, so, ctx)}
          </button>
          ${isOpen ? `<div class="items">
            <div class="group-tools">
              <button class="linkbtn" data-gsort="${esc(gid)}">${iconHtml('clipboard')} Steckbrief & Mindestbestand</button>
              <button class="linkbtn" data-gshop="${esc(gid)}">${iconHtml('purchase')} Auf Einkaufszettel</button>
            </div>
            ${spools.map(spoolRowHtml).join('')}</div>` : ''}
        </div>`;
}
/**
 * Header data of a variety group in the stock: title, subline (manufacturer, opened, places), state.
 * @param {Spool[]} spools  already sorted
 * @param {boolean} isP  grouping by manufacturer (title = material + color)
 * @param {AppStockCtx} ctx
 * @returns {{ first: Spool, hex: string|undefined, gid: string, isOpen: boolean, so: AppSort|null, wet: boolean, sub: string, rests: AppRestInfo[], title: string }}
 */
function listAppGroupInfo(spools, isP, ctx) {
  const first = spools[0];
  const hex = (spools.find((s) => s.color_hex) || {}).color_hex;
  const opened = spools.filter((s) => s.status === 'opened').length;
  const locs = [...new Set(spools.map((s) => stockPlaceName(s)).filter(Boolean))].sort(sortAZ);
  const gid = listGroupIdOf(first);
  const isOpen = ctx.autoOpen || stockSelMode || !!stockUi.open[gid];
  const so = stockSortInfo(first);
  const wet = spools.some(stockNeedsDrying);
  const sub = [first.manufacturer, opened && stockUi.status !== 'opened' ? `${opened} angebrochen` : '', locs.map(locPath).join(', ')].filter(Boolean).join(' · ');
  const rests = spools.map(stockRemainingInfo).filter(Boolean).sort((a, b) => a.pct - b.pct);
  const title = isP ? [first.material, first.color].filter(Boolean).join(' ') : first.color || 'ohne Farbe';
  return { first, hex, gid, isOpen, so, wet, sub, rests, title };
}
/**
 * Section (material or samples) with heading and its groups, sorted by color
 * @param {string} mat material or LIST_SAMPLES
 * @param {Map<string, Spool[]>} groups
 * @param {AppStockCtx} ctx
 * @returns {string} HTML
 */
function listSectionHtml(mat, groups, ctx) {
  const n = [...groups.values()].flat().length;
  const isP = mat === LIST_SAMPLES;
  const countLabel = stockUi.status === 'empty' ? 'verbraucht' : '';
  const sortText = (spools) => (isP ? `${spools[0].material} ${spools[0].color}` : spools[0].color);
  const sorted = [...groups.entries()].sort((a, b) => sortAZ(sortText(a[1]), sortText(b[1])));
  return `<div class="section-title"><span>${isP ? 'Proben' : esc(mat)}</span><span>${n} ${isP ? (n === 1 ? 'Probe' : 'Proben') : n === 1 ? 'Rolle' : 'Rollen'}${countLabel ? ' ' +
    countLabel : ''}</span></div>`
    + sorted.map(([, spools]) => listGroupHtml(spools, isP, ctx)).join('');
}
/**
 * A click on a spool in selection mode ticks it, otherwise it opens the respective action
 * @param {HTMLElement} box stock list
 * @param {HTMLElement} b tapped button with data-act/data-id
 * @returns {Promise<void>|void}
 */
function listRowAction(box, b) {
  if (stockSelMode && b.dataset.act === 'card') {
    const c = inputEl(`[data-sel="${b.dataset.id}"]`, box);
    if (c) { c.checked = !c.checked; c.dispatchEvent(new Event('change')); }
    return;
  }
  return spoolAction(Number(b.dataset.id), b.dataset.act);
}
/**
 * Wire up the stock list: expand/collapse groups, profile, shopping list, selection and spool actions.
 * @param {HTMLElement} box
 * @param {Spool[]} list spools shown
 * @param {boolean} autoOpen groups are expanded automatically
 * @returns {void}
 */
function listWire(box, list, autoOpen) {
  $('#stock-all-empty')?.addEventListener('click', () => { listAllEmpty = true; listDraw(); });
  const groupFirst = (gid) => list.find((s) => listGroupIdOf(s) === gid);
  $$('.group-head', box).forEach((b) => b.addEventListener('click', () => {
    if (autoOpen) return;
    const gid = b.dataset.gid;
    if (stockUi.open[gid]) delete stockUi.open[gid]; else stockUi.open[gid] = true;
    store.set('stockUi', stockUi);
    listDraw();
  }));
  $$('[data-gsort]', box).forEach((b) => b.addEventListener('click', () => varietyEdit(groupFirst(b.dataset.gsort))));
  $$('[data-gshop]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const s = groupFirst(b.dataset.gshop);
    try { await api('POST', 'shopping', { kind: 'spool', manufacturer: s.manufacturer, material: s.material, color: s.color, qty: 1 }); toast('Auf den Einkaufszettel gesetzt');
      purchaseUpdateShopBadge(); } catch (e) { fail(e); }
  })));
  /** @type {HTMLInputElement[]} */ ($$('[data-sel]', box)).forEach((c) => c.addEventListener('change', () => { const id = Number(c.dataset.sel); if (c.checked) stockSel.add(id);
    else stockSel.delete(id); c.closest('.item').classList.toggle('sel', c.checked); stockDrawSelBar(); }));
  // stopPropagation: buttons in the row (remaining, drying) should not additionally open the spool card
  $$('[data-act]', box).forEach((b) => b.addEventListener('click', lockedClick((e) => {
    e.stopPropagation();
    return listRowAction(box, b);
  })));
}
/** Redraw the spool list of the stock page according to the current filters (stockUi). @returns {void} */
function listDraw() {
  if (!location.hash.startsWith('#stock') && stockSelMode) { stockSelMode = false; stockSel.clear(); }
  stockDrawSelBar();
  const q = stockUi.q.trim().toLowerCase();
  const box = $('#stock-list');
  const filtered = listFilteredSpools(q);
  if (!filtered.length) { listDrawEmpty(box); return; }
  const exact = filtered.filter((s) => listNumberMatch(s, q));
  const { list, hiddenEmpty } = listLimitEmpty(filtered.filter((s) => !exact.includes(s)), q);
  const ctx = { presentCount: listStockCounts(), autoOpen: stockUi.status === 'opened' || stockUi.status === 'empty', filtered: stockFilterActive(), exact };
  let html = hiddenEmpty ? `<div class="muted small">Die neuesten ${list.length} von ${list.length + hiddenEmpty} verbrauchten Rollen. Ältere zeigt der Knopf unten.</div>` : '';
  html += listNumberHtml(exact);
  html += [...listGroupSpools(list).entries()].sort((a, b) => sortAZ(a[0], b[0])).map(([mat, groups]) => listSectionHtml(mat, groups, ctx)).join('');
  if (hiddenEmpty) html += `<button type="button" class="btn block" id="stock-all-empty">Ältere verbrauchte Rollen zeigen (${hiddenEmpty} weitere)</button>`;
  box.innerHTML = html;
  listWire(box, filtered, ctx.autoOpen);
}
