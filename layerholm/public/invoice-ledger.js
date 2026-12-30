'use strict';
/* Layerholm – "Invoices" page (feature "invoicing"): outgoing invoice book with year, status as
   buttons (key figures and chips), search (invoice number also in parts, customer, project) and "New invoice" (search customer or
   order, then the usual "issue invoice" flow from invoice.js). Hits open the document window
   (invoiceReceiptDialog) with payments, reminders, related documents and project. Server: lib/billing/invoice-book.js,
   lib/billing/invoice-selection.js. */
// Prefix: ledger – global names of this file are called ledger… or LEDGER_… (tools/global-names.mjs checks this)

const LEDGER_YEARS = 6; // const LEDGER_YEARS = 6; // years to choose from (the current one and five before)
const LEDGER_SEARCH_DELAY_MS = 300; // const LEDGER_SEARCH_DELAY_MS = 300; // search only once typing has paused briefly
const LEDGER_FILTERS = [['', 'alle'], ['open', 'offen (alle)'], ['overdue', 'überfällig'], ['partly_paid', 'teilweise bezahlt'], ['paid', 'bezahlt'], ['cancelled',
  'storniert'], ['refund_due', 'Erstattung offen'], ['correction', 'Storno/Gutschriften']];
// key figures at the top: [label, total, state when tapped]
const LEDGER_SUM_TILES = [['berechnet', 'invoiced', ''], ['Gutschriften/Storno', 'credits', 'correction'], ['bezahlt', 'paid', 'paid'], ['offen', 'open', 'open'],
  ['davon überfällig', 'overdue', 'overdue']];
// Filters of the page; year and status persist across a restart (store), the search only until reload
const ledgerUi = { year: '', status: '', q: '' };

/**
 * Invoices page: filter row and book (the book is redrawn on its own on every filter change – the search
 * keeps the focus).
 * @param {URLSearchParams} [qs] ?year=…&status=…&q=…
 * @returns {Promise<void>}
 */
async function renderInvoices(qs) {
  routerSetTitle('Rechnungen'); routerSetTopinfo('');
  ledgerUi.year = (qs && legacyParam(qs, 'year')) ?? store.get('invoiceYear', String(new Date().getFullYear()));
  ledgerUi.status = legacyValue('invoiceState', (qs && qs.get('status')) || store.get('invoiceStatus', ''));
  if (qs && qs.get('q')) ledgerUi.q = qs.get('q');
  view.innerHTML = `<p class="muted small" data-beta="billing">${TERMS_BILLING_BETA}</p>${ledgerToolbarHtml()}
    <div id="ledger-book"><div class="empty">lädt …</div></div>
    ${receiptArchiveHintHtml(true)}`;
  ledgerWireToolbar();
  await ledgerDraw();
}
ROUTES['invoices'] = renderInvoices;

/**
 * Filter row: year, status (selection), search, "New invoice" and jumps to customers/orders.
 * @returns {string} HTML
 */
