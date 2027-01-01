// Profit per printer in „Drucker im Vergleich“: the net revenue of every paid project is shared among its prints by their print costs
// (without surcharge), and each printer's share minus these costs is its profit. Finished pieces taken from stock take part in the sharing with
// their cost (projectStock) and their share belongs to no printer. Sales channel fee and packaging come off the revenue first: as the invoice froze them, without an invoice
// with the channel rates kept when the project was marked as paid (projects.paid_channel). Old sales never change with the settings.
// What no printer can get (no print, a print without a printer, pieces from stock, or pieces of unknown cost) is reported on its own.
import { round2 } from '../util/util.js';
import { netOutGross, vatRate, parseJsonOr } from '../billing/invoice-basics.js';
import { projectBook, paidWithoutInvoice } from '../billing/project-money.js';
import { channelByName, channelFee, frozenExtras } from '../billing/offer-extras.js';
import { projectStock } from '../inventory/project-stock.js';
import { isOn } from '../core/features.js';

/**
 * Net and gross amount of a document; older ones without a net amount count with their total.
 * @param {Record<string, any>} row from invoices (data, total)
 * @returns {{ net: number, gross: number, extras: number|null }} extras = frozen packaging and channel fee (net)
 */
function amountsOfDocument(row) {
  const data = parseJsonOr(row.data, {}), net = Number(data?.net ?? row.total) || 0;
  return { net, gross: Number(row.total) || net, extras: frozenExtras(data) };
}

/**
 * Revenue of the paid projects: the valid invoice less its credit notes, without an invoice the agreed price and the same less VAT.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings settings of the workshop (VAT rate, small business)
 * @returns {Map<number, { net: number, gross: number, extras?: number|null }>} by project
 */
function paidRevenue(db, settings) {
  const paid = new Set(db.prepare('SELECT id FROM projects WHERE paid = 1').all().map((r) => r.id));
  const out = new Map();
  for (const [projectId, invoice] of projectBook(db, 'real').valid) {
    if (!paid.has(projectId)) continue;
    const all = amountsOfDocument(invoice);
    for (const note of db.prepare("SELECT data, total FROM invoices WHERE ref_id = ? AND type <> 'invoice'").all(invoice.id)) {
      const less = amountsOfDocument(note);
      all.net -= Math.abs(less.net);
      all.gross -= Math.abs(less.gross);
    }
    out.set(projectId, { net: round2(all.net), gross: round2(all.gross), extras: all.extras });
  }
  for (const project of paidWithoutInvoice(db, '')) {
    const customer = project.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(project.customer_id) : null;
    const rate = vatRate(project, settings, customer ?? null);
    out.set(project.id, { net: rate > 0 ? netOutGross(project.amount, rate) : project.amount, gross: project.amount });
  }
  return out;
}

/**
 * What of the net revenue is left without the fee of the sales channel and the packaging of the project (both are part of the price).
 * An invoice says itself what they were. Without one the rates kept at payment count; data from before has none and takes today's settings.
 * @param {Record<string, any>} settings
 * @param {Record<string, any>} project row with quote_channel, quote_packaging and paid_channel
 * @param {{ net: number, gross: number, extras?: number|null }} amount
 * @returns {number}
 */
function withoutExtras(settings, project, { net, gross, extras }) {
  if (typeof extras === 'number') return Math.max(0, round2(net - extras));
  const kept = parseJsonOr(project.paid_channel, null);
  if (!(kept || isOn(settings, 'sales_channels')) || !(gross > 0)) return net;
  const channel = kept || (project.quote_channel ? channelByName(settings, project.quote_channel) : null);
  const gone = (channel ? channelFee(channel, gross) : 0) + (Number(project.quote_packaging) || 0);
  return Math.max(0, round2(net - (gone * net) / gross));
}

/**
 * Share the revenue of one project among its prints and the pieces it took from stock.
 * @param {number} amount
 * @param {{ printer_id: number|null, cost: number }[]} rows prints of the project
 * @param {import('../inventory/project-stock.js').ProjectStock|undefined} stock
 * @param {(id: number|null, share: number, cost: number) => void} give
 * @returns {number} what belongs to no print; all of it without a print with costs or with pieces whose cost nobody knows
 */
function shareOut(amount, rows, stock, give) {
  const printed = rows.reduce((sum, r) => sum + r.cost, 0), taken = stock ? stock.cost + stock.planned : 0;
  if (!(printed > 0) || stock?.unknown) return amount;
  const total = printed + taken;
  for (const row of rows) give(row.printer_id, (amount * row.cost) / total, row.cost);
  return (amount * taken) / total;
}

/**
 * Profit per printer from the paid projects.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings
 * @returns {{ profit: Map<number, number>, unassigned: number, sales: boolean }} sales = there is paid revenue at all
 */
function printerProfit(db, settings) {
  const profit = new Map(), revenue = paidRevenue(db, settings), stock = projectStock(db, settings);
  const extrasOf = db.prepare('SELECT quote_channel, quote_packaging, paid_channel FROM projects WHERE id = ?');
  const prints = db.prepare(`SELECT printer_id, MAX(0, COALESCE(cost_total, 0) - COALESCE(cost_markup, 0)) AS cost FROM prints
    WHERE project_id = ?`);
  const known = new Set(db.prepare('SELECT id FROM printers').all().map((r) => r.id));
  let unassigned = 0;
  /** Book one share. @param {any} id @param {number} share @param {number} cost @returns {void} */
  const give = (id, share, cost) => {
    if (known.has(id)) profit.set(id, (profit.get(id) || 0) + share - cost);
    else unassigned += share;
  };
  for (const [projectId, paid] of revenue) {
    const amount = withoutExtras(settings, extrasOf.get(projectId) ?? {}, paid);
    const left = shareOut(amount, /** @type {any[]} */ (prints.all(projectId)), stock.get(projectId), give);
    unassigned += left; // after the call: give() books the prints without a printer itself
  }
  for (const [id, value] of profit) profit.set(id, round2(value));
  return { profit, unassigned: round2(unassigned), sales: revenue.size > 0 };
}

/**
 * The rows of the comparison with their profit; without any paid revenue they stay as they are.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings
 * @param {{ id: number }[]} rows key figures per printer
 * @returns {{ printers: object[], profit_unassigned?: number }}
 */
export function withProfit(db, settings, rows) {
  const money = printerProfit(db, settings);
  if (!money.sales) return { printers: rows };
  return { printers: rows.map((p) => ({ ...p, profit: money.profit.get(p.id) ?? null })), profit_unassigned: money.unassigned };
}
