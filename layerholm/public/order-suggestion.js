'use strict';
/* Layerholm – order suggestion: which filament types should be bought again soon, with previous shops and prices. */
// Prefix: suggestion (order suggestion) – global names of this file are called suggestion… or SUGGESTION_… (tools/global-names.mjs checks this)

/* ================= Order suggestion ================= */
// What is missing (minimum stock, short range) – grouped by the shop with the best last price.
const SUGGESTION_MAX_QTY = 50;
const SUGGESTION_SUPPLIERS_SHOWN = 3;
const SUGGESTION_LEAD_DEFAULT = 21;
/** Manufacturer, material and color as one label. @param {WsOrderItem} it @returns {string} */
const suggestionLabel = (it) => [it.manufacturer, it.material, it.color].filter(Boolean).join(' ');
/**
 * "Order suggestion" section of the settings: lead time and delivery time per retailer.
 * @param {SettingsView} st settings
 * @param {(key: string, label: string, value: any) => string} num number field of the settings
 * @returns {string} HTML
 */
function suggestionSettingsHtml(st, num) {
  return `<div class="section-title"><span>Bestellvorschlag</span></div>
    <div class="form-grid">${num('order_lead_days', 'Vorlauf: reicht der Vorrat noch … Tage? (sonst vorschlagen)', st.order_lead_days ?? SUGGESTION_LEAD_DEFAULT)}
      <label class="field full">Lieferzeit je Händler (eine Zeile je Händler, „Name: Tage“)<textarea name="shop_lead_days" rows="3" maxlength="2000"
        placeholder="Bambu Lab Shop: 5">${esc(st.shop_lead_days || '')}</textarea>
        <span class="muted small">Gilt für Sorten, die du dort zuletzt am günstigsten gekauft hast. Eine eigene Lieferzeit an der Sorte geht vor.</span></label></div>`;
}
/**
 * What nobody wants to buy again, with the way back.
 * @param {WsOrderItem[]} stopped
 * @returns {string} HTML
 */
const suggestionStoppedHtml = (stopped) => (stopped.length ? `<div class="section-title"><span>Bestellst du nicht mehr</span><span>${stopped.length}</span></div>
  <div class="card">${stopped.map((it) => `<div class="item"><span class="grow">${esc(suggestionLabel(it))}</span>
    <button type="button" class="btn sm" data-oback="${esc(it.key)}">Wieder vorschlagen</button></div>`).join('')}</div>` : '');
/**
 * Varieties used up lately that have no minimum stock: not part of the suggestion, one tap puts them on the list or ends the offer.
 * @param {WsOrderItem[]} usedUp
 * @returns {string} HTML
 */
const suggestionUsedUpHtml = (usedUp) => (usedUp.length ? `<div class="section-title"><span>Aufgebraucht, ohne Mindestbestand</span><span>${usedUp.length}</span></div>
  <div class="card">${usedUp.map((it, k) => `<div class="item order-row">${spoolDot(it, 'sm')}<span class="grow">${esc(suggestionLabel(it))}</span>
    <span class="order-foot"><button type="button" class="linkbtn small" data-ostop="${esc(it.key)}">Nicht mehr bestellen</button>
    <button type="button" class="btn sm" data-oadd="${k}">+ Einkaufszettel</button></span></div>`).join('')}</div>` : '');
/** Put one roll of a used-up variety on the list and draw the window anew. @param {WsOrderItem} it @param {Map<string, SuggestionPick>} picks @returns {Promise<void>} */
async function suggestionAddUsedUp(it, picks) {
  try { await api('POST', 'shopping', { kind: 'spool', manufacturer: it.manufacturer, material: it.material, color: it.color, qty: 1 }); } catch (e) { fail(e); return; }
  toast(`${suggestionLabel(it)} steht auf dem Einkaufszettel`);
  if (location.hash.startsWith('#purchase')) renderPurchase();
  await suggestionDialog(picks);
}
/**
 * Dialog „Nichts zu bestellen“.
 * @param {number} leadDays the suggestion looks this many days ahead
 * @param {WsOrderItem[]} stopped what nobody wants to buy again
 * @param {WsOrderItem[]} usedUp used up, no minimum stock
 * @returns {void}
 */
