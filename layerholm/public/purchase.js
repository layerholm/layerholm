'use strict';
/*
 * Layerholm – purchasing, shared parts: number on the purchasing tab, price comparison and shop links of an entry,
 * Importance (PURCHASE_PRIO), pasting links, groups (project folders) and the shopping-list/wish-list tabs.
 */
// Prefix: purchase – global names in this file are called purchase… or PURCHASE_… (tools/global-names.mjs checks this)

/* ---------- View: shopping list ---------- */

/** Number of open entries on the purchase tab. @returns {Promise<void>} */
async function purchaseUpdateShopBadge() {
  try {
    const n = (await api('GET', 'shopping/count')).open;
    const b = $('#shop-badge');
    b.textContent = n; b.hidden = !n;
  } catch { /* the number on the tab is only a hint – try again next time */ }
}

/** Display name of a shopping list entry. @param {AppShopItem} it @returns {string} */
function purchaseShopTitle(it) {
  return it.kind === 'spool' ? [it.manufacturer, it.material, it.color].filter(Boolean).join(' ') : it.description;
}

const PURCHASE_TRAFFIC_LIGHT_TXT = { green: 'guter Preis', yellow: 'normal', red: 'teurer als zuletzt' };
/**
 * Rough time statement („gerade eben“, „vor 5 Min.“, „am 03.11.2026“).
 * @param {string|null|undefined} iso time (ISO)
 * @returns {string}
 */
const purchaseTimeAgo = (iso) => {
  if (!iso) return '';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 2) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  if (min < 48 * 60) return `vor ${Math.round(min / 60)} Std.`;
  return `am ${fmtDate(iso.slice(0, 10))}`;
};

/**
 * Comparison with the last purchase (price, shop, cheapest so far).
 * @param {AppShopItem} it
 * @returns {string} HTML
 */
function purchasePriceCompare(it) {
  const parts = [];
  if (it.last_price !== null && it.last_price !== undefined) {
    const list = it.last_list_price && it.last_list_price > it.last_price + 0.005 ? ` (Liste ${fmtEur(it.last_list_price)})` : '';
    parts.push(`Zuletzt ${fmtEur(it.last_price)}${list} am ${fmtDate(it.last_date)}${it.last_shop ? ` · ${esc(it.last_shop)}` : ''}${it.last_scope && it.last_scope !== 'same'
      ? `, ${esc(it.last_scope)}` : ''}`);
    if (it.min_price !== null && it.min_price < it.last_price - 0.005) parts.push(`günstigster Kauf ${fmtEur(it.min_price)}`);
  } else if (it.kind === 'spool') parts.push('Kein Preis gespeichert'); // an own roll without a price was bought all the same
  return parts.length ? `<span class="muted small">${parts.join(' · ')}</span>` : '';
}

const purchaseShopUi = { open: {} };
/**
 * Shipping text: free shipping, "+ 4.95 € shipping" or estimated "+ ~4.95 € shipping"
 * @param {number|null|undefined} ship shipping cost
 * @param {boolean|undefined} known shipping known (otherwise estimated)
 * @param {number|null|undefined} freeFrom free shipping from
 * @returns {string} HTML
 */
function purchaseShipTxt(ship, known, freeFrom) {
  if (ship == null) return '';
  if (ship === 0) return '<span class="ok-txt">versandfrei</span>';
  const tip = freeFrom != null ? ` title="versandfrei ab ${fmtEur(freeFrom)}"` : known ? '' : ' title="Versandkosten geschätzt. Trag sie unter Versandkosten ein"';
  return `<span class="muted"${tip}>+ ${known ? '' : '~'}${fmtEur(ship)} Versand</span>`;
}
/**
 * Price per kg: spool weight from the shop title (e.g. "PLA 3 kg", "1000g") – so 1, 3 and 5 kg spools can be compared
 * @param {string|null|undefined} s product title
 * @returns {number|null} grams (200–20000) or null
 */
