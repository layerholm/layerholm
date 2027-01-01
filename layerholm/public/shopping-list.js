'use strict';
/*
 * Layerholm – "shopping list" or "wish list" page: entries by group and importance, totals with
 * shipping, moving, checking prices, taking over as a purchase receipt, price history and shipping costs per shop.
 */
// Prefix: shoppingList (shopping list) – global names in this file start with shoppingList… or SHOPPING_LIST_… (tools/global-names.mjs checks this)

/* ---------- Shopping list / wish list ---------- */
/**
 * Price of a whole entry: packs × pack price (sets included), with an own price per piece × quantity.
 * @param {AppShopItem} i entry
 * @returns {number} 0 without a price
 */
const shoppingListLineTotal = (i) => i.line_total ?? (i.effective_price != null ? i.effective_price * i.qty : 0);
/**
 * Shipping per shop: only once per shop, free if the goods value there reaches the threshold.
 * Own prices (it.price) do not count – no shop is known for them.
 * @param {AppShopItem[]} list
 * @param {number} defaultShipping estimated shipping if the shop has no value
 * @returns {{h: string, sub: number, n: number, s: number, known: boolean, missing: number|null}[]}
 *   h = shop, sub = value of goods, n = items, s = shipping, missing = amount missing for free shipping
 */
function shoppingListShopShippingRows(list, defaultShipping) {
  const byShop = new Map();
  for (const i of list) {
    if (i.effective_price == null || i.price != null || !i.best_host) continue;
    const g = byShop.get(i.best_host) || { sub: 0, n: 0, cost: i.best_ship_cost, free: i.best_free_from };
    g.sub += shoppingListLineTotal(i); g.n += 1;
    byShop.set(i.best_host, g);
  }
  return [...byShop].map(([h, g]) => {
    const free = g.free != null && g.sub >= g.free - PRICE_EPSILON;
    const s = free ? 0 : g.cost != null ? g.cost : defaultShipping;
    return { h, ...g, s, known: free || g.cost != null, missing: !free && g.free != null ? g.free - g.sub : null };
  }).sort((a, b) => b.sub - a.sub);
}
/** Goods value of the entries with a price. @param {AppShopItem[]} its @returns {number} */
const shoppingListShopItemsSum = (its) => its.reduce((s, i) => s + shoppingListLineTotal(i), 0);
/**
 * Filament before accessories, otherwise by name
 * @param {AppShopItem} a
 * @param {AppShopItem} b
 * @returns {number} for Array.sort
 */
const shoppingListShopByName = (a, b) => (a.kind === b.kind ? 0 : a.kind === 'spool' ? -1 : 1) || purchaseShopTitle(a).localeCompare(purchaseShopTitle(b), 'de',
  { sensitivity: 'base' });
/** Importance of an entry or project (default: normal). @param {AppShopItem|AppShopGroup|Partial<AppShopGroup>} x @returns {number} */
const shoppingListShopPrioOf = (x) => x.prio || PURCHASE_DEFAULT_PRIO;
const SHOPPING_LIST_SHOP_ICON = {
  toCart: '<svg viewBox="0 0 24 24"><path d="M4 5h2l2 10h10l2-7H7M10 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01"/></svg>',
  toWish: '<svg viewBox="0 0 24 24"><path d="M12 4l2.4 5 5.6.8-4 3.9.9 5.5L12 16.6 7.1 19.2l.9-5.5-4-3.9 5.6-.8z"/></svg>',
  external: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>',
  done: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
/** Where the displayed price comes from. @param {AppShopItem} it @returns {string} */
const shoppingListShopPriceSource = (it) => (it.price != null ? 'dein Preis' : it.tier_price != null && it.tier_price !== it.shop_price ? 'Staffelpreis' : it.shop_price != null ?
  'Shop' : '');
/** Own kind the filament is wanted for, while own kinds are in use. @param {AppShopItem} it @returns {string} HTML */
function shoppingListShopKindHtml(it) {
  const kind = it.kind === 'spool' && ownKindsOn() ? state.ownKinds.find((k) => k.id === it.custom_kind) : null;
  return kind ? `<div class="line2 small">${iconHtml('labels')} ${esc(kind.name)}</div>` : '';
}
/**
 * Info lines of an entry: stock, shop prices, last purchase, history, wish price.
 * @param {AppShopItem} it
 * @returns {string} HTML
 */
function shoppingListShopItemInfoHtml(it) {
  const stock = it.kind === 'spool' ? `<div class="line2">Im Lager: <span class="count mini ${stockTrafficLightClass(it.in_stock || 0,
    stockSortInfo(it))}">${it.in_stock}</span>${it.notes
    ? ` · ${esc(it.notes)}` : ''}</div>` : (it.notes ? `<div class="line2">${esc(it.notes)}</div>` : '');
  const lowest = it.effective_price != null && it.hist_low != null && it.effective_price <= it.hist_low + PRICE_EPSILON && it.hist_high > it.hist_low;
  const history = it.hist_days >= 2 ? `<div class="line2 small"><button type="button" class="link-btn" data-shist="${it.id}">${iconHtml('trend')} 90 Tage: ${
    it.hist_low === it.hist_high ? fmtEur(
    it.hist_low) : `${fmtEur(it.hist_low)} – ${fmtEur(it.hist_high)}`}${lowest ? ' · <b class="ok-txt">Tiefstpreis</b>' : ''} ›</button></div>` : '';
  const target = it.target_price != null ? `<div class="line2 small ${it.target_hit ? 'ok-txt' : 'muted'}">Wunschpreis ${fmtEur(it.target_price)}${it.target_hit
    ? ' ✓ erreicht' : ''}</div>` : '';
  return `${stock}${shoppingListShopKindHtml(it)}
        ${purchaseShopLine(it)}
        <div class="line2">${purchasePriceCompare(it)}</div>
        ${history}
        ${target}`;
}
/**
 * Price with traffic light and total price incl. shipping.
 * @param {AppShopItem} it
 * @returns {string} HTML, empty without price
 */
function shoppingListShopItemPriceHtml(it) {
  const eff = it.effective_price;
  if (eff == null) return '';
  const withShip = it.price == null && it.best_ship != null ? `<small class="muted" title="${it.qty > 1 ? `${it.qty} Stück ` : ''}inkl. Versand${it.best_ship_known
    ? '' : ' (geschätzt)'}">ges. ${it.best_ship_known ? '' : '~'}${fmtEur(shoppingListLineTotal(it) + it.best_ship)}</small>` : '';
  return `<span class="price-box"><span class="price${it.signal ? ' amp-' + it.signal : ''}" title="${esc(PURCHASE_TRAFFIC_LIGHT_TXT[it.signal] || '')}">${fmtEur(
    eff)}</span><small class="muted">${shoppingListShopPriceSource(it)}</small>${withShip}</span>`;
}
/**
 * Buttons of an entry (shop, check, search, move, edit, done, delete).
 * @param {AppShopItem} it
 * @param {boolean} wishTab wish list open
 * @returns {string} HTML
 */
function shoppingListShopItemButtonsHtml(it, wishTab) {
  return `<span class="item-btns">
        ${it.best_url ? `<a class="icon-btn" href="${esc(it.best_url)}" target="_blank" rel="noopener noreferrer" aria-label="Zum Shop" title="${(it.links || []).length > 1
          ? 'Zum günstigeren Shop' : 'Zum Shop'}">${iconCaption(SHOPPING_LIST_SHOP_ICON.external, 'Shop')}</a>
        <button class="icon-btn" data-price-check="${it.id}" aria-label="Preis jetzt prüfen" title="Preis jetzt prüfen">${
          iconCaption(SHOPPING_LIST_SHOP_ICON.refresh, 'Preis')}</button>` : ''}
        <button class="icon-btn" data-sfind="${it.id}" aria-label="Günstigere Shops suchen" title="Günstigere Shops suchen">${
          iconCaption(SHOPPING_LIST_SHOP_ICON.search, 'Suchen')}</button>
        ${wishTab || feat('wishlist') ? `<button class="${wishTab ? 'btn small move-btn' : 'icon-btn'}" data-smove="${it.id}" aria-label="${wishTab
          ? 'Auf den Einkaufszettel' : 'Auf den Wunschzettel'}" title="${wishTab ? 'Jetzt kaufen: auf den Einkaufszettel' : 'Später: auf den Wunschzettel'}">${wishTab
            ? `${SHOPPING_LIST_SHOP_ICON.toCart} In den Einkaufszettel` : iconCaption(SHOPPING_LIST_SHOP_ICON.toWish, 'Später')}</button>` : ''}
        <button class="icon-btn" data-sedit="${it.id}" aria-label="Bearbeiten" title="Bearbeiten">${iconCaption(ICON.edit, 'Ändern')}</button>
        <button class="icon-btn" data-sdone="${it.id}" aria-label="Erledigt" title="Erledigt / entfernen">${iconCaption(SHOPPING_LIST_SHOP_ICON.done, 'Erledigt')}</button>
        <button class="icon-btn" data-sdel="${it.id}" aria-label="Löschen" title="Löschen">${iconCaption(ICON.trash, 'Löschen')}</button>
      </span>`;
}
/**
 * one entry; parts in a project folder have no importance of their own (the project's applies)
 * @param {AppShopItem} it
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML
 */
