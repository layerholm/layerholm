'use strict';
/*
 * Layerholm – "Other costs" page: all expenses except filament, by category, year or group (e.g. per printer),
 * in the selected period (period.js, default: all – items without a date appear only under "all").
 */
// Prefix: costs – global names in this file start with costs… or COSTS_… (tools/global-names.mjs checks this)

/* ---------- View: other costs ---------- */
const costsUi = store.get('costsUi', { cat: '', q: '', open: {} });
if (!costsUi.open) costsUi.open = {};

// Categories with individual parts can be grouped differently: [mode, label]
const COSTS_GROUPS = {
  Filament: [['order', 'Nach Bestellung'], ['maker', 'Nach Hersteller'], ['sort', 'Nach Filament']],
  'Düsen & Hotends': [['order', 'Nach Bestellung'], ['maker', 'Nach Hersteller'], ['sort', 'Nach Typ']],
};
/**
 * Filter per printer: expenses, build plates, maintenance and hotends with an assignment; filament and shipping belong to no printer
 * @param {AppCostEntry[]} all all items from /api/costs
 * @returns {AppCostEntry[]} hotend orders with only the matching individual parts
 */
function costsEntriesForPrinter(all) {
  if (!costsUi.pr) return all;
  const prMatch = (id) => (costsUi.pr === 'none' ? !id : String(id) === String(costsUi.pr));
  return all.flatMap((e) => {
    const share = e.amount_shares;
    if (share && costsUi.pr !== 'none') return share[costsUi.pr] === undefined ? [] : [{ ...e, amount: share[costsUi.pr] }];
    if (['expense', 'plate', 'maint'].includes(e.kind)) return prMatch(e.printer_id) ? [e] : [];
    if (e.kind !== 'hotends') return costsUi.pr === 'none' ? [e] : [];
    const ch = e.children.filter((c) => prMatch(c.printer_id));
    return ch.length ? [{ ...e, children: ch, amount: ch.reduce((s, c) => s + c.price, 0) }] : [];
  });
}
/**
 * Grouping of the selected category; categories without individual parts are always by order.
 * @returns {string} 'order', 'maker' or 'sort'
 */
const costsGroupMode = () => (COSTS_GROUPS[costsUi.cat] ? costsUi.group[costsUi.cat] || 'order' : 'order');
/**
 * Split the search text into words (all must occur).
 * @param {string} q search text, already lower case
 * @returns {string[]}
 */
const costsWords = (q) => q.split(/\s+/);
/**
 * Price of an individual part, followed by the higher list price struck through.
 * @param {AppCostItem} c
 * @returns {string} HTML
 */
const costsListPriceHtml = (c) => `${fmtPaid(c.price)}${c.list_price && c.list_price > c.price + PRICE_EPSILON ? ` <s class="muted">${fmtEur(c.list_price)}</s>` : ''}`;
/**
 * Expands or collapses a row, remembers the state and redraws the list.
 * @param {string} key key from costsKeyOf or the group
 * @param {AppCostsCtx} ctx
 * @returns {void}
 */
function costsToggleOpen(key, ctx) {
  if (costsUi.open[key]) delete costsUi.open[key]; else costsUi.open[key] = true;
  store.set('costsUi', costsUi);
  costsDrawList(ctx);
}
/** Draws the grouping buttons; only categories with individual parts have any. @param {AppCostsCtx} ctx @returns {void} */
function costsDrawGroupChips(ctx) {
  const box = $('#k-group');
  const opts = COSTS_GROUPS[costsUi.cat];
  box.hidden = !opts;
  if (!opts) return;
  box.innerHTML = opts.map(([v, l]) => `<button class="chip${costsGroupMode() === v ? ' on' : ''}" data-g="${v}">${l}</button>`).join('');
  $$('[data-g]', box).forEach((b) => b.addEventListener('click', () => {
    costsUi.group[costsUi.cat] = b.dataset.g; store.set('costsUi', costsUi);
    costsDrawGroupChips(ctx); costsDrawList(ctx);
  }));
}
/**
 * Combine individual parts (spools/hotends) across all orders by manufacturer or type/kind
 * @param {AppCostEntry[]} list already filtered by category
 * @param {string} gm 'maker' or 'sort'
 * @param {string} q search text (lower case), empty = everything
 * @returns {AppCostsGroup[]} most expensive group first
 */
