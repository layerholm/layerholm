'use strict';
/* Layerholm – Sales: board, customers (customer card), guest link, consumption per person. Invoices: invoice.js.
   Everything can be switched off (Settings › Features › Projects & orders / Customers, invoices & accounting), off by default. */
// Prefix: sales – global names in this file start with sales… or SALES_… (tools/global-names.mjs checks this)

const SALES_STAGE_LABEL = { request: 'Anfrage', quote: 'Angebot', printing: 'In Druck', finished: 'Fertig', delivered: 'Abgeholt / verschickt' };
/** „Nur für mich“: the same columns in words without selling (as the server names them). @returns {Record<string, string>} */
const salesStageLabels = () => (featUsageKind() === 'personal' ? { ...SALES_STAGE_LABEL, request: 'Idee', quote: 'Geplant', delivered: 'Erledigt' } : SALES_STAGE_LABEL);
/** The sentence below the bar that explains the columns. @returns {string} HTML */
function salesBoardLegendHtml() {
  const names = salesStageLabels(), open = featUsageKind() === 'personal' ? '' : ' (beim Wunsch „Angenommen“)';
  return `<p class="small muted" data-css="margin:4px 2px 8px">Die Stände: <b>${names.request}, ${names.quote}, ${names.printing}</b> = noch offen${open},
    <b>${names.finished}</b> = gedruckt, <b>${names.delivered}</b> = ${open ? 'übergeben' : 'fertig damit'} (die App schließt das Projekt dabei ab).</p>`;
}
// In these columns the order is done: show no due date any more, no order-value total
const SALES_BOARD_DONE_STAGES = ['finished', 'delivered'];
// Reload the search only after a short typing pause, otherwise every keystroke reloads the page
const SALES_SEARCH_DELAY_MS = 250;

/**
 * Order on the board (server: sales board endpoint)
 * @typedef {object} BoardProject
 * @property {number} id
 * @property {string} name
 * @property {string} stage
 * @property {string|null} customer
 * @property {number} price
 * @property {number} open open amount
 * @property {boolean} [paid]
 * @property {boolean} [overdue]
 * @property {string|null} [due_date]
 * @property {string|null} [date]
 * @property {string|null} [invoice_no]
 * @property {boolean} [link] guest link active
 * @property {boolean} [wish_withdrawn] the guest withdrew the wish of this project
 * @property {{ready:number,total:number}} [progress]
 * @property {{done:number,total:number}|null} [slip] job slip count
 */
/**
 * Board: columns and projects.
 * @typedef {object} BoardData
 * @property {Array<[string,string]>} stages columns [key, name]
 * @property {BoardProject[]} projects
 * @property {Object<string,{n:number,open?:number,value?:number}>} sums per column
 * @property {number} recent_days
 */
/**
 * Customer with totals, projects and documents (server: sales customers endpoint)
 * @typedef {object} SalesCustomer
 * @property {number} [id] missing for a new customer
 * @property {number} [is_test] made in test mode
 * @property {string} [name]
 * @property {string} [customer_no]
 * @property {number|null} [vat_pct] default tax rate in % (empty = setting)
 * @property {string} [contact_person]
 * @property {'private'|'company'|'club'|'authority'} [customer_type] customer kind (dunning fees)
 * @property {string} [street]
 * @property {string} [zip]
 * @property {string} [city]
 * @property {string} [address] old free-text address
 * @property {string} [email]
 * @property {string} [notes]
 * @property {number} [revenue] paid
 * @property {number} [open] open invoices
 * @property {boolean} [overdue]
 * @property {Array<{name: string, stage?: string, closed?: boolean, invoice_no?: string, paid?: boolean, price_agreed?: number|null}>} [projects]
 * @property {Array<{id: number, no: string, date: string, type: string, total: number}>} [invoices]
 * @property {number} [project_count] number of projects (row of the paged list, which has no projects)
 * @property {number} [invoice_count] number of documents (row of the paged list, which has no invoices)
 */
/**
 * Project in the project dialog with the sales fields.
 * @typedef {Project & { invoice_no?: string|null, invoice_date?: string, price_agreed?: number|null, paid?: boolean, public_token?: string|null }} SalesProject
 *   Project in the project dialog with the sales fields
 */

/**
 * Reload the search field after the user stops typing briefly; afterwards the cursor is at the end of the field again.
 * The timer hangs on the render function so that each page has its own.
 * @param {(() => Promise<void>) & { t?: number }} renderFn  t = running timer
 * @param {string} inputSelector
 * @returns {void}
 */
function salesRerenderAfterTyping(renderFn, inputSelector) {
  clearTimeout(renderFn.t);
  renderFn.t = setTimeout(() => renderFn().then(() => {
    const input = inputEl(inputSelector);
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }), SALES_SEARCH_DELAY_MS);
}

/**
 * Load a project with its prints and open it in the project window (board and calendar); errors are reported.
 * @param {number} id
 * @param {() => void} after called after saving
 * @returns {Promise<void>}
 */
async function salesOpenProject(id, after) {
  await projectOpen(id, after).catch(fail); // report a load error instead of silently doing nothing
}

// ---------- 13. Board ----------
// columns per status; cards compact (title one line, customer, amount/badge, date). Moving: on PC by dragging into another
// other column, on phone/tablet tap the card → "move to …" menu. Done/picked-up columns show only the most recent ones
// (server, sales board endpoint); the "show all" toggle loads the whole column. Board/list switch, search, quick filters.
const salesBoardUi = { full: '', q: '', filter: '' }; // full = column that is loaded completely
/** Orders page: board or list with search and quick filters. @returns {Promise<void>} */
async function renderOrders() {
  routerSetTitle('Tafel'); routerSetTopinfo(''); // per the glossary it is called the board in every usage mode, never "order board"
  if (!feat('board')) { view.innerHTML = `<div class="empty">Die ${esc(featTitle('board'))} ist ausgeschaltet.<br>` +
    `${featSwitchHtml('#settings?g=features&amp;f=f_board')}</div>`; return; }
  const board = await api('GET', `sales/board${salesBoardUi.full ? `?full=${encodeURIComponent(salesBoardUi.full)}` : ''}`);
  const mode = legacyValue('boardView', store.get('boardView', 'board'));
  const stageName = Object.fromEntries(board.stages);
  const shown = board.projects.filter(salesBoardMatches);
  view.innerHTML = `${salesBoardBarHtml(board, mode)}${salesBoardEmptyHtml(board)}${salesBoardNoMatchHtml(board, shown)}
    ${mode === 'list' ? salesBoardListHtml(shown, stageName) : salesBoardBoardHtml(board, shown)}`;
  salesWireBoardControls();
  salesWireBoardCards(board, mode, stageName);
  salesWireBoardDrop(board, stageName);
}
ROUTES.board = renderOrders;

/**
 * Hint above the empty board (run 10, d10-A7): says why nothing is there and what to do.
 * @param {BoardData} board
 * @returns {string} HTML (empty if projects are on the board)
 */
