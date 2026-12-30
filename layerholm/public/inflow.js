'use strict';
/*
 * Layerholm – "incoming": ordered but not yet delivered. Create orders, track shipments and take them over into the
 * goods receipt on arrival; plus its own "incoming" page.
 */
// Prefix: inflow – global names in this file are called inflow… or INFLOW_… (tools/global-names.mjs checks this)

/* ---------- Incoming: ordered but not yet delivered ---------- */
/**
 * Empty goods receipt with one filament item.
 * @param {string} [shop=''] shop that should stay
 * @returns {AppReceiptDraft}
 */
const inflowEmptyDraft = (shop = '') => ({ date: today(), shop, shipping: '', distribute_shipping: false, notes: '', order_no: '', items: [goodsReceiptNewSpoolLine()] });
/** Is there already something of the user's own in the goods receipt (not just defaults)? @returns {boolean} */
const inflowDraftHasInput = () => goodsReceiptDraft.items.some((i) => i.material || i.manufacturer && i.kind !== 'hotend' || i.description || i.name || i.price);
/** put the current goods receipt (not yet booked) into the incoming list @returns {Promise<void>} */
async function inflowFromDraft() {
  if (!inflowDraftHasInput()) { toast('Noch nichts eingetragen'); return; }
  try {
    await locCatchUp(goodsReceiptDraft.items, goodsReceiptDraft.places);
    if (goodsReceiptDraft.incoming_id && Array.isArray(goodsReceiptDraft.incoming_part)) await inflowAppReturnPartToIncoming();
    else if (!await inflowAppSaveDraftAsIncoming()) return;
    goodsReceiptDraft = inflowEmptyDraft(); goodsReceiptSaveDraft();
    toast('Liegt unter „Unterwegs“. Buche, wenn die Ware da ist');
    location.hash = '#inflow';
  } catch (e) { fail(e); }
}
/** Draft as the incoming list stores it: without the references to an entry and the extra shipping of one booking. @param {AppReceiptDraft} d */
const inflowAppStripIncomingRefs = (d) => ({ ...d, incoming_id: undefined, incoming_part: undefined, extra_shipping: undefined, ...{ incoming_seen: undefined } });
/** Only part had been fetched from the incoming list: leave the rest there and append the (possibly edited) part again – stays ticked off. @returns {Promise<void>} */
async function inflowAppReturnPartToIncoming() {
  const inc = await inflowEntry(goodsReceiptDraft.incoming_id);
  const rest = inc && inc.draft ? inflowRestNow(inc.draft.items) : [];
  const d = { ...(inc && inc.draft ? inc.draft : inflowAppStripIncomingRefs(goodsReceiptDraft)),
    items: rest.concat(goodsReceiptDraft.items.map((it) => ({ ...it, arrived: true }))) };
  if (inc) await api('PUT', `incoming/${inc.id}`, { draft: d }); else await api('POST', 'incoming', { draft: d });
}
/**
 * The lines of the entry as they are now, less the pieces the goods receipt holds. Matched by line: another device may have booked lines meanwhile.
 * @param {AppReceiptLine[]} items lines of the entry now
 * @returns {AppReceiptLine[]}
 */
function inflowRestNow(items) {
  const { incoming_seen: seen, incoming_part: counts } = /** @type {any} */ (goodsReceiptDraft);
  if (!seen) return inflowRemaining(items, counts);
  const taken = new Map(/** @type {any[]} */ (JSON.parse(seen).items).map((it, i) => [it.line_id, counts[i] || 0]));
  return inflowRemaining(items, items.map((it) => taken.get(/** @type {any} */ (it).line_id) || 0));
}
/** Put the whole draft into the incoming list (replace the existing entry or create a new one). @returns {Promise<boolean>} false = the user keeps the receipt */
async function inflowAppSaveDraftAsIncoming() {
  const body = { draft: inflowAppStripIncomingRefs(goodsReceiptDraft) }, id = goodsReceiptDraft.incoming_id;
  if (!id) { await api('POST', 'incoming', body); return true; }
  const seen = /** @type {any} */ (goodsReceiptDraft).incoming_seen, now = await inflowEntry(id);
  // compared with sorted keys: saving a tick in the list only changes their order
  if (seen && now && formChangesText(now.draft) !== formChangesText(JSON.parse(seen)) && !formChangesConfirm(['• Die Bestellung unter „Unterwegs“'])) return false;
  if (now) Object.assign(body.draft, { former_ids: /** @type {any} */ (now.draft)?.former_ids });
  await api('PUT', `incoming/${now ? now.id : id}`, body);
  return true;
}
/** Entry of the incoming list as the server holds it now; the open rest of a partly booked one has a new number. @param {number} id */
const inflowEntry = async (id) => /** @type {Promise<AppIncoming|undefined>} */ ((await api('GET', 'incoming'))
  .find((x) => x.id === id || x.draft?.former_ids?.includes(id)));