function shoppingListShopItemHtml(it, ctx) {
  return `
    <div class="item shop-item">
      ${it.kind === 'spool' ? spoolDot(it) : ''}
      <span class="grow">
        <div class="line1"><b>${it.qty > 1 ? `${it.qty}× ` : ''}${esc(purchaseShopTitle(it))}</b>${ctx.groupOf(it) ? '' : ` ${purchasePrioSel(`data-iprio="${it.id}"`,
          shoppingListShopPrioOf(it))}`}</div>
        ${shoppingListShopItemInfoHtml(it)}
      </span>
      ${shoppingListShopItemPriceHtml(it)}
      ${shoppingListShopItemButtonsHtml(it, ctx.wishTab)}
    </div>`;
}
/**
 * Entries without a price are not in the total. Says so, and how much they were at the last purchase – as an estimate only,
 * nothing is added to the sums.
 * @param {AppShopItem[]} its entries
 * @param {string} noun „Teil“, „Teile“ or „Posten“, in the number that fits
 * @returns {string} HTML, empty if every entry has a price
 */
function shoppingListShopMissingPriceHtml(its, noun) {
  const missing = its.filter((i) => i.effective_price == null);
  if (!missing.length) return '';
  const known = missing.filter((i) => i.last_price != null);
  const about = fmtEur(known.reduce((s, i) => s + i.last_price * i.qty, 0));
  const start = `${missing.length} ${noun} ohne Preis`;
  const head = missing.length === 1 ? `${start} ist nicht mitgerechnet.` : `${start} sind nicht mitgerechnet.`;
  let tail = '';
  if (known.length && known.length === missing.length) tail = ` Nach ${known.length === 1 ? 'deinem letzten Kauf' : 'deinen letzten Käufen'} wären das etwa ${about}.`;
  else if (known.length) tail = ` Für ${known.length} davon ${known.length === 1 ? 'ist es nach deinem letzten Kauf' : 'sind es nach deinen letzten Käufen'} etwa ${about}.`;
  return `<div class="small warn-txt">${head}${tail}</div>`;
}
/** A total of entries: „noch unbekannt“ while none of them has a price. @param {AppShopItem[]} its @param {string} text @returns {string} */
const shoppingListShopKnownSum = (its, text) => (its.length && its.every((i) => i.effective_price == null) ? 'noch unbekannt' : text);
/**
 * Total price of a project: goods + shipping (once per shop, free from the threshold)
 * @param {AppShopItem[]} its parts of the project
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML
 */
function shoppingListShopGroupSumHtml(its, ctx) {
  const noPrice = its.filter((i) => i.effective_price == null).length;
  const ware = shoppingListShopItemsSum(its), ships = shoppingListShopShippingRows(its, ctx.defaultShipping);
  const ship = ships.reduce((s, r) => s + r.s, 0), guess = ships.some((r) => !r.known);
  const approx = guess || noPrice ? '~' : '';
  return `<div class="sg-sum">
        <div class="sg-sum-main"><span>Projekt gesamt inkl. Versand</span><b>${shoppingListShopKnownSum(its, `${approx}${fmtEur(ware + ship)}`)}</b></div>
        ${noPrice === its.length ? '' : `<div class="small">Ware ${fmtEur(ware)} · Versand ${guess ? '~' : ''}${fmtEur(ship)}${ships.length
          ? ` (${ships.length} ${ships.length === 1 ? 'Shop' : 'Shops'})` : ''}</div>`}
        ${ships.length ? `<div class="small muted">${ships.map((r) => `${esc(r.h)}: ${fmtEur(r.sub)} + ${r.s === 0 ? 'versandfrei' : `${r.known ? '' : '~'}${fmtEur(
          r.s)} Versand`}${r.missing != null && r.missing > 0 ? ` (noch ${fmtEur(r.missing)} bis versandfrei)` : ''}`).join('<br>')}</div>` : ''}
        ${shoppingListShopMissingPriceHtml(its, noPrice === 1 ? 'Teil' : 'Teile')}
      </div>`;
}
/**
 * Total price of a project in the folder header.
 * @param {AppShopItem[]} its parts of the project
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML, empty without parts
 */