function salesBoardEmptyHtml(board) {
  if (board.projects.length) return '';
  const selection = feat('board_selection');
  return `<div class="notice" role="status"><b>Die Tafel ist noch leer.</b> ${selection
    ? `Hier stehen nur Projekte mit dem Haken <b>„Auf der Tafel zeigen“</b> (im Projekt unter ${
      featPageLink('#projects', 'Projekte')}). Projekte aus Druckwünschen kommen von selbst.`
    : `Lege unter ${featPageLink('#projects', 'Projekte')} ein Projekt an, dann erscheint es hier.`}
    ${routeOff('projects') ? '' : '<div class="btn-row" data-css="margin-top:8px"><a class="btn sm primary" href="#projects">' + iconHtml('projects') +
      ' Zu den Projekten</a></div>'}</div>`;
}

/**
 * Search or quick filter finds nothing: say so, with the way back (a quick filter without hits has no chip to tap any more).
 * @param {BoardData} board
 * @param {BoardProject[]} shown after search and filter
 * @returns {string} HTML
 */
function salesBoardNoMatchHtml(board, shown) {
  if (shown.length || !board.projects.length || !(salesBoardUi.q || salesBoardUi.filter)) return '';
  return pagesNoMatchHtml('Kein Projekt auf der Tafel passt zum Filter.');
}

/** Search and quick filter (unpaid / overdue) of the board. @param {BoardProject} p @returns {boolean} */
function salesBoardMatches(p) {
  const query = salesBoardUi.q.toLowerCase();
  if (query && !`${p.name} ${p.customer || ''} ${p.invoice_no || ''}`.toLowerCase().includes(query)) return false;
  if (salesBoardUi.filter === 'overdue' && !p.overdue) return false;
  if (salesBoardUi.filter === 'open' && !(p.open > 0)) return false;
  return true;
}

/**
 * Badge at bottom right: open amount, otherwise price (possibly „bezahlt“)
 * @param {BoardProject} p
 * @returns {string} HTML
 */
function salesBoardMoneyHtml(p) {
  if (p.open > 0) return `<span class="salesboard-pill open">${fmtEur(p.open)} offen</span>`;
  if (p.price > 0) return `${fmtEur(p.price)}${p.paid ? ' <span class="salesboard-pill ok">bezahlt</span>' : ''}`;
  return '';
}
/**
 * Due date (overdue in red) – for finished orders the order date
 * @param {BoardProject} p
 * @returns {string} HTML
 */
function salesBoardWhenHtml(p) {
  if (p.due_date && !SALES_BOARD_DONE_STAGES.includes(p.stage)) return `<span class="${p.overdue ? 'salesboard-pill due' : 'muted'}">${fmtDate(p.due_date)}</span>`;
  return `<span class="muted">${p.date ? fmtDate(p.date) : ''}</span>`;
}
/**
 * Progress bar of finished parts (empty without parts).
 * @param {BoardProject} p
 * @returns {string} HTML
 */
function salesBoardProgressHtml(p) {
  if (!p.progress || !p.progress.total) return '';
  const percent = Math.round((p.progress.ready / p.progress.total) * 100);
  return `<div class="salesboard-bar" title="${p.progress.ready}/${p.progress.total} ${plural(p.progress.total, 'Teil', 'Teile')}"><i data-css="width:${percent}%"></i></div>`;
}
/**
 * Card of an order on the board (draggable, keyboard operable).
 * @param {BoardProject} p
 * @returns {string} HTML
 */
function salesBoardCardHtml(p) {
  return `<div class="card board-card" data-tp="${p.id}" draggable="${!viewerOnly()}" tabindex="0" role="button" aria-label="${esc(p.name)}">
      <div class="salesboard-title" title="${esc(p.name)}">${p.link ? '<span title="Stand-Link aktiv" role="img" aria-label="Stand-Link aktiv">' + iconHtml('link') +
        ' </span>' : ''}${esc(p.name)}</div>
      <div class="salesboard-k">${p.customer ? esc(p.customer) : '<span class="muted">ohne Kunde</span>'}</div>
      <div class="salesboard-r"><span>${salesBoardMoneyHtml(p)}</span>${salesBoardWhenHtml(p)}</div>
      ${p.wish_withdrawn ? '<div class="small warn-txt">✖ Gast hat zurückgezogen</div>' : ''}${salesBoardProgressHtml(p)}${slipLineHtml(p.slip)}</div>`;
}
/**
 * Column header: count and open amount (or order value for columns that are not finished yet)
 * @param {BoardData} board
 * @param {string} stage column
 * @returns {string} HTML
 */
function salesBoardSumHtml(board, stage) {
  const sum = board.sums[stage] || { n: 0 };
  if (sum.open) return `${sum.n} · <span class="warn-txt">${fmtEur(sum.open)} offen</span>`;
  if (sum.value && !SALES_BOARD_DONE_STAGES.includes(stage)) return `${sum.n} · ${fmtEur(sum.value)}`;
  return `${sum.n}`;
}
/**
 * "show all" when the server sent only the most recent ones – or back to "only the newest"
 * @param {BoardData} board
 * @param {string} stage column
 * @returns {string} HTML
 */
function salesBoardMoreButtonHtml(board, stage) {
  const hidden = (board.sums[stage] ? board.sums[stage].n : 0) - board.projects.filter((p) => p.stage === stage).length;
  if (hidden > 0) return `<button type="button" class="salesboard-more" data-full="${stage}">letzte ${board.recent_days} Tage · alle ${board.sums[stage].n} zeigen</button>`;
  if (salesBoardUi.full === stage) return `<button type="button" class="salesboard-more" data-full="">nur die neuesten zeigen</button>`;
  return '';
}
/**
 * One column of the board with header, cards and "show all".
 * @param {BoardData} board
 * @param {BoardProject[]} shown after search/filter
 * @param {[string, string]} options key and name of the column
 * @returns {string} HTML
 */
function salesBoardColumnHtml(board, shown, [stage, label]) {
  const cards = shown.filter((p) => p.stage === stage);
  return `<div class="board-col" data-stage="${stage}"><div class="board-head"><b>${esc(label)}</b><span class="muted small">${salesBoardSumHtml(board, stage)}</span></div>
      ${cards.map(salesBoardCardHtml).join('') || '<div class="muted small" data-css="padding:6px">–</div>'}
      ${salesBoardMoreButtonHtml(board, stage)}</div>`;
}
/**
 * All columns of the board with an operating hint per device.
 * @param {BoardData} board
 * @param {BoardProject[]} shown
 * @returns {string} HTML
 */
