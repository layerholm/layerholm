'use strict';
/* Layerholm – "Projects" page: list with costs and price suggestion, project dialog (quote/calculation,
   invoice data) and planned prints with filament demand.
   "Calculation" page (renderCalculation): leads to the calculation in the project.
   Provides: renderProjects, renderCalculation, projectOpenQuote, projectEdit, projectDrawQuote, projectQuoteCalculate, projectDrawPlanned …
   Depends on: basics.js, pages.js; at runtime prints.js (printsPrintResult), calendar.js, sales.js, feature-switches.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: project – global names in this file start with project… or PROJECT_… (tools/global-names.mjs checks this)

/* ================= Projects ================= */
/** "Projects" page: list with costs and price suggestion, create and edit. @returns {Promise<void>} */
async function renderProjects(qs) {
  routerSetTitle('Projekte');
  routerSetTopinfo('');
  view.innerHTML = `<div data-uncollected-box></div>
    <button class="btn primary block pc-cap" id="pj-add" data-css="margin-bottom:12px">+ Projekt anlegen</button>${slipListButtonHtml()}
    <p class="muted small" data-css="margin:0 2px 10px">${projectListHint()}</p>
    <div class="row" data-css="gap:8px;margin-bottom:8px;flex-wrap:wrap">
      <input type="search" id="pj-q" placeholder="${featSlim() ? 'Projekt suchen' : 'Projekt suchen (Name, Kunde, Rechnung)'}" value="${esc(projectListUi.q)}"
        data-css="flex:1;min-width:160px">
      <select id="pj-closed" aria-label="Projekte filtern"> <option value="">alle</option><option value="0">offen</option>
        <option value="1">abgeschlossen</option>${slipFilterHtml()}</select>
    </div>
    <div class="card" id="pj-list"><div class="empty">lädt …</div></div>
    <button type="button" class="btn block" id="pj-more" hidden></button>`;
  selectionField('#pj-closed').value = projectListUi.closed;
  $('#pj-add').addEventListener('click', () => projectEdit({}, []));
  // Page by page from the server (over a thousand projects after years); the row is slim, the dialog loads the whole project
  const list = pagesPagedList({ path: 'projectsummary', params: () => ({ q: projectListUi.q, ...slipFilterQuery(projectListUi.closed) }), box: $('#pj-list'),
    more: buttonEl('#pj-more'), row: projectRowHtml, empty: 'Noch keine Projekte.', noun: 'Projekte', noMatch: projectNoMatch,
    wire: (root) => pagesWireOnce(root, '[data-pj]', (b) => b.addEventListener('click', () => { projectOpen(Number(b.dataset.pj), renderProjects).catch(fail); })) });
  pagesWireSearch(inputEl('#pj-q'), (v) => { projectListUi.q = v; }, list);
  $('#pj-closed').addEventListener('change', (e) => { projectListUi.closed = /** @type {HTMLSelectElement} */ (e.target).value; list.reload().catch(fail); });
  await list.reload();
  projectsFromLink(qs);
}
/** The reminder card above the list, and the project a link names (#projects?id=…). @param {URLSearchParams|undefined} qs @returns {void} */
function projectsFromLink(qs) {
  void uncollectedMount($('[data-uncollected-box]', view));
  const id = Number(qs?.get?.('id'));
  if (id) projectOpen(id, renderProjects).catch(fail);
}
const projectListUi = { q: '', closed: '' }; // search and filter of the project list (kept when coming back)
/** The project list with a search or filter that finds nothing. */
const projectNoMatch = { text: 'Kein Projekt passt zum Filter.', active: (query) => query.q || query.closed,
  /** Clear search and filter. */
  reset() {
    Object.assign(projectListUi, { q: '', closed: '' });
    inputEl('#pj-q').value = '';
    selectionField('#pj-closed').value = '';
  } };
/**
 * Note above the project list ("quote" only with the "I sell" usage).
 * @returns {string} HTML
 */
const projectListHint = () => {
  const quoteLink = projectQuoteShown() ? ` ${featSlim() ? 'Kosten je Stück' : 'Stückpreis und Angebot'}: Projekt antippen › unten „${esc(featTitle('quotation'))}“.` : '';
  // Only for me / friends: without margin and sales (concept 3.4)
  if (featSlim()) return `Drucke ordnest du beim Erfassen einem Projekt zu.${quoteLink}`;
  return `Drucke ordnest du beim Erfassen einem Projekt zu. Drucke sind standardmäßig privat (nur Kosten); Marge kommt nur auf Drucke,
  die als „Verkauf“ markiert sind.${quoteLink}`;
};

/* ================= Calculation (More › Accounting) ================= */
// The calculation always belongs to a project (unit price from its prints and planned files). This page
// leads there: choose an open project → the project dialog opens at the "🧮 calculation / quote" section.
/** "Calculation" page: explanation, create a new project, open projects to calculate. @returns {Promise<void>} */
async function renderCalculation() {
  routerSetTitle('Preis ausrechnen');
  routerSetTopinfo('');
  view.innerHTML = `
    <div class="card card-pad" data-css="margin-bottom:12px"><b>${iconHtml('calculator')} ${esc(featTitle('quotation'))}</b>
      <p class="muted small" data-css="margin:6px 0 0">Die Kalkulation steckt im <b>Projekt</b>: Projekt wählen › unten „${esc(featTitle('quotation'))}“. Dort trägst du Stückzahl,
        eigene Arbeit und Extras${featSlim() ? '' : ', Marge und MwSt.'} ein, auch vorab aus geplanten Dateien${featSlim() ? '' : ', mit Angebotstext zum Kopieren'}.
        <span id="calc-first">Wähle ein Projekt, dann kalkuliere.</span></p></div>
    <button type="button" class="btn primary block pc-cap" id="calc-add" data-css="margin-bottom:12px">+ Projekt anlegen und kalkulieren</button>
    <input type="search" id="calc-q" placeholder="Offenes Projekt suchen" data-css="width:100%;margin-bottom:8px">
    <div class="card" id="calc-list"><div class="empty">lädt …</div></div>
    <button type="button" class="btn block" id="calc-more" hidden></button>`;
  $('#calc-add').addEventListener('click', () => projectEdit({}, [], renderCalculation));
  const ui = { q: '' };
  const list = pagesPagedList({ path: 'projectsummary', params: () => ({ q: ui.q, closed: '0' }), box: $('#calc-list'), more: buttonEl('#calc-more'),
    row: projectRowHtml, empty: 'Keine offenen Projekte. Lege oben eins an.', noun: 'Projekte',
    noMatch: { text: 'Kein offenes Projekt passt zur Suche.', active: (query) => query.q,
      /** Clear the search. */
      reset: () => { ui.q = ''; inputEl('#calc-q').value = ''; } },
    wire: (root) => pagesWireOnce(root, '[data-pj]', (b) => b.addEventListener('click', () => { projectOpenQuote(Number(b.dataset.pj)).catch(fail); })) });
  pagesWireSearch(inputEl('#calc-q'), (v) => { ui.q = v; }, list);
  const first = $('#calc-first');
  await list.reload();
  if (!(await api('GET', 'projects')).length) first.textContent = 'Leg zuerst ein Projekt an, dann kalkuliere.';
}
/**
 * Open a project and jump to the "calculation / quote" section.
 * @param {number} id Project
 * @returns {Promise<void>}
 */