function purchaseGramsFromText(s) {
  const m = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s?(kg|g)\b/i.exec(String(s || ''));
  // „4 x 1 kg“ or „5er Pack“: the price belongs to several spools, a kilo price from one of them would be wrong
  if (!m || /\d\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:kg|g)\b|(?<!\d)(?:[2-9]|[1-9]\d)\s*er[\s-]*(?:pack|set|bundle)\b/i.test(String(s))) return null;
  // „1.000 g“ is a thousand grams; „1.000 kg“ in a shop title means 1 kg
  const g = m[2].toLowerCase() === 'kg' ? Number(m[1].replace(',', '.')) * 1000 : readNumberText(m[1], true);
  return g >= 200 && g <= 20000 ? Math.round(g) : null;
}
/**
 * Price per kg.
 * @param {number|null|undefined} price price
 * @param {number|null} grams grams
 * @returns {number|null}
 */
const purchasePerKg = (price, grams) => (price != null && grams ? price / (grams / 1000) : null);
/**
 * Addition „· 19,99 €/kg“ after a price.
 * @param {number|null|undefined} price price
 * @param {number|null} grams grams
 * @returns {string} HTML, empty without weight
 */
const purchasePerKgTxt = (price, grams) => {
  const p = purchasePerKg(price, grams);
  return p != null ? ` <span class="muted" title="Preis pro kg bei ${fmtNum(grams / 1000,
  1)} kg">· ${fmtEur(
  p)}/kg</span>` : ''; };
/**
 * Set details of a link: spools in the set, price per spool, price per kilo from the known spool weight.
 * @param {AppShopLink} l
 * @returns {string} HTML, empty for a single spool without known weight
 */
const purchasePackTxt = (l) => {
  const pack = (l.pack_qty || 1) > 1 ? `Set mit ${l.pack_qty} Rollen, ${fmtEur(l.per_spool)} je Rolle` : '';
  const kg = l.per_kg != null ? `${fmtEur(l.per_kg)}/kg` : '';
  return pack || kg ? ` <span class="muted">· ${[pack, kg].filter(Boolean).join(', ')}</span>` : '';
};
/** Price per kilo of a link: from spool weight and set, otherwise from the weight in the title. @param {AppShopLink} l @returns {string} HTML */
const purchaseKgTxt = (l) => (l.per_kg != null || (l.pack_qty || 1) > 1 ? purchasePackTxt(l) : purchasePerKgTxt(l.price, purchaseGramsFromText(l.title)));
const PURCHASE_SHOP_LINKS_SHOWN = 3; // more shops only after „+n weitere“
/**
 * Price part of a shop link (or why there is none)
 * @param {AppShopLink} l
 * @param {AppShopItem} it
 * @returns {string} HTML
 */
function purchaseShopLinkStatusHtml(l, it) {
  if (l.price == null) {
    if (/(^|\.)amazon\./.test(l.host)) return '<span class="muted" title="Amazon erlaubt keine automatische Preisabfrage">nur Link</span>';
    return l.error ? `<span class="warn-txt" title="${esc(l.error)}">⚠ kein Preis</span>` : '<span class="muted">noch nicht geprüft</span>';
  }
  // an old price after a failed check: say so, otherwise it looks current
  const stale = l.error ? ` <span class="warn-txt" title="${esc(l.error)}">⚠ letzte Prüfung fehlgeschlagen, alter Preis</span>` : '';
  return `<b>${fmtEur(l.price)}</b>${l.via === 'ki' ? ' <span class="muted" title="Die KI hat den Preis aus dem Seitentext gelesen">(KI)</span>' : ''}${l.list_price
    && l.list_price > l.price ? ` <s class="muted">${fmtEur(l.list_price)}</s>` : ''}${it.kind === 'spool' ? purchaseKgTxt(l) : ''} ${
      purchaseShipTxt(l.ship,
      l.ship_known, l.free_from)}${l.available === 0 ? ' <b class="bad-txt">ausverkauft</b>' : ''}${stale}`;
}
/**
 * A shop link as a comparison entry (cheapest marked).
 * @param {AppShopLink} l
 * @param {AppShopItem} it
 * @returns {string} HTML
 */