function costsGroupedRows(list, gm, q) {
  const field = gm === 'maker' ? 'manufacturer' : 'sort';
  const groups = new Map();
  const childMatches = (c, e) => !q || costsWords(q).every((w) => [c.label, c.shop, e.shop, e.description].join(' ').toLowerCase().includes(w));
  for (const e of list.filter((x) => x.category === costsUi.cat && x.children)) {
    costsAppGroupCostChildren(groups, e.children.filter((x) => childMatches(x, e)), field);
  }
  return [...groups.entries()].map(([name, items]) => ({ name, items, sum: items.reduce((s, c) => s + c.price, 0) }))
    .sort((a, b) => b.sum - a.sum);
}
/**
 * Sort the individual items of an order by manufacturer or variety.
 * @param {Map<string, AppCostItem[]>} groups  is extended
 * @param {AppCostItem[]} children
 * @param {'manufacturer'|'sort'} field
 * @returns {void}
 */
function costsAppGroupCostChildren(groups, children, field) {
  for (const c of children) {
    const name = c[field] || 'Ohne Angabe';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(c);
  }
}
/**
 * A group as an expandable row, expanded with its individual parts (newest first).
 * @param {AppCostsGroup} g
 * @param {string} gm 'maker' or 'sort'
 * @returns {string} HTML
 */
function costsGroupHtml(g, gm) {
  const k = `g:${costsUi.cat}:${gm}:${g.name}`;
  const open = !!costsUi.open[k];
  const items = g.items.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const unit = costsUi.cat === 'Filament' ? (g.items.length === 1 ? 'Rolle' : 'Rollen') : 'Stück';
  // grouped by filament, the kind is already in the heading → in the rows only the color
  const label = (c) => (gm === 'maker' || costsUi.cat !== 'Filament' ? c.label : [c.color || c.label].join(''));
  return `
          <div class="item" data-gk="${esc(k)}" ${PRESSABLE} data-css="cursor:pointer">
            <span class="chev${open ? ' open' : ''}">›</span>
            <span class="grow">
              <div class="line1"><b>${esc(g.name)}</b></div>
              <div class="line2">${g.items.length} ${unit}${Number.isNaN(g.sum) ? '' : ` · Ø ${fmtEur(g.sum / g.items.length)}`}</div>
            </span>
            <span class="price">${fmtPaid(g.sum)}</span>
          </div>
          ${open ? `<div class="sub-items">${items.map((c) => `
            <div class="sub-item">${c.color !== undefined ? spoolDot(c, 'sm') : ''}
              <span class="grow">${esc(label(c))} ${c.status === 'empty' ? '<span class="pill">leer</span>' : ''}
                <div class="line2">${esc([fmtDate(c.date), c.shop].filter(Boolean).join(' · '))}</div></span>
              <span class="price small">${costsListPriceHtml(c)}</span>
            </div>`).join('')}</div>` : ''}`;
}
/**
 * Draws the grouped list in #exp-list and attaches the expanding.
 * @param {AppCostEntry[]} list
 * @param {string} gm 'maker' or 'sort'
 * @param {string} q search text (lower case)
 * @param {AppCostsCtx} ctx
 * @returns {void}
 */
function costsDrawGrouped(list, gm, q, ctx) {
  const arr = costsGroupedRows(list, gm, q);
  $('#exp-list').innerHTML = arr.length ? `
        <div class="section-title"><span>${arr.length} ${plural(arr.length,
            'Gruppe', 'Gruppen')}</span><span>${arr.reduce((s, g) => s + g.items.length, 0)} Stück${arr.some((g) => Number.isNaN(g.sum)) ? '' :
               ` · ${fmtEur(arr.reduce((s, g) => s + g.sum,
          0))}`}</span></div>
        <div class="card">${arr.map((g) => costsGroupHtml(g, gm)).join('')}</div>` : costsEmptyHtml();
  $$('[data-gk]', view).forEach((row) => row.addEventListener('click', () => costsToggleOpen(row.dataset.gk, ctx)));
}
/** Unique key of an item under which the expanded state is remembered. @param {AppCostEntry} e @returns {string} */
const costsKeyOf = (e) => `${e.kind}:${e.purchase_id ?? e.id ?? e.description}:${e.date}`;
/**
 * An item as a row; orders with individual parts can be expanded.
 * @param {AppCostEntry} e
 * @param {AppCostsCtx} ctx needs today, prs and drawingName
 * @returns {string} HTML
 */
