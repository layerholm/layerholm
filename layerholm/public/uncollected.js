'use strict';
/* Layerholm – reminder for finished things nobody has picked up (feature "pickup_reminder", server: lib/guests/pickup.js): a card on the pages of
   the print wishes and projects, with „Später erinnern“ and the number of days. Nothing is sent to a guest from here.
   Depends on: basics.js (api, esc, toast, fail, lockedClick, $, $$, plural), feature-switches.js (feat).
   Classic script: all top-level names are global – do not rename. (The prefix "pickup" belongs to gateway-pickup.js.) */
// Prefix: uncollected – global names in this file are called uncollected… (tools/global-names.mjs checks this)

/** @typedef {{ key: string, kind: 'wish'|'project', id: number, title: string, waited: number }} UncollectedItem */

/** Where a finished thing is opened. @param {UncollectedItem} x @returns {string} */
const uncollectedLink = (x) => `#${x.kind === 'wish' ? 'wishes' : 'projects'}?id=${x.id}`;
/** One line. @param {UncollectedItem} x @returns {string} HTML */
const uncollectedRowHtml = (x) => `<div class="item"><a class="grow tap-row waiting-link" href="${uncollectedLink(x)}">
  <span class="grow">${esc(x.title)}
  <div class="line2">${x.kind === 'wish' ? 'Druckwunsch' : 'Projekt'} · fertig seit ${x.waited} ${plural(x.waited, 'Tag', 'Tagen')}</div></span>
  <span class="chev-r" aria-hidden="true">›</span></a>
  <button type="button" class="btn sm" data-uncollected-later="${esc(x.key)}">Später erinnern</button></div>`;

/** The card; without anything due only the number of days. @param {{ days: number, items: UncollectedItem[] }} d @returns {string} HTML */
function uncollectedCardHtml(d) {
  const rows = d.items.map(uncollectedRowHtml).join('');
  return `<div class="card card-pad" data-css="margin-bottom:10px">${rows
    ? `<div class="section-title" data-css="margin-top:0"><span>${iconHtml('products')} Noch nicht abgeholt</span></div>${rows}` : ''}
    <label class="small muted" data-css="display:flex;gap:6px;align-items:center;flex-wrap:wrap">Erinnern, wenn etwas länger fertig liegt als
      <input type="number" data-uncollected-days="1" min="1" max="365" value="${d.days}" data-css="width:80px"> Tage</label></div>`;
}

/** Buttons and field of the card. @param {HTMLElement} box @param {(d: object) => void} draw */
function uncollectedWire(box, draw) {
  $$('[data-uncollected-later]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { draw(await api('POST', 'pickup/later', { key: b.dataset.uncollectedLater })); toast('Ich erinnere dich später wieder.'); } catch (e) { fail(e); }
  })));
  const field = /** @type {HTMLInputElement|null} */ ($('[data-uncollected-days]', box));
  field?.addEventListener('change', async () => {
    try { draw(await api('PUT', 'pickup/days', { days: field.value })); toast('Gespeichert'); } catch (e) { fail(e); }
  });
}

/** Fill the box of a page. @param {HTMLElement|null} box @returns {Promise<void>} */
async function uncollectedMount(box) {
  if (!box || !feat('pickup_reminder') || viewerOnly()) return;
  /** Draw an answer of the server. @param {any} d */
  const draw = (d) => { box.innerHTML = uncollectedCardHtml(d); uncollectedWire(box, draw); };
  try { draw(await api('GET', 'pickup')); } catch { /* offline: the page works without the card */ }
}