// Goods have arrived: bring the order from the incoming list into the goods receipt
// Quantity and how much of it has arrived (for 1 piece: a tick, for several: a counter)
/** Quantity of an incoming item. @param {AppReceiptLine} it @returns {number} */
const inflowQty = (it) => goodsReceiptLineQty(it);
/** How much of it has arrived: everything when ticked, otherwise the counter (at most the quantity). @param {AppReceiptLine} it @returns {number} */
const inflowArr = (it) => (it.arrived ? inflowQty(it) : Math.min(inflowQty(it), Math.max(0, Math.round(Number(it.arrived_qty) || 0))));
/**
 * Split an item into "k pieces" and "rest"; with a total price proportionally, exact to the cent
 * @param {AppReceiptLine} it
 * @param {number} k pieces for the first part
 * @returns {Array<AppReceiptLine|null>} [k pieces, rest], each null if empty
 */
function inflowSplit(it, k) {
  const { arrived, arrived_qty, ...x } = it;
  const q = inflowQty(it);
  if (k >= q) return [x, null];
  if (k <= 0) return [null, x];
  if (it.price_mode !== 'total') return [{ ...x, qty: k }, { ...x, qty: q - k }];
  // commercial rounding like the server (roundCent = round2): Math.round(x*100)/100 rounded e.g. 1.005 to 1.00
  const p = parseMoney(it.price), a = roundCent(p * k / q);
  const fmt = (v) => String(roundCent(v)).replace('.', ',');
  return [{ ...x, qty: k, price: fmt(a) }, { ...x, qty: q - k, price: fmt(p - a) }];
}
/**
 * what remains in the incoming list after booking counts[i] pieces
 * @param {AppReceiptLine[]} items
 * @param {number[]} counts booked pieces per item
 * @returns {AppReceiptLine[]}
 */
const inflowRemaining = (items, counts) => items.map((it, i) => inflowSplit(it, counts[i] || 0)[1]).filter(Boolean);
/** Cents of a euro */
const INFLOW_CENTS = 100;
/** Price of each piece of a line in cents, as the server books it (pieceCents). @param {AppReceiptLine} it @returns {number[]} */
function inflowPieceCents(it) {
  const cents = Math.round(goodsReceiptLineTotal(it) * INFLOW_CENTS);
  if (it.kind === 'expense') return [cents];
  const qty = inflowQty(it), base = Math.floor(cents / qty), extra = cents - base * qty;
  return Array.from({ length: qty }, (_, i) => base + (i >= qty - extra ? 1 : 0));
}
/** Split cents by weights, largest remainder first, all weights 0 = evenly (shippingShares of the server). @param {number[]} weights @param {number} cents */
function inflowShippingShares(weights, cents) {
  const counted = weights.map((w) => Math.max(0, w)), all = counted.reduce((a, b) => a + b, 0);
  const parts = counted.map((w, at) => {
    const exact = all > 0 ? (cents * w) / all : cents / counted.length;
    return { at, whole: Math.floor(exact), over: exact - Math.floor(exact) };
  });
  const missing = parts.reduce((open, p) => open - p.whole, cents);
  for (const p of [...parts].sort((a, b) => b.over - a.over || a.at - b.at).slice(0, Math.max(0, missing))) p.whole += 1;
  return parts.map((p) => p.whole);
}
/**
 * Shipping of a goods receipt that comes from the incoming list, computed like the server does when booking.
 * @param {AppReceiptDraft} d
 * @returns {{ part: boolean, paid: number, left: number }|null} part: a part is booked now or was before; null = not from the list
 */
function inflowDeliveryShipping(d) {
  const seen = /** @type {any} */ (d).incoming_seen;
  if (!d.incoming_id || !seen) return null;
  const taken = new Map();
  for (const it of d.items) if (it.line_id) taken.set(it.line_id, (taken.get(it.line_id) || 0) + inflowQty(it));
  const rest = /** @type {AppReceiptLine[]} */ (JSON.parse(seen).items).map((it) => inflowSplit(it, taken.get(it.line_id) || 0)[1]).filter(Boolean);
  const booked = d.items.flatMap(inflowPieceCents), open = Math.round(parseMoney(d.shipping) * INFLOW_CENTS);
  const split = taken.size > 0 && rest.length > 0;
  const paid = split ? inflowShippingShares([...booked, ...rest.flatMap(inflowPieceCents)], open).slice(0, booked.length).reduce((s, c) => s + c, 0) : open;
  return { part: split || !!d.incoming_part || !!d.shipping_done, paid: paid / INFLOW_CENTS, left: (open - paid) / INFLOW_CENTS };
}
/**
 * Date plus months; without that day in the target month its last day (31.08. + 6 = end of February), as addMonths on the server.
 * @param {string} date YYYY-MM-DD
 * @param {number} months
 * @returns {string}
 */