function suggestionNothingDialog(leadDays, stopped, usedUp) {
  const soon = plural(leadDays, 'am nächsten Tag', `in den nächsten ${leadDays} Tagen`);
  const why = usedUp.length ? 'Kein Mindestbestand ist unterschritten. Die Sorten unten sind aufgebraucht, haben aber keinen Mindestbestand.'
    : `Lager, Unterwegs und Einkaufszettel decken alle Mindestbestände und Farb-Alarme, und keine Sorte geht ${soon} aus.`;
  formOpenModal({ title: 'Bestellvorschlag',
    body: `${usedUp.length ? '' : illustrationsEmptyHtml('<b>Nichts zu bestellen.</b>')}<p class="muted small">${why}</p>
      ${suggestionUsedUpHtml(usedUp)}${suggestionStoppedHtml(stopped)}`,
    submitLabel: 'OK', cancelLabel: 'Schließen', onSubmit() {} });
}
/**
 * Stop suggesting a variety or start again; the window keeps the quantities and ticks chosen so far.
 * @param {string} key
 * @param {boolean} stopped
 * @param {Map<string, SuggestionPick>} picks
 * @returns {Promise<void>}
 */
async function suggestionStop(key, stopped, picks) {
  try { await api('POST', 'order/stopped', { key, stopped }); } catch (e) { fail(e); return; }
  await suggestionDialog(picks);
}
/** What is chosen in the open window. @param {WsOrderItem[]} items @param {number[]} quantities @returns {Map<string, SuggestionPick>} */
const suggestionPicks = (items, quantities) => new Map(items.map((it, k) => [it.key, { qty: quantities[k], on: inputEl(`[data-osel="${k}"]`).checked }]));
/** @typedef {{ qty: number, on: boolean }} SuggestionPick quantity and tick of one row */
/** The buttons − and + of the rows. @param {number[]} quantities changed in place @returns {void} */
function suggestionQtyWire(quantities) {
  $$('#modal [data-oq]').forEach((b) => b.addEventListener('click', () => {
    const k = Number(b.dataset.oq);
    quantities[k] = Math.max(0, Math.min(SUGGESTION_MAX_QTY, quantities[k] + Number(b.dataset.d)));
    $(`[data-oqv="${k}"]`).textContent = String(quantities[k]);
  }));
}
/**
 * "Order suggestion" dialog: missing filament types by shop, adjust quantities, put on the shopping list.
 * @param {Map<string, SuggestionPick>} [picks] what was chosen before the window was drawn anew
 * @returns {Promise<void>}
 */
async function suggestionDialog(picks = new Map()) {
  let data;
  try { data = await api('GET', 'order/suggest'); } catch (e) {
    fail(e);
    return;
  }
  if (!data.items.length) {
    suggestionNothingDialog(data.lead_days, data.stopped, data.used_up);
    suggestionStopWire(() => picks, data.used_up);
    return;
  }
  const quantities = data.items.map((it) => picks.get(it.key)?.qty ?? it.need); // index as in data.items (data-osel, data-oq)
  formOpenModal({
    title: 'Bestellvorschlag',
    body: `<p class="muted small" data-css="margin-top:0">Das fehlt, abzüglich Lager, Unterwegs und Einkaufszettel. Jede Sorte steht beim Shop mit dem besten letzten Preis.</p>
      ${[...suggestionGroups(data.items)].map(([shop, items]) => `<div class="section-title"><span>${esc(shop)}</span><span>${items.length}</span></div>
        <div class="card">${items.map((it) => suggestionItemHtml(it, data.items.indexOf(it), quantities, picks.get(it.key)?.on ?? true)).join(
          '')}</div>`).join('')}${suggestionUsedUpHtml(data.used_up)}${suggestionStoppedHtml(data.stopped)}`,
    submitLabel: 'Auf den Einkaufszettel', cancelLabel: 'Abbrechen',
    onSubmit: () => suggestionSubmit(data.items, quantities),
  });
  suggestionQtyWire(quantities);
  suggestionStopWire(() => suggestionPicks(data.items, quantities), data.used_up);
}
/**
 * Wire „Nicht mehr bestellen“, „Wieder vorschlagen“ and „+ Einkaufszettel“ of used-up varieties.
 * @param {() => Map<string, SuggestionPick>} picks what is chosen right now
 * @param {WsOrderItem[]} usedUp
 * @returns {void}
 */
