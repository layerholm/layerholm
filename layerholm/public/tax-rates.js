'use strict';
/* Layerholm – list of tax rates (Settings › Invoices & quotes, setting vat_rates, the server validates in
   lib/core/settings.js normalizeVatRates): common rates with description, plus custom ones. The customer card (sales.js)
   picks the customer's default from it, the create-invoice dialog (invoice.js) shows it preselected.
   Depends on: basics.js (state, esc, $, $$, api, toast, fail). */
// Prefix: taxRate – global names in this file are called taxRate… or TAX_RATE_… (checked by tools/global-names.mjs)

/**
 * One entry of the list
 * @typedef {object} TaxRateRate
 * @property {number} pct rate in %
 * @property {string} label description of what the rate applies to
 */
/** @type {TaxRateRate[]} common rates as long as no custom list is saved */
const TAX_RATE_DEFAULTS = [
  { pct: 19, label: 'MwSt. Deutschland (Regelsatz, für fast alle Drucke und Waren)' },
  { pct: 7, label: 'MwSt. Deutschland ermäßigt (z. B. Bücher, Lebensmittel, Kunstgegenstände)' },
  { pct: 0, label: 'steuerfrei (Firma in der EU mit USt-IdNr., Ausfuhr außerhalb der EU)' },
  { pct: 20, label: 'Österreich (Privatkunde, nur bei EU-Versand über OSS)' },
  { pct: 21, label: 'Niederlande (Privatkunde, nur bei EU-Versand über OSS)' },
  { pct: 8.1, label: 'Schweiz (nur mit Schweizer MwSt.-Nummer)' },
];

/** Saved list of tax rates, otherwise the common ones. @returns {TaxRateRate[]} */
function taxRateRates() {
  const list = (state.settings || {}).vat_rates;
  return Array.isArray(list) && list.length ? list : TAX_RATE_DEFAULTS;
}
/** Rate for display with a decimal comma, e.g. 8,1 %. @param {number} pct @returns {string} */
const taxRateText = (pct) => `${String(pct).replace('.', ',')} %`;
/**
 * Options of a select from the list; a rate that is not (or no longer) in the list appears as its own entry.
 * @param {number|null} current chosen rate (null = none)
 * @param {number} [lowest] leave out lower rates
 * @returns {string} HTML of the <option> elements
 */
function taxRateOptionsHtml(current, lowest = 0) {
  const list = taxRateRates().filter((r) => Number(r.pct) >= lowest);
  let chosen = false;
  const opts = list.map((r) => {
    const on = !chosen && current != null && Number(r.pct) === Number(current);
    if (on) chosen = true;
    return `<option value="${esc(String(r.pct))}"${on ? ' selected' : ''}>${esc(taxRateText(r.pct))}: ${esc(r.label || 'ohne Beschreibung')}</option>`;
  });
  if (current != null && !chosen) opts.unshift(`<option value="${esc(String(current))}" selected>${esc(taxRateText(current))}: nicht in der Liste</option>`);
  return opts.join('');
}

/* ---------- Settings › Invoices & quotes › tax rates ---------- */
/**
 * One row of the list in the form. The description is a two-line field so long texts are not
 * cut off on the phone (review run 3, D3-11).
 * @param {TaxRateRate|{pct: string, label: string}} r
 * @returns {string} HTML
 */
const taxRateRowHtml = (r) => `<div class="tax-rate-row" data-css="display:flex;gap:6px;align-items:flex-start;margin-bottom:6px">
    <input type="text" inputmode="decimal" name="tax_rate_pct" value="${esc(String(r.pct).replace('.', ','))}" placeholder="%" maxlength="6" data-css="width:5.5em"
      aria-label="Steuersatz in Prozent">
    <textarea name="tax_rate_label" rows="2" placeholder="Gilt für …" maxlength="80" data-css="flex:1;min-width:0;resize:vertical"
      aria-label="Beschreibung">${esc(r.label)}</textarea>
    <button type="button" class="btn sm" data-tax-rate-del aria-label="Zeile entfernen">✕</button></div>`;
