// The question about finished pieces after an invoice was issued or cancelled (feature `invoice_stock`, server: lib/inventory/product-invoice.js).
// Nothing is booked without an answer, the invoice stays as it is, and a failure here only shows a note.
// Prefix: prodi – global names in this file are called prodi… or PRODI_… (tools/global-names.mjs checks this)

/** Is the question wanted, are there finished pieces at all (off by default, the question is on), and may the account book? @returns {boolean} */
const prodiOn = () => feat('product_stock') && feat('invoice_stock') && !viewerOnly();

/** One variant of the question. @param {Record<string, any>} o @returns {string} HTML */
const prodiRowHtml = (o) => `<label class="field full">${esc(o.name)}<small class="muted">${o.reserved ? `${o.reserved} reserviert · ` : ''}höchstens ${o.max}</small>
  <input inputmode="numeric" name="v${o.variant_id}" value="${o.qty}"></label>`;

/** The question itself. @param {number} projectId @param {string} no @param {Record<string, any>[]} offers @returns {void} */
function prodiAsk(projectId, no, offers) {
  const total = offers.reduce((sum, o) => sum + o.qty, 0);
  formOpenModal({
    title: `${total} Stück aus dem Bestand nehmen?`,
    body: `<p class="small" data-css="margin-top:0">Die Rechnung ${esc(no)} ist gestellt und bleibt, wie sie ist. Du kannst die Stückzahl ändern, 0 nimmt nichts.</p>
      <div class="form-grid">${offers.map(prodiRowHtml).join('')}</div>`,
    submitLabel: 'Ja, nehmen',
    cancelLabel: 'Nein',
    /** Book the numbers of the window. @param {Record<string, any>} f */
    async onSubmit(f) {
      const rows = offers.map((o) => ({ variant_id: o.variant_id, qty: String(f[`v${o.variant_id}`]).trim() || 0 }));
      const { taken } = await api('POST', `products/invoice/${projectId}`, { invoice_no: no, rows });
      toast(taken ? `${taken} Stück aus dem Bestand gebucht` : 'Bestand unverändert');
    },
  });
}

/** After an invoice was issued: ask if there is something to take. @param {number} projectId @param {string} no @returns {Promise<void>} */
async function prodiAfterInvoice(projectId, no) {
  if (!prodiOn()) return;
  try {
    const { offers } = await api('GET', `products/invoice/${projectId}`);
    if (offers.length) prodiAsk(projectId, no, offers);
  } catch (e) { toast(`Die Rechnung ist gestellt. Die App konnte den Bestand nicht abfragen: ${e.message}`); }
}

/** After a cancellation: ask whether the pieces taken for the invoice come back. @param {number} invoiceId @returns {Promise<void>} */
async function prodiAfterCancel(invoiceId) {
  if (!prodiOn()) return;
  try {
    const { pieces, reserved, names } = await api('GET', `products/returns/${invoiceId}`);
    if (!pieces) return;
    formOpenModal({
      title: `${pieces} Stück zurück in den Bestand?`,
      body: `<p class="small" data-css="margin-top:0">Für die stornierte Rechnung gingen aus dem Bestand: ${names.map(esc).join(', ')}.</p>${reserved
        ? `<p class="small">Davon waren ${reserved} Stück reserviert. Sie sind dann wieder für das Projekt reserviert.</p>` : ''}`,
      submitLabel: 'Ja, zurück',
      cancelLabel: 'Nein',
      /** Put the pieces back. */
      async onSubmit() {
        await api('POST', `products/returns/${invoiceId}`);
        toast(`${pieces} Stück wieder im Bestand`);
      },
    });
  } catch (e) { toast(`Das Storno ist erstellt. Die App konnte den Bestand nicht abfragen: ${e.message}`); }
}