function inflowMonthsFrom(date, months) {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(year, month - 1 + Math.round(months) + 1, 0);
  return localIsoDate(new Date(lastDay.getFullYear(), lastDay.getMonth(), Math.min(day, lastDay.getDate())));
}
/**
 * onlyArrived: book only the arrived pieces (the rest stays in the incoming list), otherwise everything
 * @param {AppIncoming} inc
 * @param {boolean} [onlyArrived=false] only the arrived pieces
 * @returns {void}
 */
function inflowIncomingToGoodsReceipt(inc, onlyArrived = false) {
  if (inflowDraftHasInput() && goodsReceiptDraft.incoming_id !== inc.id && !confirm('Unter „Ware einbuchen“ steht schon etwas. Ersetzen?')) return;
  if (!inc.draft) { toast('Eintrag ist beschädigt'); return; }
  const all = inc.draft.items;
  const counts = all.map((it) => (onlyArrived ? inflowArr(it) : inflowQty(it)));
  const partial = counts.some((c, i) => c < inflowQty(all[i])) && counts.some((c) => c > 0);
  if (onlyArrived && !counts.some((c) => c > 0)) { counts.splice(0, counts.length, ...all.map(inflowQty)); }
  // warranty runs from arrival (today) – same duration as for the original purchase
  const items = all.map((it, i) => inflowSplit(it, counts[i])[0]).filter(Boolean)
    .map(({ warranty_months, ...it }) => (warranty_months ? { ...it, warranty_until: inflowMonthsFrom(today(), warranty_months) } : it));
  goodsReceiptDraft = { ...inflowEmptyDraft(), ...inc.draft, items, incoming_id: inc.id, incoming_part: partial ? counts : undefined };
  Object.assign(goodsReceiptDraft, { incoming_seen: JSON.stringify(inc.draft) }); // to notice changes made in the list meanwhile
  // partial delivery: the mail's total does not fit the part
  if (partial && goodsReceiptDraft.ki) {
    const foreign = goodsReceiptForeign(goodsReceiptDraft);
    goodsReceiptDraft.ki = { ...goodsReceiptDraft.ki, total: null, warnings: foreign ? goodsReceiptDraft.ki.warnings : [] };
  }
  if (!goodsReceiptDraft.items.length) goodsReceiptDraft.items = [goodsReceiptNewSpoolLine()];
  goodsReceiptSaveDraft();
  toast('Prüfe die Angaben (z. B. Lagerort) und buche');
  if (location.hash === '#goods-receipt') renderGoodsReceipt(); else location.hash = '#goods-receipt';
}
const INFLOW_ICON = { spool: 'stock', hotend: 'nozzle', expense: 'goods-receipt' };
/**
 * Short text of an item with symbol and quantity ("🧵 2× Bambu PLA Red").
 * @param {AppReceiptLine} it
 * @returns {string} HTML (escaped)
 */
function inflowItemText(it) {
  const q = goodsReceiptLineQty(it);
  const t = it.kind === 'spool' ? [it.manufacturer, it.material, it.color].filter(Boolean).join(' ')
    : it.kind === 'hotend' ? [it.name, it.size ? `${fmtNum(parseNum(it.size), 2)} mm` : '', it.nozzle_type].filter(Boolean).join(' ') : it.description;
  return `${iconHtml(INFLOW_ICON[it.kind] || 'goods-receipt')} ${q > 1 ? `${q}× ` : ''}${esc(t || '?')}`;
}
/**
 * Parts of a booked receipt: combine identical spools/hotends; used ones do not count
 * @param {{ spools: AppPurchasePart[], hotends: AppPurchasePart[], expenses: { id: number, name: string, price: number, qty: number, used?: number }[] }} d
 *   response of purchases/:id/items
 * @returns {AppIncomingGroup[]}
 */
