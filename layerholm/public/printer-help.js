'use strict';
/* Layerholm – help links of printer messages (live view, AMS page, timeline of a print).
   Provides: printerHelpAnchor, printerHmsHelpLink, printerEventTextHtml.
   Depends on: basics.js (esc), icons.js (iconHtml), feature-switches.js (feat). */
// Prefix: printer (with printer.js, which had these functions before)

/**
 * Link to the help page of the maker (function "error_help"); the server builds the address (hmsHelpUrl).
 * Also used by the AMS graphic (ams-graphic.js).
 * @param {string|null|undefined} url
 * @returns {string} HTML
 */
function printerHelpAnchor(url) {
  if (!url || !feat('error_help')) return '';
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="small">${iconHtml('repairs')} Hilfe im Bambu-Wiki</a>`;
}
/** Help link behind a printer message. @param {{ url?: string|null }} h @returns {string} HTML */
const printerHmsHelpLink = (h) => (printerHelpAnchor(h.url) ? ` ${printerHelpAnchor(h.url)}` : '');
/**
 * Text of a timeline entry: the address behind "Lösung:" becomes a link.
 * @param {string} text
 * @returns {string} HTML
 */
function printerEventTextHtml(text) {
  return esc(text).replace(/Lösung: (https:\/\/(?:e|wiki)\.bambulab\.com\/[^\s<]+)/g,
    (all, url) => printerHelpAnchor(url.replace(/&amp;/g, '&')) || all);
}
