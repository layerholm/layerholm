'use strict';
/* Layerholm – invoices, preview: a button in the windows that write a document. The server works it out as it would on issuing and stores
   nothing; the page of the print view is shown over the window, which keeps every input.
   Depends on: basics.js (api, $, ICON, fail), forms.js (formData, formModal), invoice-print.js (invoiceReceiptHtml, invoiceReceiptDownload).
   Part of invoice.js (same prefix re). */
// Prefix: invoice – global names of this file are called invoice… or INVOICE_… (tools/global-names.mjs checks this)

/**
 * The preview button in the open window, beside its main button.
 * @param {(f: Object<string, any>) => object} body what issuing would send, from the form values (throws like the submit)
 * @param {(data: object, form: HTMLFormElement) => Promise<void>} show
 * @returns {void}
 */
function invoicePreviewButton(body, show) {
  const form = /** @type {HTMLFormElement} */ ($('#modal form'));
  $('button[type=submit]', form).insertAdjacentHTML('beforebegin', '<button type="button" class="btn" data-preview>Vorschau</button>');
  $('[data-preview]', form).addEventListener('click', lockedClick(async () => {
    if (!form.reportValidity()) return;
    try { await show(body(formData(form)), form); } catch (e) { fail(e); }
  }));
}
/**
 * Preview of an invoice or credit note: the page of the print view over the window.
 * @param {string} path below invoices/preview/
 * @param {(f: Object<string, any>) => object} body
 * @returns {void}
 */
function invoicePreviewWire(path, body) {
  invoicePreviewButton(body, async (data, form) => invoicePreviewOpen(await api('POST', `invoices/preview/${path}`, data), { path, data, form }));
}
/**
 * The preview over the window: back closes it, the PDF button saves it, the main button issues with what was typed.
 * @param {ReceiptRecord} d
 * @param {{ path: string, data: object, form: HTMLFormElement }} from
 * @returns {void}
 */
function invoicePreviewOpen(d, { path, data, form }) {
  const box = document.createElement('dialog');
  box.className = 'modal invoice-preview';
  box.innerHTML = `<div class="m-head"><h2>Vorschau</h2><button type="button" class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <iframe title="Vorschau" sandbox="allow-same-origin"></iframe>
    <div class="m-foot"><button type="button" class="btn" data-pdf>PDF</button><span class="spacer"></span><button type="button" class="btn" data-close>Zurück</button>
      <button type="button" class="btn primary" data-go>${esc($('button[type=submit]', form).textContent)}</button></div>`;
  /** @type {HTMLIFrameElement} */ ($('iframe', box)).srcdoc = invoiceReceiptHtml(d, true);
  $$('[data-close]', box).forEach((b) => b.addEventListener('click', () => box.close()));
  $('[data-pdf]', box).addEventListener('click', lockedClick(() => invoiceReceiptDownload(`invoices/preview/${path}?pdf=1`, 'Vorschau.pdf', data).catch(fail)));
  $('[data-go]', box).addEventListener('click', () => { box.close(); form.requestSubmit(); });
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}
