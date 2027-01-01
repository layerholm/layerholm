'use strict';
/* Layerholm – what a narrow screen folds away: filters behind a button, the help below a list behind „So geht’s“ and long folder paths.
   A filter block „.filt“ holds its rows; the search row is „.filt-search“. On a narrow screen only the search field and the button „Filter“ stay,
   with the number of set filters. A wide screen shows every row and no button (style.css).
   A block „.fold-kept“ folds a long list away and stays open while the page draws itself again or is reloaded.
   Provides: foldClass, foldBtnHtml, foldWire, foldHowtoHtml, foldPathHtml, foldKeptHtml,
   foldBarHtml.
   Depends on: basics.js (esc).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: fold – global names in this file are called fold… or FOLD_… (tools/global-names.mjs checks this)

/** Blocks the person has open; they stay open while the page draws itself again. @type {Set<string>} */
const foldOpen = new Set();
/** A path longer than this is shortened to its last two folders. */
const FOLD_PATH_MAX = 28;
/** Classes of a filter block. @param {string} id @returns {string} */
const foldClass = (id) => (foldOpen.has(id) ? 'filt open' : 'filt');
/** Number of set filters on the button. @param {number} n @returns {string} HTML inside the button */
const foldLabel = (n) => (n ? `Filter <b class="filt-n">${n}</b>` : 'Filter');
/** The button of a filter block. @param {string} id of the block @param {number} n set filters @returns {string} HTML */
const foldBtnHtml = (id, n) => `<button type="button" class="btn filt-btn${n ? ' on' : ''}" aria-controls="${id}" aria-expanded="${foldOpen.has(id)}">${
  foldLabel(n)}</button>`;
/** The button opens and closes its block. @param {string} id @param {() => void} [opened] runs after opening @returns {void} */
function foldWire(id, opened) {
  const block = document.getElementById(id), button = /** @type {HTMLElement|null} */ (block?.querySelector('.filt-btn'));
  button?.addEventListener('click', () => {
    const open = block.classList.toggle('open');
    if (open) foldOpen.add(id); else foldOpen.delete(id);
    button.setAttribute('aria-expanded', String(open));
    if (open) opened?.();
  });
}
/** Entry of the tab storage with the opened blocks „.fold-kept“ */
const FOLD_KEPT_KEY = 'foldKept';
/** Opened blocks, also after a reload; without tab storage none. @returns {Set<string>} */
function foldKeptIds() {
  try { return new Set(JSON.parse(sessionStorage.getItem(FOLD_KEPT_KEY) || '[]')); } catch { return new Set(); }
}
/** A folded part of a list: the summary names how much is inside. @param {string} id @param {string} summary HTML @param {string} html @returns {string} HTML */
const foldKeptHtml = (id, summary, html) => `<details class="fold-kept" data-fold="${id}"${foldKeptIds().has(id) ? ' open' : ''}>
  <summary data-tl-key="fold-${id}">${summary}</summary>${html}</details>`;
/**
 * The app's folding bar for the rare things of a card; it stays open like foldKeptHtml.
 * @param {string} id
 * @param {string} title HTML
 * @param {string} html the content
 * @returns {string} HTML
 */
const foldBarHtml = (id, title, html) => `<details class="sub-fold fold-kept" data-fold="${id}"${foldKeptIds().has(id) ? ' open' : ''}>
  <summary class="section-title" data-tl-key="fold-${id}"><span>${title}</span><span class="chev">›</span></summary>${html}</details>`;
/** Remember what the person opens or closes. @param {Event} e toggle of a details block @returns {void} */
function foldKeep(e) {
  const block = /** @type {HTMLDetailsElement} */ (e.target), id = block.dataset?.fold;
  if (!id) return;
  const ids = foldKeptIds();
  if (block.open) ids.add(id); else ids.delete(id);
  try { sessionStorage.setItem(FOLD_KEPT_KEY, JSON.stringify([...ids])); } catch { /* private window: open until the page draws again */ }
}
if (typeof document !== 'undefined') document.addEventListener('toggle', foldKeep, true); // toggle does not bubble
/** Help about a list, folded below it. @param {string} html the text @param {string} [title] heading of the fold @returns {string} HTML */
const foldHowtoHtml = (html, title = 'So geht’s') => `<details class="howto" data-jump="howto"><summary>${esc(title)}</summary><p class="small muted">${html}</p></details>`;
/** A folder path: a long one shows its end, opening it shows all of it. @param {string} path @returns {string} HTML */
function foldPathHtml(path) {
  const full = `<code>${esc(path)}</code>`;
  if (path.length <= FOLD_PATH_MAX) return full;
  const sep = path.includes('\\') ? '\\' : '/', end = path.split(sep).filter(Boolean).slice(-2).join(sep);
  return `<details class="path-fold"><summary><code>…${sep}${esc(end)}</code></summary>${full}</details>`;
}
