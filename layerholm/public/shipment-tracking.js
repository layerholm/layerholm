'use strict';
/* Layerholm – Shipment tracking for orders in transit: tracking number, carrier and link to the tracking page. */
// Prefix: tracking (shipment tracking) – global names in this file are named tracking… or TRACKING_… (checked by tools/global-names.mjs)

/* ================= Shipment tracking (inbound) ================= */
// Only links to the carrier's page – the app queries nothing itself (no credentials, no third-party services in the background).
/** @type {Object<string, [string, function(string): string]>} key → [name, link to the shipment] */
const TRACKING_CARRIERS = {
  dhl: ['DHL / Deutsche Post', (n) => `https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=${n}`],
  dpd: ['DPD', (n) => `https://tracking.dpd.de/status/de_DE/parcel/${n}`],
  hermes: ['Hermes', (n) => `https://www.myhermes.de/empfangen/sendungsverfolgung/sendungsinformation#${n}`],
  gls: ['GLS', (n) => `https://gls-group.com/DE/de/paketverfolgung?match=${n}`],
  ups: ['UPS', (n) => `https://www.ups.com/track?loc=de_DE&tracknum=${n}`],
  fedex: ['FedEx', (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`],
  amazon: ['Amazon', () => 'https://www.amazon.de/gp/css/order-history'],
  other: ['anderer (Sammeldienst)', (n) => `https://parcelsapp.com/de/tracking/${n}`],
};
/**
 * Guess the carrier from the structure of the tracking number (and the shop).
 * @param {string|undefined} no
 * @param {string} [shop=''] Shop name
 * @returns {string} Key from TRACKING_CARRIERS
 */
function trackingGuessCarrier(no, shop = '') {
  const n = String(no || '').replace(/\s+/g, '').toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return 'ups';
  if (/^TBA\d+/.test(n) || /amazon/i.test(shop)) return 'amazon';
  if (/^(JJD|JVGL|00340)/.test(n) || /^[A-Z]{2}\d{9}DE$/.test(n) || /^\d{20}$/.test(n)) return 'dhl';
  if (/^\d{12}$/.test(n)) return ['dhl', 'fedex'].find((k) => shop.toLowerCase().includes(k)) || 'other'; // DHL and FedEx both use 12 digits
  if (/^\d{14}$/.test(n) && /^0[1-9]/.test(n)) return 'dpd';
  if (/^H\d{13,19}$/.test(n) || /^\d{16}$/.test(n)) return 'hermes';
  if (/^\d{11}$/.test(n) || /^[A-Z0-9]{8}$/.test(n)) return 'gls';
  if (/^\d{15}$/.test(n)) return 'fedex';
  return 'other';
}
/**
 * Links to shipment tracking under an inbound entry (empty without the “shipments” feature).
 * @param {{ tracking?: ComfortTracking[] }|null} d
 * @param {string} shop Shopname
 * @returns {string} HTML
 */
function trackingHtml(d, shop) {
  if (!feat('shipments')) return '';
  const list = Array.isArray(d && d.tracking) ? d.tracking.filter((t) => t && t.no) : [];
  if (!list.length) return '';
  return `<div class="small" data-css="margin-top:2px">${iconHtml('truck')} ${list.map((t) => trackingLinkHtml(t, shop)).join(' · ')}</div>`;
}
/**
 * One link to the carrier's tracking page.
 * @param {ComfortTracking} tracking
 * @param {string} shop Shopname
 * @returns {string} HTML
 */
function trackingLinkHtml(tracking, shop) {
  const [carrierName, trackingUrl] = TRACKING_CARRIERS[legacyValue('carrier', tracking.carrier)] || TRACKING_CARRIERS[trackingGuessCarrier(tracking.no, shop)];
  const number = encodeURIComponent(String(tracking.no).replace(/\s+/g, ''));
  return `<a href="${trackingUrl(number)}" target="_blank" rel="noopener noreferrer">${esc(carrierName)}: ${esc(tracking.no)}</a>`;
}
/**
 * Form fields tracking number and parcel service (first shipment).
 * @param {{ tracking?: ComfortTracking[] }|null} d
 * @returns {string} HTML
 */
function trackingFields(d) {
  if (!feat('shipments')) return '';
  /** @type {Partial<ComfortTracking>} */
  const t = (Array.isArray(d && d.tracking) && d.tracking[0]) || {};
  return `<label class="field">Sendungsnummer<input type="text" name="track_no" value="${esc(t.no
    || '')}" autocomplete="off" spellcheck="false" placeholder="aus der Versandmail"></label>
    <label class="field">Paketdienst<select name="track_carrier"><option value="">automatisch erkennen</option>${Object.entries(TRACKING_CARRIERS).map(([k, [l]]) =>
      `<option value="${k}"${legacyValue('carrier', t.carrier) === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
}
/**
 * Take the shipment from the form into the record (an empty number deletes it).
 * @param {{ tracking?: ComfortTracking[] }} d is modified
 * @param {Object<string, string>} f Form values
 * @param {string} shop Shopname
 * @returns {void}
 */
function trackingFromForm(d, f, shop) {
  if (!feat('shipments') || !('track_no' in f)) return;
  const no = String(f.track_no || '').trim();
  d.tracking = no ? [{ no, carrier: f.track_carrier || trackingGuessCarrier(no, shop) }] : [];
}
