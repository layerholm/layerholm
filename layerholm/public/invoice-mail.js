'use strict';
/* Layerholm – invoices, sending: send a receipt or quote by e-mail (feature "email") – window with template,
   subject, text and attachment format.
   Depends on: basics.js (api, esc, toast, fail, state, textareaEl), forms.js (formOpenModal), invoice-settings.js
   (invoiceTplFill), invoice-print.js (invoiceReceiptHtml) – all at runtime.
   Provides: invoiceMailReceiptDialog (used by the receipt window in invoice.js).
   Part of invoice.js (same prefix re). */
// Prefix: invoice – global names in this file are called invoice… or INVOICE_… (tools/global-names.mjs checks this)

/* ---------- Document or quote by e-mail (function „email“) ---------- */
/** without own template: default text per document kind @param {ReceiptRecord} d @returns {InvoiceMailTemplate} */
function invoiceMailStandardTemplate(d) {
  let what;
  if (d.type === 'quote') what = 'anbei unser Angebot';
  else what = `anbei ${d.type === 'invoice' ? 'unsere Rechnung' : d.type === 'cancellation' ? 'die Stornorechnung' : 'die Gutschrift'} {nummer}`;
  const paid = d.type === 'invoice' && d.paid_on ? ' Den Betrag haben wir schon erhalten. Bitte nichts mehr überweisen.' : '';
  return { subject: '{beleg}{projekt_}', text: `{anrede},\n\n${what}${d.project ? ' für „{projekt}“' : ''}.${paid}\n\nViele Grüße\n{inhaber}` };
}
/**
 * Attachment: for invoice/cancellation/credit note an e-invoice or PDF, for a quote only PDF
 * @param {number|null} invoiceId invoice ID, null = quote
 * @param {ReceiptRecord} d the document: without an e-invoice only the PDF is offered
 * @returns {string[][]} [value, label]
 */
function invoiceMailFormats(invoiceId, d) {
  if (!invoiceId) return [['pdf', 'Angebot als PDF'], ['none', 'kein Anhang']];
  if (invoiceHasNoEInvoice(d)) return [['pdf', 'PDF'], ['none', 'kein Anhang']];
  return [['xrechnung', 'XRechnung (XML): E-Rechnung für Firmen und Behörden'], ['zugferd', 'ZUGFeRD (PDF mit XML): lesbar und maschinenlesbar'], ['pdf', 'nur PDF'], ['none',
    'kein Anhang']];
}
/**
 * Form of the send window (to, template, subject, text, attachment).
 * @param {{ d: ReceiptRecord, templates: InvoiceMailTemplate[], subject: string, text: string, formats: string[][], defaultFormat: string }} options
 * @returns {string} HTML
 */