function salesBoardBoardHtml(board, shown) {
  const tap = deviceMode() === 'pc' ? 'Karte in eine andere Spalte ziehen, um den Stand zu ändern · anklicken zum Öffnen' : 'Karte antippen: öffnen oder verschieben';
  const hint = viewerOnly() ? 'Karte antippen: öffnen' : tap;
  return `<div class="board">${board.stages.map((col) => salesBoardColumnHtml(board, shown, col)).join('')}</div>
      <p class="muted small" data-css="margin:6px 2px">${hint}</p>`;
}
/**
 * Amount cell of the list view (open/paid colored).
 * @param {BoardProject} p
 * @returns {string} HTML
 */
function salesBoardListPriceCell(p) {
  const cls = p.open > 0 ? 'warn-txt' : p.paid ? 'ok-txt' : '';
  const text = p.price > 0 ? `${fmtEur(p.price)}${p.open > 0 ? ' offen' : p.paid ? ' bezahlt' : ''}` : '–';
  return `<td class="num ${cls}">${text}</td>`;
}
/**
 * List view of the orders as a table.
 * @param {BoardProject[]} shown
 * @param {Object<string,string>} stageName column key → name
 * @returns {string} HTML
 */
function salesBoardListHtml(shown, stageName) {
  const rows = shown.map((p) => `<tr data-tp="${p.id}" tabindex="0"><td>${esc(p.name)}</td><td>${esc(p.customer || '–')}</td><td>${esc(stageName[p.stage] || p.stage)}</td>
        <td class="${p.overdue ? 'bad-txt' : ''}">${p.due_date ? fmtDate(p.due_date) : '–'}</td>
        ${salesBoardListPriceCell(p)}</tr>`).join('');
  return `<div class="card salesboard-list"><table><thead><tr><th>Projekt</th><th>Kunde</th><th>Stand</th><th>Termin</th><th class="num">Betrag</th></tr></thead><tbody>
      ${rows || '<tr><td colspan="5" class="muted">Keine Projekte.</td></tr>'}</tbody></table></div>`;
}
/**
 * Header row: board/list, search, quick filters (counts over all loaded orders, not only the filtered ones)
 * @param {BoardData} board
 * @param {string} mode board|list
 * @returns {string} HTML
 */
function salesBoardBarHtml(board, mode) {
  const overdueCount = board.projects.filter((p) => p.overdue).length;
  const openCount = board.projects.filter((p) => p.open > 0).length;
  return `<div class="board-bar">
      <div class="seg" role="group" aria-label="Ansicht"><button type="button" data-tv="board" class="${mode === 'board'
        ? 'on' : ''}">Tafel</button><button type="button" data-tv="list" class="${mode === 'list' ? 'on' : ''}">Liste</button></div>
      <input type="search" class="search" id="salesboard-query" placeholder="Projekt oder Kunde …" aria-label="Projekt oder Kunde suchen" value="${esc(salesBoardUi.q)}">
      ${openCount ? `<button type="button" class="chip${salesBoardUi.filter === 'open' ? ' on' : ''}" data-boardfilter="open">unbezahlt ${openCount}</button>` : ''}
      ${overdueCount ? `<button type="button" class="chip${salesBoardUi.filter === 'overdue' ? ' on' : ''}" data-boardfilter="overdue">überfällig ${overdueCount}</button>` : ''}
      <button class="btn primary" id="salesboard-add">+ Projekt</button></div>
      ${salesBoardLegendHtml()}`;
}

/** Wire up view, quick filters, "show all", search and "+ order". @returns {void} */
function salesWireBoardControls() {
  $$('[data-tv]', view).forEach((b) => b.addEventListener('click', () => {
    store.set('boardView', b.dataset.tv);
    renderOrders();
  }));
  $$('[data-boardfilter]', view).forEach((b) => b.addEventListener('click', () => {
    salesBoardUi.filter = salesBoardUi.filter === b.dataset.boardfilter ? '' : b.dataset.boardfilter;
    renderOrders();
  }));
  $$('[data-full]', view).forEach((b) => b.addEventListener('click', () => {
    salesBoardUi.full = b.dataset.full;
    renderOrders();
  }));
  $('#salesboard-query').addEventListener('input', (e) => {
    salesBoardUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    salesRerenderAfterTyping(renderOrders, '#salesboard-query');
  });
  $('#salesboard-add').addEventListener('click', () => projectEdit({ stage: 'request', show_board: 1 }, [], renderOrders));
  $('[data-resetfilter]', view)?.addEventListener('click', () => {
    Object.assign(salesBoardUi, { q: '', filter: '' });
    renderOrders();
  });
}

/**
 * Move an order to another column; "picked up / shipped" closes the project.
 * @param {BoardProject|undefined} project
 * @param {string} stage target column
 * @param {Object<string,string>} stageName
 * @returns {Promise<void>}
 */
async function salesBoardMoveTo(project, stage, stageName) {
  if (!project || project.stage === stage) return;
  // "picked up / shipped" closes the project – do not do it silently (l2d2-11)
  if (stage === 'delivered' && !confirm(`„${project.name}“ als ${stageName[stage]} markieren? `
    + 'Das Projekt ist danach abgeschlossen (ein Druckwunsch dazu gilt als abgeholt).')) return;
  try {
    if (!await salesBoardStill(project, stageName)) return;
    await api('PUT', `projects/${project.id}`, { stage, ...(stage === 'delivered' ? { closed: true } : {}) });
    toast(`„${project.name}“ → ${stageName[stage]}${stage === 'delivered' ? ' (abgeschlossen)' : ''}`);
    renderOrders();
  } catch (err) { fail(err); }
}

/** Is the order still in the column the board shows? Asks otherwise. @returns {Promise<any>} null = do not move */
function salesBoardStill(project, stageName) {
  /** Column of a stored project, as the server derives it. */
  const column = (/** @type {any} */ p) => p.stage || (p.closed ? 'delivered' : 'request');
  /** The changed column for the question. */
  const lines = (/** @type {any} */ seen, /** @type {any} */ now) => (seen.stage === now.stage ? [] : [`• Stand: jetzt „${stageName[now.stage] || now.stage}“`]);
  /** The column of the stored order. */
  const load = async () => { const p = await api('GET', `projects/${project.id}`); return p && { stage: column(p) }; };
  return formChangesTap({ stage: project.stage }, { load, lines, redraw: () => renderOrders() });
}
/** The "move to …" buttons of the menu, one per column. @param {BoardData} board @param {BoardProject} project @returns {string} */
function salesBoardMovesHtml(board, project) {
  const buttons = board.stages.map(([k, l]) => {
    const here = k === project.stage;
    return `<button type="button" class="btn${here ? ' on' : ''}" data-mv="${k}"${here ? ' disabled' : ''}>${esc(l)}</button>`;
  }).join('');
  return `<div class="small muted" data-css="margin-bottom:6px">Verschieben nach …</div>
          <div class="btn-row" data-css="flex-wrap:wrap">${buttons}</div>`;
}
/**
 * Phone/tablet and list view: small menu "open / move to …"
 * @param {BoardData} board
 * @param {BoardProject} project
 * @param {Object<string,string>} stageName
 * @returns {void}
 */
