'use strict';
/* Layerholm – license hint (feature "license_hint", server: lib/library/license-hint.js). A page or window puts an empty element with
   data-license-box="<query>" where money is at stake; it is filled here as soon as it appears. Nothing is blocked.
   Depends on: basics.js (api, esc), feature-switches.js (feat).
   Classic script: all top-level names are global – do not rename. */
// Prefix: license – global names in this file start with license… or LICENSE_…

/** The box of one place, only with the feature on. @param {Record<string, string|number|null|undefined>} query @returns {string} HTML */
function licenseBox(query) {
  if (!feat('license_hint')) return '';
  const pairs = Object.entries(query).filter(([, value]) => value).map(([key, value]) => [key, String(value)]);
  return pairs.length ? `<div data-license-box="${esc(new URLSearchParams(pairs).toString())}"></div>` : '';
}

/** The hints as a card. @param {{ model: string, license: string, text: string }[]} hints @returns {string} HTML */
function licenseCardHtml(hints) {
  if (!hints.length) return '';
  const rows = hints.map((h) => `<div>„${esc(h.model)}“, Lizenz <b>${esc(h.license)}</b>: ${esc(h.text)}</div>`).join('');
  return `<div class="card card-pad small" role="note" data-css="margin-top:10px;overflow-wrap:anywhere">${iconHtml('balance')} ${rows}
    <div class="muted">Hinweis aus den Angaben der Datei, keine Rechtsberatung.</div></div>`;
}

/** Fill the boxes that are new in the page. @returns {void} */
function licenseFill() {
  for (const box of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-license-box]:not([data-license-done])'))) {
    box.dataset.licenseDone = '1';
    api('GET', `license-hints?${box.dataset.licenseBox}`).then((d) => { box.innerHTML = licenseCardHtml(d.hints); }, () => {});
  }
}
new MutationObserver(licenseFill).observe(document.documentElement, { childList: true, subtree: true });
