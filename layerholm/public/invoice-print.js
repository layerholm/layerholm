'use strict';
/* Layerholm – invoices, print view: invoice, cancellation, credit note and quote as an HTML page (PDF via the browser)
   and downloading document files.
   Depends on: basics.js (esc, fmtEur, fmtDate, fmtNum, saveBlob); at runtime invoice.js (invoiceIsTaxFree,
   invoiceHtmlLines), spool-card.js (cardPrintWhenReady).
   Provides: invoicePrintReceipt, invoiceReceiptHtml, invoiceReceiptDownload (used by invoice.js, invoice-mail.js, reminder.js).
   Part of invoice.js (same prefix re). */
// Prefix: invoice – global names of this file are called invoice… or INVOICE_… (tools/global-names.mjs checks this)

const INVOICE_PRINT_DELAY_MS = 400; // let logo and stylesheet load before the print dialog appears
const INVOICE_TEST_MARK = 'TEST, keine gültige Rechnung'; // on documents of the test mode (server: lib/billing/test-data.js)
const INVOICE_SAMPLE_MARK = 'Beispiel, keine echte Rechnung'; // on documents of a sample project (server: lib/db/sample-marks.js)
/** Line at the top and slanted mark of a preview, test or sample document. @param {Record<string, any>} d @returns {string} HTML */
function invoiceMarkHtml(d) {
  const own = d.test ? INVOICE_TEST_MARK : d.sample ? INVOICE_SAMPLE_MARK : '';
  const preview = d.preview ? `VORSCHAU, keine gültige ${d.type === 'credit_note' ? 'Gutschrift' : 'Rechnung'}` : '';
  return [own, preview].filter(Boolean).map((mark, i, all) =>
    `<div class="testline">${mark}</div><div class="testmark${all.length > 1 ? [' upper', ' lower'][i] : ''}">${mark}</div>`).join('');
}

/* ---------- Print view (invoice, cancellation, credit note, quote) ---------- */
/** Open the document in a new window and show the print dialog. @param {ReceiptRecord} d @returns {void} */
function invoicePrintReceipt(d) {
  const win = window.open('', '_blank');
  if (!win) { toast('Pop-up blockiert, im Browser erlauben'); return; }
  win.document.write(invoiceReceiptHtml(d));
  win.document.close();
  cardPrintWhenReady(win, INVOICE_PRINT_DELAY_MS);
}

/** “Credit note (invoice correction)”: makes clear it is not a billing credit note under § 14 para. 2 UStG @param {ReceiptRecord} d @returns {string} */
function invoiceReceiptTitle(d) {
  if (d.type === 'quote') return 'Angebot';
  if (d.type === 'credit_note') return `Gutschrift (Rechnungskorrektur) ${d.no}`;
  return `${d.title} ${d.no}`;
}
/**
 * Header data top right: number, date (for a quote: valid until), service date, customer no., reference
 * @param {ReceiptRecord} d
 * @returns {string[][]} [label, value (HTML)]
 */
function invoiceReceiptMetaRows(d) {
  const to = d.to || {};
  const isOffer = d.type === 'quote';
  return [
    isOffer ? ['Datum', fmtDate(d.date)] : [`${d.title} Nr.`, `<b>${esc(d.no)}</b>`],
    isOffer ? ['gültig bis', fmtDate(d.valid_until)] : ['Datum', fmtDate(d.date)],
    d.service_date && !isOffer ? ['Leistungsdatum', fmtDate(d.service_date)] : null,
    to.customer_no ? ['Kundennr.', esc(to.customer_no)] : null,
    to.buyer_ref && to.buyer_ref !== to.customer_no ? ['Ihr Zeichen', esc(to.buyer_ref)] : null,
    d.ref ? ['zu Rechnung', `${esc(d.ref.no)} vom ${fmtDate(d.ref.date)}`] : null,
  ].filter(Boolean);
}
/**
 * Street, postcode city, country (only outside Germany)
 * @param {InvoiceAddress} a
 * @returns {string} HTML
 */
const invoiceAddressHtml = (a) => [a.street, [a.zip, a.city].filter(Boolean).join(' '), a.country && a.country !== 'DE' ? a.country : ''].filter(Boolean).map(
  invoiceHtmlLines).join('<br>');
/**
 * Bank details in one line (empty without IBAN).
 * @param {InvoiceFrom} from
 * @returns {string} HTML
 */
function invoiceBankLine(from) {
  if (!from.iban) return '';
  const more = [from.bic && `BIC ${esc(from.bic)}`, from.bank && esc(from.bank)].filter(Boolean).map((x) => ` · ${x}`).join('');
  // the groups of four stay on one line (.nowrap in print-receipt.css): a break would read as the end of the number; plain spaces for copying
  const iban = esc(from.iban.replace(/(.{4})/g, '$1 ').trim());
  return `Kontoinhaber: ${esc(from.holder || from.name)} · <span class="nowrap">IBAN ${iban}</span>${more}`;
}
/**
 * Sender top left (with logo), header data right, below it the sender line and recipient
 * @param {ReceiptRecord} d
 * @returns {string} HTML
 */