function salesBoardCardMenu(board, project, stageName) {
  const moves = viewerOnly() ? '' : salesBoardMovesHtml(board, project);
  formOpenModal({ title: project.name, submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {},
    body: `<button type="button" class="btn primary full" id="salesboard-open" data-css="width:100%;margin-bottom:10px">Projekt öffnen</button>${moves}` });
  $('#salesboard-open').addEventListener('click', () => {
    formModal.close();
    salesOpenProject(project.id, renderOrders);
  });
  $$('[data-mv]').forEach((b) => b.addEventListener('click', lockedClick(() => {
    formModal.close();
    return salesBoardMoveTo(project, b.dataset.mv, stageName);
  })));
}

/**
 * Cards/rows: clicking opens or shows the menu, draggable on desktop.
 * @param {BoardData} board
 * @param {string} mode board|list
 * @param {Object<string,string>} stageName
 * @returns {void}
 */
function salesWireBoardCards(board, mode, stageName) {
  const isPc = deviceMode() === 'pc';
  $$('[data-tp]', view).forEach((el) => {
    const project = board.projects.find((x) => x.id === Number(el.dataset.tp));
    // desktop board: open right away (dragging moves); otherwise menu first
    /** Tap a card: open right away on desktop, otherwise menu first. */
    const activate = () => {
      if (isPc && mode === 'board') salesOpenProject(project.id, renderOrders);
      else salesBoardCardMenu(board, project, stageName);
    };
    el.addEventListener('click', activate);
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', String(project.id));
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
  });
}

/** Columns as drop targets when dragging on desktop. @param {BoardData} board @param {Object<string,string>} stageName @returns {void} */
function salesWireBoardDrop(board, stageName) {
  $$('.board-col', view).forEach((column) => {
    column.addEventListener('dragover', (e) => {
      e.preventDefault();
      column.classList.add('drop');
    });
    column.addEventListener('dragleave', (e) => { if (!column.contains(/** @type {Node} */ (e.relatedTarget))) column.classList.remove('drop'); });
    column.addEventListener('drop', (e) => {
      e.preventDefault();
      column.classList.remove('drop');
      const project = board.projects.find((x) => x.id === Number(e.dataTransfer.getData('text/plain')));
      salesBoardMoveTo(project, column.dataset.stage, stageName);
    });
  });
}

// ---------- 14. Customers ----------
let salesCustCache = null;
/**
 * Customer list (cached) for select fields.
 * @param {boolean} [force=false] reload
 * @returns {Promise<Customer[]>}
 */
async function salesLoadCustomers(force = false) {
  if (salesCustCache && !force) return salesCustCache;
  // without a customer list (e.g. no permission) the selection stays empty – the project window still works. A failed call is not remembered.
  try { salesCustCache = await api('GET', 'customers'); } catch { return []; }
  return salesCustCache;
}
/** Customers page with search, revenue and open amounts. @returns {Promise<void>} */
async function renderCustomers() {
  routerSetTitle('Kunden'); routerSetTopinfo('');
  if (!feat('customers')) { view.innerHTML = '<div class="empty">Kunden sind ausgeschaltet.<br>' +
    `${featSwitchHtml('#settings?g=features&amp;f=f_customers')}</div>`; return; }
  view.innerHTML = `<div class="btn-row" data-css="margin-bottom:10px;flex-wrap:wrap"><button class="btn primary" id="customer-add">+ Kunde</button>${feat('board')
    ? '<a class="btn" href="#board">' + iconHtml('board') + ' Tafel</a>' : ''}${feat('invoicing') ? '<a class="btn" href="#invoices">' + iconHtml('invoices') +
      ' Rechnungen</a>' : ''}</div>
    <input type="search" class="search" id="customer-query" aria-label="Kunde suchen" placeholder="Kunde suchen (Name, Ort, E-Mail)"
      value="${esc(store.get('customersQuery', ''))}" data-css="margin-bottom:8px">
    <p class="muted small" data-css="margin:0 2px 8px">Bezahlt = eingegangene Zahlungen (bei Projekten ohne Rechnung: „bezahlt“ im Projekt). Offen = noch nicht
      bezahlte Rechnungen und vereinbarte Preise ohne Rechnung. Die Daten bleiben auf deinem Server.</p>
    <div class="card" id="customer-list"><div class="empty">lädt …</div></div><button type="button" class="btn block" id="customer-more" hidden></button>`;
  $('#customer-add').addEventListener('click', () => salesEditCustomer({}));
  // Page by page, search on the server; the row has only counts, the customer card loads the customer completely (?id=)
  const list = pagesPagedList({ path: 'sales/customers', params: () => ({ q: store.get('customersQuery', '') }), box: $('#customer-list'), more: buttonEl('#customer-more'),
    row: salesCustomerRowHtml, empty: 'Noch keine Kunden.', noun: 'Kunden',
    noMatch: { text: 'Kein Kunde passt zur Suche.', active: (query) => query.q,
      /** Clear the search. */
      reset: () => { store.set('customersQuery', ''); inputEl('#customer-query').value = ''; } },
    wire: (root) => pagesWireOnce(root, '[data-customerid]', (b) => b.addEventListener('click', () => { salesOpenCustomer(Number(b.dataset.customerid)).catch(fail); })) });
  pagesWireSearch(inputEl('#customer-query'), (v) => store.set('customersQuery', v), list);
  await list.reload();
}
/** Reload a customer with projects and documents and open the customer card. @param {number} id @returns {Promise<void>} */
async function salesOpenCustomer(id) {
  const [c] = await api('GET', `sales/customers?id=${id}`);
  if (c) salesEditCustomer(c); else toast('Kunde nicht gefunden');
}
ROUTES.customers = renderCustomers;
/**
 * One row of the customer list (paged list: counts instead of projects and documents).
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerRowHtml(c) {
  const nProjects = c.project_count ?? (c.projects || []).length, nInvoices = c.invoice_count ?? (c.invoices || []).length;
  const facts = `${c.customer_no ? `${esc(c.customer_no)} · ` : ''}${c.city ? `${esc(c.city)} · ` : ''}${nProjects} ${nProjects === 1 ? 'Projekt' : 'Projekte'}${nInvoices
    ? ` · ${nInvoices} ${plural(nInvoices, 'Beleg', 'Belege')}` : ''}`;
  const open = c.open ? `<small class="${c.overdue ? 'bad-txt' : 'warn-txt'}">offen ${fmtEur(c.open)}${c.overdue ? ' (überfällig)' : ''}</small>` : '';
  return `<button class="item pick" data-customerid="${c.id}"><span class="grow"><b>${esc(c.name)}</b>${c.is_test
    ? ' <span class="pill warn">Test</span>' : ''}<div class="line2">${facts}</div></span>
      <span class="price-box"><span class="price">${fmtEur(c.revenue)}</span><small class="muted">bezahlt</small>${open}</span></button>`;
}

/**
 * Customer card: master data (address in fields – for invoice and XRechnung), projects, documents, totals
 * @param {SalesCustomer} c empty object for a new customer
 * @returns {void}
 */