function costsEntryHtml(e, ctx) {
  const k = costsKeyOf(e);
  const open = !!costsUi.open[k];
  const warr = e.warranty_until ? ` · <span class="${e.warranty_until < ctx.today ? 'muted' : 'ok-txt'}">Garantie bis ${fmtDate(e.warranty_until)}</span>` : '';
  const flag = e.counts_for_print ? ' · <span title="zählt zu den Druckkosten" role="img" aria-label="zählt zu den Druckkosten">' + iconHtml('printer') + '</span>' : '';
  const printer = e.printer_id && ctx.prs.length > 1 && !costsUi.pr ? `${iconHtml('printer')} ${esc(ctx.prName(e.printer_id))}` : '';
  return `
        <div class="item" data-entrykey="${esc(k)}" data-kind="${e.kind}" data-id="${e.id ?? ''}" ${PRESSABLE} data-css="cursor:pointer">
          <span class="chev${open ? ' open' : ''}"${e.children ? '' : ' data-css="visibility:hidden" aria-hidden="true"'}>›</span>
          <span class="grow">
            <div class="line1"><b>${esc(e.description)}</b></div>
            <div class="line2">${[fmtDate(e.date), costsUi.cat ? '' : e.category, e.children ? '' : e.shop, e.order_no].filter(Boolean).map(esc).concat(
              printer || []).join(' · ')}${warr}${flag}</div>
          </span>
          <span class="price">${fmtPaid(e.amount)}</span>
        </div>
        ${e.children && open ? `<div class="sub-items">${e.children.map((c) => `
          <div class="sub-item">${c.color !== undefined ? spoolDot(c, 'sm') : ''}
            <span class="grow">${esc(c.label)} ${c.status ? pill(c.status, { ...SPOOL_STATUS, ...HOTEND_STATUS }) : ''}</span>
            <span class="price small">${costsListPriceHtml(c)}</span>
          </div>`).join('')}</div>` : ''}`;
}
/**
 * Expenses: expand (orders with individual parts) or edit (own costs)
 * @param {HTMLElement} row clicked row (data-kind, data-id, data-entrykey)
 * @param {AppCostsCtx} ctx
 * @returns {Promise<void>}
 */
async function costsOpenEntry(row, ctx) {
  if (row.dataset.kind !== 'expense') { costsToggleOpen(row.dataset.entrykey, ctx); return; }
  try {
    const rec = await api('GET', `expenses/${row.dataset.id}`);
    formEditRecord('expenses', rec, ctx.after);
  } catch (e) { fail(e); }
}
/** How many items the list by year shows, and for which filter. */
const costsShown = { filter: '', n: 0 }; // n is set with the first filter (pages.js loads after this file)
/**
 * The items to show now: a portion, more on each tap. Another filter or period starts over.
 * @param {AppCostEntry[]} list all items of the filter
 * @returns {Set<AppCostEntry>}
 */
