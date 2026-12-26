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
 * Dialog „Nichts zu bestellen“.
 * @param {number} leadDays the suggestion looks this many days ahead
 * @returns {void}
 */
function suggestionNothingDialog(leadDays) {
  formOpenModal({ title: 'Bestellvorschlag',
    body: `<p data-css="margin-top:0">✅ <b>Nichts zu bestellen.</b></p><p class="muted small">Lager, Zulauf und Einkaufszettel decken alle Sorten mit Mindestbestand, `
      + `und keine Sorte geht ${plural(leadDays, 'am nächsten Tag', `in den nächsten ${leadDays} Tagen`)} aus.</p>`,
    submitLabel: 'OK', cancelLabel: 'Schließen', onSubmit() {} });
}
/** "Order suggestion" dialog: missing filament types by shop, adjust quantities, put on the shopping list. @returns {Promise<void>} */
async function suggestionDialog() {
  let data;
  try { data = await api('GET', 'order/suggest'); } catch (e) {
    fail(e);
    return;
  }
  if (!data.items.length) { suggestionNothingDialog(data.lead_days); return; }
  const quantities = data.items.map((it) => it.need); // index as in data.items (data-osel, data-oq)
  formOpenModal({
    title: 'Bestellvorschlag',
    body: `<p class="muted small" data-css="margin-top:0">Das fehlt, abzüglich Lager, Zulauf und Einkaufszettel. Jede Sorte steht beim Shop mit dem besten letzten Preis.</p>
      ${[...suggestionGroups(data.items)].map(([shop, items]) => `<div class="section-title"><span>${esc(shop)}</span><span>${items.length}</span></div>
        <div class="card">${items.map((it) => suggestionItemHtml(it, data.items.indexOf(it), quantities)).join('')}</div>`).join('')}`,
    submitLabel: '🛒 Auf den Einkaufszettel', cancelLabel: 'Abbrechen',
    onSubmit: () => suggestionSubmit(data.items, quantities),
  });
  $$('#modal [data-oq]').forEach((b) => b.addEventListener('click', () => {
    const k = Number(b.dataset.oq);
    quantities[k] = Math.max(0, Math.min(SUGGESTION_MAX_QTY, quantities[k] + Number(b.dataset.d)));
    $(`[data-oqv="${k}"]`).textContent = quantities[k];
  }));
}
/** Groups the suggestions by the shop with the best last price. @param {WsOrderItem[]} items @returns {Map<string, WsOrderItem[]>} */
function suggestionGroups(items) {
  const groups = new Map();
  for (const it of items) {
    const shop = it.best ? it.best.shop : 'Noch nie gekauft';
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
 * @returns {string} HTML
 */
function suggestionItemHtml(it, k, quantities) {
  return `<div class="item">
          <input type="checkbox" data-osel="${k}" checked aria-label="übernehmen">
          ${dot(it.color, 'sm', it.color_hex)}
          <span class="grow"><b>${esc(suggestionLabel(it))}</b>
            <div class="line2 small">${it.reasons.map(esc).join(' · ')}</div>
            ${it.suppliers.length ? `<div class="line2 small muted">${it.suppliers.slice(0, SUGGESTION_SUPPLIERS_SHOWN).map(suggestionSupplierText).join(
              '<br>')}</div>` : '<div class="line2 small muted">noch nie gekauft</div>'}</span>
          <span class="inflow-qty"><button type="button" class="icon-btn" data-oq="${k}" data-d="-1" aria-label="weniger">−</button><b data-oqv="${k}">${quantities[
            k]}</b><button type="button" class="icon-btn" data-oq="${k}" data-d="1" aria-label="mehr">+</button></span>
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