function salesEditCustomer(c) {
  formOpenModal({
    title: c.id ? `${c.customer_no ? `${c.customer_no} · ` : ''}${c.name}` : 'Neuer Kunde',
    body: `${salesCustomerSumsHtml(c)}
      ${salesCustomerFieldsHtml(c)}
      ${salesCustomerActionsHtml(c)}
      ${salesCustomerProjectsHtml(c)}
      ${salesCustomerInvoicesHtml(c)}
      ${salesCustomerPrivacyHtml(c)}`,
    /** Create or change a customer. @returns {Promise<false|void>} */
    async onSubmit(d, form) {
      if (!c.id) await api('POST', 'customers', d);
      else if (!(await salesSendCustomer(c, form))) return false;
      salesCustCache = null;
      toast('Gespeichert');
      if (
      location.hash.startsWith('#customers')) renderCustomers(); },
    onDelete: c.id ? async () => {
      if (!confirm(`Kunde „${c.name}“ löschen? Die Projekte bleiben. Der Kunde liegt 30 Tage im Papierkorb.`)) return false;
      await api('DELETE', `customers/${c.id}`);
      salesCustCache = null;
      renderCustomers(); return true; } : null,
  });
  salesWireCustomerDialog(c);
}
/** Send what was changed on the customer card. @param {SalesCustomer} c @param {HTMLFormElement} form @returns {Promise<boolean>} false = stay */
async function salesSendCustomer(c, form) {
  const edit = await formChangesCheck(form, { build: (d) => d, seen: c, load: () => api('GET', `customers/${c.id}`) });
  if (!edit) return false;
  if (Object.keys(edit.body).length) await api('PUT', `customers/${c.id}`, edit.body);
  return true;
}
/**
 * Tiles "paid" and "open" in the customer card.
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerSumsHtml(c) {
  if (!c.id) return '';
  /** Tile with a key figure. */
  const tile = ([label, value]) => `<div class="card card-pad"><div class="small muted">${label}</div><b class="${label === 'offen' && value ? (c.overdue
    ? 'bad-txt' : 'warn-txt') : ''}">${fmtEur(value || 0)}</b></div>`;
  return `<div class="ledger-sums" data-css="margin-bottom:8px">${/** @type {Array<[string, number]>} */ ([['bezahlt', c.revenue], ['offen', c.open]]).map(tile).join('')}</div>`;
}
/**
 * Master data fields of the customer card.
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerFieldsHtml(c) {
  // Name and address of company, club and authority customers can only be changed by the admin (the server checks this too)
  const blocked = !!c.id && !isAdmin() && (c.customer_type || 'private') !== 'private';
  /** Input field (read-only when the address is locked). */
  const field = (key, label, placeholder = '', cls = '', type = 'text') => `<label class="field${cls ? ` ${cls}` : ''}">${label}<input type="${type}" name="${key}" value="${esc(c[
    key] || '')}" placeholder="${esc(placeholder)}" autocomplete="off"${salesFieldLock(key, blocked)}></label>`;
  // older customers still have the address as free text – shown so it can be transferred into the fields
  const hasLegacyAddress = c.address && !c.street && !c.city;
  const numberNote = c.id ? `<div class="field full small muted">Kundennummer <b>${esc(c.customer_no
    || '–')}</b> (fest vergeben, steht auf Angebot und Rechnung)</div>` : `<div class="field full small muted">Die Kundennummer (K0001, K0002 …) vergibt die App beim
      Speichern.</div>`;
  const lockNote = blocked ? '<div class="field full small muted">Name und Anschrift dieses Kunden ändert nur der Admin.</div>' : '';
  return `<div class="form-grid">${numberNote}${lockNote}
      ${field('name', 'Name / Firma / Verein', '', 'full')}${salesCustomerKindHtml(c)}${field('contact_person', 'Ansprechpartner <small class="muted">optional</small>')}
      ${field('street', 'Straße und Hausnummer')}${field('zip', 'PLZ')}${field('city', 'Ort')}${field('country', 'Land (Kürzel)', 'DE')}
      ${hasLegacyAddress ? `<div class="field full small warn-txt">Bisherige Anschrift: ${esc(c.address).replace(/\n/g, ', ')}. Übertrage sie in die Felder.</div>` : ''}
      ${field('email', `E-Mail <small class="muted">${isAdmin() ? 'für die XRechnung nötig' : 'trägt nur ein Admin ein, damit Belege nicht an fremde Adressen gehen'}</small>`,
        '', '', 'email')}${field('phone', 'Telefon', '', '', 'tel')}
      ${field('vat_id', 'USt-IdNr. <small class="muted">bei Firmen, optional</small>', 'DE…')}${field('buyer_ref',
        'Leitweg-ID / Ihr Zeichen <small class="muted">optional, Behörden nennen dir diese Nummer</small>')}
      ${salesCustomerVatHtml(c)}
      <label class="field full">Notiz<textarea name="notes">${esc(c.notes || '')}</textarea></label></div>`;
}
/**
 * Attribute of a locked field in the customer card (lib/db/tables-routes.js): the email address is greyed out for everyone but the admin (and not
 * sent), name and address of non-private customers are read-only for them.
 * @param {string} key field name
 * @param {boolean} blocked non-private customer and not the admin
 * @returns {string}
 */
function salesFieldLock(key, blocked) {
  if (key === 'email' && !isAdmin()) return ' disabled data-css="opacity:.55"';
  return blocked && SALES_ADDRESS_FIELDS.includes(key) ? ' readonly' : '';
}
/** Name and address (as in the address-fields constant of lib/db/tables-routes.js) – for non-private customers only the admin can change them */
const SALES_ADDRESS_FIELDS = ['name', 'contact_person', 'street', 'zip', 'city', 'country', 'address', 'vat_id', 'buyer_ref'];
/** Customer types in the customer dialog: key (as in the customer-types constant of lib/billing/dunning-fees.js) and name */
const SALES_CUSTOMER_KINDS = [['private', 'Privatperson'], ['company', 'Firma'], ['club', 'Verein'], ['authority', 'Behörde']];
/**
 * Selection "customer type" with a short explanation: it determines the dunning fees (private and club only actual costs,
 * company and authority flat rate). The app does not guess the type from name or details.
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerKindHtml(c) {
  const kind = c.customer_type || 'private', onlyRead = isAdmin() ? '' : ' disabled';
  const opts = SALES_CUSTOMER_KINDS.map(([k, l]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${l}</option>`);
  return `<label class="field full">Kundenart${onlyRead ? ' (ändert nur der Admin)' : ''}<select name="customer_type"${onlyRead}>${opts
    .join('')}</select><small class="muted">Bestimmt die Mahngebühren: Privatperson und Verein höchstens 5 € (nur tatsächliche Kosten), Firma und Behörde einmal
      die Pauschale bis 40 €. Im Zweifel „Privatperson“.</small></label>`;
}
/**
 * Field "tax rate" of the customer card: default for calculation and invoice of this customer (a separate rate on the order takes
 * precedence, empty = general setting). The server checks 0 or 1–100 %.
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerVatHtml(c) {
  const st = state.settings || {};
  const general = st.quote_vat_pct != null && st.quote_vat_pct !== '' ? ` (${taxRateText(Number(st.quote_vat_pct))})` : '';
  const current = c.vat_pct != null ? Number(c.vat_pct) : null;
  if (featSmallBusiness()) return `<input type="hidden" name="vat_pct" value="${current ?? ''}">`;
  return `<label class="field">Steuersatz <small class="muted">vorausgewählt beim Rechnung stellen${
    byRole(' · Liste unter Einstellungen › Rechnungen &amp; Angebote', '')}</small>` +
    `<select name="vat_pct"><option value=""${current == null ? ' selected' : ''}>allgemeine Einstellung${esc(general)}</option>${taxRateOptionsHtml(current)}</select></label>`;
}
/**
 * The way from the customer card to an order and to an invoice.
 * @param {SalesCustomer} c
 * @returns {string} HTML (empty for a new customer, „view only“ and use without selling)
 */