function shoppingListShopGroupTotalHtml(its, ctx) {
  if (!its.length) return '';
  const noPrice = its.filter((i) => i.effective_price == null).length;
  const ships = shoppingListShopShippingRows(its, ctx.defaultShipping);
  const total = shoppingListShopItemsSum(its) + ships.reduce((s, r) => s + r.s, 0);
  const approx = ships.some((r) => !r.known) || noPrice ? '~' : '';
  const sumHtml = shoppingListShopKnownSum(its, `${approx}${fmtEur(total)}<small class="muted" data-css="display:block;text-align:right">mit Versand</small>`);
  return `<span class="sg-total" title="Gesamt inkl. Versand${noPrice ? ', ohne die Teile ohne Preis' : ''}">${sumHtml}</span>`;
}
/**
 * Buttons at the bottom of a project folder.
 * @param {AppShopGroup} g
 * @param {AppShopItem[]} its parts of the project
 * @param {boolean} wishTab wish list open
 * @returns {string} HTML
 */
function shoppingListShopGroupButtonsHtml(g, its, wishTab) {
  return `<div class="btn-row sg-btns">
        <button type="button" class="btn small" data-gadd="${g.id}">+ Teil</button>
        <button type="button" class="btn small" data-gpaste="${g.id}">${iconHtml('link')} Links einfügen</button>
        ${its.length && (wishTab || feat('wishlist')) ? `<button type="button" class="btn small" data-gmove="${g.id}">${wishTab
          ? iconHtml('purchase') + ' Alles auf den Einkaufszettel' : iconHtml('wishes') + ' Alles auf den Wunschzettel'}</button>` : ''}
        <button type="button" class="btn small" data-gedit="${g.id}">${ICON.edit} Projekt</button>
        <button type="button" class="btn small danger" data-gdel="${g.id}">${ICON.trash} Löschen</button>
      </div>`;
}
/**
 * Project folder (collapsible) with its parts, total and buttons
 * @param {AppShopGroup} g
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML
 */
function shoppingListShopGroupCardHtml(g, ctx) {
  const { wishTab } = ctx;
  const its = ctx.items.filter((i) => i.group_id === g.id).sort(shoppingListShopByName);
  const elsewhere = ctx.all.filter((i) => i.group_id === g.id && !!i.wish !== wishTab).length;
  const open = !purchaseUi.closed[g.id];
  const noPrice = its.filter((i) => i.effective_price == null).length;
  return `<div class="card shop-group" data-group="${g.id}">
      <div class="sg-head">
        <button type="button" class="sg-toggle" data-gtoggle="${g.id}" aria-expanded="${open}">
          <span class="sg-arrow">${open ? '▾' : '▸'}</span> ${iconHtml('projects')} <b>${esc(g.name)}</b>
          <span class="muted small">${its.length} ${its.length === 1 ? 'Teil' : 'Teile'}${noPrice ? ` · ${noPrice} ohne Preis` : ''}</span>
        </button>
        ${shoppingListShopGroupTotalHtml(its, ctx)}
        ${purchasePrioSel(`data-gprio="${g.id}"`, shoppingListShopPrioOf(g))}
      </div>
      ${elsewhere ? `<div class="small muted sg-note">+ ${elsewhere} ${elsewhere === 1 ? 'Teil' : 'Teile'} auf dem ${wishTab ? 'Einkaufszettel' : 'Wunschzettel'}</div>` : ''}
      ${open && g.notes ? `<div class="small sg-note">${esc(g.notes)}</div>` : ''}
      ${open && its.length ? shoppingListRowsMark(ctx, `g${g.id}`, its) : ''}
      ${open && its.length ? shoppingListShopGroupSumHtml(its, ctx) : ''}
      ${open ? shoppingListShopGroupButtonsHtml(g, its, wishTab) : ''}
    </div>`;
}
/**
 * Group by importance: most important on top; within each level loose parts first, then the project folders
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML
 */
function shoppingListShopLevelsHtml(ctx) {
  return PURCHASE_PRIO_LEVELS.map((p) => {
    const loose = ctx.items.filter((i) => !ctx.groupOf(i) && shoppingListShopPrioOf(i) === p).sort(shoppingListShopByName);
    const gs = ctx.shownGroups.filter((g) => shoppingListShopPrioOf(g) === p);
    if (!loose.length && !gs.length) return '';
    const n = loose.length + gs.reduce((s, g) => s + ctx.items.filter((i) => i.group_id === g.id).length, 0);
    const title = n ? `<div class="section-title prio-title p${p}"><span>${'★'.repeat(p)} ${PURCHASE_PRIO[p]}</span><span>${n} Posten</span></div>` : '';
    return `${title}
      ${loose.length ? `<div class="card">${shoppingListRowsMark(ctx, `p${p}`, loose)}</div>` : ''}
      ${gs.map((g) => shoppingListShopGroupCardHtml(g, ctx)).join('')}`;
  }).join('');
}
/** Keep the entries of a list for pagesDrawRows and return their mark. @param {AppPurchaseCtx} ctx @param {string} key @param {AppShopItem[]} rows @returns {string} */
function shoppingListRowsMark(ctx, key, rows) {
  ctx.lists.set(key, rows);
  return `<template data-rows="${key}"></template>`;
}
/** Where the receipt of a printer goes: it is not booked in as goods. @returns {string} HTML */
const shoppingListReceiptHintHtml = () => (isAdmin() && feat('purchase_receipts')
  ? '<br><span class="small">Drucker gekauft, auch als Combo mit AMS? <a href="#settings?g=printer&f=purchase-receipt">Kaufbeleg eintragen</a></span>' : '');
/**
 * Note for an empty shopping or wish list.
 * @param {boolean} wishTab wish list open
 * @returns {string} HTML
 */