function costsPortion(list) {
  const filter = JSON.stringify([costsUi.cat, costsUi.pr, costsUi.q, periodChosen('all')]);
  if (filter !== costsShown.filter) Object.assign(costsShown, { filter, n: PAGES_PAGE_SIZE });
  return new Set(list.slice(0, costsShown.n));
}
/** The button for the next portion; empty when all are shown. @param {number} shown @param {number} all @returns {string} HTML */
const costsMoreHtml = (shown, all) => (shown < all ? `<button type="button" class="btn block" id="k-more">Weitere Posten laden (${shown} von ${all})</button>` : '');
/** Draw the next portion below the ones shown. @param {AppCostsCtx} ctx @returns {void} */
function costsWireMore(ctx) {
  $('#k-more')?.addEventListener('click', () => { costsShown.n += PAGES_PAGE_SIZE; costsDrawList(ctx); });
}
/** Draws the items by year, with count and total per year. @param {AppCostEntry[]} list @param {AppCostsCtx} ctx @param {boolean} deep @returns {void} */
function costsDrawByYear(list, ctx, deep) {
  const byYear = new Map();
  for (const e of list) {
    const y = (e.date || '').slice(0, 4) || '–';
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(e);
  }
  ctx.today = today();
  const portion = costsPortion([...byYear.values()].flat());
  const rows = new Map();
  for (const [y, items] of byYear) if (items.some((e) => portion.has(e))) rows.set(y, items.filter((e) => portion.has(e)));
  $('#exp-list').innerHTML = list.length ? [...byYear.entries()].filter(([y]) => rows.has(y)).map(([y, items]) => `
      <div class="section-title"><span>${esc(y)}</span><span>${items.length} Posten${items.some((e) => e.amount === undefined) ? '' :
         ` · ${fmtEur(items.reduce((s, e) => s + e.amount, 0))}`}</span></div>
      <div class="card"><template data-rows="${esc(y)}"></template></div>`).join('') + costsMoreHtml(portion.size, list.length)
    : costsEmptyHtml();
  costsWireMore(ctx);
  /** Clicks of the rows just drawn. */
  const wire = (scope) => $$('[data-entrykey]', scope).forEach((row) => row.addEventListener('click', () => costsOpenEntry(row, ctx)));
  pagesDrawRows({ box: $('#exp-list'), lists: rows, row: (e) => costsEntryHtml(e, ctx), wire }, deep);
}
/** List by category and search; grouped (manufacturer/kind) or by year @param {AppCostsCtx} ctx @returns {void} */
function costsDrawList(ctx) {
  const deep = ctx.deep ?? pagesKeepScroll(); // the first draw asked before the page was replaced
  ctx.deep = undefined;
  const q = costsUi.q.trim().toLowerCase();
  const haystack = (e) => [e.description, e.shop, e.notes, e.category, e.order_no, ...(e.children || []).map((c) => c.label)].join(' ').toLowerCase();
  const list = ctx.entries.filter((e) => (!costsUi.cat || e.category === costsUi.cat)
    && (!q || costsWords(q).every((w) => haystack(e).includes(w))));
  const gm = costsGroupMode();
  if (gm !== 'order') costsDrawGrouped(list, gm, q, ctx);
  else costsDrawByYear(list, ctx, deep);
}
/**
 * Skeleton of the costs page: category, printer and grouping buttons, search and list.
 * @param {AppCostsCtx} ctx
 * @param {Array<Array<(string|number)>>} catList [category, total], largest first
 * @param {number} total sum of all items
 * @returns {string} HTML
 */
