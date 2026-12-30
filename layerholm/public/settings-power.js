'use strict';
/* Layerholm – top of Settings › Power & outlets: the switches for the buttons that need an outlet (features power_button and emergency_stop,
   the same switches as under Functions) and the electricity price (the same setting as under Print costs).
   Provides: spowerCardsHtml, spowerWire.
   Depends on: basics.js ($, api, toast, fail), feature-switches.js (FEAT_BY_KEY, featRowHtml, featWireSettings, featPageLink),
   form-changes.js (formChangesSettings), settings.js (settingsNum, renderSettings).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: spower (settings power) – global names of this file start with spower… (tools/global-names.mjs checks that)

/** The switches this group offers, in this order. */
const SPOWER_SWITCHES = ['power_button', 'emergency_stop'];
/**
 * Two cards without a section heading, so they stay open when the group opens (grpSubFold collapses only headed parts).
 * @param {SettingsView} st
 * @returns {string} HTML
 */
function spowerCardsHtml(st) {
  const rows = SPOWER_SWITCHES.map((k) => FEAT_BY_KEY[k]).filter(Boolean).map((f) => featRowHtml(f, 'Strom & Steckdosen')).join('');
  return `<div class="card card-pad" id="spower-switches" data-css="margin-bottom:10px"><b>Knöpfe auf der Seite Drucker</b>${rows}</div>
    <form id="price-form" class="card card-pad" data-css="margin-bottom:10px"><div class="form-grid">
        <div data-jump="power_price">${settingsNum('power_price', 'Strompreis (€/kWh)', st.power_price)}</div></div>
      <p class="small muted" data-css="margin:4px 0 0">Dasselbe Feld steht unter „Preise für die Berechnung“. Damit rechnet die App die Stromkosten.</p>
      <button class="btn block" type="submit" data-css="margin-top:8px">Strompreis speichern</button></form>`;
}
/** Features whose sections the group holds below the two cards; with all of them off only the cards stay. */
const SPOWER_DEVICE_FEATURES = ['power_meter', 'heat_warning', 'humidity', 'homeassistant', 'printer_sensors'];
/** Hides the device sections while none of their features is on (they stay in the page, their forms stay wired). @returns {void} */
function spowerHideDevices() {
  const off = !SPOWER_DEVICE_FEATURES.some(feat);
  /** @type {HTMLElement[]} */ ($$('.set-grp[data-grp="power"] > .grp-body > :not(#spower-switches, #price-form)')).forEach((el) => { el.hidden = off; });
}
/** Wire the switches and the price form. @returns {void} */
function spowerWire() {
  const box = $('#spower-switches');
  if (box) featWireSettings(box);
  spowerHideDevices();
  const seen = { ...state.settings };
  $('#price-form')?.addEventListener('submit', lockedSubmit((ev) => spowerSavePrice(/** @type {SubmitEvent} */ (ev), seen)));
}
/** Save the price and redraw, so both fields show it. @param {SubmitEvent} ev @param {Object<string, any>} seen @returns {Promise<void>} */
async function spowerSavePrice(ev, seen) {
  ev.preventDefault();
  try {
    if (!await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), (d) => ({ power_price: d.power_price }), seen)) return;
    toast('Strompreis gespeichert');
    renderSettings();
  } catch (e) { fail(e); }
}
