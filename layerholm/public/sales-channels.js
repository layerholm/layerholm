'use strict';
/* Layerholm – sales channels and packaging (feature "sales_channels"): channel templates under Settings › Invoices & quotes (setting
   sales_channels, server checks in lib/billing/offer-extras.js), selection and invoice in the project's calculation (projects.js).
   Depends on: basics.js (state, esc, $, $$, api, toast, fail, fmtEur, fmtNum), feature check feat(). */
// Prefix: chnl – global names in this file start with chnl… or CHNL_… (tools/global-names.mjs checks this)

/**
 * One channel template
 * @typedef {object} ChnlChannel
 * @property {string} name
 * @property {number|string} pct Percent of the price
 * @property {number|string} fixed Fixed amount per order in €
 */
/**
 * Result of the calculation with channel and packaging
 * @typedef {object} ChnlResult
 * @property {number} packaging Packaging in €
 * @property {string} channel Name of the chosen channel or ''
 * @property {string} rule Rule of the channel, e.g. "6.5 % + 0.20 €"
 * @property {number} fee Fees of the channel in €
 * @property {number} grand Price with packaging and fees
 * @property {number} keep What is left above the own costs after fees (net)
 */

/** Divisor for percent and for cents */
const CHNL_PERCENT = 100;
/** Small deduction against rounding errors when rounding up to the cent */
const CHNL_EPSILON = 1e-9;

/** Saved channels. @returns {ChnlChannel[]} */
function chnlList() {
  const list = (state.settings || {}).sales_channels;
  return Array.isArray(list) ? list : [];
}
/** Number with a comma for display and input. @param {number|string} n @returns {string} */
const chnlNum = (n) => String(n ?? '').replace('.', ',');
/** Rule of a channel as text, e.g. "6.5 % + 0.20 €". @param {ChnlChannel} c @returns {string} */
function chnlRule(c) {
  const pct = Number(c.pct) ? `${chnlNum(Number(c.pct))} %` : '', fixed = Number(c.fixed) ? `${Number(c.fixed).toFixed(2).replace('.', ',')} €` : '';
  return [pct, fixed].filter(Boolean).join(' + ') || 'ohne Gebühr';
}
/**
 * Options of the channel selection in the calculation.
 * @param {string|null|undefined} current Chosen channel
 * @returns {string} HTML of the <option> elements
 */
function chnlOptionsHtml(current) {
  const opts = chnlList().map((c) => `<option value="${esc(c.name)}"${c.name === current ? ' selected' : ''}>${esc(c.name)} (${esc(chnlRule(c))})</option>`);
  const gone = formKeptOption(current, chnlList().map((c) => c.name), `${current} (nicht mehr in der Liste)`);
  return `<option value="">kein Kanal</option>${opts.join('')}${gone}`;
}
/**
 * Fields "sales channel" and "packaging" of the calculation (only with the feature and without the slim view).
 * @param {{ quote_channel?: string|null, quote_packaging?: number|null }} p Project
 * @returns {string} HTML
 */
function chnlQuoteFieldsHtml(p) {
  if (!feat('sales_channels')) return '';
  return `<label class="field">Verkaufskanal<select name="quote_channel">${chnlOptionsHtml(p.quote_channel)}</select></label>
    <label class="field">Verpackung (€)<input type="text" inputmode="decimal" name="quote_packaging" placeholder="Preis für den Kunden"
      value="${p.quote_packaging != null ? chnlNum(p.quote_packaging) : ''}"></label>`;
}
/**
 * Price with packaging and fees. The channel takes its share from the final price: final price = (price + packaging + fixed amount) / (1 − percent).
 * So after fees you keep the price from the calculation.
 * @param {number} goods Price of the goods (gross, all pieces)
 * @param {number} self Own costs
 * @param {number} vat VAT in %
 * @param {string} channelName Channel or ''
 * @param {number} packaging Packaging in €
 * @returns {ChnlResult}
 */
function chnlCalc(goods, self, vat, channelName, packaging) {
  const channel = chnlList().find((c) => c.name === channelName), before = goods + packaging;
  const pct = channel ? Number(channel.pct) || 0 : 0, fixed = channel ? Number(channel.fixed) || 0 : 0;
  /** Fee in cents for a price in cents. @param {number} cents @returns {number} */
  const feeCents = (cents) => Math.round(roundCent((cents / CHNL_PERCENT) * pct / CHNL_PERCENT + fixed) * CHNL_PERCENT); // rounded like channelFee on the server
  let grandCents = channel ? Math.ceil(((before + fixed) / (1 - pct / CHNL_PERCENT)) * CHNL_PERCENT - CHNL_EPSILON) : 0;
  // the lowest price that still leaves goods and packaging exactly: otherwise the rows would not add up by a cent
  while (channel && grandCents - 1 - feeCents(grandCents - 1) >= Math.round(before * CHNL_PERCENT)) grandCents--;
  const grand = channel ? grandCents / CHNL_PERCENT : before;
  const fee = channel ? feeCents(grandCents) / CHNL_PERCENT : 0;
  const keep = (grand - fee) / (1 + vat / CHNL_PERCENT) - self;
  return { packaging, channel: channel ? channel.name : '', rule: channel ? chnlRule(channel) : '', fee, grand, keep };
}
/**
 * Rows of the calculation for packaging, fees and profit.
 * @param {ChnlResult} r
 * @param {(label: string, value: number, bold?: boolean) => string} row Table row
 * @returns {string} HTML
 */