function costsPageHtml(ctx, catList, total) {
  const { prs } = ctx;
  return `
    <button class="btn primary block" id="add-exp" data-css="margin-bottom:12px">+ Ausgabe eintragen</button>
    <div class="chips wrap" id="k-cats">
      <button class="chip${costsUi.cat ? '' : ' on'}" data-cat="">Alle<small>${fmtPaid(total)}</small></button>
      ${catList.map(([c, sum]) => `<button class="chip${costsUi.cat === c ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}<small>${fmtPaid(sum)}</small></button>`).join('')}
    </div>
    ${prs.length > 1 ? `<div class="chips wrap" id="k-pr"><button class="chip${costsUi.pr ? '' : ' on'}" data-pr="">${iconHtml('printer')} Alle Drucker</button>${prs.map((p) =>
      `<button class="chip${String(costsUi.pr) === String(p.id) ? ' on' : ''}" data-pr="${p.id}">${esc(p.name)}</button>`).join('')}<button class="chip${costsUi.pr === 'none'
        ? ' on' : ''}" data-pr="none">ohne Drucker</button></div>` : ''}
    <div class="chips wrap" id="k-group" hidden></div>
    <input type="search" id="k-q" aria-label="Ausgaben suchen" placeholder="Suchen: Artikel, Shop, Bestellnummer …" value="${esc(costsUi.q)}" data-css="margin-bottom:6px">
    <div id="exp-list"></div>`;
}
/** No cost to show: none entered, none in this period, or none for the filter. @returns {string} HTML */
function costsEmptyHtml() {
  const start = periodChosen('all') === 'all' ? 'Hier stehen deine Ausgaben. Tippe oben auf „+ Ausgabe eintragen“.' : 'In diesem Zeitraum gibt es keine Ausgaben.';
  return pagesStartHtml(Boolean(costsUi.cat || costsUi.pr || costsUi.q), start);
}
/** "Clear filter" below a filter without a hit. @returns {void} */
function costsWireUnfilter() {
  $('#exp-list').addEventListener('click', (e) => {
    if (!/** @type {HTMLElement} */ (e.target).closest('[data-resetfilter]')) return;
    Object.assign(costsUi, { cat: '', pr: '', q: '' });
    store.set('costsUi', costsUi);
    void renderCosts();
  });
}
/** Attaches the category, printer, search and "add cost" buttons. @param {AppCostsCtx} ctx @returns {void} */
function costsWirePage(ctx) {
  $$('[data-cat]', view).forEach((b) => b.addEventListener('click', () => {
    costsUi.cat = costsUi.cat === b.dataset.cat ? '' : b.dataset.cat; store.set('costsUi', costsUi);
    $$('[data-cat]', view).forEach((x) => x.classList.toggle('on', x.dataset.cat === costsUi.cat));
    costsDrawGroupChips(ctx); costsDrawList(ctx);
  }));
  $$('[data-pr]', view).forEach((b) => b.addEventListener('click', () => {
    costsUi.pr = String(costsUi.pr || '') === b.dataset.pr ? '' : b.dataset.pr;
    store.set('costsUi', costsUi);
    renderCosts();
  }));
  $('#k-q').addEventListener('input', (e) => {
    costsUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    store.set('costsUi', costsUi);
    costsDrawList(ctx);
  });
  costsWireUnfilter();
  $('#add-exp').addEventListener('click', () => {
    // filament and hotends come in via goods receipt
    if (feat('goods_receipt') && ['Filament', 'Düsen & Hotends'].includes(costsUi.cat)) { location.hash = '#goods-receipt'; return; }
    formEditRecord('expenses', { date: today(), category: costsUi.cat || '', printer_id: costsUi.pr && costsUi.pr !== 'none' ? Number(costsUi.pr) : null }, ctx.after);
  });
}
/**
 * "Costs" page: all expenses by category, printer and search.
 * @param {URLSearchParams|null} [query]  ?cat=… preselects a category
 * @returns {Promise<void>}
 */
async function renderCosts(query) {
  routerSetTitle('Ausgaben eintragen');
  routerSetTopinfo('');
  if (query && query.has('cat')) { costsUi.cat = query.get('cat'); store.set('costsUi', costsUi); }
  await periodLoad('all', costsDraw);
}
/**
 * Load and draw the costs of a period (period like overview and print statistics, period.js).
 * @param {string} key period
 * @returns {Promise<void>}
 */
async function costsDraw(key) {
  const deep = pagesKeepScroll();
  const answer = await api('GET', `costs?period=${encodeURIComponent(key)}`);
  const all = /** @type {AppCostEntry[]} */ (answer.items), zr = /** @type {AppPeriod} */ (answer.period);
  // the empty record only while it has costs
  const prs = (state.printers || []).filter((p) => !p.empty || all.some((e) => e.printer_id === p.id || e.children?.some((c) => c.printer_id === p.id)));
  if (costsUi.pr && costsUi.pr !== 'none' && !prs.some((p) => String(p.id) === String(costsUi.pr))) costsUi.pr = '';
  const entries = costsEntriesForPrinter(all);
  const cats = new Map();
  for (const e of entries) cats.set(e.category, (cats.get(e.category) || 0) + e.amount);
  const catList = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  if (costsUi.cat && !cats.has(costsUi.cat)) costsUi.cat = '';
  const total = entries.reduce((s, e) => s + e.amount, 0);
  const ctx = {
    entries, prs, deep,
    prName: (id) => (prs.find((p) => p.id === id) || {}).name || '',
    after: async () => { const y = window.scrollY; await loadSuggest(); await renderCosts(); window.scrollTo(0, y); },
  };
  pagesKeepTyping(() => { view.innerHTML = periodSelectionHtml(zr.key, zr.years) + costsPageHtml(ctx, catList, total); });
  if (!costsUi.group) costsUi.group = {};
  periodBind(view, () => { void renderCosts(); });
  costsWirePage(ctx);
  costsDrawGroupChips(ctx);
  costsDrawList(ctx);
}
