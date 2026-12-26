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