const purchaseShopLinkCmpHtml = (l, it) => `<a class="shop-cmp${l.best ? ' best' : ''}" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"${l.title ? ` title="${esc(
  l.title)}"` : ''}>${l.best ? '✓ ' : ''}${esc(l.host)}: ${purchaseShopLinkStatusHtml(l, it)}</a>`;
/**
 * Order: cheapest (best) first, then with price, sold out, without price
 * @param {AppShopLink} l
 * @returns {number} 0 = first
 */
const purchaseShopLinkRank = (l) => (l.best ? 0 : l.price == null ? 3 : l.available === 0 ? 2 : 1);
/**
 * several links: all shops with a price, cheapest first and marked
 * @param {AppShopItem} it
 * @param {AppShopLink[]} links
 * @returns {string} HTML
 */
function purchaseShopLinksMultiHtml(it, links) {
  const sorted = [...links].sort((a, b) => purchaseShopLinkRank(a) - purchaseShopLinkRank(b) || (a.price ?? 1e9) - (b.price ?? 1e9));
  const show = purchaseShopUi.open[it.id] ? sorted : sorted.slice(0, PURCHASE_SHOP_LINKS_SHOWN);
  const more = sorted.length - show.length;
  return `<div class="line2 small shop-links">${show.map((l) => purchaseShopLinkCmpHtml(l, it)).join('')}${more > 0
    ? `<button type="button" class="link-btn" data-smore="${it.id}">+${more} weitere</button>` : ''}</div>`
    + `<div class="line2 small muted">${links.length > 1 ? `${links.length} Shops · ` : ''}${it.shop_checked_at ? `geprüft ${purchaseTimeAgo(
      it.shop_checked_at)}` : 'Preis von der Shop-Suche'}</div>`;
}
/**
 * Tiered price (Bambu): what applies at the quantity on the list, what is missing until the next tier
 * @param {AppShopItem} it
 * @returns {string} HTML, empty without price tiers
 */
function purchaseShopTierHtml(it) {
  if (!(it.tiers && it.tiers.length > 1 && it.bambu_qty !== null)) return '';
  return `<div class="line2 small">Staffel: bei ${it.bambu_qty} Bambu-Rolle${it.bambu_qty === 1 ? '' : 'n'} auf dem Zettel ${fmtEur(it.tier_price)}`
    + (it.next_tier ? ` · noch ${it.next_tier.missing} bis ${fmtEur(it.next_tier.price)} (ab ${it.next_tier.min})` : ' · beste Stufe erreicht') + '</div>';
}
/**
 * Shop rows of a shopping-list entry (prices, shipping, availability).
 * @param {AppShopItem} it
 * @returns {string} HTML
 */
function purchaseShopLine(it) {
  const links = it.links || [];
  if (!links.length) return '';
  if (links.length > 1 || links[0].extra) return purchaseShopLinksMultiHtml(it, links);
  if (!it.url) return '';
  if (it.shop_error && it.shop_price == null) return `<div class="line2 small warn-txt">⚠ ${esc(it.shop_error)}</div>`;
  if (it.shop_price == null) return '<div class="line2 small muted">Shop-Preis kommt mit der nächsten Prüfung</div>';
  const avail = it.shop_available === 0 ? ' · <b class="bad-txt">ausverkauft</b>' : it.shop_available === 1 ? ' · lieferbar' : '';
  // after a failed check the prices are the old ones: no "checked just now" behind them
  const checked = it.shop_error ? `<span class="warn-txt" title="${esc(it.shop_error)}">alte Preise, letzte Prüfung fehlgeschlagen</span>`
    : `geprüft ${purchaseTimeAgo(it.shop_checked_at)}`;
  const l1 = links[0];
  return `<div class="line2 small">Shop: <b>${fmtEur(it.shop_price)}</b>${it.shop_list_price && it.shop_list_price > it.shop_price ? ` <s class="muted">${fmtEur(
    it.shop_list_price)}</s>` : ''}${it.kind === 'spool' ? purchaseKgTxt(l1) : ''} ${purchaseShipTxt(l1.ship, l1.ship_known,
      l1.free_from)}${avail} · ${checked}</div>${purchaseShopTierHtml(it)}`;
}