function invoiceReceiptHeaderHtml(d) {
  const from = d.from || {}, to = d.to || {};
  const h = invoiceHtmlLines;
  const logo = /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(from.logo || '') ? `<img class="logo" src="${esc(from.logo)}" alt=""><br>` : '';
  return `<div class="top"><div>${logo}<b>${h(from.name || '')}</b>${from.owner ? `<br>${h(from.owner)}` : ''}<br>${invoiceAddressHtml(from)}${from.phone ? `<br>Tel. ${h(
    from.phone)}` : ''}${from.email ? `<br>${h(from.email)}` : ''}${from.web ? `<br>${h(from.web)}` : ''}</div>
      <table class="meta" data-css="width:auto;margin:0">${invoiceReceiptMetaRows(d).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table></div>
    <div data-css="margin-top:26px;min-height:70px"><span class="from">${h(from.name || '')}${from.street ? ` · ${h(from.street)} · ${h(from.zip)} ${h(from.city)}` : ''}</span><br>
      ${to.name ? `<b>${h(to.name)}</b>${to.contact_person ? `<br>${h(to.contact_person)}` : ''}<br>${invoiceAddressHtml(to)}` : ''}</div>`;
}
/**
 * Reason for cancellation/credit note; for a tax-free delivery the VAT IDs of both sides
 * @param {ReceiptRecord} d
 * @returns {string} HTML
 */
function invoiceReceiptIntroHtml(d) {
  const from = d.from || {}, to = d.to || {};
  const reason = d.reason ? `<p class="note">${d.type === 'cancellation' ? `Hiermit stornieren wir die Rechnung ${esc(d.ref
    ? d.ref.no : '')}.` : 'Wir schreiben Ihnen den folgenden Betrag gut.'} Grund: ${invoiceHtmlLines(d.reason)}</p>` : '';
  const vatIds = invoiceIsTaxFree(d.tax_mode) && to.vat_id ? `<p class="note">USt-IdNr. des Kunden: <b>${esc(to.vat_id)}</b>${from.vatid ? ` · unsere USt-IdNr.: <b>${esc(
    from.vatid)}</b>` : ''}</p>` : '';
  return `${reason}
    ${vatIds}`;
}
/**
 * Items and totals; cancellation and credit note with a minus sign
 * @param {ReceiptRecord} d
 * @returns {string} HTML
 */
function invoiceReceiptTablesHtml(d) {
  const taxFree = invoiceIsTaxFree(d.tax_mode);
  const isCredit = d.type === 'cancellation' || d.type === 'credit_note';
  const sign = (v) => (isCredit ? `−${fmtEur(v)}` : fmtEur(v));
  const totalLabel = d.type === 'invoice' ? 'Rechnungsbetrag' : d.type === 'quote' ? 'Gesamt' : 'Betrag';
  return `<table><tr><th>Pos.</th><th>Beschreibung</th><th class="r">Menge</th><th class="r">Einzelpreis${d.small ? '' : ' netto'}</th><th class="r">Gesamt${d.small
    ? '' : ' netto'}</th></tr>
      ${d.lines.map((l) => `<tr><td>${l.pos}</td><td>${esc(l.text)}${l.sub ? `<br><small>${esc(l.sub)}</small>` : ''}</td><td class="r">${l.qty} Stk.</td><td class="r">${sign(
        l.piece)}</td><td class="r">${sign(l.net)}</td></tr>`).join('')}${invoicePhotoRowsHtml(d)}</table>
    <table class="sum" data-css="width:55%;margin-left:auto">
      ${d.small || taxFree ? '' : `<tr><td>Summe netto</td><td class="r">${sign(d.net)}</td></tr><tr><td>zzgl. ${fmtNum(d.vat, 2)} % Umsatzsteuer</td><td class="r">${sign(
        d.tax)}</td></tr>`}
      ${taxFree ? `<tr><td>Umsatzsteuer</td><td class="r">${fmtEur(0)}</td></tr>` : ''}
      <tr class="b"><td>${totalLabel}${d.small ? '' : taxFree ? ' netto' : ' brutto'}</td><td class="r">${sign(d.total)}</td></tr></table>`;
}
/**
 * Photo items of a quote (product photos): number, caption and photo, without a price.
 * @param {ReceiptRecord} d
 * @returns {string} HTML (empty without photos)
 */
