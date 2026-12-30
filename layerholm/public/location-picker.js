'use strict';
/*
 * Layerholm – search in the choice of a storage place: with many places a button beside the <select> opens a window with a search field.
 * The <select> stays as it is and holds the value.
 * Depends on: basics.js, search-words.js (searchNorm), settings-list.js (SETTINGS_LIST_SEARCH_FROM),
 * stock-basics.js (locTree, LOCATION_NEW_VALUE), spool-picker.js (spoolPickWindow, spoolPickSet).
 */
// Prefix: locPick – global names in this file are called locPick… (tools/global-names.mjs checks this)

/**
 * A select of storage places with the search button beside it; with few places only the select.
 * @param {string} select HTML of the select
 * @param {boolean} [half] beside a text in a list row: at most half the width
 * @returns {string} HTML
 */
function locPickWrap(select, half = false) {
  const search = locTree(true).length >= SETTINGS_LIST_SEARCH_FROM
    ? `<button type="button" class="icon-btn" data-loc-pick aria-label="Lagerort suchen" title="Lagerort suchen">${iconHtml('search')}</button>` : '';
  return search || half ? `<span class="loc-pick${half ? ' half' : ''}">${select}${search}</span>` : select;
}
/**
 * The entries of the select that match all search words. A place below another one is found by the name above it too.
 * @param {HTMLSelectElement} select
 * @param {string} query
 * @returns {string} HTML
 */
function locPickListHtml(select, query) {
  const words = searchNorm(query).split(/\s+/).filter(Boolean);
  const rows = [...select.options].filter((o) => o.value !== LOCATION_NEW_VALUE).filter((o) => {
    const name = o.value.replace(/^loc:/, '');
    const text = searchNorm(`${o.textContent} ${name && locByName(name) ? locPath(name) : ''}`);
    return words.every((w) => text.includes(w));
  });
  return rows.map((o) => `<button type="button" class="item pick" data-pick-value="${esc(o.value)}"><span class="grow">${esc((o.textContent || '').trim())}</span>${
    o.selected ? '<span aria-label="gewählt">✓</span>' : ''}</button>`).join('') || '<div class="empty">Kein passender Lagerort</div>';
}
/** Window with the places of a select. @param {HTMLSelectElement} select @returns {void} */
function locPickOpen(select) {
  spoolPickWindow({ id: 'loc-pick', title: 'Lagerort wählen', label: 'Lagerort suchen', hint: 'Name eingeben …' }, (query) => locPickListHtml(select, query), (value) => {
    select.dataset.previousLocation = value;
    spoolPickSet(select, value);
  });
}
document.addEventListener('click', (ev) => {
  const button = ev.target instanceof Element ? ev.target.closest('[data-loc-pick]') : null;
  if (!button) return;
  ev.preventDefault();
  locPickOpen(/** @type {HTMLSelectElement} */ (button.closest('.loc-pick').querySelector('select')));
});