function ledgerToolbarHtml() {
  const currentYear = new Date().getFullYear();
  const years = ['', ...Array.from({ length: LEDGER_YEARS }, (_, i) => String(currentYear - i))];
  return `<div class="btn-row" data-css="margin-bottom:8px;flex-wrap:wrap">
      ${viewerOnly() || !feat('invoicing') ? `<span class="muted small">${!viewerOnly() && isAdmin()
        ? 'Nur lesen. Offene Rechnungen: Zahlung eintragen und mahnen geht weiter' : 'Nur lesen'}</span>`
        : '<button type="button" class="btn sm primary" id="ledger-new">' + iconHtml('invoices') + ' Neue Rechnung</button>'}
      <select id="ledger-year" aria-label="Jahr">${years.map((y) => `<option value="${y}"${y === ledgerUi.year ? ' selected' : ''}>${y ||
        'alle Jahre'}</option>`).join('')}</select>
      <select id="ledger-status" aria-label="Stand">${LEDGER_FILTERS.map(([k, l]) => `<option value="${k}"${k === ledgerUi.status ? ' selected' : ''}>${
        l}</option>`).join('')}</select>
      ${feat('customers') ? '<a class="btn sm" href="#customers">' + iconHtml('people') + ' Kunden</a>' : ''}${feat('board') ? '<a class="btn sm" href="#board">' +
        iconHtml('board') + ' Tafel</a>' : ''}</div>
    <input type="search" class="search" id="ledger-q" placeholder="Rechnungsnummer, Kunde, Projekt" value="${esc(ledgerUi.q)}" data-css="margin-bottom:8px">`;
}
/** Set the status (selection, key figure or chip), remember it and redraw the book. @param {string} status @returns {void} */
function ledgerSetStatus(status) {
  ledgerUi.status = status;
  store.set('invoiceStatus', status);
  const select = selectionField('#ledger-status');
  if (select) select.value = status;
  ledgerDraw().catch(fail);
}
/** Wire up filter row. @returns {void} */
function ledgerWireToolbar() {
  $('#ledger-year').addEventListener('change', (e) => {
    ledgerUi.year = /** @type {HTMLSelectElement} */ (e.target).value;
    store.set('invoiceYear', ledgerUi.year);
    ledgerDraw().catch(fail);
  });
  $('#ledger-status').addEventListener('change', (e) => ledgerSetStatus(/** @type {HTMLSelectElement} */ (e.target).value));
  let timer = 0;
  inputEl('#ledger-q').addEventListener('input', (e) => {
    ledgerUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    clearTimeout(timer);
    timer = setTimeout(() => { ledgerDraw().catch(fail); }, LEDGER_SEARCH_DELAY_MS);
  });
  $('#ledger-new')?.addEventListener('click', () => ledgerNewDialog());
}
/** Query of the book with the current filters (also for the CSV export). @returns {string} */
const ledgerQuery = () => new URLSearchParams({ year: ledgerUi.year, status: legacyWireValue('invoiceState', ledgerUi.status), q: ledgerUi.q.trim() }).toString();
/** Load and draw the book: key figures (tappable), status chips with count, list, CSV. @returns {Promise<void>} */
async function ledgerDraw() {
  const box = $('#ledger-book');
  if (!box) return;
  const book = await api('GET', `invoices/ledger?${ledgerQuery()}`);
  const noHitInYear = !book.list.length && ledgerUi.q.trim() && ledgerUi.year;
  box.innerHTML = `${ledgerElsewhereHtml(book.elsewhere)}${ledgerSumsHtml(book.sums)}
    ${ledgerChipsHtml(book.counts || {})}
    <p class="muted small" data-css="margin:6px 2px 8px">Rechnungsausgangsbuch: alle Rechnungen, Stornorechnungen und Gutschriften. Antippen zum Drucken, für die
      XRechnung, zum Eintragen von Zahlungen, für Mahnung, Storno oder Gutschrift. <a href="/api/invoices/ledger.csv?${ledgerQuery()}">${iconHtml('download')} CSV</a></p>
    <div class="card">${book.list.map(ledgerRowHtml).join('') || ledgerEmptyHtml()}</div>
    ${noHitInYear ? '<button type="button" class="btn sm block" id="ledger-allyears" data-css="margin-top:8px">In allen Jahren suchen</button>' : ''}`;
  $$('[data-ledgerstatus]', box).forEach((b) => b.addEventListener('click', () => ledgerSetStatus(ledgerUi.status === b.dataset.ledgerstatus ? '' : b.dataset.ledgerstatus)));
  $$('[data-receipt]', box).forEach((x) => x.addEventListener('click', () => invoiceReceiptDialog(Number(x.dataset.receipt), () => { ledgerDraw().catch(fail); })));
  $('#ledger-allyears', box)?.addEventListener('click', ledgerShowAllYears);
  $('#ledger-elsewhere-show', box)?.addEventListener('click', ledgerShowAllYears);
  $('[data-resetfilter]', box)?.addEventListener('click', ledgerResetFilters);
}
/** Show every year (not remembered: the page opens with the chosen year again). @returns {void} */
function ledgerShowAllYears() {
  ledgerUi.year = '';
  selectionField('#ledger-year').value = '';
  ledgerDraw().catch(fail);
}
/** State and search off; the year stays. @returns {void} */
function ledgerResetFilters() {
  ledgerUi.q = '';
  inputEl('#ledger-q').value = '';
  ledgerSetStatus('');
}
/** Empty list: nothing in this year, or nothing that matches state and search. @returns {string} HTML */
function ledgerEmptyHtml() {
  if (ledgerUi.status || ledgerUi.q.trim()) return pagesNoMatchHtml('Kein Beleg passt zum Filter.');
  return `<div class="empty">Keine Belege${ledgerUi.year ? ` in ${esc(ledgerUi.year)}` : ''}.</div>`;
}
/**
 * Money still open on invoices of other years, above the figures of the year shown.
 * @param {{ count: number, open: number, overdue: number }} [elsewhere]
 * @returns {string} HTML
 */
function ledgerElsewhereHtml(elsewhere) {
  if (!elsewhere?.count) return '';
  const { count, open, overdue } = elsewhere;
  const late = overdue ? `, davon ${overdue} überfällig` : '';
  return `<div class="notice warn" role="status" data-css="margin-bottom:8px">Aus anderen Jahren ${plural(count, 'ist noch 1 Rechnung', `sind noch ${count} Rechnungen`)} offen: ${
    plural(count, '', 'zusammen ')}${fmtEur(open)}${late}.
    <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" id="ledger-elsewhere-show">Alle Jahre zeigen</button></div></div>`;
}
/**
 * Key figures of the year; tapping filters by the matching status ("invoiced" = all).
 * @param {InvoiceBookSums} sums
 * @returns {string} HTML
 */