function shoppingListShopEmptyHtml(wishTab) {
  return wishTab
    ? illustrationsEmptyHtml('Der Wunschzettel ist leer.<br><span class="small">Notiere hier, was du irgendwann haben willst, z. B. mit Wunschpreis.</span>', true)
    : illustrationsEmptyHtml(`Der Einkaufszettel ist leer.<br><span class="small">Markierst du eine Rolle als verbraucht, setzt du sie gleich hier auf den Zettel.</span>${
      shoppingListReceiptHintHtml()}`, true);
}
/**
 * Total at the bottom: wish list only goods, shopping list with shipping per shop and "to goods receipt"
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML, empty without entries
 */
function shoppingListShopTotalsHtml(ctx) {
  const { items, wishTab, sum, shipRows, shipSum, shipGuess } = ctx;
  if (!items.length) return '';
  if (wishTab) return `<div class="card card-pad" data-css="margin-top:12px"><div class="muted small">Wunschzettel gesamt ohne Versand</div>` +
    `<div class="big" data-css="font-size:1.3rem">${shoppingListShopKnownSum(items, fmtEur(sum))}</div>${shoppingListShopMissingPriceHtml(items, 'Posten')}</div>`;
  return `
      <div class="card card-pad" data-css="margin-top:12px">
        <div class="muted small">Voraussichtlich inkl. Versand</div>
        <div class="big" data-css="font-size:1.5rem">${shoppingListShopKnownSum(items, `${shipGuess ? '~' : ''}${fmtEur(sum + shipSum)}`)}</div>
        ${items.every((i) => i.effective_price == null) ? '' : `<div class="small">Ware ${fmtEur(sum)} · Versand ${shipGuess ? '~' : ''}${fmtEur(shipSum)}${
          shipRows.length ? ` (${shipRows.length} ${shipRows.length === 1 ? 'Shop' : 'Shops'})` : ''}</div>`}
        ${shipRows.length ? `<div class="ship-sum small">${shipRows.map((r) => `<div><b>${esc(r.h)}</b>: ${r.n} ${r.n === 1 ? 'Posten' : 'Posten'} · ${fmtEur(r.sub)} · ${r.s === 0
          ? '<span class="ok-txt">versandfrei</span>' : `Versand ${r.known ? '' : '~'}${fmtEur(r.s)}`}${r.missing != null && r.missing > 0 ? ` <span class="muted">(noch ${fmtEur(
            r.missing)} bis versandfrei)</span>` : ''}</div>`).join('')}</div>` : ''}
        ${shoppingListShopMissingPriceHtml(items, 'Posten')}
        <button class="btn primary block" id="s-to-receipt" data-route="goods-receipt" data-css="margin-top:10px">Alles zum Einbuchen übernehmen</button>
        <div class="muted small" data-css="margin-top:6px">Beim Buchen streicht Layerholm alles Eingebuchte vom Zettel.</div>
      </div>`;
}
/**
 * Content of the page shopping/wish list.
 * @param {AppPurchaseCtx} ctx
 * @returns {string} HTML
 */
function shoppingListPageHtml(ctx) {
  const { wishTab, items, all } = ctx;
  const hasUrls = all.some((i) => (i.links || []).length);
  return `
    ${purchaseTabsHtml(wishTab ? 'wish' : 'list', ctx.tabCounts)}
    ${shoppingListAddHtml(wishTab, hasUrls)}
    ${wishTab ? `<p class="muted small" data-css="margin:0 2px 8px">Dinge für irgendwann. Layerholm prüft die Preise weiter; mit Wunschpreis bekommst du einen Hinweis,
      sobald es günstig ist. Mit ${iconHtml('purchase')} kommt ein Eintrag auf den Einkaufszettel.</p>` : ''}
    ${items.length || ctx.shownGroups.length ? '' : shoppingListShopEmptyHtml(wishTab)}
    ${shoppingListShopLevelsHtml(ctx)}
    ${shoppingListShopTotalsHtml(ctx)}
    ${items.length ? `<div class="legend small muted">Preis-Ampel: <span class="amp-green">●</span> ≤ zuletzt bezahlt · <span class="amp-yellow">●</span>` +
      ` bis zum letzten Listenpreis · <span class="amp-red">●</span> teurer</div>` : ''}`;
}
/**
 * The ways onto the list. On a narrow screen one button opens them (folds.js, style.css); price check and shipping stay in sight.
 * @param {boolean} wishTab
 * @param {boolean} hasUrls
 * @returns {string} HTML
 */
function shoppingListAddHtml(wishTab, hasUrls) {
  const open = foldOpen.has('s-add');
  const more = viewerOnly() ? '' : `<button type="button" class="btn primary block filt-btn" aria-controls="s-add" aria-expanded="${open}">${iconHtml('plus')} Auf den ${
    wishTab ? 'Wunschzettel' : 'Einkaufszettel'}</button>`;
  return `<div id="s-add" class="shop-add${open ? ' open' : ''}">${more}<div class="btn-row">
    <button type="button" class="btn" id="s-add-spool">+ Filament</button>
    <button type="button" class="btn" id="s-add-other">+ Zubehör / Sonstiges</button>
    <button type="button" class="btn" id="s-add-group">${iconHtml('projects')} + Projekt</button>
    ${wishTab ? '' : `<button type="button" class="btn" id="s-suggest">${iconHtml('bulb')} Bestellvorschlag</button>`}
    ${wishTab || me?.role !== 'admin' ? '' : `<button type="button" class="btn" id="s-color-alarm">${iconHtml('colors')} Farb-Alarm</button>`}
    ${hasUrls ? `<button type="button" class="btn keep" id="s-check-all">↻ Preise prüfen</button>
    <button type="button" class="btn keep" id="s-ship">${iconHtml('truck')} Versandkosten</button>` : ''}</div></div>`;
}
/**
 * Compute all data of the page at once (the sub-functions receive it as ctx)
 * @param {AppShopItem[]} all all entries of both lists
 * @param {AppShopGroup[]} groups
 * @returns {AppPurchaseCtx}
 */