const purchaseUi = store.get('purchaseUi', { tab: 'list' });
purchaseUi.tab = legacyValue('purchaseTab', purchaseUi.tab); // old stored tab names
if (!purchaseUi.closed) purchaseUi.closed = {};
// Importance: 5 = immediately … 1 = sometime; a project folder passes its importance on to all parts in it
const PURCHASE_PRIO = { 5: 'Sofort', 4: 'Bald', 3: 'Normal', 2: 'Hat Zeit', 1: 'Irgendwann' };
const PURCHASE_PRIO_LEVELS = [5, 4, 3, 2, 1];
const PURCHASE_DEFAULT_PRIO = 3;
const PURCHASE_PRIO_OPTS = Object.fromEntries(PURCHASE_PRIO_LEVELS.map((p) => [String(p), `${'★'.repeat(p)} ${PURCHASE_PRIO[p]}`]));
/**
 * Selection of importance (1–5 stars).
 * @param {string} attr additional attributes, e.g. data-iprio="7"
 * @param {number} v selected level
 * @returns {string} HTML
 */
const purchasePrioSel = (attr, v) => `<select class="prio-sel p${v}" ${attr} aria-label="Wichtigkeit" title="Wichtigkeit">${PURCHASE_PRIO_LEVELS
  .map((p) => `<option value="${p}"${p === v ? ' selected' : ''}>${'★'.repeat(p)} ${PURCHASE_PRIO[p]}</option>`).join('')}</select>`;
let purchaseShopGroups = [];

// Lines "name link" (or just a link) → entries; without a name, first a placeholder from the link
/**
 * Placeholder name from a link (last path part and shop).
 * @param {string} u URL
 * @returns {string}
 */
const purchaseSlugName = (u) => {
  try {
    const p = new URL(u), host = p.hostname.replace(/^www\./, '');
    const seg = decodeURIComponent(p.pathname.split('/').filter(Boolean).pop() || '');
    const t = seg.replace(/\.[a-z]{2,5}$/i, '').replace(/[-_+]+/g, ' ').replace(/\b\d{5,}\b/g, '').replace(/\s+/g, ' ').trim();
    return t ? `${t} (${host})` : host;
  } catch { return u; }
};
/**
 * Split pasted lines "name link" (or just a link) into entries.
 * @param {string} text
 * @returns {{ url: string|null, description: string, auto: boolean }[]} auto = name taken only from the link
 */
function purchaseParseLinkLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/https?:\/\/\S+/i);
    const url = m ? m[0].replace(/[),.;]+$/, '') : null;
    const desc = (m ? l.replace(m[0], ' ') : l).replace(/^[\s\-–•*|:;,]+|[\s\-–•*|:;,]+$/g, '').replace(/\s+/g, ' ').trim();
    return { url, description: desc || (url ? purchaseSlugName(url) : ''), auto: !desc };
  }).filter((x) => x.description);
}
const PURCHASE_SHOP_TITLE_MAX = 90; // product name from the shop as description: at most this long
/**
 * fetch prices in the background; replace placeholder names with the product name from the shop
 * @param {{ id: number, auto: boolean }[]} made newly created entries with a link
 * @returns {Promise<void>}
 */
async function purchaseRefreshPastedPrices(made) {
  for (const x of made) {
    try { await purchaseAppRefreshPastedPrice(x); } catch { /* this link failed – carry on with the next one */ }
  }
  if (made.length && location.hash.startsWith('#purchase')) renderPurchase();
}
/**
 * Fetch the price of a pasted part; without its own name, take the product name from the shop.
 * @param {{ id: number, auto?: boolean }} x  created entry (auto = name should come from the shop)
 * @returns {Promise<void>}
 */