function ledgerSumsHtml(sums) {
  return `<div class="ledger-sums">${LEDGER_SUM_TILES.map(([label, key, status]) => `<button type="button" class="card card-pad ledger-sum${ledgerUi.status === status ?
    ' on' : ''}"
    data-ledgerstatus="${status}" title="nur „${esc(label)}“ zeigen"><div class="small muted">${label}</div><b>${fmtEur(key === 'credits' ? -sums[key] :
      sums[key])}</b>${key === 'paid' && sums.fees_paid ? `<div class="small muted">davon Mahngebühr ${fmtEur(sums.fees_paid)}</div>` : ''}</button>`).join(
    '')}</div>`;
}
/**
 * Status as chips with count (over the search hits of the year).
 * @param {Object<string, number>} counts
 * @returns {string} HTML
 */
function ledgerChipsHtml(counts) {
  const countOf = (k) => (k ? counts[k] || 0 : counts.all || 0);
  return `<div class="chips wrap" data-css="margin-top:8px">${LEDGER_FILTERS.map(([k, l]) => `<button type="button" class="chip${ledgerUi.status === k ?
    ' on' : ''}" data-ledgerstatus="${
    k}">${esc(l)}<small>${countOf(k)}</small></button>`).join('')}</div>`;
}
/**
 * Row of a document in the invoice ledger.
 * @param {InvoiceBookRow} r
 * @returns {string} HTML
 */
function ledgerRowHtml(r) {
  const isOpenInvoice = r.type === 'invoice' && r.open;
  return `<button type="button" class="item pick" data-receipt="${r.id}"><span class="grow"><b>${esc(r.no)}</b>${r.test
    ? ' <span class="pill warn">Test</span>' : ''}${r.sample ? ' <span class="pill warn">Beispiel</span>' : ''} <span class="muted small">${esc(r.title)}${r.ref_no ? ` zu ${esc(
    r.ref_no)}` : ''}</span>
        <div class="line2">${fmtDate(r.date)} · ${esc(r.customer_no ? `${r.customer_no} ` : '')}${esc(r.customer || 'ohne Kunde')}${r.project ? ` · ${esc(
          r.project)}` : ''}${isOpenInvoice && r.due_date ? ` · fällig ${fmtDate(r.due_date)}` : ''}</div></span>
        <span class="price-box"><span class="price">${invoiceMoney(r)}</span>${invoicePill(r)}${isOpenInvoice && r.open < r.total ? `<small>offen ${fmtEur(
          r.open)}</small>` : ''}${invoiceFeesOpenHtml(r)}</span></button>`;
}

/* ---------- New invoice: search customer or order ---------- */
/**
 * Order to choose from (server: rechnung/auswahl)
 * @typedef {{ id: number, name: string, customer_id?: number|null, customer?: string|null, customer_no?: string|null, price_agreed?: number|null,
 *   invoice_no?: string|null, closed?: number }} LedgerPick
 */
/**
 * "New invoice" window: search field (customer or order), the hits below. Tapping a customer → their orders;
 * Tap an order → the familiar window „Rechnung stellen“ (invoiceIssueDialog). Without a fitting order: a button that creates one with customer and price.
 * @param {{ id: number, name: string }} [customer] start with the orders of this customer
 * @returns {void}
 */