function shoppingListContext(all, groups) {
  const gById = new Map(groups.map((g) => [g.id, g]));
  const wishTab = purchaseUi.tab === 'wish' && feat('wishlist'); // wish list off: always the shopping list
  const items = all.filter((i) => !!i.wish === wishTab);
  const withPrice = items.filter((i) => i.effective_price !== null && i.effective_price !== undefined);
  const defaultShipping = (all[0] || {}).default_shipping ?? DEFAULT_SHIPPING_EUR;
  const shipRows = shoppingListShopShippingRows(withPrice, defaultShipping);
  return {
    all, gById, wishTab, items, withPrice, defaultShipping, shipRows,
    groupOf: (it) => gById.get(it.group_id) || null,
    sum: shoppingListShopItemsSum(withPrice),
    shipSum: shipRows.reduce((s, r) => s + r.s, 0),
    shipGuess: shipRows.some((r) => !r.known),
    // show project folders if they have parts here or are completely empty
    shownGroups: groups.filter((g) => items.some((i) => i.group_id === g.id) || !all.some((i) => i.group_id === g.id)),
  };
}
/**
 * Delete project: asks whether the parts are deleted too or stay loose on the list
 * @param {AppShopGroup} g
 * @param {AppShopItem[]} all all entries
 * @returns {Promise<void>}
 */
async function shoppingListDeleteShopGroup(g, all) {
  const n = all.filter((i) => i.group_id === g.id).length;
  let withItems = false;
  if (n) {
    if (!confirm(`Projekt „${g.name}“ löschen? Es liegt 30 Tage im Papierkorb.`)) return;
    withItems = confirm(`${plural(n, 'Das 1 Teil', `Die ${n} Teile`)} darin auch löschen (30 Tage im Papierkorb)?\n\nOK = mitlöschen · Abbrechen = lose auf dem Zettel lassen`);
  } else if (!confirm(`Leeres Projekt „${g.name}“ löschen? Es liegt 30 Tage im Papierkorb.`)) return;
  try {
    const r = await api('DELETE', `shop_groups/${g.id}${withItems ? '?items=1' : ''}`);
    purchaseAfterShopGroupDeleted(r);
  } catch (e) { fail(e); }
}
/**
 * "Paste links" window for a project.
 * @param {AppShopGroup} g
 * @param {boolean} wishTab parts onto the wish list
 * @returns {void}
 */
function shoppingListPasteLinksDialog(g, wishTab) {
  formOpenModal({
    title: `Links einfügen: ${g.name}`,
    submitLabel: 'Einfügen',
    body: `<div class="form-grid">${formFieldHtml({ k: 'paste', l: 'Eine Zeile pro Teil', type: 'textarea', full: true, hint: 'Name und Link, oder nur der Link' }, '')}</div>
        <p class="muted small" data-css="margin:6px 0 0">Beispiel: <code>ESP32 USB-C https://www.reichelt.de/…</code><br>Layerholm holt danach die Preise;
          fehlt der Name, nimmt die App den aus dem Shop.</p>`,
    /**
     * Create the pasted lines (name and link) as parts.
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(d) {
      const n = await purchasePasteLinks(g.id, wishTab, d.paste);
      if (!n) { toast('Keine Zeile erkannt'); return false; }
      toast(purchasePastedText(n, d.paste));
      renderPurchase();
    },
  });
}
/**
 * Name of the list.
 * @param {boolean} wish wish list
 * @returns {string}
 */
const shoppingListListName = (wish) => (wish ? 'Wunschzettel' : 'Einkaufszettel');
/**
 * everything in the project onto the other list; "undo" moves each part back individually
 * @param {string} gid project id from the data attribute
 * @param {AppPurchaseCtx} ctx
 * @returns {Promise<void>}
 */
async function shoppingListMoveShopGroup(gid, ctx) {
  const { wishTab } = ctx;
  try {
    const ids = ctx.items.filter((i) => i.group_id === Number(gid)).map((i) => i.id);
    const r = await api('POST', `shop_groups/${gid}/move`, { wish: !wishTab });
    renderPurchase();
    actionToast(`${r.moved} ${plural(r.moved, 'Teil', 'Teile')} ${wishTab ? 'auf den Einkaufszettel' : 'auf den Wunschzettel'} verschoben`, 'Rückgängig', async () => {
      // a part bought or deleted meanwhile is skipped, the others still move back
      for (const id of ids) await api('PUT', `shopping/${id}`, { wish: wishTab }).catch((e) => { if (e.status !== 404) throw e; });
      toast('Zurückgeschoben'); renderPurchase();
    });
  } catch (e) { fail(e); }
}
/** Wire up importance, expand/collapse and buttons of the project folders. @param {AppPurchaseCtx} ctx @returns {void} */
function shoppingListWireGroups(ctx) {
  const { wishTab } = ctx;
  /** Event handler that saves the importance of an entry or a group. */
  const setPrio = (path, label) => async (ev) => {
    try {
      await api('PUT', path, { prio: Number(ev.target.value) });
      toast(`${label}: ${PURCHASE_PRIO[ev.target.value]}`);
      renderPurchase();
    } catch (e) { fail(e); }
  };
  $$('[data-gprio]', view).forEach((s) => s.addEventListener('change', setPrio(`shop_groups/${s.dataset.gprio}`, 'Projekt')));
  $$('[data-gtoggle]', view).forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.gtoggle;
    if (purchaseUi.closed[id]) delete purchaseUi.closed[id]; else purchaseUi.closed[id] = 1;
    store.set('purchaseUi', purchaseUi); renderPurchase();
  }));
  const grp = (b, k) => ctx.gById.get(Number(b.dataset[k]));
  $$('[data-gedit]', view).forEach((b) => b.addEventListener('click', () => purchaseEditShopGroup(grp(b, 'gedit'), wishTab)));
  $$('[data-gdel]', view).forEach((b) => b.addEventListener('click', lockedClick(() => shoppingListDeleteShopGroup(grp(b, 'gdel'), ctx.all))));
  $$('[data-gadd]', view).forEach((b) => b.addEventListener('click', () => entryEdit({ kind: 'other', qty: 1, wish: wishTab ? 1 : 0, group_id: Number(b.dataset.gadd) })));
  $$('[data-gpaste]', view).forEach((b) => b.addEventListener('click', () => shoppingListPasteLinksDialog(grp(b, 'gpaste'), wishTab)));
  $$('[data-gmove]', view).forEach((b) => b.addEventListener('click', () => shoppingListMoveShopGroup(b.dataset.gmove, ctx)));
}
/**
 * Move an entry onto the other list (with "undo").
 * @param {string} id entry id from the data attribute
 * @param {boolean} wishTab wish list open
 * @returns {Promise<void>}
 */
