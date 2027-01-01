'use strict';
/* print-page.js – the buttons "Drucken" and "Zurück" of the print windows (label sheet, spool and part labels, receipts).
   Own file because the content security policy (CSP) does not allow code directly in the HTML. Stands alone, without basics.js. */

/** Print, or leave: a window the app opened closes, a page reached otherwise follows its link. @param {MouseEvent} ev @returns {void} */
function printPageClick(ev) {
  const hit = /** @type {HTMLAnchorElement} */ (/** @type {Element} */ (ev.target).closest('[data-print], [data-back]'));
  if (!hit) return;
  ev.preventDefault();
  if (hit.hasAttribute('data-print')) { window.print(); return; }
  window.close();
  if (!window.closed && hit.href) location.href = hit.href;
}
document.addEventListener('click', printPageClick);

/** Another paper on the label sheet: remember it for this device (the app reads the same key) and draw the labels for it. @param {Event} ev @returns {void} */
function printPagePaper(ev) {
  const select = /** @type {HTMLSelectElement} */ (ev.target);
  if (!select.matches('.paper select')) return;
  try { localStorage.setItem('labelFormat', JSON.stringify(select.value)); } catch { /* storage locked: the choice holds for this page */ }
  const next = new URL(location.href);
  next.searchParams.set('format', select.value);
  location.replace(next.href);
}
document.addEventListener('change', printPagePaper);