function inflowPurchaseGroups(d) {
  /** @type {AppIncomingGroup[]} */
  const groups = [];
  /** Sort a row into the matching group (create it if needed). */
  const add = (kind, key, label, row) => {
    let g = groups.find((x) => x.kind === kind && x.key === key);
    if (!g) groups.push(g = { kind, key, label, free: [], used: [] });
    (row.in_use ? g.used : g.free).push(row);
  };
  for (const s of d.spools) add('spool', [s.manufacturer, s.material, s.color, s.weight_g, s.price].join('|'), `${[s.manufacturer, s.material, s.color].filter(Boolean).join(
    ' ')}${s.weight_g && s.weight_g !== DEFAULT_SPOOL_G ? ` · ${fmtWeight(s.weight_g, 2)}` : ''}`, s);
  for (const h of d.hotends) add('hotend', [h.name, h.size, h.nozzle_type, h.flow, h.price].join('|'),
    `${[h.name, h.size ? `${fmtNum(h.size, 2)} mm` : '', h.nozzle_type].filter(
    Boolean).join(' ')}`, h);
  for (const e of d.expenses) groups.push({ kind: 'expense', key: e.id, label: e.name, exp: e, total: e.qty, usedPieces: e.used || 0 });
  return groups;
}
/** this many parts of the group can go back into the incoming list (used spools cannot) @param {AppIncomingGroup} g @returns {number} */
const inflowFreeCount = (g) => (g.kind === 'expense' ? g.total - g.usedPieces : g.free.length);
/** What of a group stays booked because it was used. @param {AppIncomingGroup} g @returns {string} HTML, empty if nothing */
function inflowUsedHtml(g) {
  if (g.usedPieces) return `<div class="line2 small muted">${g.usedPieces} Stück benutzt oder aufgebraucht, bleibt gebucht</div>`;
  if (!g.used || !g.used.length) return '';
  const why = [...new Set(g.used.map((x) => x.in_use))].join(', ');
  return `<div class="line2 small muted">${g.used.length} schon in Benutzung (${why}), bleibt gebucht</div>`;
}
/**
 * One group in the "back to incoming" window with a counter.
 * @param {AppIncomingGroup} g
 * @param {number} i index of the group
 * @returns {string} HTML
 */
function inflowPurchaseGroupHtml(g, i) {
  const n = inflowFreeCount(g), all = g.kind === 'expense' ? g.total : g.free.length + g.used.length;
  const price = g.kind === 'expense' ? g.exp.price : [...g.free, ...g.used].reduce((t, x) => t + (x.price || 0), 0);
  const usedTxt = inflowUsedHtml(g);
  return `<div class="item"><span class="grow"><b>${esc(g.label)}</b>
          <div class="line2 small">${all > 1 ? `${all} Stück · ` : ''}${fmtItemPrice(price)}</div>${usedTxt}</span>
          ${n ? `<span class="inflow-qty"><button type="button" class="icon-btn" data-inflowpick="${i}" data-d="-1" aria-label="weniger">−</button>` +
            `<b data-inflowpickvalue="${i}">0</b><span class="muted small">/${n}</span><button type="button" class="icon-btn" data-inflowpick="${
              i}" data-d="1" aria-label="mehr">+</button>` +
              `</span>` : '<span class="muted small">–</span>'}</div>`;
}
/**
 * chosen quantities → { spools: [ids], hotends: [ids], expenses: { id: count } } for the server
 * @param {AppIncomingGroup[]} groups
 * @param {number[]} qty chosen count per group
 * @returns {{ spools: number[], hotends: number[], expenses: Object<number, number> }}
 */
function inflowPurchaseSelection(groups, qty) {
  const sel = { spools: [], hotends: [], expenses: {} };
  groups.forEach((g, i) => {
    const k = qty[i];
    if (!k) return;
    if (g.kind === 'expense') sel.expenses[g.exp.id] = k;
    else sel[g.kind === 'spool' ? 'spools' : 'hotends'].push(...g.free.slice(0, k).map((x) => x.id));
  });
  return sel;
}
/**
 * Counter +/−, "all" and "none" in the "back to incoming" window; changes qty directly.
 * @param {AppIncomingGroup[]} groups
 * @param {number[]} qty chosen count per group
 * @returns {void}
 */
function inflowWirePurchaseCounters(groups, qty) {
  /** Update counter and sum. */
  const upd = () => {
    groups.forEach((g, i) => {
      const el = $(`[data-inflowpickvalue="${i}"]`);
      if (el) el.textContent = String(qty[i]);
    });
    const n = qty.reduce((a, b) => a + b, 0);
    $('#inflow-pick-sum').textContent = n ? `${n} ${n === 1 ? 'Teil wandert' : 'Teile wandern'} nach „Unterwegs“.` : 'Mit + wählen, wie viele noch nicht da sind.';
  };
  $$('#modal [data-inflowpick]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.inflowpick);
    qty[i] = Math.min(inflowFreeCount(groups[i]), Math.max(0, qty[i] +
    Number(
    b.dataset.d))); upd(); }));
  $('#inflow-pick-all').addEventListener('click', () => {
    groups.forEach((g, i) => { qty[i] = inflowFreeCount(g); });
    upd();
  });
  $('#inflow-pick-none').addEventListener('click', () => {
    qty.fill(0);
    upd();
  });
  upd();
}
/**
 * Booked receipt: individual parts (or only part of the quantity) back into the incoming list.
 * @param {{id: number, date: string, shop?: string, order_no?: string}} p  entry from "recent receipts"
 * @returns {Promise<void>}
 */
async function inflowPurchaseDialog(p) {
  let d;
  try { d = await api('GET', `purchases/${p.id}/items`); } catch (e) { fail(e); return; }
  const groups = inflowPurchaseGroups(d);
  const qty = groups.map(() => 0);
  formOpenModal({ title: 'Zurück nach Unterwegs',
    body: `<p class="muted small" data-css="margin-top:0">Eingang vom ${fmtDate(p.date)}${p.shop ? ` · ${esc(p.shop)}` : ''}${p.order_no ? ` · Nr. ${esc(
      p.order_no)}` : ''}. Wähle, was <b>noch nicht da</b> ist. Das kommt aus dem Lager raus und wartet unter „Unterwegs“. Der Rest bleibt gebucht.</p>
      <div class="card">${groups.map(inflowPurchaseGroupHtml).join('')}</div>
      <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm" id="inflow-pick-all">Alles Freie auswählen</button>` +
        `<button type="button" class="btn sm" id="inflow-pick-none">Nichts</button></div>
      <p class="small muted" id="inflow-pick-sum" data-css="margin-bottom:0"></p>`,
    submitLabel: 'Nach Unterwegs', cancelLabel: 'Abbrechen',
    /** Put the chosen quantities of the purchase into the incoming list. */
    async onSubmit() {
      const sel = inflowPurchaseSelection(groups, qty);
      if (!sel.spools.length && !sel.hotends.length && !Object.keys(sel.expenses).length) throw new Error('Nichts ausgewählt. Wähle mit + die Anzahl, die noch nicht da ist');
      await api('POST', `purchases/${p.id}/inflow`, { sel });
      toast('Liegt jetzt unter „Unterwegs“');
      try { state.spools = await api('GET', 'spools'); } catch { /* the stock page reloads at the next opening anyway */ }
      location.hash = '#inflow';
    },
  });
  inflowWirePurchaseCounters(groups, qty);
}
/** Label of the book button depending on the arrived quantity. @param {AppReceiptLine[]} items @returns {string} */
function inflowBookLabel(items) {
  const n = items.reduce((t, it) => t + inflowArr(it), 0), all = items.reduce((t, it) => t + inflowQty(it), 0);
  return n && n < all ? `${n} von ${all} Stück angekommen: buchen` : 'Ist da: Ware einbuchen';
}