function invoicePhotoRowsHtml(d) {
  return (d.photos || []).map((photo, i) => `<tr class="qphoto"><td>${d.lines.length + i + 1}</td><td colspan="4">${esc(photo.caption || '')}${
    photo.caption ? '<br>' : ''}<img src="${esc(photo.image)}" alt="${esc(photo.caption || 'Produktfoto')}"></td></tr>`).join('');
}
/** What an invoice says about the money: received already, or how and until when to pay. @param {ReceiptRecord} d @param {boolean} hasBank @returns {string} */
function invoicePaymentRequest(d, hasBank) {
  if (d.paid_on) return `Betrag erhalten am <b>${fmtDate(d.paid_on)}</b>. Bitte nicht mehr überweisen.`;
  const due = `<b>${fmtDate(d.due_date)}</b>`;
  const got = d.prepaid ? `Davon haben wir <b>${fmtEur(d.prepaid)}</b> schon erhalten. ` : '', rest = d.prepaid ? `noch ${fmtEur(d.total - d.prepaid)}` : 'den Betrag';
  if (hasBank) return `${got}Bitte überweisen Sie ${rest} bis zum ${due} unter Angabe der Rechnungsnummer${d.preview ? '' : ` ${esc(d.no)}`}.`;
  return `${got}${d.prepaid ? `Zahlbar sind ${rest}` : 'Zahlbar'} bis zum ${due} ohne Abzug.`;
}
/**
 * Mandatory notes (tax), payment request, closing sentence and own note – one line each, empty ones stay empty
 * @param {ReceiptRecord} d
 * @returns {string} HTML
 */
function invoiceReceiptNotesHtml(d) {
  const isCredit = d.type === 'cancellation' || d.type === 'credit_note';
  const hasBank = !!invoiceBankLine(d.from || {});
  const payNote = invoicePaymentRequest(d, hasBank);
  return [
    d.small ? '<p class="note">Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmer).</p>' : '',
    d.tax_mode === 'K' ? '<p class="note"><b>Steuerfreie innergemeinschaftliche Lieferung</b> (§ 4 Nr. 1b i. V. m. § 6a UStG). Intra-Community supply – VAT exempt.</p>' : '',
    d.tax_mode === 'G' ? '<p class="note"><b>Steuerfreie Ausfuhrlieferung</b> (§ 4 Nr. 1a i. V. m. § 6 UStG). Export delivery – VAT exempt.</p>' : '',
    d.type === 'invoice' ? `<p class="note">${payNote}</p>` : '',
    d.type === 'quote' ? '<p class="note">Wir freuen uns auf Ihren Auftrag.</p>' : '',
    isCredit ? '<p class="note">Der Betrag wird mit offenen Beträgen verrechnet bzw. erstattet.</p>' : '',
    d.note ? `<p class="note">${invoiceHtmlLines(d.note)}</p>` : '',
  ].join('\n    ');
}
/**
 * Footer with company, address, tax numbers, bank and register.
 * @param {InvoiceFrom} from
 * @returns {string} HTML
 */
function invoiceReceiptFooterHtml(from) {
  const h = invoiceHtmlLines;
  const taxIds = [from.taxno ? `Steuernummer ${esc(from.taxno)}` : '', from.vatid ? `USt-IdNr. ${esc(from.vatid)}` : ''].filter(Boolean).join(' · ');
  const parts = [esc(from.name || ''), from.street ? `${h(from.street)}, ${h(from.zip)} ${h(from.city)}` : '', taxIds, invoiceBankLine(from), from.register ? h(from.register) :
    ''];
  return `<div class="foot">${parts.filter(Boolean).join(' · ')}${from.footer ? `<br>${h(from.footer)}` : ''}</div>`;
}
/**
 * Document as HTML document – for the print window and (mail = CSS embedded, without print hint) for the e-mail.
 * For the e-mail the server embeds the stylesheet and inlines the style attributes (lib/mail/routes-mail.js, mail/beleg).
 * @param {ReceiptRecord} d
 * @param {boolean|null} [mail]
 * @returns {string}
 */
function invoiceReceiptHtml(d, mail = null) {
  const title = invoiceReceiptTitle(d);
  const printHint = mail ? '' : `<div class="hint"><div class="bar"><button type="button" data-back>← Zurück</button><button type="button" data-print>Drucken</button></div>
    Im Druckdialog „Als PDF speichern“ wählen.${d.legacy ? ' Ältere Rechnung: Die App hat Angaben nachträglich aus dem Projekt ergänzt. Prüfe sie.' : ''}</div>`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${esc(title)} · ${esc(d.project || '')}</title>
    <link rel="stylesheet" href="/print-receipt.css"></head><body>
    ${printHint}
    ${invoiceMarkHtml(d)}
    ${invoiceReceiptHeaderHtml(d)}
    <h1>${esc(title)}</h1><div>${esc(d.project || '')}</div>
    ${invoiceReceiptIntroHtml(d)}
    ${invoiceReceiptTablesHtml(d)}
    ${invoiceReceiptNotesHtml(d)}
    ${invoiceReceiptFooterHtml(d.from || {})}
    ${mail ? '' : '<script src="/print-page.js"></script>'}</body></html>`;
}

/**
 * Fetch the file from the server and save it (GET, or POST with body for the quote)
 * @param {string} path path below /api/
 * @param {string} name file name if the server names none (its name carries TEST_ or BEISPIEL_)
 * @param {object} body data for the quote (POST)
 * @returns {Promise<void>}
 */
async function invoiceReceiptDownload(path, name, body) {
  const r = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) {
    // show the error message of the server (e.g. missing details for the XRechnung); without JSON only the status
    const err = await r.json().catch(() => ({}));
    toast(err.error || `Fehler ${r.status}`);
    return;
  }
  saveBlob(headerFileName(r, name), await r.blob());
}