function salesCustomerActionsHtml(c) {
  if (!c.id || viewerOnly() || featSlim()) return '';
  return `<div class="btn-row" data-css="margin-top:10px;flex-wrap:wrap"><button type="button" class="btn sm" id="customer-order" data-leave>${
    iconHtml('plus')} Projekt anlegen</button>${
    feat('invoicing') ? '<button type="button" class="btn sm" id="customer-invoice" data-leave>' + iconHtml('invoices') + ' Rechnung stellen</button>' : ''}</div>`;
}
/**
 * Projects of the customer in the customer card.
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerProjectsHtml(c) {
  if (!c.projects || !c.projects.length) return '';
  /** Row of one order. */
  const row = (p) => `<div class="item"><span class="grow">${esc(p.name)}<div class="line2">${salesStageLabels()[p.stage] || (p.closed ? 'abgeschlossen' : 'offen')}${p.invoice_no
    ? ` · Rechnung ${esc(p.invoice_no)}` : p.paid ? ' · bezahlt' : ''}</div></span>${p.price_agreed != null ? `<span class="price">${fmtEur(p.price_agreed)}</span>` : ''}</div>`;
  return `<div class="section-title"><span>Projekte</span></div><div class="card">${c.projects.map(row).join('')}</div>`;
}
/**
 * Documents of the customer; clicking opens the document.
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerInvoicesHtml(c) {
  if (!c.invoices || !c.invoices.length) return '';
  // invoiceMoney/invoicePill come from invoice.js – without that file a simple display
  /** Entry of a document. */
  const row = (r) => `<button type="button" class="item pick" data-customerreceipt="${r.id}" data-leave><span class="grow"><b>${esc(r.no)}</b><div class="line2">${fmtDate(
    r.date)}${r.type !== 'invoice' ? ` · ${r.type === 'cancellation' ? 'Storno' : 'Gutschrift'}` : ''}</div></span><span class="price-box"><span class="price">${invoiceMoney(
      r)}</span>${invoicePill(r)}${invoiceFeesOpenHtml(r)}</span></button>`;
  return `<div class="section-title"><span>Belege</span>${feat('invoicing')
    ? `<a class="small" href="#invoices">Rechnungsbuch ›</a>` : ''}</div><div class="card">${c.invoices.map(row).join('')}</div>`;
}
/**
 * Information request and anonymization (GDPR) – admins only
 * @param {SalesCustomer} c
 * @returns {string} HTML
 */