function chnlRowsHtml(r, row) {
  if (!r.packaging && !r.channel) return '';
  const fee = r.channel ? row(`+ Gebühren ${esc(r.channel)} (${esc(r.rule)})`, r.fee) : '';
  const keep = r.channel ? row('Dir bleibt nach den Gebühren (netto, über den Selbstkosten)', r.keep) : '';
  return `${r.packaging ? row('+ Verpackung', r.packaging) : ''}${fee}${row('Gesamt mit Verpackung und Gebühren', r.grand, true)}${keep}`;
}
/**
 * Rows for the quote text to copy.
 * @param {{ packaging?: number, channel?: string, fee?: number, grand?: number }} last
 * @param {(v: number) => string} money Amount as text
 * @returns {string[]}
 */
function chnlTextLines(last, money) {
  if (!last.packaging && !last.channel) return [];
  const pack = last.packaging ? `Verpackung: ${money(last.packaging)}` : '', fee = last.channel ? `Gebühren ${last.channel}: ${money(last.fee || 0)}` : '';
  return [pack, fee, `Gesamt: ${money(last.grand || 0)}`].filter(Boolean);
}

/* ---------- Settings › Invoices & quotes › Sales channels ---------- */
/**
 * One row of the list in the form.
 * @param {ChnlChannel} c
 * @returns {string} HTML
 */
const chnlRowHtml = (c) => `<div class="chnl-row" data-css="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
    <input type="text" name="chnl_name" value="${esc(c.name)}" placeholder="Name, z. B. Etsy" maxlength="40" data-css="flex:1 1 100%" aria-label="Name des Kanals">
    <input type="text" inputmode="decimal" name="chnl_pct" value="${esc(chnlNum(c.pct))}"
      placeholder="Prozent (%)" maxlength="6" data-css="width:8em" aria-label="Prozent vom Preis">
    <input type="text" inputmode="decimal" name="chnl_fixed" value="${esc(chnlNum(c.fixed))}"
      placeholder="Fest (€)" maxlength="8" data-css="width:8em" aria-label="Fester Betrag in Euro">
    <button type="button" class="btn sm" data-chnl-del aria-label="Kanal entfernen">✕</button></div>`;
/**
 * "Sales channels" form (only with the feature "sales_channels").
 * @returns {string} HTML
 */
function chnlSettingsHtml() {
  if (!feat('sales_channels')) return '';
  return `<form id="chnl-form" class="card card-pad" data-css="margin-top:10px">
    <div class="section-title" data-css="margin-top:0"><span>🏪 Verkaufskanäle</span></div>
    <p class="muted small" data-css="margin:0 0 8px">Lege hier an, wo du verkaufst und was der Kanal nimmt: Prozent vom Preis und einen festen Betrag je Bestellung.
      In der Kalkulation wählst du den Kanal. Die App rechnet die Gebühren in den Preis, damit dir der Preis aus der Kalkulation bleibt.
      Im Angebot und in der Rechnung stehen Verpackung und Gebühren als eigene Zeilen innerhalb der Summe.
      Den Satz deines Kanals findest du in dessen Preisliste. Prüfe die Beträge selbst.</p>
    <div id="chnl-rows">${chnlList().map(chnlRowHtml).join('')}</div>
    <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" id="chnl-add">＋ Kanal hinzufügen</button>
      <button class="btn primary" type="submit">Verkaufskanäle speichern</button></div></form>`;
}
/** Rows of the form as a list for the server. @returns {Array<{name: string, pct: string, fixed: string}>} */
const chnlCollect = () => /** @type {HTMLElement[]} */ ($$('#chnl-rows .chnl-row')).map((row) => ({
  name: /** @type {HTMLInputElement} */ ($('[name="chnl_name"]', row)).value, pct: /** @type {HTMLInputElement} */ ($('[name="chnl_pct"]', row)).value,
  fixed: /** @type {HTMLInputElement} */ ($('[name="chnl_fixed"]', row)).value })).filter((r) => r.name.trim() || r.pct.trim() || r.fixed.trim());
/** The list as drawn and as the server held it then (only a changed list is saved). */
let chnlSeen = { page: [], stored: [] };
/** Remember what the form shows now. @returns {void} */
function chnlRemember() { chnlSeen = { page: chnlCollect(), stored: (state.settings || {}).sales_channels }; }
/** Save the list; afterwards the form shows the server's checked list. @returns {Promise<void>} */
async function chnlSave() {
  try {
    if (!(await formChangesList(chnlCollect(), chnlSeen, () => api('GET', 'settings').then((s) => s.sales_channels)))) return;
    state.settings = await api('PUT', 'settings', { sales_channels: chnlCollect() });
    $('#chnl-rows').innerHTML = chnlList().map(chnlRowHtml).join('');
    chnlRemember();
    toast('Verkaufskanäle gespeichert');
  } catch (e) { fail(e); }
}
/** Wire up the buttons of the "sales channels" form. @returns {void} */
function chnlWireSettings() {
  const form = $('#chnl-form');
  if (!form) return;
  const rows = $('#chnl-rows');
  chnlRemember();
  form.addEventListener('submit', lockedSubmit((ev) => { ev.preventDefault(); return chnlSave(); }));
  $('#chnl-add').addEventListener('click', () => rows.insertAdjacentHTML('beforeend', chnlRowHtml({ name: '', pct: '', fixed: '' })));
  rows.addEventListener('click', (ev) => {
    const del = /** @type {HTMLElement} */ (ev.target).closest('[data-chnl-del]');
    if (del) del.closest('.chnl-row').remove();
  });
}