async function shoppingListMoveShopItem(id, wishTab) {
  try {
    await api('PUT', `shopping/${id}`, { wish: !wishTab });
    renderPurchase();
    actionToast(wishTab ? 'Auf den Einkaufszettel verschoben' : 'Auf den Wunschzettel verschoben', 'Rückgängig', async () => {
      await api('PUT', `shopping/${id}`, { wish: wishTab });
      toast('Zurückgeschoben');
      renderPurchase();
    });
  } catch (e) { fail(e); }
}
/**
 * Check all shop prices now.
 * @param {HTMLButtonElement} btn the pressed button
 * @returns {Promise<void>}
 */
async function shoppingListCheckAllPrices(btn) {
  await withBusy(btn, async () => {
    try {
      await api('POST', 'shopping/check', {});
      toast('Preise aktualisiert');
    } catch (e) { fail(e); }
    renderPurchase(); // redraw in every case – until then the button stays locked
  }, '↻ prüfe …', { staysBlocked: true });
}
/**
 * Check the shop price of an entry now.
 * @param {HTMLButtonElement} b button with data-price-check
 * @returns {Promise<void>}
 */
async function shoppingListCheckItemPrice(b) {
  b.classList.add('spin');
  await withBusy(b, async () => {
    try {
      await api('POST', 'shopping/check', { id: Number(b.dataset.priceCheck) });
      toast('Preis aktualisiert');
    } catch (e) { fail(e); }
    renderPurchase();
  }, null, { staysBlocked: true }); // image button: keep the label, it spins until the redraw
}
/**
 * Take an entry off the list as done (with "undo").
 * @param {AppShopItem} it
 * @param {boolean} wishTab wish list open
 * @returns {Promise<void>}
 */
async function shoppingListFinishShopItem(it, wishTab) {
  if (!confirm(`„${purchaseShopTitle(it)}“ vom ${shoppingListListName(wishTab)} nehmen? Der Eintrag liegt 30 Tage im Papierkorb.`)) return;
  try {
    const r = await api('DELETE', `shopping/${it.id}`);
    renderPurchase();
    undoToast('Entfernt', r, renderPurchase);
  } catch (e) { fail(e); }
}
/**
 * Delete an entry with its links and price history (trash, with "undo").
 * @param {AppShopItem} it
 * @param {boolean} wishTab wish list open
 * @returns {Promise<void>}
 */
async function shoppingListDeleteShopItem(it, wishTab) {
  if (!confirm(`„${purchaseShopTitle(it)}“ löschen?\n\nDer Eintrag verschwindet vom ${shoppingListListName(
    wishTab)} samt Shop-Links und Preisverlauf (30 Tage im Papierkorb).`)) return;
  try {
    const r = await api('DELETE', `shopping/${it.id}`);
    renderPurchase();
    purchaseUpdateShopBadge();
    undoToast('Gelöscht', r, () => {
      renderPurchase();
      purchaseUpdateShopBadge(
    ); }); } catch (
    e) { fail(e); }
}
/**
 * Whole shopping list as lines into the goods receipt (onto an empty draft instead of appending). An entry whose line is in the
 * draft already is left out, so the line stays as the user changed it.
 * @param {AppShopItem[]} all
 * @returns {void}
 */