async function purchaseAppRefreshPastedPrice(x) {
  await api('POST', 'shopping/check', { id: x.id });
  if (!x.auto) return;
  const it = (await api('GET', 'shopping')).find((i) => i.id === x.id);
  const t = it && (it.shop_title || (it.links || []).find((k) => k.title)?.title);
  if (t) await api('PUT', `shopping/${x.id}`, { description: textCut(t.replace(/\s+/g, ' ').trim(), PURCHASE_SHOP_TITLE_MAX) });
}
/**
 * Create pasted lines "name link" as parts (prices are fetched afterwards in the background).
 * @param {number} groupId  project folder
 * @param {boolean} wish    onto the wish list instead of the shopping list
 * @param {string} text
 * @returns {Promise<number>} number of recognized rows
 */
async function purchasePasteLinks(groupId, wish, text) {
  const lines = purchaseParseLinkLines(text);
  const made = [];
  for (const l of lines) {
    const r = await api('POST', 'shopping', { kind: 'other', description: l.description, url: l.url, qty: 1, wish, group_id: groupId });
    if (l.url && !r.merged) made.push({ id: r.id, auto: l.auto });
  }
  purchaseRefreshPastedPrices(made);
  return lines.length;
}
/** „1 Teil“ or „n Teile“. @param {number} n @returns {string} */
const purchasePartsWord = (n) => `${n} Teil${n === 1 ? '' : 'e'}`;
/** Note after pasting parts; prices only load for links. @param {number} n @param {string} text pasted lines @returns {string} */
const purchasePastedText = (n, text) => `${purchasePartsWord(n)} eingefügt${/https?:\/\//i.test(text) ? ', Preise laden' : ''}`;
/**
 * Redraw after deleting a project and offer undo.
 * @param {{trash_id?: number}|null} r response of the DELETE call
 * @returns {void}
 */
function purchaseAfterShopGroupDeleted(r) {
  renderPurchase();
  purchaseUpdateShopBadge();
  undoToast('Projekt gelöscht', r, () => {
    renderPurchase();
    purchaseUpdateShopBadge();
  });
}
/**
 * Dialog for creating/editing/deleting a project, optionally pasting parts with links right away.
 * @param {Partial<AppShopGroup>} g without id: new project
 * @param {boolean} wishTab parts onto the wish list
 * @returns {void}
 */
function purchaseEditShopGroup(g, wishTab) {
  const isNew = !g.id;
  formOpenModal({
    title: isNew ? 'Neues Einkaufsprojekt' : `Projekt: ${g.name}`,
    body: purchaseAppShopGroupFormHtml(g, isNew, wishTab),
    /**
     * Create or change a project and take over pasted links as parts.
     * @param {Object<string, any>} d Formularwerte (name, prio, notes, paste)
     * @returns {Promise<false|void>}
     */
    async onSubmit(d, form) {
      /** The fields of a shop folder. */
      const build = (/** @type {Object<string, any>} */ x) => ({ name: x.name, prio: x.prio, notes: x.notes });
      const edit = isNew ? null : await formChangesCheck(form, { build, seen: g, load: () => api('GET', `shop_groups/${g.id}`) });
      if (!isNew && !edit) return false;
      if (edit && Object.keys(edit.body).length) await api('PUT', `shop_groups/${g.id}`, edit.body);
      const id = isNew ? (await api('POST', 'shop_groups', build(d))).id : g.id;
      const n = d.paste && d.paste.trim() ? await purchasePasteLinks(id, wishTab, d.paste) : 0;
      toast(n ? purchasePastedText(n, d.paste) : 'Gespeichert');
      renderPurchase();
    },
    onDelete: isNew ? null : () => purchaseAppDeleteShopGroup(/** @type {AppShopGroup} existing folder (not new) */ (g)),
  });
}
/**
 * Form of a purchase project (name, importance, note, paste links).
 * @param {Partial<AppShopGroup>} g
 * @param {boolean} isNew
 * @param {boolean} wishTab  parts end up on the wish list
 * @returns {string} HTML
 */