/**
 * Tax rates form: list with description, add row, restore common rates.
 * @returns {string} HTML
 */
function taxRateSettingsHtml() {
  return `<form id="vat-rates-form" class="card card-pad" data-css="margin-top:10px">
    <div class="section-title" data-css="margin-top:0"><span>％ Steuersätze</span></div>
    <p class="muted small" data-css="margin:0 0 8px">Zur Auswahl in der Kundenkarte und beim Rechnung stellen. Die Beschreibung nennt, wofür der Satz gilt.
      Faustregel: In Deutschland 19 %. An Firmen im EU-Ausland mit USt-IdNr. und bei Ausfuhr außerhalb der EU steuerfrei (0 %). Den Satz eines anderen
      EU-Landes brauchst du nur, wenn du an Privatkunden dort mehr als 10.000 € im Jahr verkaufst (OSS-Verfahren). Keine Steuerberatung. Frag im Zweifel
      einen Steuerberater.</p>
    <div class="small muted" data-css="display:flex;gap:6px;margin-bottom:4px" aria-hidden="true"><b data-css="width:5.5em">Satz (%)</b>
      <b data-css="flex:1">Gilt für</b></div>
    <div id="tax-rate-rows">${taxRateRates().map(taxRateRowHtml).join('')}</div>
    <div class="btn-row" data-css="margin-top:6px">
      <button type="button" class="btn sm" id="tax-rate-add">＋ Satz hinzufügen</button>
      <button type="button" class="btn sm" id="tax-rate-defaults">Gängige Sätze wiederherstellen</button>
      <button class="btn primary" type="submit">Steuersätze speichern</button></div></form>`;
}
/** Rows of the form as a list for the server. @returns {Array<{pct: string, label: string}>} */
const taxRateCollect = () => /** @type {HTMLElement[]} */ ($$('#tax-rate-rows .tax-rate-row')).map((row) => ({
  pct: /** @type {HTMLInputElement} */ ($('[name="tax_rate_pct"]', row)).value, label: /** @type {HTMLInputElement} */ ($('[name="tax_rate_label"]', row)).value }));
/** The list as drawn and as the server held it then (only a changed list is saved). */
let taxRateSeen = { page: [], stored: [] };
/** Remember what the form shows now. @returns {void} */
function taxRateRemember() { taxRateSeen = { page: taxRateCollect(), stored: (state.settings || {}).vat_rates }; }
/** Save the list; afterwards the form shows the validated list from the server. @returns {Promise<void>} */
async function taxRateSave() {
  try {
    if (!(await formChangesList(taxRateCollect(), taxRateSeen, () => api('GET', 'settings').then((s) => s.vat_rates)))) return;
    state.settings = await api('PUT', 'settings', { vat_rates: taxRateCollect() });
    $('#tax-rate-rows').innerHTML = taxRateRates().map(taxRateRowHtml).join('');
    taxRateRemember();
    toast('Steuersätze gespeichert');
  } catch (e) { fail(e); }
}
/** Wire the buttons of the tax rates form. @returns {void} */
function taxRateWireSettings() {
  const form = $('#vat-rates-form');
  if (!form) return;
  const rows = $('#tax-rate-rows');
  taxRateRemember();
  form.addEventListener('submit', lockedSubmit((ev) => { ev.preventDefault(); return taxRateSave(); }));
  $('#tax-rate-add').addEventListener('click', () => rows.insertAdjacentHTML('beforeend', taxRateRowHtml({ pct: '', label: '' })));
  $('#tax-rate-defaults').addEventListener('click', () => { rows.innerHTML = TAX_RATE_DEFAULTS.map(taxRateRowHtml).join(''); toast('Gängige Sätze eingesetzt, noch speichern'); });
  rows.addEventListener('click', (ev) => {
    const del = /** @type {HTMLElement} */ (ev.target).closest('[data-tax-rate-del]');
    if (del) del.closest('.tax-rate-row').remove();
  });
}