function shoppingListShoppingToReceipt(all) {
  const there = new Set(goodsReceiptDraft.items.map((line) => line.shopping_id).filter(Boolean));
  const items = all.filter((it) => !there.has(it.id)), skipped = all.length - items.length;
  const pr = (it) => (it.effective_price != null ? String(it.effective_price).replace('.', ',') : '');
  // shopping_id: booking strikes exactly this entry, whatever gets edited in the receipt
  // a set arrives whole: all its rolls, and the price of the packs "for all"
  /** Quantity and price of a line. @param {AppShopItem} it */
  const bought = (it) => (it.set_size > 1
    ? { qty: it.buy_qty, price: it.line_total != null ? String(it.line_total).replace('.', ',') : '', price_mode: /** @type {const} */ ('total') }
    : { qty: it.qty, price: pr(it) });
  const lines = items.map((it) => (it.kind === 'spool'
    ? { ...goodsReceiptNewSpoolLine(), manufacturer: it.manufacturer || '', material: it.material || '', color: it.color || '',
      custom_kind: it.custom_kind || '', ...bought(it), shopping_id: it.id }
    : { ...goodsReceiptNewExpenseLine(), description: it.description || '', ...bought(it), shopping_id: it.id }));
  const first = goodsReceiptDraft.items[0];
  const draftIsEmpty = goodsReceiptDraft.items.length === 1 && !first.material && !first.manufacturer && !first.description && !first.name;
  if (lines.length) goodsReceiptDraft.items = draftIsEmpty ? lines : [...goodsReceiptDraft.items, ...lines];
  goodsReceiptSaveDraft();
  const added = `${lines.length} Posten zum Einbuchen übernommen${skipped ? ` · ${skipped} schon dort` : ''}`;
  toast(lines.length ? added : 'Alles steht schon zum Einbuchen da');
  location.hash = '#goods-receipt';
}
/** Wire up the buttons of the individual entries and of the total. @param {AppPurchaseCtx} ctx @returns {void} */
function shoppingListWireItems(ctx, view) {
  const { items, wishTab } = ctx;
  const itemOf = (b, k) => items.find((i) => i.id === Number(b.dataset[k]));
  $$('[data-iprio]', view).forEach((s) => s.addEventListener('change', async (ev) => {
    const value = Number(/** @type {HTMLSelectElement} */ (ev.target).value);
    try { await api('PUT', `shopping/${s.dataset.iprio}`, { prio: value }); toast(`Wichtigkeit: ${PURCHASE_PRIO[value]}`); renderPurchase(); } catch (e) { fail(e); }
  }));
  $$('[data-smove]', view).forEach((b) => b.addEventListener('click', lockedClick(() => shoppingListMoveShopItem(b.dataset.smove, wishTab))));
  /** @type {HTMLButtonElement[]} */ ($$('[data-price-check]', view)).forEach((b) => b.addEventListener('click', () => shoppingListCheckItemPrice(b)));
  $$('[data-sedit]', view).forEach((b) => b.addEventListener('click', () => entryEdit(itemOf(b, 'sedit'))));
  $$('[data-sfind]', view).forEach((b) => b.addEventListener('click', () => entryFindShops(itemOf(b, 'sfind'))));
  $$('[data-smore]', view).forEach((b) => b.addEventListener('click', () => {
    purchaseShopUi.open[b.dataset.smore] = true;
    renderPurchase();
  }));
  $$('[data-shist]', view).forEach((b) => b.addEventListener('click', () => shoppingListShowPriceHistory(itemOf(b, 'shist'))));
  $$('[data-sdone]', view).forEach((b) => b.addEventListener('click', lockedClick(() => shoppingListFinishShopItem(itemOf(b, 'sdone'), wishTab))));
  $$('[data-sdel]', view).forEach((b) => b.addEventListener('click', lockedClick(() => shoppingListDeleteShopItem(itemOf(b, 'sdel'), wishTab))));
}
/** Buttons of the page outside the entries: shipping costs, price check, goods receipt. @param {AppPurchaseCtx} ctx @returns {void} */
function shoppingListWireTotals(ctx) {
  $('#s-ship')?.addEventListener('click', shoppingListEditShipping);
  $('#s-check-all')?.addEventListener('click', (ev) => shoppingListCheckAllPrices(/** @type {HTMLButtonElement} */ (ev.target)));
  $('#s-to-receipt')?.addEventListener('click', () => shoppingListShoppingToReceipt(ctx.items));
}
/** Wire up all buttons of the shopping/wish list page. @param {AppPurchaseCtx} ctx @returns {void} */
function shoppingListWirePage(ctx) {
  const { wishTab } = ctx;
  foldWire('s-add');
  $('#s-add-spool').addEventListener('click', () => entryEdit({ kind: 'spool', qty: 1, wish: wishTab ? 1 : 0 }));
  $('#s-add-other').addEventListener('click', () => entryEdit({ kind: 'other', qty: 1, wish: wishTab ? 1 : 0 }));
  purchaseWireTabs();
  if ($('#s-suggest')) $('#s-suggest').addEventListener('click', () => suggestionDialog());
  $('#s-color-alarm')?.addEventListener('click', () => colorAlarmDialog());
  $('#s-add-group').addEventListener('click', () => purchaseEditShopGroup({ prio: PURCHASE_DEFAULT_PRIO }, wishTab));
  shoppingListWireGroups(ctx);
  shoppingListWireTotals(ctx);
}
/** Page „Einkaufszettel“ or „Wunschzettel“ (purchaseUi.tab). @returns {Promise<void>} */
async function renderPurchase(qs) {
  const [all, groups] = await Promise.all([api('GET', 'shopping'), api('GET', 'shop_groups')]);
  purchaseShopGroups = groups;
  const ctx = shoppingListContext(all, groups);
  routerSetTitle(ctx.wishTab ? 'Wunschzettel' : 'Einkaufszettel');
  purchaseUpdateShopBadge();
  routerSetTopinfo(ctx.items.length ? `${ctx.items.length} Posten` : '');
  let nInflow = 0;
  try { nInflow = (await api('GET', 'incoming')).length; } catch { /* without number on the tab „Zulauf“ */ }
  ctx.tabCounts = { list: all.filter((i) => !i.wish).length, wish: all.filter((i) => i.wish).length, inflow: nInflow };
  const deep = pagesKeepScroll();
  ctx.lists = new Map();
  view.innerHTML = shoppingListPageHtml(ctx);
  // the rows before anything that lays the page out: a redraw further down would else jump to the top
  pagesDrawRows({ box: view, lists: ctx.lists, row: (it) => shoppingListShopItemHtml(it, ctx), wire: (scope) => shoppingListWireItems(ctx, scope) }, deep);
  shoppingListWirePage(ctx);
  // link from „Wartet auf dich“ (#purchase?suggest=…): the order proposal with this type marked
  if (qs?.get('suggest')) void shoppingListSuggestSpot(qs.get('suggest'));
}
/** Open the order proposal and highlight one filament type in it. @param {string} label @returns {Promise<void>} */
async function shoppingListSuggestSpot(label) {
  history.replaceState(null, '', '#purchase');
  await suggestionDialog();
  const row = $$('[data-osel]').map((box) => box.closest('.item')).find((el) => $('b', el)?.textContent === label);
  if (row) jumpShow(/** @type {HTMLElement} */ (row));
}

/**
 * Price history as a line chart (one line per shop link, colour c0…c5 from the CSS)
 * @param {AppPriceRow[]} rows
 * @param {AppShopLink[]} links
 * @param {string[]} dates days ascending
 * @returns {string} SVG
 */