function salesCustomerPrivacyHtml(c) {
  if (!(c.id && me && me.role === 'admin')) return '';
  return `<div class="section-title"><span>Datenschutz (DSGVO)</span></div>
        <div class="btn-row"><button type="button" class="btn sm" id="customer-report">${iconHtml('file')} Auskunft herunterladen</button>
          <button type="button" class="btn sm" id="customer-anonymize" data-leave>` +
          `Anonymisieren …</button></div>
        <p class="small muted" data-css="margin:4px 2px 0">` +
          `Auskunft: alles, was die App zu diesem Kunden gespeichert hat, als Datei zum Weitergeben, wenn jemand danach fragt. Anonymisieren löscht Name, Anschrift, E-Mail, ` +
            `Telefon und Notiz; Rechnungen bleiben unverändert (Aufbewahrungspflicht, in der Regel 8 Jahre).</p>`;
}
/** Wire up documents, information request and anonymization in the customer card. @param {SalesCustomer} c @returns {void} */
function salesWireCustomerDialog(c) {
  $$('#modal [data-customerreceipt]').forEach((b) => b.addEventListener('click', () => {
    formModal.close();
    invoiceReceiptDialog(Number(b.dataset.customerreceipt), () => renderCustomers());
  }));
  $('#customer-order')?.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => projectEdit({ stage: 'request', customer_id: c.id }, [], () => route()), 0);
  });
  $('#customer-invoice')?.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => ledgerNewDialog({ id: c.id, name: c.name }), 0);
  });
  $('#customer-report')?.addEventListener('click', () => { location.href = `/api/sales/gdpr/${c.id}`; });
  $('#customer-anonymize')?.addEventListener('click', () => {
    formModal.close();
    salesCustomerAnonymizeDialog(c);
  });
}
/** What anonymizing removes and keeps, with the typed confirmation. @param {SalesCustomer} c @returns {string} HTML */
function salesCustomerAnonymizeBody(c) {
  const invoiceCount = (c.invoices || []).length;
  return `<p data-css="margin-top:0"><b>${esc(c.customer_no ? `${c.customer_no} · ${c.name}` : c.name)}</b> wird zu „Anonymisiert ${esc(c.customer_no || `#${c.id}`)}“.</p>
        <ul class="small"><li>Gelöscht: Name, Ansprechpartner, Anschrift, E-Mail, Telefon, USt-IdNr., Leitweg-ID, Notiz; die App schaltet Stand-Links ab.
          In seinen Projekten leert sie Notiz, „für wen“ und Zahlungsnotizen und ersetzt den Namen im Projektnamen durch „[Kunde]“, ebenso in Drucken
          und in der Warteschlange dieser Projekte. Notizen an Unkostenbeiträgen und an Buchungen fertiger Teile, die den Namen nennen, leert sie.
          Gelöschte Projekte und Drucke dieses Kunden entfernt sie aus dem Papierkorb.</li>
        <li>Was du selbst woanders unter dem Namen eingetragen hast, bleibt stehen. Such danach unter
          <i>Einstellungen › Drucken für andere</i> bei „Datenschutz: Namen in Freitexten“.</li>
        <li>Bleibt: die Projekte (ohne Namen) und ${invoiceCount
          ? `die <b>${invoiceCount} Beleg(e)</b> unverändert (Rechnungen musst du in der Regel 8 Jahre aufbewahren; auch danach
            löscht und ändert die App sie nicht)` : 'Umsatzzahlen'}.</li>
        <li>Lässt sich <b>nicht rückgängig</b> machen, auch nicht mit einer älteren Sicherung (der Kunde bleibt anonym).
          Lade vorher die Auskunft herunter, falls der Kunde sie haben möchte.</li></ul>
        <label class="field full"><span>Zur Bestätigung <b>ANONYMISIEREN</b> eintippen</span>` +
          `<input type="text" name="confirm" autocomplete="off" spellcheck="false" required></label>`;
}
/** Confirmation prompt with typed confirmation before the final anonymization. @param {SalesCustomer} c @returns {void} */
function salesCustomerAnonymizeDialog(c) {
  formOpenModal({
    title: `Kunde anonymisieren`, submitLabel: 'Endgültig anonymisieren',
    body: salesCustomerAnonymizeBody(c),
    /** Anonymize the customer after confirmation. */
    async onSubmit(d) {
      const result = await api('POST', `sales/gdpr/${c.id}`, { confirm: d.confirm });
      salesCustCache = null;
      toast(`Anonymisiert: ${result.name}`);
      renderCustomers();
    },
  });
}

// ---------- Project dialog: sales fields, guest link, documents ----------
/**
 * "Sales" section in the project dialog: customer, stage, price, documents, guest link.
 * @param {SalesProject} p
 * @returns {Promise<string>} HTML (empty when switched off)
 */
async function salesProjectHtml(p) {
  if (featSlim()) return friendProjectHtml(p); // Only for me / friends: person, progress, stage link instead of price and documents
  if (!p.id || viewerOnly() || areaOff('customers') || !(feat('board') || feat('customers') || feat('guest_link') || feat('invoicing'))) return '';
  const customers = feat('customers') ? await salesLoadCustomers() : [];
  // Invoice issued → customer and price locked (the server rejects changes anyway)
  const lock = p.invoice_no ? ' disabled title="Gesperrt: es gibt eine Rechnung"' : '';
  return `<div class="section-title"><span>${iconHtml('invoices')} Verkauf</span></div><div class="card card-pad">
    ${p.invoice_no ? `<div class="info-box small" data-css="display:block;margin-bottom:8px">${iconHtml('lock')} <b>Rechnung ${esc(p.invoice_no)}</b> vom ${fmtDate(
      p.invoice_date)} ist gestellt. Name, Kunde, Preis und Kalkulation sind gesperrt; ändern nur über Storno (danach neue Rechnung) oder Gutschrift. Stand, Termin
        und Notizen gehen weiter.</div>` : ''}
    <div class="form-grid">
    ${salesCustomerSelectHtml(p, customers, lock)}
    ${salesStageSelectHtml(p)}
    <label class="field">Vereinbarter Preis (€)<input type="text" inputmode="decimal" name="price_agreed" value="${p.price_agreed != null ? String(p.price_agreed).replace('.',
      ',') : ''}" placeholder="gesamt"${lock}></label>
    ${p.invoice_no ? '<div class="field small muted" data-css="align-self:end;padding-bottom:10px">„bezahlt“ ergibt sich aus den Zahlungen zur Rechnung</div>' : `<label ` +
      `class="check" data-css="align-self:end;padding-bottom:10px"><input type="checkbox" name="paid"${p.paid ? ' checked' : ''}> bezahlt</label>`}</div>
    ${await invoiceProjectDocsHtml(p)}
    ${offerShownFor(p) ? '<div id="pj-offer"></div>' : ''}
    <div class="btn-row" data-css="margin-top:8px;flex-wrap:wrap">
      ${salesGuestLinkButtonsHtml(p)}
    </div></div>`;
}
/**
 * „Sales“ section of a new project („Ich verkaufe“): customer (also a new one) and price, so that an invoice can follow right away.
 * @param {SalesProject} p
 * @returns {Promise<string>} HTML (empty when switched off)
 */
async function salesNewOrderHtml(p) {
  const selling = !featSlim() && (feat('board') || feat('customers') || feat('invoicing'));
  if (!selling) return '';
  const customers = feat('customers') ? await salesLoadCustomers(true) : [];
  return `<div class="section-title"><span>${iconHtml('invoices')} Verkauf</span></div><div class="card card-pad"><div class="form-grid">
    ${salesCustomerSelectHtml(p, customers, '', '<option value="new">➕ Neu …</option>')}
    <label class="field">Vereinbarter Preis (€)<input type="text" inputmode="decimal" name="price_agreed" placeholder="gesamt"></label>
    ${feat('customers') ? SALES_NEW_CUSTOMER_HTML : ''}</div></div>`;
}
/** Fields of a new customer inside the new order; the address is what an invoice above 250 € needs. */
const SALES_NEW_CUSTOMER_HTML = `<div class="full form-grid" id="pj-newcustomer" hidden>
      <label class="field full">Name des neuen Kunden<input type="text" name="cust_name" autocomplete="off"></label>
      <label class="field full">Straße und Hausnummer<input type="text" name="cust_street" autocomplete="off"></label>
      <label class="field">PLZ<input type="text" name="cust_zip" autocomplete="off"></label>
      <label class="field">Ort<input type="text" name="cust_city" autocomplete="off"></label></div>`;
/** Show the fields of a new customer when „Neuer Kunde“ is chosen. @returns {void} */
function salesWireNewOrder() {
  const select = /** @type {HTMLSelectElement|null} */ ($('#modal [name="customer_id"]'));
  select?.addEventListener('change', () => { $('#pj-newcustomer').hidden = select.value !== 'new'; });
}
/**
 * Create the customer typed into a new order and put their id into the form values. The window keeps the choice, so a second try after a refused
 * order does not create the customer twice.
 * @param {Object<string, string>} d form values
 * @returns {Promise<void>}
 * @throws {Error} without a name
 */
async function salesAddNewCustomer(d) {
  if (d.customer_id !== 'new') return;
  const name = String(d.cust_name || '').trim();
  if (!name) throw new Error('Trag den Namen des neuen Kunden ein');
  const made = await api('POST', 'customers', { name, street: d.cust_street, zip: d.cust_zip, city: d.cust_city });
  salesCustCache = null;
  d.customer_id = String(made.id);
  const select = /** @type {HTMLSelectElement|null} */ ($('#modal [name="customer_id"]'));
  select?.add(new Option(name, d.customer_id, true, true));
  if ($('#pj-newcustomer')) $('#pj-newcustomer').hidden = true;
}
/**
 * Customer selection in the project dialog.
 * @param {SalesProject} p
 * @param {Customer[]} customers
 * @param {string} lock disabled attribute when locked
 * @param {string} [extra] further options at the end
 * @returns {string} HTML
 */
function salesCustomerSelectHtml(p, customers, lock, extra = '') {
  if (!feat('customers')) return '';
  const options = customers.map((c) => `<option value="${c.id}"${c.id === p.customer_id ? ' selected' : ''}>${esc(c.customer_no
    ? `${c.customer_no} · ${c.name}` : c.name)}</option>`).join('');
  const gone = formKeptOption(p.customer_id, customers.map((c) => c.id), 'gelöschter Kunde');
  return `<label class="field">Kunde<select name="customer_id"${lock}><option value="">–</option>${options}${gone}${extra}</select></label>`;
}
/**
 * Stage selection in the project dialog.
 * @param {SalesProject} p
 * @returns {string} HTML
 */
function salesStageSelectHtml(p) {
  if (!feat('board')) return '';
  const options = Object.entries(salesStageLabels()).map(([k, l]) => `<option value="${k}"${(p.stage || 'request') === k ? ' selected' : ''}>${l}</option>`).join('');
  return `<label class="field">Stand<select name="stage">${options}</select></label>`;
}
/**
 * Buttons to create/copy and delete the guest link.
 * @param {SalesProject} p
 * @returns {string} HTML
 */
function salesGuestLinkButtonsHtml(p) {
  if (!feat('guest_link')) return '';
  return `<button type="button" class="btn sm" id="pj-link">${iconHtml('link')} ${p.public_token ? 'Stand-Link kopieren' : 'Stand-Link anlegen'}</button>${p.public_token
    ? SALES_UNLINK_HTML : ''}`;
}
/** Wire up the guest-link buttons. @param {SalesProject} p @returns {void} */
function salesWireGuestLink(p) {
  $('#pj-link')?.addEventListener('click', lockedClick(() => salesCopyGuestLink(p)));
  $('#pj-unlink')?.addEventListener('click', lockedClick(() => salesDeleteGuestLink(p)));
}
/** Wire up guest-link buttons and documents in the project dialog. @param {SalesProject} p @returns {void} */
function salesWireProject(p) {
  if (featSlim()) { friendWireProject(p); return; }
  salesWireGuestLink(p);
  offerLoad(p);
  invoiceWireProjectDocs(p, () => route());
}
/** Show the link buttons of the open project window as the project now is; the rest of the window stays. @param {SalesProject} p @returns {void} */
function salesShowGuestLink(p) {
  const link = $('#pj-link');
  if (!link) return;
  link.innerHTML = `${iconHtml('link')} ${p.public_token ? 'Stand-Link kopieren' : 'Stand-Link anlegen'}`;
  if (!p.public_token) { $('#pj-unlink')?.remove(); return; }
  if ($('#pj-unlink')) return;
  link.insertAdjacentHTML('afterend', SALES_UNLINK_HTML);
  $('#pj-unlink').addEventListener('click', lockedClick(() => salesDeleteGuestLink(p)));
}
/** Button that ends the guest link. */
const SALES_UNLINK_HTML = '<button type="button" class="btn sm danger" id="pj-unlink">Link löschen</button>';
/** Create the guest link (or fetch the existing one) and copy it to the clipboard @param {SalesProject} p @returns {Promise<void>} */
async function salesCopyGuestLink(p) {
  let url;
  try {
    const result = await api('POST', `sales/link/${p.id}`);
    url = `${location.origin}/a/${result.token}`;
    p.public_token = result.token;
  } catch (e) { fail(e); return; }
  salesShowGuestLink(p);
  // without clipboard access (e.g. http without TLS) show it for copying by hand
  try {
    await navigator.clipboard.writeText(url);
    toast(feat('offer_accept') ? 'Stand-Link kopiert (Stand und freigegebenes Angebot)' : 'Stand-Link kopiert (nur lesend: Name, Stand, Termin)');
  } catch { prompt('Stand-Link:', url); }
}
/** Delete the guest link after confirmation. @param {SalesProject} p @returns {Promise<void>} */
async function salesDeleteGuestLink(p) {
  if (!confirm('Stand-Link löschen? Wer ihn hat, sieht danach nichts mehr. Das geht nicht rückgängig.')) return;
  try {
    await api('DELETE', `sales/link/${p.id}`);
    p.public_token = null;
    salesShowGuestLink(p);
    toast('Link gelöscht');
  } catch (e) { fail(e); }
}

// ---------- 29. Consumption per person (tab in print tools) ----------
/** Tab "consumption per person" in the print tools, browsable by year. @param {HTMLElement} box @returns {Promise<void>} */
async function salesStatsPersons(box) {
  const years = await salesPersonYears();
  const year = salesPickYear(years, store.get('printStatsPersYear', new Date().getFullYear()));
  const index = years.indexOf(year), prev = years[index - 1], next = years[index + 1];
  const list = await api('GET', `sales/people?year=${year}`);
  const rows = list.map((r) => `<tr><td><b>${esc(r.person)}</b></td><td>${r.prints}</td><td>${fmtNum(r.hours, 1)}</td><td>${fmtNum(r.grams, 0)} g</td><td>${fmtEur(
    r.cost)}</td></tr>`).join('');
  box.innerHTML = `<div class="btn-row" data-css="margin-bottom:8px">${prev
    ? `<button class="btn sm" data-py="${prev}">${iconHtml('back')} ${prev}</button>` : ''}<b data-css="align-self:center">${year}</b>${next
      ? `<button class="btn sm" data-py="${next}">${next} ${iconHtml('go')}</button>` : ''}</div>
    <p class="muted small" data-css="margin:0 2px 8px">„Für wen“ steht im Druck (Drucker › Verlauf › Druck öffnen bzw. beim Erfassen).
      Zum Abrechnen im Verein oder unter Mitbewohnern.</p>
    <div class="card card-pad" data-css="overflow-x:auto"><table class="tbl"><tr><th>Person</th><th>Drucke</th><th>Stunden</th><th>Filament</th><th>Kosten</th></tr>
      ${rows || '<tr><td colspan="5" class="muted">Keine Drucke.</td></tr>'}</table></div>`;
  $$('[data-py]', box).forEach((b) => b.addEventListener('click', () => {
    store.set('printStatsPersYear', Number(b.dataset.py));
    salesStatsPersons(box);
  }));
}
/** offer only years with prints for browsing (plus always the current year), ascending @returns {Promise<number[]>} */
async function salesPersonYears() {
  const currentYear = new Date().getFullYear();
  // without a year list offer only the current year – the table loads anyway
  const withPrints = await api('GET', 'sales/people/years').catch(() => []);
  return [...new Set([...withPrints, currentYear])].sort((a, b) => a - b);
}
/**
 * remembered year without prints: the next older one with prints, otherwise the oldest
 * @param {number[]} years ascending
 * @param {number} wanted
 * @returns {number}
 */
function salesPickYear(years, wanted) {
  if (years.includes(wanted)) return wanted;
  return years.filter((x) => x <= wanted).pop() || years[0];
}
