'use strict';
/* Layerholm – own start page per user (feature "home_page"): which page comes when the app is opened.
   At the top the data types (convenience features…) for offline.js, shipment-tracking.js and label-photo.js. */
// Prefix: start – global names in this file are called start… or START_… (tools/global-names.mjs checks this)

/**
 * Types of the start page (queue of changes saved offline, shipments, read labels).
 * @typedef {{ method: 'GET'|'POST'|'PUT'|'DELETE', url: string, body: object|null, at: string, label: string, places?: Record<string, number> }} ComfortOutboxEntry
 *   booking noted offline (localStorage offlineOutbox:<user>, at = ISO timestamp)
 * @typedef {{ no: string, carrier?: string }} ComfortTracking  tracking number including carrier (key from TRACKING_CARRIERS)
 * @typedef {{ manufacturer?: string, material?: string, color?: string, color_hex?: string, weight_g?: number, lot?: string,
 *   nozzle_temp?: string, bed_temp?: string, diameter_mm?: number, ean?: string }} ComfortLabelRead  response of the label-reading endpoint
 */

/* ================= Own start page ================= */
const START_PAGES = [
  ['', 'Lager (Standard)'], ['printer', 'Drucker'], ['ams', 'Mehrfarb-Einheit'], ['queue', 'Warteschlange'], ['print-statistics', 'Druckstatistik'],
  ['board', 'Tafel'], ['glance', 'Startübersicht'], ['purchase', 'Einkaufszettel'], ['costs', 'Ausgaben eintragen'], ['analysis', 'Ausgaben & Verbrauch'],
  ['projects', 'Projekte'], ['tablet', 'Werkstatt-Tablet'],
];
/**
 * Own start page of the signed-in user, provided the feature is on and the page is reachable.
 * @returns {Promise<string|null>} route or null = default
 */
async function startPageOf() {
  if (!feat('home_page') || !me) return null;
  const r = await api('GET', 'comfort/startpage');
  const p = r && r.page;
  const page = legacyValue('route', p);
  if (!page || routeOff(page)) return null;
  return page;
}
/**
 * Only offer pages whose feature is switched on (storage without a key is always available)
 * @param {string[]} options entry from START_PAGES ([key, title])
 * @returns {boolean}
 */
const startPageAvailable = ([key]) => !key || !routeOff(key);
/**
 * Section "My start page" in the account with a choice of the allowed pages.
 * @param {string} current saved route
 * @returns {string} HTML
 */
function startPageSectionHtml(current) {
  const options = START_PAGES.filter(startPageAvailable)
    .map(([key, title]) => `<option value="${key}"${key === current ? ' selected' : ''}>${esc(terms(key === 'board' ? featTitle('board', title) : title))}</option>`).join('');
  return `<div class="section-title"><span>Meine Startseite</span></div>
      <div class="card card-pad"><label class="field">Beim Öffnen der App zeigen<select id="acc-startpage">${options}</select></label>
      <p class="muted small" data-css="margin:6px 0 0">Gilt für dein Konto auf allen Geräten. Links aus Benachrichtigungen öffnen weiter die passende Seite.</p></div>`;
}
/** Loads the saved start page into the account section and saves changes immediately. @param {HTMLElement|null} box @returns {void} */
function startPageSection(box) {
  if (!box || !feat('home_page')) return;
  api('GET', 'comfort/startpage').then((r) => {
    box.innerHTML = startPageSectionHtml(legacyValue('route', (r && r.page) || ''));
    $('#acc-startpage').addEventListener('change', async (ev) => {
      try {
        await api('PUT', 'comfort/startpage', { page: /** @type {HTMLInputElement} */ (ev.target).value });
        toast('Startseite gespeichert');
      } catch (e) { fail(e); }
    });
  }).catch(() => { /* without a response the section stays empty – the start page is only a convenience */ });
}
