// Routes for sales and invoices: feature switches also on the server, run-out mode of invoices, receipt archive after a new receipt.
//   /api/sales/...   salesRoutes -> sales.handle (sub-path of a disabled feature: 403)
//   /api/invoices/...  invoiceRoutes -> dunning.handle or invoiceMod.handle (feature off: 404, exceptions see runoutAllowed)
// Core part createSalesRoutes (lib/core/core.js); sales, invoiceMod, dunning and the receipt archive are created by the add-on module setup.
// Why here: lib/billing/sales.js and lib/billing/invoice.js do not know the core - the locks belong at the entry of the routes.

/**
 * What createSalesRoutes registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreSalesRoutes
 * @property {({ req, res, url, method, action, sub }: ApiRoute) => boolean | Promise<boolean>} salesRoutes /api/sales/... (disabled features locked)
 * @property {({ req, res, url, parts, method, action, sub }: ApiRoute) => Promise<boolean>} invoiceRoutes /api/invoices/... including dunning
 */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * API routes for sales and invoices including dunning; disabled features are also locked on the server.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createSalesRoutes(core) {
  const { HttpError, reply, invoiceMod, dunning, receiptArchive, sales, featOn, testMode } = core;

  // also lock disabled features on the server (do not merely hide them in the user interface)
  /** @type {Record<string, string>} sub-path -> feature key */
  const SALES_FEATURES = { board: 'board', customers: 'customers', people: 'per_person', 'year.csv': 'yearly_list', 'year-hint': 'yearly_list',
    link: 'guest_link', gdpr: 'customers', offer: 'offer_accept', steps: 'work_steps' };
  /** /api/sales/... (disabled features locked) @param {ApiRoute} route @returns {boolean|Promise<boolean>} */
  function salesRoutes({ req, res, url, method, action, sub }) {
    const feature = SALES_FEATURES[action];
    if (feature && !featOn(feature)) throw new HttpError(403, 'Diese Funktion ist unter Einstellungen › Funktionen ausgeschaltet');
    return sales.handle(action, sub, method, url, req, res);
  }
  const DUNNING_ACTIONS = ['reminder-list', 'reminders', 'reminder'];
  const NEW_RECEIPT_SUBS = ['cancel', 'credit-note', 'reminder']; // POST invoices/<id>/... creates a receipt
  /** Allowed in run-out mode: POST invoices/<open invoice>/payment or .../reminder */
  const RUNOUT_ACTIONS = ['payment', 'reminder'];
  /**
   * Run-out mode (feature "invoicing" off, e.g. after switching to the "only for me" usage type): may this request pass anyway?
   * Deliberately narrow: only admins, only booking an existing, still open invoice as paid or sending a reminder - plus reading the
   * reminders as long as there are open invoices - and reversing a payment booked by mistake for a (not cancelled) invoice
   * (POST invoices/payment/<payment id>). New invoices, cancellation and credit notes stay locked.
   * @param {any} req Request (req.me = signed-in user)
   * @param {string} method
   * @param {string} action first path part after invoices/ (invoice id or name)
   * @param {string} sub second path part
   * @param {boolean} dunningRoute belongs to dunning
   * @returns {boolean}
   */
  function runoutAllowed(req, method, action, sub, dunningRoute) {
    if (!req.me || req.me.role !== 'admin') return false;
    const openInvoices = invoiceMod.openInvoices();
    if (method === 'GET') return dunningRoute && openInvoices.length > 0;
    if (method === 'POST' && action === 'payment') return invoiceMod.paymentForInvoice(Number(sub));
    return method === 'POST' && RUNOUT_ACTIONS.includes(sub) && openInvoices.includes(Number(action));
  }
  /** /api/invoices/... including dunning @param {ApiRoute} route @returns {Promise<boolean>} */
  async function invoiceRoutes({ req, res, url, parts, method, action, sub }) {
    if (action === 'open' && method === 'GET') return reply(res, 200, { count: invoiceMod.openInvoices().length });
    // test mode: also with invoicing switched off, so a running test can always be ended
    if (action === 'test-mode' && !sub) return testMode.handle(req, res, method);
    const dunningRoute = DUNNING_ACTIONS.includes(action) || sub === 'reminder';
    // Run-out mode (usage type downgraded or feature off): reading and exporting old receipts keeps working, new ones do not -
    // but an admin may still book open invoices as paid and send reminders (runoutAllowed)
    const runout = !featOn('invoicing');
    const exception = runout && runoutAllowed(req, method, action === 'preview' && dunningRoute ? parts[3] : action, sub, dunningRoute); // preview: like the reminder
    if (runout && method !== 'GET' && !exception) throw new HttpError(404, 'Angebot und Rechnung sind unter Einstellungen › Funktionen abgeschaltet');
    if (dunningRoute && !featOn('dunning') && !exception) throw new HttpError(404, 'Das Mahnwesen ist unter Einstellungen › Funktionen ausgeschaltet');
    const handled = (dunningRoute && await dunning.handle(req, res, parts)) || await invoiceMod.handle(req, res, action, sub, method, url);
    // new receipt (invoice, cancellation, credit note, reminder) -> receipt archive "after every new receipt"; only after the response,
    // so that a slow NAS does not hold up creation. An error during creation throws earlier - then no run.
    if (handled && method === 'POST' && action !== 'preview' && (action === 'project' || NEW_RECEIPT_SUBS.includes(sub))) receiptArchive.afterNewReceipt();
    return handled;
  }

  Object.assign(core, /** @satisfies {CoreSalesRoutes} */ ({ salesRoutes, invoiceRoutes }));
}