function shoppingListPriceHistorySvg(rows, links, dates) {
  const W = 320, H = 140, PAD_LEFT = 28; // chart in SVG units; room for the prices on the left
  const prices = rows.map((r) => r.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const span = hi - lo || 1;
  const t0 = Date.parse(dates[0]), t1 = Date.parse(dates[dates.length - 1]);
  const x = (d) => PAD_LEFT + (t1 > t0 ? ((Date.parse(d) - t0) / (t1 - t0)) * (W - PAD_LEFT - 8) : (W - PAD_LEFT - 8) / 2);
  const y = (p) => 8 + (1 - (p - lo) / span) * (H - 28);
  /** Price line of a shop link as SVG polyline. */
  const line = (n, cls) => {
    const pts = rows.filter((r) => r.link === n);
    if (!pts.length) return '';
    return `<polyline class="ph-line ${cls}" points="${pts.map((r) => `${x(r.date).toFixed(1)},${y(r.price).toFixed(1)}`).join(' ')}"/>`
      + pts.map((r) => `<circle class="ph-dot ${cls}" cx="${x(r.date).toFixed(1)}" cy="${y(r.price).toFixed(1)}" r="2.5"><title>${fmtDate(r.date)}: ${fmtEur(
        r.price)}</title></circle>`).join('');
  };
  return `<svg class="ph-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Preisverlauf">
    <line class="ph-axis" x1="${PAD_LEFT}" y1="${y(hi)}" x2="${W - 8}" y2="${y(hi)}"/><line class="ph-axis" x1="${PAD_LEFT}" y1="${y(lo)}" x2="${W - 8}" y2="${y(lo)}"/>
    <text class="ph-lbl" x="2" y="${y(hi) + 4}">${fmtNum(hi, 2)}</text>${lo === hi ? '' : `<text class="ph-lbl" x="2" y="${y(lo) + 4}">${fmtNum(lo, 2)}</text>`}
    ${links.map((l) => line(l.n, shoppingListPriceHistoryClass(links, l))).join('')}
    <text class="ph-lbl" x="${PAD_LEFT}" y="${H - 4}">${fmtDate(dates[0])}</text>${t1 > t0 ? `<text class="ph-lbl" x="${W - 8}" y="${H - 4}" text-anchor="end">${
      fmtDate(dates[dates.length - 1])}</text>` : ''}
  </svg>`;
}
/** Color class (c0…c5) of the line of a shop link. @param {AppShopLink[]} links @param {AppShopLink} l @returns {string} */
const shoppingListPriceHistoryClass = (links, l) => `c${links.indexOf(l) % 6}`;
/**
 * Table: newest day on top, one column per shop
 * @param {AppPriceRow[]} rows
 * @param {AppShopLink[]} links
 * @param {string[]} dates days ascending
 * @returns {string} HTML (Tabellenzeilen)
 */
function shoppingListPriceHistoryTableRows(rows, links, dates) {
  return dates.slice().reverse().map((d) => {
    const cells = links.map((l) => {
      const r = rows.find((q) => q.date === d && q.link === l.n);
      return `<td>${r ? `${fmtEur(r.price)}${r.available === 0
      ? ' <span class="bad-txt">ausverk.</span>' : ''}` : '–'}</td>`; }).join('');
    return `<tr><td>${fmtDate(d)}</td>${cells}</tr>`;
  }).join('');
}
/** Price history of a shopping list entry (one line per shop link) @param {AppShopItem} it @returns {Promise<void>} */
async function shoppingListShowPriceHistory(it) {
  const links = (it.links || []).length ? it.links : [{ n: 1, host: 'Shop' }];
  const rows = (await api('GET', `shopping/${it.id}/history`)).filter((r) => links.some((l) => l.n === r.link));
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const legend = links.length > 1 ? `<div class="small" data-css="margin:4px 0 8px">${links.map((l) =>
    `<span class="ph-key ${shoppingListPriceHistoryClass(links, l)}"></span> ${esc(
    l.host)}`).join(' &nbsp; ')}</div>` : '';
  formOpenModal({
    title: `Preisverlauf: ${purchaseShopTitle(it)}`,
    body: `${rows.length ? shoppingListPriceHistorySvg(rows, links, dates) + legend : '<p class="muted">Noch keine Preise aufgezeichnet.</p>'}
      ${it.target_price != null ? `<p class="small">Dein Wunschpreis: <b>${fmtEur(it.target_price)}</b></p>` : ''}
      <div class="tbl-wrap"><table class="tbl"><tr><th>Datum</th>${links.map((l) => `<th>${esc(l.host)}</th>`).join('')}</tr>${shoppingListPriceHistoryTableRows(rows, links,
        dates)}</table></div>
      <p class="muted small">Ein Wert pro Tag, aufgezeichnet bei jeder Preisprüfung.</p>`,
    submitLabel: 'OK', cancelLabel: 'Schließen', onSubmit: () => true,
  });
}

/** View and correct shipping costs per shop @returns {Promise<void>} */
async function shoppingListEditShipping() {
  const rows = await api('GET', 'shipping');
  formOpenModal({
    title: 'Versandkosten der Shops',
    body: shoppingListAppShippingFormHtml(rows),
    /**
     * Save changed shipping costs of the shops.
     * @param {Object<string, any>} d form values
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      await shoppingListAppSaveChangedShipping(rows, d);
      toast('Versandkosten gespeichert');
      renderPurchase();
    },
  });
}
/** Amount for the input field: comma instead of dot, empty without a value. @param {number|null|undefined} v @returns {string} */
const shoppingListAppShipVal = (v) => (v == null ? '' : String(v).replace('.', ','));
/**
 * Origin of the shipping value: entered by hand, detected on the shop page, or unknown.
 * @param {{ source?: string, cost?: number|null, free_from?: number|null }} r
 * @returns {string} HTML
 */
const shoppingListAppShipTagHtml = (r) => (r.source === 'user' ? '<span class="small">von dir</span>'
  : r.cost != null || r.free_from != null ? '<span class="small ok-txt">erkannt</span>' : '<span class="small muted">unbekannt</span>');
/**
 * Form "shipping costs of the shops": per shop shipping and "free from".
 * @param {Array<{ host: string, source?: string, cost?: number|null, free_from?: number|null }>} rows
 * @returns {string} HTML
 */
function shoppingListAppShippingFormHtml(rows) {
  return `<p class="muted small" data-css="margin-top:0">Layerholm erkennt, was auf der Shop-Seite steht (meist nur „versandkostenfrei ab …“). Fehlen Kosten, schätzt es sie
    mit dem Wert aus den Einstellungen. Deine Angaben überschreibt es nicht.</p>
      ${rows.length ? `<div class="ship-edit">${rows.map((r, i) => `
        <div class="ship-row" data-host="${esc(r.host)}">
          <div><b>${esc(r.host)}</b> ${shoppingListAppShipTagHtml(r)}</div>
          <label class="field">Versand €<input name="c${i}" inputmode="decimal" value="${shoppingListAppShipVal(r.cost)}" placeholder="?"></label>
          <label class="field">frei ab €<input name="f${i}" inputmode="decimal" value="${shoppingListAppShipVal(r.free_from)}" placeholder="–"></label>
        </div>`).join('')}</div>` : '<p class="muted">Noch keine Shop-Links auf dem Zettel.</p>'}`;
}
/** Both fields of a shop as the window shows them. @param {{ cost?: number|null, free_from?: number|null }} r @returns {{ cost: string, free_from: string }} */
const shoppingListAppShipPair = (r) => ({ cost: shoppingListAppShipVal(r.cost), free_from: shoppingListAppShipVal(r.free_from) });
/**
 * Save only changed shops.
 * @param {Array<{ host: string, cost?: number|null, free_from?: number|null }>} rows
 * @param {Object<string, string>} d  Formularwerte (c0, f0, c1, …)
 * @returns {Promise<void>}
 */
async function shoppingListAppSaveChangedShipping(rows, d) {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const c = (d[`c${i}`] || '').trim(), f = (d[`f${i}`] || '').trim();
    const drawn = shoppingListAppShipPair(r);
    if (c === drawn.cost && f === drawn.free_from) continue;
    /** The value as the server holds it now. */
    const load = async () => shoppingListAppShipPair((await api('GET', 'shipping')).find((x) => x.host === r.host) || {});
    if (await formChangesList({ cost: c, free_from: f }, { page: drawn, stored: drawn }, load, `Versand von ${r.host}`)) {
      await api('PUT', 'shipping', { host: r.host, cost: c, free_from: f });
    }
  }
}
