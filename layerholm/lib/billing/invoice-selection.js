// "New invoice" in the invoice book (lib/billing/invoice.js): search for a customer or order, then open the existing flow
// "Issue invoice" for the chosen project. Only searching happens here – issuing works as before via
// POST invoices/project/<pid> (lib/billing/invoice-issue.js).
//   GET invoices/selection?q=…      Customers (only with the customers function) and orders matching the search term
//   GET invoices/selection?customer=<id> Orders of this customer
import { queryMatcher } from '../http/routes-helper.js';
import { cutText } from '../../shared/cut-text.js';

/** At most this many hits per group – nobody reads more on a phone, searching more precisely is faster */
const MAX_HIT = 30;
/** Longest search term */
const MAX_SEARCH_CHARS = 80;

/**
 * Search for "New invoice".
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @returns {{ lookup: (query: { q?: any, customer?: any, withCustomers?: boolean }) => { customers: Record<string, any>[], projects: Record<string, any>[] } }}
 */
export function createInvoiceSelection({ db }) {
  /** Orders with customer; first those without invoice and not completed, among them the newest. @returns {Record<string, any>[]} */
  function allProjects() {
    return db.prepare(`SELECT p.id, p.name, p.customer_id, p.price_agreed, p.invoice_no, p.closed, c.name AS customer, c.customer_no
      FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
      ORDER BY (p.invoice_no IS NOT NULL), p.closed, p.created_at DESC, p.id DESC`).all();
  }
  /** Customers matching the search term (name, number, city, email). @param {string} q @returns {Record<string, any>[]} */
  function customersFor(q) {
    const match = queryMatcher(q);
    return db.prepare('SELECT id, name, customer_no, city FROM customers ORDER BY sortkey(name)').all()
      .filter((c) => match(c.name, c.customer_no, c.city)).slice(0, MAX_HIT);
  }
  /**
   * Customers and orders to choose from. With customer: only its orders; otherwise search over order name, customer, customer number
   * and invoice number. Without a search term the newest open orders.
   * @param {{ q?: any, customer?: any, withCustomers?: boolean }} query withCustomers = customers function is on
   * @returns {{ customers: Record<string, any>[], projects: Record<string, any>[] }}
   */
  function selection({ q = '', customer = 0, withCustomers = true }) {
    const text = cutText(String(q || '').trim(), MAX_SEARCH_CHARS);
    const customerId = withCustomers ? Number(customer) || 0 : 0;
    const match = queryMatcher(text);
    const projects = allProjects().filter((p) => (customerId ? p.customer_id === customerId
      : match(p.name, p.invoice_no, withCustomers ? [p.customer, p.customer_no] : [])));
    const withoutCustomer = (p) => (withCustomers ? p : { ...p, customer: null, customer_no: null });
    return { customers: withCustomers && text && !customerId ? customersFor(text) : [], projects: projects.slice(0, MAX_HIT).map(withoutCustomer) };
  }
  return { lookup: selection };
}