function invoiceMailBodyHtml({ d, templates, subject, text, formats, defaultFormat }) {
  return `<div class="form-grid">
        ${testModeOn()
          ? `<p class="field full small notice warn">Testmodus: Diese Mail geht nur an deine eigene Adresse, nie an den Kunden.</p>
        <label class="field full">An<input type="email" name="to" value="${esc(state.settings.biz_email || '')}" readonly></label>`
          : `<label class="field full">An<input type="email" name="to" value="${esc((d.to && d.to.email) || '')}" required placeholder="E-Mail des Kunden"></label>`}
        <label class="field full">Textbaustein<select name="tpl"><option value="-1">eigener Text</option>${templates.map((t, i) => `<option value="${i}"${i === 0
          ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
        <label class="field full">Betreff<input type="text" name="subject" value="${esc(subject)}" maxlength="200"></label>
        <label class="field full">Text<textarea name="text" rows="7">${esc(text)}</textarea></label>
        <label class="field full">Anhang<select name="format">${formats.map(([k, l]) => `<option value="${k}"${k === defaultFormat ? ' selected' : ''}${
          (d.einvoice_blocked || []).includes(k) ? ' disabled' : ''}>${l}${(d.einvoice_blocked || []).includes(k) ? ' (Angaben fehlen)' : ''}</option>`).join(
          '')}</select></label></div>
      <p class="small muted">` +
        `Der Beleg steht zusätzlich lesbar in der Mail, darüber dein Text. Antworten des Kunden gehen an deine Firmen-E-Mail aus den Rechnungsangaben.${templates.length
          ? '' : ` Eigene Textbausteine ${byRole('legst du', 'legt ein Admin')} unter <i>Einstellungen › Rechnungen &amp; Angebote</i> an.`}</p>`;
}
/**
 * While a mail is on its way the window says so: closing it does not call the mail back.
 * @param {HTMLFormElement} form
 * @returns {() => void} takes the note away again
 */
function invoiceMailSending(form) {
  const buttonEl = form.querySelector('button[type=submit]'), label = buttonEl.textContent;
  const note = document.createElement('p');
  note.className = 'small muted';
  note.setAttribute('role', 'status');
  note.style.cssText = 'margin:0;padding:10px 16px 0'; // outside .m-body, so that it stays in view: same side distance as there
  note.textContent = 'Die Mail ist unterwegs zum Mailserver. Wenn du das Fenster jetzt schließt, geht sie trotzdem raus.';
  form.querySelector('.m-foot').before(note);
  buttonEl.textContent = 'Wird gesendet …';
  return () => { note.remove(); buttonEl.textContent = label; };
}
/**
 * Send document or quote by e-mail.
 * @param {ReceiptRecord} d
 * @param {number|null} invoiceId for invoice/cancellation/credit note (then XRechnung as attachment possible); null = quote
 * @param {{projectId:number, body:object}|null} [offer] for a quote (attachment: quote PDF)
 * @returns {Promise<void>}
 */
async function invoiceMailReceiptDialog(d, invoiceId, offer = null) {
  const title = d.type === 'quote' ? 'Angebot' : `${d.title} ${d.no}`;
  const st = state.settings || {};
  // text templates of this document type (or "all") – the first matching one is preselected; without a template a default text
  const templates = (st.mail_templates || []).filter((t) => t.kind === 'all' || t.kind === d.type);
  const subjectOf = (t) => invoiceTplFill((t.subject || '{beleg}{projekt_}').replace('{projekt_}', d.project ? ' – {projekt}' : ''), d);
  const first = templates[0] || invoiceMailStandardTemplate(d);
  const wanted = st.einvoice_format === 'zugferd' ? 'zugferd' : 'xrechnung';
  const usable = [wanted, 'zugferd'].find((form) => !(d.einvoice_blocked || []).includes(form)); // a form that lacks details is not preselected
  const defaultFormat = invoiceId && !invoiceHasNoEInvoice(d) && usable || 'pdf';
  formOpenModal({ title: `${title} per E-Mail`, submitLabel: 'Senden',
    body: invoiceMailBodyHtml({ d, templates, subject: subjectOf(first), text: invoiceTplFill(first.text, d), formats: invoiceMailFormats(invoiceId, d), defaultFormat }),
    /** Send the receipt by e-mail with the chosen template and format. */
    async onSubmit(f, form) {
      const sent = invoiceMailSending(form);
      const r = await api('POST', 'mail/receipt', { invoice_id: invoiceId || undefined, project_id: offer ? offer.projectId : undefined, offer: offer ? offer.body : undefined,
        to: f.to, subject: f.subject, text: f.text, html: invoiceReceiptHtml(d, true), format: f.format, label: title }).finally(sent);
      toast(`Gesendet an ${r.to}${r.attachments && r.attachments.length ? ` (Anhang: ${r.attachments.join(', ')})` : ''}`);
    },
  });
  invoiceMailWireTemplates(d, templates, subjectOf);
}
/** Switching the template refills subject and text (own text: overwrite nothing). @param {ReceiptRecord} d @param {any[]} templates @param {(t: any) => string} subjectOf */
function invoiceMailWireTemplates(d, templates, subjectOf) {
  $('#modal [name="tpl"]').addEventListener('change', (e) => {
    const template = templates[Number(/** @type {HTMLInputElement} */ (e.target).value)];
    if (!template) return;
    inputEl('#modal [name="subject"]').value = subjectOf(template);
    textareaEl('#modal [name="text"]').value = invoiceTplFill(template.text, d);
  });
}