async function projectOpenQuote(id) {
  await projectOpen(id, renderCalculation);
  $('#pj-quote')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
/**
 * One row of the project list (slim fields from projectsummary?limit=).
 * @param {Project & { print_count: number, duration_s: number, grams: number }} p
 * @returns {string} HTML
 */
function projectRowHtml(p) {
  return `
      <button class="item pick" data-pj="${p.id}">
        <span class="grow"><b>${esc(p.name)}</b> ${p.closed ? '<span class="pill">abgeschlossen</span>' : ''}${
          p.wish_withdrawn ? ' <span class="pill">✖ Gast hat zurückgezogen</span>' : ''}
          <div class="line2">${p.print_count} ${plural(p.print_count, 'Druck', 'Drucke')} · ${pagesFmtDur(p.duration_s)} · ${fmtNum(p.grams, 1)} g${projectSalesRow(p)}</div>${
          slipLineHtml(p.slip)}</span>
        <span class="price-box">${projectRowPriceHtml(p)}</span>
      </button>`;
}
/** The agreed price, null while nothing is agreed (as agreedPrice in lib/billing/agreed-price.js). @param {unknown} price @returns {number|null} */
const projectAgreedPrice = (price) => (Number(price) > 0 ? Number(price) : null);
/**
 * Money of a row in the project list: the price large (the agreed one, otherwise the suggestion for prints meant to be sold), the costs small.
 * @param {any} p
 * @returns {string} HTML
 */
function projectRowPriceHtml(p) {
  const suggested = p.sale_count || (p.stock_margin && (p.stock_cost || p.stock_planned)) ? p.price_suggestion : null;
  const price = featSlim() ? null : projectAgreedPrice(p.price_agreed) ?? suggested;
  const shown = price === null ? '' : `<span class="price">${fmtEur(price)}</span>`;
  return `${shown}<small class="muted">Kosten ${projectCostText(p)}</small>`;
}
/** Never "0,00 €" when the only pieces taken from stock have no known cost. @param {any} p @returns {string} */
const projectCostText = (p) => (!p.cost && p.stock_unknown ? 'noch unbekannt' : fmtEur(p.cost));
/**
 * Part "· 2 sale · margin 30 %" or "· private" of the list row – empty in "only for me" and "for friends".
 * @param {Project} p
 * @returns {string} HTML
 */
function projectSalesRow(p) {
  if (featSlim()) return '';
  return p.sale_count ? ` · ${p.sale_count} Verkauf · Marge ${fmtNum(p.margin_used, 2)} %` : ' · privat';
}
/**
 * Load a project fresh from the server (all fields, totals) with its prints and open it in the project dialog.
 * @param {number} id
 * @param {function(): void} [after] after saving
 * @param {string|null} [suggestionAppointment] Delivery date as a suggestion (guest's desired date when accepting as a project), only without an own date
 * @returns {Promise<void>}
 */
async function projectOpen(id, after, suggestionAppointment = null) {
  // Do not silently assume prints are empty: otherwise the dialog opens without prints – an error aborts and is reported (callers: .catch(fail))
  const [found, prints] = await Promise.all([api('GET', `projectsummary?id=${id}`), api('GET', `prints?pj=${id}`)]);
  if (!found[0]) { toast('Projekt nicht gefunden'); return; }
  const suggestion = suggestionAppointment && feat('delivery_date') && !found[0].due_date;
  const project = suggestion ? { ...found[0], due_date: suggestionAppointment, wish_suggestion: true } : found[0];
  const early = projectAskEarly(project);
  await waitShort(Object.values(early));
  projectEdit(project, prints, after, early);
}
/** What a saved project shows above its calculation and in it. @typedef {{ sales?: Promise<string>, plan?: Promise<any>, quote?: Promise<any> }} ProjectEarly */
/**
 * Ask for it before the window opens: what arrives after that pushes the fields of the calculation away.
 * @param {Project} p
 * @returns {ProjectEarly}
 */
function projectAskEarly(p) {
  const early = { sales: salesProjectHtml(p) };
  if (feat('queue')) early.plan = api('GET', `planned?project_id=${p.id}`);
  if (projectQuoteShown()) early.quote = api('GET', `projectquote/${p.id}`);
  return early;
}
/**
 * Create/edit a project (with prints, planned prints, calculation, sale).
 * @param {object} p Project (empty = new)
 * @param {PrintRow[]} prints Prints of the project
 * @param {function(): void} [after] redraw afterwards
 * @param {ProjectEarly} [early] parts of a saved project, asked for already
 * @returns {void}
 */
function projectEdit(p, prints, after = renderProjects, early = {}) {
  const isNew = !p.id;
  formOpenModal({
    title: isNew ? 'Neues Projekt' : p.name,
    body: projectFormHtml(p, prints, isNew),
    wide: true, // wide and two-column on a PC so the calculation fits without long scrolling
    /**
     * Create or change a project.
     * @param {Object<string, any>} d Form values
     * @returns {Promise<false|void>}
     */
    onSubmit: (d) => projectSave(p, d, after),
    // not deletable with an invoice (closing works)
    onDelete: isNew || p.invoice_no ? null : () => projectDelete(p, after),
  });
  projectWireDialog(p, isNew, prints, early);
  formPinTop(); // sale and calculation arrive below the fields
}
/**
 * Store the project window. A new order can bring a new customer along; one made for an invoice goes on to „Rechnung stellen“.
 * @param {Project & { invoice_next?: boolean }} p
 * @param {Object<string, string>} d form values
 * @param {function(): void} after redraw
 * @returns {Promise<false|void>}
 * @throws {Error} an order for an invoice without a price above 0
 */
async function projectSave(p, d, after) {
  const isNew = !p.id;
  if (p.invoice_next && !(Number(typedNumber(d.price_agreed)) > 0)) throw new Error('Trag einen Preis über 0 € ein');
  if (isNew) await salesAddNewCustomer(d);
  const saved = isNew ? await api('POST', 'projects', projectSaveBody(p, d, true)) : await projectSendChanges(p);
  if (saved === false) return false;
  toast('Gespeichert'); after();
  if (p.invoice_next) formNext(() => invoiceIssueDialog({ ...saved, name: d.name }, () => route()).catch(fail));
}
/** Send what was changed in the window of a saved project. @param {any} p @returns {Promise<any>} the project, false = stay in the window */
async function projectSendChanges(p) {
  // the guest's date in the field is a suggestion: the server has no date yet, so the question compares with that
  const seen = p.wish_suggestion ? { ...p, due_date: null } : p;
  const edit = await formChangesCheck(formEl('#modal form'), { build: (d) => projectSaveBody(p, d, false), seen, load: () => api('GET', `projects/${p.id}`),
    force: p.wish_suggestion ? ['due_date'] : [] });
  if (!edit) return false;
  return Object.keys(edit.body).length ? api('PUT', `projects/${p.id}`, edit.body) : p;
}
/** Sentence for the delete question: reserved finished pieces of the project become free. @param {number} id @returns {Promise<string>} */
async function projectHeldHint(id) {
  if (!feat('product_stock')) return '';
  const { moves } = await api('GET', `products/project/${id}`);
  const held = moves.filter((m) => m.kind === 'reserved').reduce((sum, m) => sum + m.qty, 0);
  return held ? ` Reserviert: ${held} Stück. Sie werden frei und sind nach dem Wiederherstellen wieder reserviert.` : '';
}
/**
 * Delete a project after confirmation; its prints stay, just without a project (the server detaches them in one step).
 * @param {Project & { receipt_no?: string }} p receipt_no: a document of the project, also a cancelled one
 * @param {function(): void} after
 * @returns {Promise<boolean>} false = cancelled or kept
 */
async function projectDelete(p, after) {
  if (p.receipt_no) { toast(`Zu diesem Projekt gibt es die Rechnung ${p.receipt_no}. Löschen kannst du es nicht, abschließen schon.`); return false; }
  if (!confirm(`Projekt löschen? Die Drucke bleiben erhalten, nur ohne Projekt.${await projectHeldHint(p.id)} Das Projekt liegt 30 Tage im Papierkorb.`)) return false;
  await api('DELETE', `projects/${p.id}`);
  toast('Gelöscht'); after();
  return true;
}
/**
 * Load the additional areas of the project dialog (planning, calculation, sales) and lock fields when an invoice exists.
 * @param {Project & { invoice_no?: string }} p
 * @param {boolean} isNew
 * @param {PrintRow[]} prints
 * @param {ProjectEarly} early parts asked for already
 * @returns {void}
 */
function projectWireDialog(p, isNew, prints, early) {
  if (!isNew && feat('queue')) projectDrawPlanned(p, early.plan); // planned prints = queue (the server blocks them when off)
  if (!isNew && projectQuoteShown()) projectDrawQuote(p, prints, early.quote);
  if (!isNew) prodpDraw().catch(fail);
  // Delivery date: show what is already planned that day; if it is too much, a note with the next free day (note only)
  const dueIn = inputEl('#modal [name="due_date"]');
  if (dueIn) dueIn.addEventListener('change', () => calendarDueDayHint(dueIn, $('#pj-due-hint'), isNew ? null : p.id));
  if (dueIn && p.wish_suggestion) calendarDueDayHint(dueIn, $('#pj-due-hint'), p.id); // check the suggestion right away: is there room that day?
  (early.sales || (isNew ? salesNewOrderHtml(p) : salesProjectHtml(p))).then((h) => {
    const box = $('#pj-sales');
    if (box) { box.innerHTML = h; if (isNew) salesWireNewOrder(); else salesWireProject(p); }
  });
  // Invoice issued: lock name, margin and calculation (locked fields are not sent along)
  if (p.invoice_no) /** @type {HTMLButtonElement[]} */ ($$('#modal [name="name"], #modal [name="margin_pct"], #pj-quote input, #pj-quote select')).forEach((el) => {
    el.disabled = true; el.title = `Gesperrt wegen Rechnung ${p.invoice_no}`; });
}
/** Number with a decimal comma for the input field, empty without a value. @param {number|string|null|undefined} v @returns {string} */
const projectDecimalValue = (v) => (v != null ? String(v).replace('.', ',') : '');
/**
 * VAT and "for (customer)" of the calculation – slim only as hidden fields so stored values are kept.
 * @param {Project} p
 * @param {boolean} slim "Only for me" / "For friends and acquaintances"
 * @returns {string} HTML
 */
function projectQuoteSalesFields(p, slim) {
  const hiddenVat = `<input type="hidden" name="quote_vat" value="${projectDecimalValue(p.quote_vat)}">`;
  if (slim) return `${hiddenVat}<input type="hidden" name="quote_for" value="${esc(p.quote_for || '')}">`;
  const vatField = featSmallBusiness() ? hiddenVat : `<label class="field">MwSt. (%)<input type="text" inputmode="decimal" name="quote_vat" value="${
    projectDecimalValue(p.quote_vat)}" placeholder="Standard"></label>`;
  return `${vatField}
    <label class="field">Für (Kunde)<input type="text" name="quote_for" value="${esc(p.quote_for || '')}" placeholder="optional"></label>`;
}
/** The calculation is for those who may read sales figures. @returns {boolean} */
const projectQuoteShown = () => feat('quotation') && !viewerOnly();
/**
 * "Calculation / quote" section in the project dialog (feature "quotation").
 * @param {Project} p
 * @returns {string} HTML
 */
function projectQuoteHtml(p) {
  const options = (list, current) => list.map(([k, l]) => `<option value="${k}"${current === k ? ' selected' : ''}>${l}</option>`).join('');
  const slim = featSlim(); // Only for me / friends: without VAT, customer and quote text (values are kept as hidden fields)
  return `<div class="section-title"><span>${iconHtml('calculator')} ${esc(featTitle('quotation'))}</span></div>
        <div class="card card-pad" id="pj-quote">
          <div class="form-grid">
            <label class="field">Stückzahl<input type="text" inputmode="numeric" name="quote_qty" value="${p.quote_qty ?? ''}" placeholder="1"></label>
            <label class="field">Grundlage<select name="quote_basis">${options([['auto', 'automatisch'], ['printed', 'erfasste Drucke'], ['planned', 'geplante Dateien']],
              p.quote_basis || 'auto')}</select></label>
            <label class="field">Eigene Arbeit (h)<input type="text" inputmode="decimal" name="quote_labor_h" value="${projectDecimalValue(
              p.quote_labor_h)}" placeholder="z. B. 0,5"></label>
            <label class="field">Stundensatz (€)<input type="text" inputmode="decimal" name="quote_rate" value="${projectDecimalValue(
              p.quote_rate)}" placeholder="Standard"></label>
            <label class="field">Extras (€)<input type="text" inputmode="decimal" name="quote_extra" value="${projectDecimalValue(
              p.quote_extra)}" placeholder="Verpackung, Versand"></label>
            ${slim ? '' : chnlQuoteFieldsHtml(p)}
            <label class="field">Stückpreis aufrunden auf (€)<select name="quote_round">${options([['', 'nicht runden'], ['0.1', '0,10'], ['0.5', '0,50'], ['1', '1,00'], ['5',
              '5,00']], String(p.quote_round ?? ''))}</select></label>
            ${projectQuoteSalesFields(p, slim)}
          </div>
          <div id="pj-quote-out" class="small" data-css="margin-top:8px">lädt …</div>
          ${slim ? '' : '<div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm" id="pj-quote-copy">' + iconHtml('copy') +
            ' Angebotstext kopieren</button></div>'}
        </div>`;
}
/**
 * One row under "Prints" in the project dialog.
 * @param {PrintRow} x
 * @returns {string} HTML
 */
function projectPrintRowHtml(x) {
  const resultText = x.unrated ? ' · noch nicht bewertet' : x.success ? (x.flawed ? ' · mit Mängeln' : '')
    : printsPrintResult(x) === 'partial' ? ` · Teilfehldruck ${x.parts_ok}/${x.parts_total}` : ' · Fehldruck';
  const sales = x.sale && !featSlim() ? '<span class="pill new">Verkauf</span>' : '';
  return `<div class="item"><span class="grow">${esc(x.name)} ${sales}<div class="line2">${fmtDate(x.date)} · ${fmtNum(x.grams,
    1)} g${resultText}</div></span><span class="price">${fmtEur(x.cost_total)}</span></div>`;
}
/**
 * Row under the prints: price suggestion with margin (I sell) or just the costs ("only for me", "for friends").
 * @param {Project} p
 * @returns {string} HTML
 */
function projectCostsRow(p, printed = true) {
  if (featSlim() || !printed) return `Kosten: <b>${projectCostText(p)}</b>`;
  if (p.sale_count || (p.stock_margin && (p.stock_cost || p.stock_planned))) {
    return `Preisvorschlag: <b>${fmtEur(p.price_suggestion)}</b> <span class="muted small">(${fmtEur(p.cost)} Kosten${p.stock_planned ? ` + ${fmtEur(
      p.stock_planned)} reserviert` : ''} + ${fmtNum(p.margin_used, 2)} % auf ${fmtEur(p.sale_cost)} Verkauf)</span>`;
  }
  return `Kosten: <b>${fmtEur(p.cost)}</b> <span class="muted small">Alle Drucke sind privat, ohne Marge. ` +
    'Stell einzelne Drucke unter Drucker › Verlauf › Druck öffnen › Zweck auf „Verkauf“.</span>';
}
/** The license hint of a project with a customer, a sale or a quote. @param {Project} p @returns {string} HTML */
function projectLicenseHtml(p) {
  const money = p.customer_id || p.sale_count || (!featSlim() && projectQuoteShown());
  return money && typeof licenseBox === 'function' ? licenseBox({ project: p.id }) : '';
}
/**
 * Part of the project dialog for existing projects: prints, price suggestion, planned prints, calculation.
 * @param {Project} p
 * @param {PrintRow[]} prints
 * @returns {string} HTML
 */
function projectExistingHtml(p, prints) {
  return `<div class="section-title"><span>Drucke</span><span>${fmtEur(p.cost - (p.stock_cost || 0))}</span></div>
        <div class="card">${prints.map(projectPrintRowHtml).join('') || '<div class="empty small">Noch keine Drucke</div>'}</div>
        <div class="card card-pad" data-css="margin-top:10px">${projectCostsRow(p, prints.length > 0 || !!(p.stock_cost || p.stock_planned))}${
          unpricedSpoolsHtml(prints.flatMap((x) => x.items || []), UNPRICED_BOOKED)}</div>
        ${feat('queue') ? `<div class="section-title"><span>Geplante Drucke</span><button type="button" class="linkbtn" id="pj-plan-add">+ Datei</button></div>
        <div id="pj-plan"><div class="empty small">lädt …</div></div>` : ''}
        ${projectLicenseHtml(p)}
        ${prodpBoxHtml(p)}${slipProjectButtonHtml(p)}
        ${projectQuoteShown() ? projectQuoteHtml(p) : ''}`;
}
/**
 * Checkbox "show on the board" (feature "board only for selected projects"). Not decided yet: the default of the usage type (on for "I sell").
 * @param {Project & { show_board?: number|null }} p
 * @returns {string} HTML (empty if the feature or the board is off)
 */
function projectBoardCheckHtml(p) {
  if (!feat('board_selection') || !feat('board')) return '';
  const on = p.show_board === null || p.show_board === undefined ? featUsageKind() === 'selling' : !!p.show_board;
  return `<label class="check" data-css="align-self:end;padding-bottom:10px" title="Die Tafel zeigt Projekte in Spalten von Anfrage bis Abgeholt / verschickt">
    <input type="checkbox" name="show_board"${on ? ' checked' : ''}> Auf der Tafel zeigen
    <span class="small muted">(Seite „Tafel“)</span></label>`;
}
/** Margin field; hidden value without VAT and customers, nothing for "Nur ansehen" (the server does not tell it). @param {Project} p @returns {string} HTML */
function projectMarginHtml(p) {
  if (viewerOnly()) return '';
  if (featSlim()) return `<input type="hidden" name="margin_pct" value="${esc(String(p.margin_pct ?? ''))}">`;
  return `<label class="field">Marge (%)<input type="text"
          inputmode="decimal" name="margin_pct" value="${p.margin_pct ?? ''}" placeholder="Standard ${state.settings.default_margin_pct ?? 30}"></label>`;
}
/** What to enter before the first invoice; without „Kunden“ also how a name gets on it. @returns {string} */
function projectInvoiceHint() {
  if (feat('customers')) return 'Trag Name, Kunde und Preis ein. Nach dem Speichern kommt die Rechnung.';
  const how = byRole('schalte zuerst unter Einstellungen › Funktionen „Kunden“ ein', 'muss ein Admin zuerst die Funktion „Kunden“ einschalten');
  return `Trag Name und Preis ein. Nach dem Speichern kommt die Rechnung. Soll ein Kunde darauf stehen, ${how}.`;
}
/**
 * Content of the project dialog.
 * @param {Project} p
 * @param {PrintRow[]} prints
 * @param {boolean} isNew New project
 * @returns {string} HTML
 */
function projectFormHtml(p, prints, isNew) {
  const appointmentExtra = p.wish_suggestion ? 'Wunschtermin des Gasts, änderbar' : 'optional';
  const withdrawn = p.wish_withdrawn ? '<div class="notice warn small">✖ Gast hat zurückgezogen. Das Projekt bleibt, bis du es abschließt oder löschst.</div>' : '';
  return `${withdrawn}${p.invoice_next ? `<p class="info-box small" data-css="display:block">${projectInvoiceHint()}</p>` : ''}
      <div class="form-grid">
        <label class="field full">Name<input type="text" name="name" value="${esc(p.name || '')}" required></label>
        ${projectMarginHtml(p)}
        <label class="check" data-css="align-self:end;padding-bottom:10px"><input type="checkbox" name="closed"${p.closed ? ' checked' : ''}> abgeschlossen</label>
        ${projectBoardCheckHtml(p)}
        ${feat('delivery_date') ? `<label class="field">Liefertermin <small class="muted">${appointmentExtra}</small><input type="date" name="due_date"${dateAttrs()}
          value="${esc(p.due_date || '')}"></label>
        <div class="full small" id="pj-due-hint"></div>` : ''}
        ${viewerOnly() ? '' : `<label class="field full">Notiz<textarea name="notes">${esc(p.notes || '')}</textarea></label>`}
      </div>
      <div id="pj-sales"></div>
      ${isNew ? '' : projectExistingHtml(p, prints)}`;
}
/** Hours and percent: "1.500" is one and a half, as the server reads them (not 1500 like an amount). Preview and saving use this. @param {string} v @returns {number} */
const projectDecimal = (v) => readNumberText(String(v).trim(), false);
/** Like projectDecimal, for a request: empty = null (use default), unreadable = the text, so that the server refuses it.
 * @param {string|null|undefined} v
 * @returns {string|number|null}
 */
const projectOptionalDecimal = (v) => {
  const n = typedNumber(v);
  return typeof n === 'number' ? projectDecimal(String(v)) : n;
};
/**
 * Request for saving a project; sale and calculation only if the fields are in the dialog.
 * @param {Project} p
 * @param {Object<string, string>} d Form values
 * @param {boolean} isNew New project
 * @returns {object}
 */
function projectSaveBody(p, d, isNew) {
  const body = { name: d.name, margin_pct: d.margin_pct === '' ? null : d.margin_pct, notes: d.notes, closed: d.closed === 'on' };
  if ('due_date' in d) body.due_date = d.due_date || null;
  if ($('#modal [name="show_board"]')) body.show_board = d.show_board === 'on'; // checkbox "show on the board"
  // Sale (customer, status, price, paid)
  if ('customer_id' in d) body.customer_id = d.customer_id ? Number(d.customer_id) : null;
  if ('stage' in d) { body.stage = d.stage; if (d.stage === 'delivered' && d.paid === 'on') body.closed = true; }
  if ('price_agreed' in d) body.price_agreed = typedNumber(d.price_agreed);
  if ($('#modal [name="paid"]')) body.paid = d.paid === 'on'; // "paid" also works with a locked price (invoice issued)
  if (isNew && p.stage) body.stage = p.stage;
  Object.assign(body, friendStorageFields(p, d)); // person and progress (for friends and acquaintances, friends.js)
  if ('quote_qty' in d) {
    Object.assign(body, { quote_qty: typedNumber(d.quote_qty), quote_labor_h: projectOptionalDecimal(d.quote_labor_h), quote_rate: typedNumber(d.quote_rate),
      quote_extra: typedNumber(d.quote_extra), quote_vat: projectOptionalDecimal(d.quote_vat),
      quote_round: typedNumber(d.quote_round), quote_basis: d.quote_basis || 'auto', quote_for: String(d.quote_for || '').trim() || null });
  }
  if ('quote_packaging' in d) Object.assign(body, { quote_channel: d.quote_channel || null, quote_packaging: typedNumber(d.quote_packaging) });
  return body;
}

// Calculation: basis from the server, rest live in the form
const PROJECT_QUOTE_INPUT_FIELDS = ['quote_qty', 'quote_labor_h', 'quote_rate', 'quote_extra', 'quote_vat', 'margin_pct', 'quote_for', 'quote_packaging', 'price_agreed'];
const PROJECT_QUOTE_SELECT_FIELDS = ['quote_basis', 'quote_round', 'quote_channel'];
/** Copy the quote text; without an answered tax rate the app says so first. @param {any} quote last calculation @returns {Promise<void>} */
async function projectQuoteCopy(quote) {
  if (state.settings?.vat_answered === false && !quote.vat) {
    toast(byRole('Erst den Steuersatz unter Einstellungen › Preise für die Berechnung festlegen (oder Kleinunternehmer)', 'Erst muss ein Admin den Steuersatz festlegen')); return;
  }
  const text = projectQuoteText(quote);
  try { await navigator.clipboard.writeText(text); toast('Angebotstext kopiert'); } catch { prompt('Angebotstext zum Kopieren:', text); }
}
/**
 * Loads the basis of the calculation and recalculates on every input; button copies the quote text.
 * @param {Project} p
 * @param {PrintRow[]} [prints] its prints, for the note about spools without a price
 * @param {Promise<any>} [asked] answer asked for already
 * @returns {Promise<void>}
 */
async function projectDrawQuote(p, prints = [], asked) {
  const out = $('#pj-quote-out');
  if (!out) return;
  let q;
  try { q = await (asked || api('GET', `projectquote/${p.id}`)); } catch (e) { out.innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; return; }
  const form = formEl('#modal form');
  let last = null;
  /** Recalculate and show the quote. */
  const calc = () => {
    const problem = projectQuoteProblem(form);
    if (problem) { last = null; window.lastQuote = null; out.innerHTML = `<span class="warn-txt">${esc(problem)}</span>`; return; }
    const quote = projectQuoteCalculate(q, form);
    last = projectQuoteSummary(p, form, quote);
    window.lastQuote = { ...last, project_id: p.id };
    const unpriced = quote.usePrinted ? unpricedSpoolsHtml(prints.flatMap((x) => x.items || []), UNPRICED_BOOKED) : '';
    out.innerHTML = projectQuoteAgreedHtml(last.agreed) + projectQuoteResultHtml(q, quote) + unpriced;
  };
  $('#pj-stock')?.addEventListener('stockchanged', async () => { q = await api('GET', `projectquote/${p.id}`); calc(); });
  calc(); // and again on input, heard on the form because price_agreed is drawn later
  form.addEventListener('input', (e) => PROJECT_QUOTE_INPUT_FIELDS.includes(/** @type {HTMLInputElement} */ (e.target).name) && calc());
  PROJECT_QUOTE_SELECT_FIELDS.forEach((k) => form.elements[k] && form.elements[k].addEventListener('change', calc));
  $('#pj-quote-copy')?.addEventListener('click', () => (last ? projectQuoteCopy(last) : undefined));
}
/** What the copied quote text and the print view take over. @param {any} p @param {HTMLFormElement} form @param {any} quote @returns {any} */
const projectQuoteSummary = (p, form, quote) => ({ qty: quote.qty, piece: quote.piece, total: quote.total, vat: quote.vat, name: p.name, who: quote.who,
  packaging: quote.ext.packaging, channel: quote.ext.channel, fee: quote.ext.fee, grand: quote.ext.grand, agreed: projectQuoteAgreed(p, form) });
/** The agreed price as the open window shows it (without the field: as stored). @param {any} p @param {HTMLFormElement} form @returns {number|null} */
function projectQuoteAgreed(p, form) {
  const field = /** @type {HTMLInputElement} */ (form.elements.namedItem('price_agreed'));
  return projectAgreedPrice(field ? typedNumber(field.value) : p.price_agreed);
}
/** Note above the calculation while a price is agreed. @param {number|null} agreed @returns {string} HTML */
const projectQuoteAgreedHtml = (agreed) => (agreed === null ? '' : `<div class="info-box small" data-css="display:block;margin-bottom:6px">Vereinbart sind <b>${fmtEur(
  agreed)}</b>. Angebot und Rechnung nehmen diesen Betrag. Die Kalkulation darunter ist nur ein Vorschlag.</div>`);
// Number fields of the calculation: [field, name in the window, smallest, largest] (ranges as in lib/db/table-numbers.js; Extras may be a discount)
const PROJECT_QUOTE_MOST = 100000;
const PROJECT_QUOTE_MOST_EUR = 1e9;
const PROJECT_QUOTE_PERCENT = 100;
const PROJECT_QUOTE_PACKAGING = 1000;
const PROJECT_QUOTE_SHOWN = 20;
const PROJECT_QUOTE_RANGES = [['quote_qty', 'Stückzahl', 1, PROJECT_QUOTE_MOST], ['margin_pct', 'Marge', -PROJECT_QUOTE_PERCENT, PROJECT_QUOTE_MOST],
  ['quote_vat', 'MwSt.', 0, PROJECT_QUOTE_PERCENT], ['quote_labor_h', 'Eigene Arbeit', 0, PROJECT_QUOTE_MOST], ['quote_rate', 'Stundensatz', 0, PROJECT_QUOTE_MOST_EUR],
  ['quote_extra', 'Extras', -PROJECT_QUOTE_MOST_EUR, PROJECT_QUOTE_MOST_EUR], ['quote_packaging', 'Verpackung', 0, PROJECT_QUOTE_PACKAGING]];
/** The first field of the calculation that cannot be read, as a message; '' = all fine. @param {HTMLFormElement} form @returns {string} */
function projectQuoteProblem(form) {
  for (const [name, label, min, max] of PROJECT_QUOTE_RANGES) {
    const field = /** @type {HTMLInputElement} */ (form.elements.namedItem(String(name)));
    const text = field ? field.value.trim() : '';
    const number = readNumberText(text, name === 'quote_rate' || name === 'quote_extra' || name === 'quote_packaging');
    if (text && !(number >= Number(min) && number <= Number(max))) return `${label}: „${textCut(text, PROJECT_QUOTE_SHOWN)}“ passt nicht. Trag eine Zahl ein.`;
  }
  return '';
}
/**
 * Readers of the form fields of the calculation.
 * @param {HTMLFormElement} form
 * @returns {{ val: (k: string) => string, num: (k: string, def: number, amount?: boolean) => number }}
 */
function projectQuoteFields(form) {
  /** Text of field k, '' without the field. @param {string} k @returns {string} */
  const val = (k) => { const el = /** @type {HTMLInputElement} */ (form.elements[k]); return el ? el.value : ''; };
  /** Number from field k; empty or not a number: def (parseNum would silently give 0). amount: money, "1.234" = 1234 € (F9b-04)
   * @param {string} k
   * @param {number} def
   * @param {boolean} [amount]
   * @returns {number} */
  const num = (k, def, amount = false) => {
    const n = readNumberText(String(val(k)).trim(), amount);
    return Number.isFinite(n) ? n : def;
  };
  return { val, num };
}
/**
 * all amounts of the calculation from the form fields (empty fields: defaults from the server)
 * @param {QuoteBase} q Response of projectquote
 * @param {HTMLFormElement} form
 * @returns {QuoteCalc}
 */
function projectQuoteCalculate(q, form) {
  const { val, num } = projectQuoteFields(form);
  const baseValue = val('quote_basis') || 'auto';
  const usePrinted = baseValue === 'printed' || (baseValue === 'auto' && q.printed.count > 0);
  const base = usePrinted ? q.printed.cost : q.planned.cost;
  const qty = Math.max(1, Math.round(num('quote_qty', 1, true)));
  // Only for me / friends: costs without margin and VAT (concept 3.4, 4.1)
  const margin = featSlim() ? 0 : num('margin_pct', q.defaults.margin_pct), vat = featSlim() || featSmallBusiness() ? 0 : num('quote_vat', q.defaults.vat_pct);
  const rate = num('quote_rate', q.defaults.hourly_rate, true), hours = num('quote_labor_h', 0), extra = num('quote_extra', 0, true);
  const step = Number(val('quote_round')) || 0;
  // every step to the cent, so that the rows of the table add up to what stands below them
  const stock = roundCent((q.stock?.cost || 0) + (q.stock?.planned || 0)); // finished pieces from the stock, taken or reserved
  const labor = roundCent(hours * rate), self = roundCent(roundCent(base) + stock + labor + roundCent(extra));
  const net = roundCent(sellingPrice(self, margin));
  const gross = roundCent(grossFromNet(net, vat));
  // 1e-9: do not round rounding errors (e.g. 4.999999…) up to the next step
  // without a rounding step to the cent: otherwise "3 pieces at 4.66 €" would not give the stated total
  const piece = step ? Math.ceil(gross / qty / step - 1e-9) * step : roundCent(gross / qty);
  const total = roundCent(piece * qty);
  const ext = chnlCalc(total, self, vat, featSlim() ? '' : val('quote_channel'), featSlim() ? 0 : num('quote_packaging', 0, true));
  return { usePrinted, base: roundCent(base), stock, qty, margin, rate, hours, extra: roundCent(extra), vat, step, labor, self, net, gross, piece, total, ext,
    who: String(val('quote_for') || '').trim() };
}
/**
 * Table of the calculation with its basis.
 * @param {QuoteBase} q
 * @param {QuoteCalc} c
 * @returns {string} HTML
 */
function projectQuoteResultHtml(q, c) {
  const src = c.usePrinted ? `${counted(q.printed.count, 'erfasster Druck', 'erfasste Drucke')} · ${fmtNum(q.printed.grams, 1)} g · ${pagesFmtHours(q.printed.hours)}`
    : q.planned.count ? `geplant: ${q.planned.count} ${plural(q.planned.count, 'Teil', 'Teile')} · ${fmtNum(q.planned.grams, 1)} g · ${pagesFmtHours(
      q.planned.hours)} (geschätzt${q.rates.printer ? `, mit den Kosten von ${q.rates.printer}` : ''})` : 'noch keine Drucke und keine geplanten Dateien';
  // the price per piece is rounded (to the cent or the chosen step): the difference has its own row
  const rounding = roundCent(c.total - c.gross);
  const row = (l, v, b = false) => `<tr><td>${l}</td><td data-css="text-align:right">${b ? `<b>${fmtEur(v)}</b>` : fmtEur(v)}</td></tr>`;
  return `<div class="muted" data-css="margin-bottom:4px">Grundlage: ${esc(src)}</div>
      ${q.rates?.power_note ? `<div class="muted small">${esc(q.rates.power_note)}</div>` : ''}
      <table class="tbl">${row('Druckkosten', c.base)}${c.stock ? row('Aus dem Bestand', c.stock) : ''}${
        c.labor ? row(`Arbeit ${fmtNum(c.hours, 2)} h × ${fmtEur(c.rate)}`, c.labor) : ''}${c.extra ? row('Extras', c.extra) : ''}
        ${row('Selbstkosten', c.self)}${c.margin ? row(`+ ${fmtNum(c.margin, 2)} % Marge`, c.net - c.self) : ''}${c.vat ? row(`+ ${fmtNum(c.vat, 2)} % MwSt.`,
          c.gross - c.net) : ''}${rounding ? row('Rundung des Stückpreises', rounding) : ''}
        ${row(`${featSlim() ? 'Kosten je Stück' : 'Stückpreis'}${c.step ? ' (gerundet)' : ''}`, c.piece, true)}${c.qty > 1 ? row(`Gesamt (${c.qty} Stück)`,
          c.total, true) : ''}${chnlRowsHtml(c.ext, row)}</table>
      ${!c.base && !c.stock ? `<div class="warn-txt" data-css="margin-top:4px">Ohne Drucke oder geplante Dateien gibt es keine Druckkosten. Füge oben unter „Geplante Drucke“ eine
        geslicte Datei hinzu.</div>` : ''}`;
}
/**
 * Quote text to paste into mail or messenger.
 * @param {{ qty: number, piece: number, total: number, vat: number, name: string, who: string, packaging?: number, channel?: string, fee?: number, grand?: number }} last
 * @returns {string}
 */
function projectQuoteText(last) {
  // Text to paste into mail/messenger: replace non-breaking spaces from fmtEur with normal ones
  const money = (v) => fmtEur(v).split(PAGES_NO_BREAK_SPACE).join(' ');
  return [`Angebot: ${last.name}${last.who ? ` für ${last.who}` : ''}`, ...projectQuoteTextPrice(last, money),
    last.vat ? `inkl. ${fmtNum(last.vat, 2)} % MwSt.` : '', `Stand ${fmtDate(today())}`].filter(Boolean).join('\n');
}
/** Price lines of the quote text: the agreed price, otherwise the calculation. @param {any} last @param {(v: number) => string} money @returns {string[]} */
function projectQuoteTextPrice(last, money) {
  if (last.agreed != null) return [`Preis${last.qty > 1 ? ` für ${last.qty} Stück` : ''}: ${money(last.agreed)}`];
  return [last.qty > 1 ? `${last.qty} Stück à ${money(last.piece)} = ${money(last.total)}` : `Preis: ${money(last.piece)}`, ...chnlTextLines(last, money)];
}

// Planned prints of a project: demand per variety against stock, missing items onto the shopping list
const PROJECT_DUE_TIGHT_SHARE = 0.6;  // tight if the remaining print time needs more than 60 % of the remaining hours
const PROJECT_GRAMS_PER_SPOOL = 1000; // shopping list: missing grams in whole spools
/** Draws the planned prints of a project with progress and filament demand.
 * @param {Project} p
 * @param {Promise<any>} [asked] answer asked for already
 * @returns {Promise<void>} */
async function projectDrawPlanned(p, asked) {
  const box = $('#pj-plan');
  if (!box) return;
  let data;
  try { data = await (asked || api('GET', `planned?project_id=${p.id}`)); } catch (e) {
    box.innerHTML = `<div class="empty small">${esc(e.message)}</div>`;
    return;
  }
  const { items, needs, progress } = data;
  box.innerHTML = `${projectPlannedProgressHtml(p, progress)}<div class="card">${items.map(projectPlannedItemHtml).join('')
    || `<div class="empty small">Noch nichts geplant.${viewerOnly() ? '' : ' „+ Datei“ nimmt eine Datei aus dem Druckordner.'}</div>`}</div>
    ${needs.length ? projectPlannedNeedsHtml(needs) : ''}`;
  projectWirePlannedList(p, box, items, needs);
  projectWirePlannedAdd(p);
}
/**
 * Parts list: "7 of 14 done" + delivery date
 * @param {Project} p
 * @param {{ ready: number, total: number, left_hours: number }|null|undefined} progress
 * @returns {string} HTML
 */
function projectPlannedProgressHtml(p, progress) {
  if (!(progress && feat('parts_list') && progress.total)) return '';
  const pct = Math.round((progress.ready / progress.total) * 100);
  const due = feat('delivery_date') && p.due_date ? Math.round((Date.parse(`${p.due_date}T12:00:00`) - Date.parse(`${today()}T12:00:00`)) / MS_PER_DAY) : null;
  const tight = due !== null && progress.left_hours > 0 && progress.left_hours > Math.max(0, due) * 24 * PROJECT_DUE_TIGHT_SHARE;
  return `<div class="card card-pad small" data-css="margin-bottom:8px"><b>${progress.ready} von ${progress.total} ${progress.total === 1 ? 'Teil' : 'Teilen'} fertig</b>`
    + ` (${pct} %)${progress.left_hours
    ? ` · noch ca. ${pagesFmtHours(progress.left_hours)} Druck` : ''}
      ${due !== null ? ` · Liefertermin ${fmtDate(p.due_date)} <span class="${due < 0 ? 'bad-txt' : tight ? 'warn-txt' : 'muted'}">`
      + `(${due < 0 ? `${-due} ${due === -1 ? 'Tag' : 'Tage'} drüber` : due === 0
        ? 'heute' : `noch ${due} ${due === 1 ? 'Tag' : 'Tage'}`})</span>` : ''}
      <div class="mt-bar" data-css="margin-top:6px"><i class="${pct >= 100 ? 'ok' : tight ? 'warn' : 'ok'}" data-css="width:${pct}%"></i></div></div>`;
}
/** Filaments and duration of a planned file; a value and its unit stay on one line. @param {PlannedItem} it @returns {string} HTML */
const projectPlannedAmountsHtml = (it) => [...it.filaments.map((f) => `<span class="nowrap"><i class="fdot" data-css="background:${cssCol(f.color)}"></i>${
  esc(f.type)} ${fmtNum(f.used_g * it.qty, 1)} g</span>`), ...(it.duration_s ? [`<span class="nowrap">${pagesFmtDur(it.duration_s * it.qty)}</span>`] : [])].join(' · ');
/**
 * One planned file with filament, duration, count and buttons.
 * @param {PlannedItem} it
 * @returns {string} HTML
 */
function projectPlannedItemHtml(it) {
  return `<div class="item${it.done ? ' muted' : ''}">
      <span class="grow">${it.done ? '✓ ' : ''}<b>${esc(it.name)}</b>${feat('parts_list') && !it.done && it.ready ? ` <span class="pill ${it.ready >= it.total
        ? 'new' : 'opened'}">${it.ready}/${it.total} gedruckt</span>` : ''}<div class="line2">${projectPlannedAmountsHtml(it)}</div></span>
      <input type="number" min="1" max="99" value="${it.qty}" data-pq="${it.id}" data-css="width:52px" aria-label="Anzahl" title="Anzahl">
      <button type="button" class="icon-btn" data-pdone="${it.id}" title="${it.done ? 'wieder offen' : 'erledigt'}">${it.done ? '↺' : '✓'}</button>
      <button type="button" class="icon-btn" data-pdel="${it.id}" title="entfernen">${ICON.trash}</button></div>`;
}
/** What is on the shelf; with a roll of unknown rest never "da 0 g". @param {PlannedNeed} n @returns {string} */
function projectHaveText(n) {
  if (!n.unknown_rest?.length) return ` · da ${fmtNum(n.have_g, 0)} g`;
  return n.have_g ? ` · gewogen ${fmtNum(n.have_g, 0)} g` : '';
}
/** Enough, missing or not known (a roll with unknown rest). @param {PlannedNeed} n @returns {string} HTML */
function projectNeedStateHtml(n) {
  if (n.missing_g > 0) return `· <span class="bad-txt">fehlt ${fmtNum(n.missing_g, 0)} g</span>`;
  return n.unknown_rest?.length ? '· <span class="warn-txt">Rest unbekannt</span>' : '· <span class="good-txt">✓ reicht</span>';
}
/**
 * Filament demand of all open plans, missing items with an "onto shopping list" button.
 * @param {PlannedNeed[]} needs
 * @returns {string} HTML
 */
function projectPlannedNeedsHtml(needs) {
  return `<div class="card card-pad" data-css="margin-top:8px"><div class="small" data-css="margin-bottom:4px"><b>Filament für alle offenen Planungen</b></div>
      ${needs.map((n, i) => `<div class="item" data-css="padding:5px 0"><span class="file-dots"><i data-css="background:${cssCol(n.color_hex || '#888')}"></i></span>
        <span class="grow">${esc(n.label)}<div class="line2">braucht ${fmtNum(n.need_g, 0)} g${projectHaveText(n)}${n.known ? '' : ' (keine passende Sorte im Lager)'}
          ${projectNeedStateHtml(n)}</div>
          ${n.unknown_rest?.length ? `<div class="small warn-txt">${esc(weighFirstText(n.unknown_rest))}</div>` : ''}
          ${n.no_code?.length ? `<div class="small warn-txt">${esc(noColorCodeText(n.no_code))}</div>` : ''}
          ${n.missing_g > 0 ? `<button type="button" class="btn sm" data-pbuy="${i}" data-css="margin-top:4px">${iconHtml('purchase')} auf Einkaufszettel</button>` :
            ''}</span></div>`).join(
            '')}</div>`;
}
/** Save the typed number of copies; asks if it was changed elsewhere. @param {Project} p @param {HTMLInputElement} field @returns {Promise<void>} */
async function projectSaveCopies(p, field) {
  /** The value as the server holds it now. */
  const load = async () => (await api('GET', `planned?project_id=${p.id}`)).items.find((x) => String(x.id) === field.dataset.pq)?.qty;
  if (await formChangesOne('Anzahl', { typed: field.value, seen: field.defaultValue, load })) await api('PUT', `planned/${field.dataset.pq}`, { qty: field.value });
  projectDrawPlanned(p);
}
/**
 * Attaches count, done, remove and "onto shopping list" to the list of planned prints.
 * @param {Project} p
 * @param {HTMLElement} box Box #pj-plan
 * @param {PlannedItem[]} items
 * @param {PlannedNeed[]} needs Filament demand per variety
 * @returns {void}
 */
function projectWirePlannedList(p, box, items, needs) {
  /** @type {HTMLInputElement[]} */ ($$('[data-pq]', box)).forEach((i) => i.addEventListener('change', () => projectSaveCopies(p, i).catch(fail)));
  $$('[data-pdone]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const it = items.find((x) => x.id === Number(b.dataset.pdone));
    await api('PUT',
    `planned/${it.id}`, { done: !it.done }); projectDrawPlanned(p); })));
  $$('[data-pdel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    await api('DELETE', `planned/${b.dataset.pdel}`);
    projectDrawPlanned(p);
  })));
  /** @type {HTMLButtonElement[]} */ ($$('[data-pbuy]', box)).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    const n = needs[Number(b.dataset.pbuy)];
    await api('POST', 'shopping', { kind: 'spool', manufacturer: n.manufacturer, material: n.material, color: n.color, qty: Math.max(1, Math.ceil(
      n.missing_g / PROJECT_GRAMS_PER_SPOOL)) });
    toast(`${n.label} auf dem Einkaufszettel`); purchaseUpdateShopBadge();
  }, null, { staysBlocked: true }))); // on the list: button stays off
}
/** "+ File": plan a print file from the share (wire the button only once – projectDrawPlanned runs often) @param {Project} p @returns {void} */
function projectWirePlannedAdd(p) {
  const add = $('#pj-plan-add');
  if (!add || add.dataset.wired) return;
  add.dataset.wired = '1';
  add.addEventListener('click', async () => {
    let files = [];
    try { files = await api('GET', 'printfiles'); } catch { /* without share: note below */ }
    const opts = files.flatMap((f) => (f.plates.length ? f.plates : [{ index: 1 }]).map((pl) => ({ v: `${f.name}|${pl.index}`, l: `${f.name}${f.plates.length > 1
      ? ` · Platte ${pl.index}` : ''}${pl.weight_g ? ` · ${fmtNum(pl.weight_g, 0)} g` : ''}` })));
    if (!opts.length) { toast('Keine Datei im Druckordner. Lade erst unter Druck erfassen eine hoch'); return; }
    if ($('#pj-plan-form')) return;
    projectShowPlannedAddForm(p, opts);
  });
}
/**
 * Shows the "print file + count" form above the planning list and creates the plan.
 * @param {Project} p
 * @param {{ v: string, l: string }[]} opts v = "file|plate", l = display text
 * @returns {void}
 */
function projectShowPlannedAddForm(p, opts) {
  const form = document.createElement('div');
  form.id = 'pj-plan-form';
  form.className = 'card card-pad';
  form.style.marginBottom = '8px';
  form.innerHTML = `<div class="form-grid"><label class="field full">Druckdatei<select id="pjp-file">${opts.map((o, i) => `<option value="${i}">${esc(o.l)}</option>`).join(
    '')}</select></label>
        <label class="field">Anzahl<input type="number" id="pjp-qty" min="1" max="99" value="1" inputmode="numeric"></label>
        <div class="field" data-css="justify-content:end"><button type="button" class="btn sm primary" id="pjp-ok">Planen</button></div></div>`;
  $('#pj-plan').before(form);
  $('#pjp-ok').addEventListener('click', lockedClick(async () => {
    const o = opts[Number(inputValue('#pjp-file'))];
    const [file, plate] = o.v.split('|');
    try { await api('POST', 'planned', { project_id: p.id, file, plate: Number(plate), qty: Number(inputValue('#pjp-qty')) || 1 }); form.remove();
      toast('Geplant');
      projectDrawPlanned(p); } catch (e) { fail(e); }
  }));
}