/* ---------- Page „Im Zulauf“ ---------- */
/**
 * Whole days since a date.
 * @param {string} d date (ISO, only the first 10 characters count)
 * @returns {number}
 */
const inflowDaysAgo = (d) => Math.round((Date.parse(today()) - Date.parse(String(d).slice(0, 10))) / MS_PER_DAY); // calendar days
/**
 * „heute“ or „vor n Tagen“.
 * @param {string} d date (ISO)
 * @returns {string}
 */
const inflowDaysAgoText = (d) => {
  const days = inflowDaysAgo(d);
  if (days < 0) return `am ${fmtDate(String(d).slice(0, 10))}`; // a date ahead of this device's clock
  return days === 0 ? 'heute' : `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;
};
/**
 * one item: for several pieces a counter (how many are here?), for one piece a tick
 * @param {AppIncoming} x
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @returns {string} HTML
 */
function inflowItemHtml(x, it, i) {
  if (inflowQty(it) > 1) {
    return `<div class="inflow-item${inflowArr(it) === inflowQty(it)
      ? ' on' : ''}"><span class="inflow-qty"><button type="button" class="icon-btn" data-inflowarrived="${x.id}:${i}" data-d="-1" aria-label="weniger da">−</button><b>${inflowArr(
        it)}</b><span class="muted">/${inflowQty(
          it)}</span><button type="button" class="icon-btn" data-inflowarrived="${x.id}:${i}" data-d="1" aria-label="mehr da">+</button></span><span>${inflowItemText(
            it)}</span></div>`;
  }
  return `<label class="inflow-item${it.arrived ? ' on' : ''}"><input type="checkbox" data-inflowitem="${x.id}:${i}"${it.arrived ? ' checked' : ''}> <span>${inflowItemText(
    it)}</span></label>`;
}
/** A foreign currency mail names no euro prices: the lines stay open until the user enters them. @param {Partial<AppReceiptDraft>} d @returns {string} HTML */
function inflowOpenPriceHtml(d) {
  if (!goodsReceiptOpenPrices(d)) return '';
  return '<div class="small warn-txt">⚠ Die Mail nennt keine Euro-Preise. Trag sie beim Buchen ein.</div>';
}
/**
 * Card of an order in the incoming list with items and buttons.
 * @param {AppIncoming} x
 * @returns {string} HTML
 */
function inflowCardHtml(x) {
  const d = x.draft || /** @type {Partial<AppReceiptDraft>} */ ({ items: [] });
  const late = x.expected && x.expected < today();
  return `<div class="card card-pad" data-css="margin-bottom:10px">
        <div data-css="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b>${esc(x.shop || 'ohne Shop')}</b>
          <span class="price">${fmtItemPrice(x.total)}</span></div>
        <div class="small muted">bestellt ${fmtDate(x.date)} · ${inflowDaysAgoText(x.date)}${x.order_no ? ` · Nr. ${esc(x.order_no)}` : ''}</div>
        ${x.expected ? `<div class="small ${late ? 'warn-txt' : ''}">${late ? '⚠ sollte schon da sein: ' : 'erwartet: '}${fmtDate(x.expected)}</div>` : ''}
        ${x.note ? `<div class="small"><i>${esc(x.note)}</i></div>` : ''}
        ${inflowOpenPriceHtml(d)}${trackingHtml(d, x.shop)}
        <div class="small inflow-items" data-css="margin:6px 0">${d.items.map((it, i) => inflowItemHtml(x, it, i)).join('')}</div>
        ${d.items.length > 1 || d.items.some((it) => inflowQty(it) > 1)
          ? '<div class="small muted" data-css="margin:-2px 0 6px">Wähle mit Haken bzw. Zähler, was angekommen ist. Die App bucht nur das, der Rest bleibt unterwegs.</div>' : ''}
        <div class="btn-row" data-css="flex-wrap:wrap">
          <button class="btn primary sm" data-inflowbook="${x.id}" data-route="goods-receipt">${inflowBookLabel(d.items)}</button>
          <button class="btn sm" data-inflowexpected="${x.id}">${iconHtml('calendar')} Erwartet am${feat('shipments') ? ' / Sendung' : ''}</button>
          <button class="icon-btn" data-inflowdel="${x.id}" aria-label="Aus „Unterwegs“ löschen" title="Aus „Unterwegs“ löschen (z. B. storniert)">${ICON.trash}</button>
        </div></div>`;
}
/**
 * Content of the "incoming" page.
 * @param {AppIncoming[]} list
 * @param {AppPurchaseCounts} counts counters for the tabs
 * @returns {string} HTML
 */
function inflowPageHtml(list, counts) {
  return `
    ${purchaseTabsHtml('inflow', counts)}
    <p class="muted small" data-css="margin:0 2px 10px">Bestellt, aber noch nicht da. Tippe erst auf
      <b>„Ist da: Ware einbuchen“</b>, wenn die Ware angekommen ist. Dann kommt sie ins Lager. Nach „Unterwegs“ kommt eine Bestellung aus der
      ${featPageLink('#order-mail', 'Bestellmail')}, aus ${featPageLink('#goods-receipt', 'Ware einbuchen')} (Unterwegs) oder aus „Zuletzt eingebucht“
      (${iconHtml('truck')} bei einem schon gebuchten
      Eingang).</p>
    ${list.length && feat('unpack_scan')
      ? '<button type="button" class="btn primary block" id="inflow-scan" data-css="margin-bottom:10px">' + iconHtml('camera') +
        ' Auspacken: Karton scannen</button>' + `
      <p class="small muted" data-css="margin:-4px 2px 10px">Hakt die passende Rolle als angekommen ab.</p>
      <form id="inflow-codeform" data-css="display:flex;gap:6px;margin-bottom:10px">
        <input type="text" id="inflow-code" data-usbscan placeholder="Nummer eintippen, z. B. C33/023" aria-label="Nummer eintippen oder mit dem Handscanner lesen"
          autocomplete="off" autocapitalize="characters" spellcheck="false" data-css="flex:1;min-width:0">
        <button class="btn" type="submit">OK</button>
      </form>` : ''}
    ${list.length ? list.map(inflowCardHtml).join('') : illustrationsEmptyHtml('Nichts unterwegs, alles da.')}`;
}
/**
 * first matching spool in the incoming list that has not fully arrived, count up by 1; false = nothing matches
 * @param {AppIncoming[]} list
 * @param {{ manufacturer: string, material: string, color?: string }} s variety for the scanned code
 * @returns {Promise<boolean>}
 */
async function inflowMarkArrived(list, s) {
  list = await api('GET', 'incoming'); // count up from what the server holds, another device may have ticked meanwhile
  const eq = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const fits = (y) => y.kind === 'spool' && eq(y.manufacturer, s.manufacturer) && eq(y.material, s.material) && eq(y.color, s.color) && inflowArr(y) < inflowQty(y);
  const x = list.find((inc) => (inc.draft && inc.draft.items || []).some(fits));
  if (!x) return false;
  const it = x.draft.items.find(fits);
  const v = inflowArr(it) + 1;
  it.arrived_qty = v; it.arrived = v === inflowQty(it);
  await inflowSaveLine(x.id, it);
  toast(`✓ ${scanSortName(s)} angekommen${inflowQty(it) > 1 ? ` (${v} von ${inflowQty(it)})` : ''}${x.shop ? ` · ${x.shop}` : ''}`);
  return true;
}
const INFLOW_NOT_A_CARTON = 'Das ist ein Deckel-/Fach-Code. Scanne den Strichcode auf dem Karton';
/** Scan carton → variety (remembered barcode) → tick off the matching spool in the incoming list @param {AppIncoming[]} list @returns {Promise<void>} */
async function inflowScanCarton(list) {
  const f = await scanPickPhoto();
  if (!f) return;
  try {
    const r = await scanReadCodeFromFile(f);
    if (!r || r.kind !== 'ean') { toast(r ? INFLOW_NOT_A_CARTON : 'Kein Strichcode erkannt: näher heran, gerade halten, gut beleuchten'); return; }
    await inflowHandleCode(list, r.value);
  } catch (e) { fail(e); }
}
/**
 * Code (barcode or number) → variety → tick off the matching spool in the incoming list.
 * @param {AppIncoming[]} list
 * @param {string} code
 * @returns {Promise<void>}
 */
async function inflowHandleCode(list, code) {
  const s = await scanSortForCode(code);
  if (!s) return;
  if (await inflowMarkArrived(list, s)) { renderInflow(); return; }
  toast(`${scanSortName(s)} steht nicht (mehr) unter „Unterwegs“`);
}
/** Typed number or handheld scanner (writes like a keyboard, Enter): tick off the code. @param {AppIncoming[]} list @param {Event} ev submit @returns {Promise<void>} */
async function inflowSubmitTypedCode(list, ev) {
  ev.preventDefault();
  const code = inputValue('#inflow-code').trim().toUpperCase().replace(/\s+/g, '').replace(INV_SCANNER_JUNK, '');
  if (scanTypedLink(code)) { toast(INFLOW_NOT_A_CARTON); return; }
  if (!INV_CODE_RE.test(code)) { toast('Tippe die Nummer so ein, wie sie draufsteht (z. B. C33/023 oder die EAN)'); return; }
  try { await inflowHandleCode(list, code); } catch (e) { fail(e); }
}
/** One save after the other: two quick ticks must not read the same state and undo each other. */
let inflowSaving = Promise.resolve();
/**
 * Store the arrived state of one line in the entry as the server holds it now.
 * @param {number} id id of the incoming entry
 * @param {Object<string, any>} line the line with its new state
 * @returns {Promise<void>}
 */
function inflowSaveLine(id, line) {
  inflowSaving = inflowSaving.catch(() => {}).then(async () => { // an earlier failure was reported by its own caller
    const now = await inflowEntry(id);
    const target = now?.draft?.items.find((y) => (/** @type {any} */ (y)).line_id === line.line_id);
    if (!target) { toast('Diese Zeile gibt es nicht mehr, die Liste ist neu geladen'); renderInflow(); return; }
    Object.assign(target, { arrived: line.arrived, arrived_qty: line.arrived_qty });
    await api('PUT', `incoming/${now.id}`, { draft: now.draft });
  });
  return inflowSaving;
}
/**
 * Change the arrived state of an item and save it right away
 * @param {AppIncoming[]} list
 * @param {number} id id of the incoming entry
 * @param {Object<string, any>} line the changed line
 * @returns {Promise<void>}
 */
async function inflowSaveArrived(list, id, line) {
  const x = list.find((y) => y.id === id);
  const btn = $(`[data-inflowbook="${id}"]`);
  if (btn) btn.textContent = inflowBookLabel(x.draft.items);
  try { await inflowSaveLine(id, line); } catch (e) { fail(e); }
}
/** Wire up ticks and counters "arrived"; every change is saved right away. @param {AppIncoming[]} list @returns {void} */
function inflowWireArrived(list) {
  /** Key "id:index" → incoming entry and the item in it. */
  const itemOf = (key) => {
    const [id, i] = key.split(':').map(Number);
    return { id, it: list.find((y) => y.id === id).draft.items[i] };
  };
  // counter for several pieces: how many are here?
  $$('[data-inflowarrived]').forEach((b) => b.addEventListener('click', () => {
    const { id, it } = itemOf(b.dataset.inflowarrived);
    const v = Math.min(inflowQty(it), Math.max(0, inflowArr(it) + Number(b.dataset.d)));
    it.arrived_qty = v; it.arrived = v === inflowQty(it);
    const row = b.closest('.inflow-item');
    $('b', row).textContent = String(v);
    row.classList.toggle('on', it.arrived);
    inflowSaveArrived(list, id, it);
  }));
  // tick = arrived; saved right away
  /** @type {HTMLInputElement[]} */ ($$('[data-inflowitem]')).forEach((cb) => cb.addEventListener('change', () => {
    const { id, it } = itemOf(cb.dataset.inflowitem);
    it.arrived = cb.checked;
    cb.closest('.inflow-item').classList.toggle('on', cb.checked);
    inflowSaveArrived(list, id, it);
  }));
}
/** The fields of the window „Lieferung erwartet“ as an entry holds them. @param {AppIncoming} x @returns {Object<string, any>} */
function inflowExpectedValues(x) {
  const t = (/** @type {any} */ (x.draft))?.tracking?.[0] || {};
  return { expected: x.expected || '', note: x.note || '', track_no: t.no || '', track_carrier: t.carrier || '' };
}
/** Save what was changed there. @param {AppIncoming} x entry as drawn @param {HTMLFormElement} form @returns {Promise<boolean>} false = stay */
async function inflowSaveExpected(x, form) {
  let now = x;
  /** The value as the server holds it now. */
  const load = async () => { const found = await inflowEntry(x.id); if (!found) return null; now = found; return inflowExpectedValues(found); };
  const edit = await formChangesCheck(form, { build: (d) => d, seen: inflowExpectedValues(x), load });
  if (!edit) return false;
  if (!Object.keys(edit.body).length) return true;
  const values = formChangesMerged(formData(form), edit), draft = /** @type {any} */ ({ ...now.draft });
  if ('track_no' in edit.body || 'track_carrier' in edit.body) trackingFromForm(draft, values, x.shop);
  await api('PUT', `incoming/${now.id}`, { draft, expected: values.expected || null, note: values.note || null });
  return true;
}
/** Window „Lieferung erwartet“: date, shipment and note of an incoming entry. @param {AppIncoming} x @returns {void} */
function inflowExpectedDialog(x) {
  formOpenModal({
    title: 'Lieferung erwartet',
    body: `<div class="form-grid"><label class="field">Erwartet am<input type="date" name="expected" value="${esc(x.expected || '')}"${dateAttrs()}></label>
        ${trackingFields(x.draft)}
        <label class="field full">Notiz<input type="text" name="note" value="${esc(x.note || '')}" placeholder="z. B. Sendungsnummer, kommt in 2 Paketen"></label></div>`,
    /**
     * Save the expected date, shipment tracking and note of the delivery.
     * @param {Object<string, any>} f Formularwerte
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(f, form) {
      if (!await inflowSaveExpected(x, form)) return false;
      renderInflow();
      return true;
    },
  });
}
/** Delete an order from the incoming list after confirmation (with "undo"). @param {AppIncoming} x @returns {Promise<void>} */
async function inflowDeleteIncoming(x) {
  if (!confirm(`Bestellung bei ${x.shop
    || 'ohne Shop'} aus „Unterwegs“ löschen?\n\nNur wenn sie storniert wurde oder nie kommt. Angekommene Ware buchst du besser mit „Ware einbuchen“. ${
    ''}Die Bestellung liegt 30 Tage im Papierkorb.`)) return;
  try {
    const r = await api('DELETE', `incoming/${x.id}`);
    undoToast('Aus „Unterwegs“ gelöscht', r, renderInflow);
    renderInflow();
  } catch (e) { fail(e); }
}
/** Wire up the buttons of the "incoming" page. @param {AppIncoming[]} list @returns {void} */
function inflowWire(list) {
  purchaseWireTabs();
  const byId = (b, k) => list.find((x) => x.id === Number(b.dataset[k]));
  $('#inflow-scan')?.addEventListener('click', () => inflowScanCarton(list));
  $('#inflow-codeform')?.addEventListener('submit', (ev) => inflowSubmitTypedCode(list, ev));
  $$('[data-inflowbook]').forEach((b) => b.addEventListener('click', () => inflowIncomingToGoodsReceipt(byId(b, 'inflowbook'), true)));
  inflowWireArrived(list);
  $$('[data-inflowexpected]').forEach((b) => b.addEventListener('click', () => inflowExpectedDialog(byId(b, 'inflowexpected'))));
  $$('[data-inflowdel]').forEach((b) => b.addEventListener('click', lockedClick(() => inflowDeleteIncoming(byId(b, 'inflowdel')))));
}
/** "Incoming" page: ordered goods not yet delivered. @returns {Promise<void>} */
async function renderInflow() {
  routerSetTitle('Unterwegs');
  routerSetTopinfo('');
  let list;
  try { list = await api('GET', 'incoming'); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  routerSetTopinfo(list.length ? `${list.length} offen` : '');
  const counts = await purchaseCounts();
  view.innerHTML = inflowPageHtml(list, counts);
  inflowWire(list);
}