function suggestionStopWire(picks, usedUp) {
  $$('#modal [data-oadd]').forEach((b) => b.addEventListener('click', lockedClick(() => suggestionAddUsedUp(usedUp[Number(b.dataset.oadd)], picks()))));
  $$('#modal [data-ostop]').forEach((b) => b.addEventListener('click', lockedClick(() => suggestionStop(b.dataset.ostop || '', true, picks()))));
  $$('#modal [data-oback]').forEach((b) => b.addEventListener('click', lockedClick(() => suggestionStop(b.dataset.oback || '', false, picks()))));
}
/** Groups the suggestions by the shop with the best last price. @param {WsOrderItem[]} items @returns {Map<string, WsOrderItem[]>} */
function suggestionGroups(items) {
  const groups = new Map();
  for (const it of items) {
    const shop = it.best ? it.best.shop : 'Ohne gespeicherten Preis';
    if (!groups.has(shop)) groups.set(shop, []);
    groups.get(shop).push(it);
  }
  return groups;
}
/**
 * Row of a filament type: selection, reasons, shops, quantity −/+.
 * @param {WsOrderItem} it
 * @param {number} k Index in data.items
 * @param {number[]} quantities quantities per index
 * @param {boolean} on ticked
 * @returns {string} HTML
 */
function suggestionItemHtml(it, k, quantities, on) {
  return `<div class="item order-row">
          <input type="checkbox" data-osel="${k}"${on ? ' checked' : ''} aria-label="übernehmen">
          ${spoolDot(it, 'sm')}
          <span class="grow"><b>${esc(suggestionLabel(it))}</b>
            <div class="line2 small">${it.reasons.map(esc).join(' · ')}</div>
            ${it.suppliers.length ? `<div class="line2 small muted">${it.suppliers.slice(0, SUGGESTION_SUPPLIERS_SHOWN).map(suggestionSupplierText).join(
              '<br>')}</div>` : '<div class="line2 small muted">kein Preis gespeichert</div>'}</span>
          <span class="order-foot"><button type="button" class="linkbtn small" data-ostop="${esc(it.key)}">Nicht mehr bestellen</button>
            <span class="inflow-qty"><button type="button" class="icon-btn" data-oq="${k}" data-d="-1" aria-label="weniger">−</button><b data-oqv="${k}">${quantities[
            k]}</b><button type="button" class="icon-btn" data-oq="${k}" data-d="1" aria-label="mehr">+</button></span></span>
        </div>`;
}
/**
 * Shop with last (and possibly cheapest) price and date.
 * @param {WsOrderSupplier} s
 * @returns {string} HTML
 */
const suggestionSupplierText = (s) => `${esc(s.shop)} ${fmtEur(s.last_price)}${s.min_price < s.last_price ? ` (ab ${fmtEur(s.min_price)})` : ''} · ${fmtDate(s.last_date)}`;
/**
 * Put the selected filament types with quantity on the shopping list; Error without a selection.
 * @param {WsOrderItem[]} items
 * @param {number[]} quantities quantities per index
 * @returns {Promise<void>}
 */
async function suggestionSubmit(items, quantities) {
  const picked = items.map((it, k) => ({ it, k })).filter(({ k }) => inputEl(`[data-osel="${k}"]`).checked && quantities[k] > 0);
  if (!picked.length) throw new Error('Nichts ausgewählt');
  for (const { it, k } of picked) {
    await api('POST', 'shopping', { kind: 'spool', manufacturer: it.manufacturer, material: it.material, color: it.color, qty: quantities[k],
      price: it.best ? it.best.last_price : null, notes: it.best ? `zuletzt bei ${it.best.shop}` : null });
  }
  toast(`${picked.length} ${picked.length === 1 ? 'Sorte' : 'Sorten'} auf dem Einkaufszettel`);
  if (location.hash.startsWith('#purchase')) renderPurchase();
}