function purchaseAppShopGroupFormHtml(g, isNew, wishTab) {
  return `<div class="form-grid">
        ${formFieldHtml({ k: 'name', l: 'Name', req: true, full: true }, g.name)}
        ${formFieldHtml({ k: 'prio', l: 'Wichtigkeit', type: 'select', options: PURCHASE_PRIO_OPTS, hint: 'gilt für alle Teile im Projekt' }, String(g.prio ||
          PURCHASE_DEFAULT_PRIO))}
        ${formFieldHtml({ k: 'notes', l: 'Notiz', type: 'textarea', full: true }, g.notes)}
        ${formFieldHtml({ k: 'paste', l: 'Teile mit Links einfügen', type: 'textarea', full: true, hint: 'eine Zeile pro Teil: Name und Link, oder nur der Link' }, '')}
        ${isNew ? '' : formFieldHtml({ k: 'del_items', l: 'Beim Löschen auch alle Teile im Projekt löschen (sonst bleiben sie lose auf dem Zettel)', type: 'checkbox',
          full: true }, false)}
      </div>
      <p class="muted small" data-css="margin:6px 0 0">Die Teile landen auf dem ${wishTab
        ? 'Wunschzettel' : 'Einkaufszettel'}. Layerholm holt danach die Preise; ohne Namen übernimmt es den Produktnamen aus dem Shop.</p>`;
}
/**
 * Delete a project after confirmation – optionally together with its parts.
 * @param {AppShopGroup} g
 * @returns {Promise<boolean>} false = cancelled (dialog stays open)
 */
async function purchaseAppDeleteShopGroup(g) {
  const n = (await api('GET', 'shopping')).filter((i) => i.group_id === g.id).length;
  const withItems = n > 0 && inputEl('#modal input[name=del_items]').checked;
  if (!confirm(`Projekt „${g.name}“ löschen?${n ? withItems
    ? `\n\n${plural(n, 'Das 1 Teil', `Die ${n} Teile`)} darin löschst du mit (30 Tage im Papierkorb).`
    : `\n\n${plural(n, 'Das 1 Teil bleibt', `Die ${n} Teile bleiben`)} lose auf dem Zettel.` : ''}\n\nDas Projekt liegt 30 Tage im Papierkorb.`)) return false;
  const r = await api('DELETE', `shop_groups/${g.id}${withItems ? '?items=1' : ''}`);
  purchaseAfterShopGroupDeleted(r);
  return true;
}

/**
 * Tabs at the top of purchasing: "Einkaufszettel" · "Wunschzettel" · "Zulauf" · "Eingang"
 * @param {string} active active tab (list, wish, inflow, goods-receipt)
 * @param {Partial<AppPurchaseCounts>} [n={}] counters per tab
 * @returns {string} HTML
 */
function purchaseTabsHtml(active, n = {}) {
  const shopOn = !routeOff('purchase');
  const tabs = [
    shopOn && ['list', 'Einkauf', n.list], shopOn && feat('wishlist') && ['wish', 'Wunsch', n.wish],
    ['inflow', 'Unterwegs', n.inflow], ['goods-receipt', 'Einbuchen', null],
  ].filter(Boolean);
  return `<div class="seg block-seg purchase-tabs" data-css="margin-bottom:10px">${tabs.map(([k, l, c]) => `<button type="button" data-purchasetab="${k}" class="${active === k
    ? 'on' : ''}">${l}${c ? ` <small>(${c})</small>` : ''}</button>`).join('')}</div>`;
}
/** Wire up the tabs in the purchase area (switch shopping list/wish list, otherwise change page). @returns {void} */
function purchaseWireTabs() {
  $$('[data-purchasetab]', view).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.purchasetab;
    if (k !== 'list' && k !== 'wish') { location.hash = `#${k}`; return; }
    purchaseUi.tab = k; store.set('purchaseUi', purchaseUi);
    if (location.hash === '#purchase') renderPurchase(); else location.hash = '#purchase';
  }));
}
/** Counters for the tabs on the incoming-orders and goods-receipt pages @returns {Promise<AppPurchaseCounts>} */
async function purchaseCounts() {
  const [shop, inc] = await Promise.all([api('GET', 'shopping').catch(() => []), api('GET', 'incoming').catch(() => [])]);
  return { list: shop.filter((i) => !i.wish).length, wish: shop.filter((i) => i.wish).length, inflow: inc.length };
}
