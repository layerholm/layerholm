'use strict';
/* Layerholm – link to the source code (AGPL-3.0 section 13): everyone who uses the app over the network finds the source.
   Provides: SOURCE_URL, sourceLinkHtml, sourceNameHtml, sourceFootHtml, sourceVersionHtml. Fills every element with data-source-foot, so that pages without
   the app scripts (order.html) need no code of their own. Depends on: nothing at load (sourceVersionHtml: esc). */
// Prefix: source – global names in this file start with source… or SOURCE_… (tools/global-names.mjs checks this)

/** The one place with the address of the app's source code. A modified version puts the address of its own source here (NOTICE). */
const SOURCE_URL = 'https://github.com/layerholm/layerholm';
/** "Quellcode" as a link. @returns {string} HTML */
const sourceLinkHtml = () => `<a href="${SOURCE_URL}" target="_blank" rel="noopener">Quellcode</a>`;
/** The program's name, linked to the legal notice (/notice). @returns {string} HTML */
const sourceNameHtml = () => '<a href="/notice" target="_blank" rel="noopener">Layerholm</a>';
/** Small footer line for places without the version line. @returns {string} HTML */
const sourceFootHtml = () => `<p class="muted small foot-links source-foot">${sourceNameHtml()} · ${sourceLinkHtml()}</p>`;
/**
 * Version line at the bottom of the settings page with links to the license and third-party content.
 * @param {{ version: string, node: string }} v Response of GET /api/version
 * @returns {string} HTML
 */
function sourceVersionHtml(v) {
  return `<p class="muted small foot-links" data-css="text-align:center;margin:18px 0 6px">Layerholm · Version ${esc(v.version)} · Node ${esc(v.node)}<br>
    <a href="/notice" target="_blank" rel="noopener">Copyright 2026 Die Layerholm-Autoren</a>
    <a href="/license" target="_blank" rel="noopener">Lizenz (AGPL-3.0, ohne Gewähr)</a>
    ${sourceLinkHtml()} <a href="/third-party" target="_blank" rel="noopener">Fremde Inhalte & Marken</a></p>`;
}
document.querySelectorAll('[data-source-foot]').forEach((el) => { el.innerHTML = sourceFootHtml(); });