function ledgerNewDialog(customer) {
  const what = feat('customers') ? 'Kunde oder Projekt' : 'Projekt';
  formOpenModal({
    title: 'Neue Rechnung', submitLabel: 'Schließen', cancelLabel: '', onSubmit() {},
    body: `<label class="field full">${what} suchen<input type="search" name="ledger_pick_q" placeholder="${feat('customers') ? 'Kundenname, Kundennummer, ' : ''}Projektname"
        autocomplete="off"></label>
      <div id="ledger-pick" data-css="margin-top:8px;min-height:calc(100dvh - 260px)"><div class="empty small">lädt …</div></div>`,
  });
  const input = inputEl('#modal [name="ledger_pick_q"]');
  let timer = 0;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { ledgerPickDraw({ q: input.value.trim() }).catch(fail); }, LEDGER_SEARCH_DELAY_MS);
  });
  input.focus();
  ledgerPickDraw(customer ? { customer: customer.id, customerName: customer.name } : { q: '' }).catch(fail);
}
/** Draw the hits in the "New invoice" window. @param {{ q?: string, customer?: number, customerName?: string }} query @returns {Promise<void>} */
async function ledgerPickDraw(query) {
  const box = $('#ledger-pick');
  if (!box) return;
  const params = query.customer ? { customer: String(query.customer) } : { q: query.q || '' };
  const r = await api('GET', `invoices/selection?${new URLSearchParams(params)}`);
  const customers = r.customers.map((c) => `<button type="button" class="item pick" data-ledgercustomer="${c.id}" data-name="${esc(c.name)}"><span class="grow">${
    iconHtml('people')} <b>${esc(
    c.name)}</b><div class="line2">${esc([c.customer_no, c.city].filter(Boolean).join(' · '))}</div></span><span class="muted small">Projekte ›</span></button>`).join('');
  const head = query.customer ? `<div class="btn-row" data-css="margin-bottom:6px"><button type="button" class="btn sm" id="ledger-pick-back">‹ zurück</button><b>Projekte von ${
    esc(
    query.customerName || '')}</b></div>` : '';
  box.innerHTML = `${head}${customers ? `<div class="section-title"><span>Kunden</span></div><div class="card">${customers}</div>` : ''}
    <div class="section-title"><span>Projekte</span></div>
    <div class="card">${r.projects.map(ledgerPickRowHtml).join('') || '<div class="empty small">Keine passenden Projekte.</div>'}</div>
    ${ledgerNewOrderHtml(r.projects)}`;
  ledgerWirePick(box, r.projects, query);
  $('#ledger-new-order', box).addEventListener('click', () => {
    formModal.close();
    setTimeout(() => projectEdit({ stage: 'request', customer_id: query.customer, invoice_next: true }, [], () => route()), 0);
  });
}
/** Below the hits: why there may be nothing to pick, and the way to a new order. @param {LedgerPick[]} projects @returns {string} HTML */
function ledgerNewOrderHtml(projects) {
  const none = projects.every((p) => p.invoice_no);
  return `${none ? '<p class="small" data-css="margin:10px 0 0">Eine Rechnung entsteht aus einem Projekt mit Preis. Hier ist noch keines frei. Leg jetzt eines an.</p>' : ''}
    <button type="button" class="btn${none ? ' primary' : ''}" id="ledger-new-order" data-css="margin-top:8px">${iconHtml('plus')} Neues Projekt anlegen</button>`;
}
/**
 * Row of an order: locked if it has an invoice, with a hint if there is no agreed price (tapping opens the project).
 * @param {LedgerPick} p
 * @returns {string} HTML
 */
function ledgerPickRowHtml(p) {
  const who = p.customer ? `${p.customer_no ? `${p.customer_no} ` : ''}${p.customer}` : 'ohne Kunde';
  // the hint goes under the name: beside it, a long name breaks in the middle of its words on a phone
  const noPrice = !p.invoice_no && !(p.price_agreed > 0) ? '<div class="line2 warn-txt">kein Preis: Projekt öffnen</div>' : '';
  let state = noPrice ? '' : fmtEur(p.price_agreed);
  if (p.invoice_no) state = `<span class="pill">Rechnung ${esc(p.invoice_no)}</span>`;
  return `<button type="button" class="item pick" data-ledgerproject="${p.id}"${p.invoice_no ? ' disabled title="Zu diesem Projekt gibt es schon eine Rechnung"' : ''}>
      <span class="grow"><b>${esc(p.name)}</b>${p.closed ? ' <span class="pill">abgeschlossen</span>' : ''}<div class="line2">${esc(who)}</div>${noPrice}</span>
      <span class="price-box">${state}</span></button>`;
}
/**
 * Wire up the hits: customer → their orders, order → issue invoice or (without price) open the project.
 * @param {HTMLElement} box
 * @param {LedgerPick[]} projects
 * @param {{ q?: string, customer?: number }} query
 * @returns {void}
 */
function ledgerWirePick(box, projects, query) {
  $$('[data-ledgercustomer]', box).forEach((b) => b.addEventListener('click', () => {
    ledgerPickDraw({ customer: Number(b.dataset.ledgercustomer), customerName: b.dataset.name, q: query.q }).catch(fail);
  }));
  $('#ledger-pick-back', box)?.addEventListener('click', () => { ledgerPickDraw({ q: inputValue('#modal [name="ledger_pick_q"]').trim() }).catch(fail); });
  $$('[data-ledgerproject]', box).forEach((b) => b.addEventListener('click', () => {
    const p = projects.find((x) => x.id === Number(b.dataset.ledgerproject));
    if (!p || p.invoice_no) return;
    formModal.close();
    // without an agreed price no invoice can be issued – open the project, enter the price there and "issue invoice"
    if (!(p.price_agreed > 0)) { setTimeout(() => projectOpen(p.id, () => route()).catch(fail), 0); return; }
    setTimeout(() => { invoiceIssueDialog(p, () => { ledgerDraw().catch(fail); }).catch(fail); }, 0);
  }));
}
