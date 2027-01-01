// Sales: order board, customers with revenue, guest link for customers, consumption per person, annual list (CSV). Invoices: lib/billing/invoice.js
//   GET  sales/board                  projects with stage (request … delivered), customer, price, due date, progress
//   GET  sales/customers              customers with projects and revenue (?id= a single one; ?limit=&offset=&q= paged, slim)
//   POST sales/link/<project>         create a guest link (random key) · DELETE = delete the link
//   GET  sales/people?year=           prints per person
//   GET  sales/year.csv?year=         income and expenses of a year
//   public (no login): GET /api/public/order/<key> – only name, stage, due date, progress
import { listScope } from '../util/read-scope.js';
import { withdrawnProjects } from '../guests/wish-attention.js';
import { customerProjectIds, customerTracesRemove } from './customer-traces.js';
import crypto from 'node:crypto';
import { round2, attachmentHeader, csvCell, isRealDate, sellingPrice, errorText, groupBy, germanDecimal, germanDay, categoryNow } from '../util/util.js';
import { pageParams, pageOf, queryMatcher } from '../http/routes-helper.js';
import { vatRate, netOutGross } from './invoice-basics.js';
import { usageKindOut } from '../core/features.js';
import { boardFilter } from '../core/project-board.js';
import { peopleHidden, purchaseHidden, restricted } from '../core/view-visibility.js';
import { createNameSearch } from '../util/name-search.js';
import { namedParts, withoutNames } from '../util/name-parts.js';
import { yearListName } from '../util/user-file-names.js';
import { infoReceipts, infoWork, infoTraces, infoPayments, infoDunnings, infoMails, customersAddresses } from '../guests/customer-info.js';
import { customerKindName } from './dunning-fees.js';
import { mustExist } from '../http/http-error.js';
import { addDays, MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { testActive, realProject } from './test-data.js';
import { marksRead, sampleLine } from '../db/sample-marks.js';
import { agreedPrice } from './agreed-price.js';
import { projectStock } from '../inventory/project-stock.js';
import { boughtItems } from './bought-items.js';
import { projectBook, looseAmount, openAmount, paidWithoutInvoice } from './project-money.js';
import { STATUS_COLUMNS } from './invoice-payments.js';
import { marketYearRows } from '../inventory/market.js';
import { activePrinters } from '../printers/empty-record.js';
import { createOfferRelease } from './offer-release.js';
import { createOfferRoutes } from './work-steps.js';

/** A calendar entry without customer or price for who may not see them. @param {Record<string, any>} item @param {Parameters<typeof peopleHidden>[0]} me */
const unseenItem = (item, me) => ({ ...item, ...(peopleHidden(me) && { customer: null }), ...(purchaseHidden(me) && { price: null }) });

export const STAGES = [['request', 'Anfrage'], ['quote', 'Angebot'], ['printing', 'In Druck'], ['finished', 'Fertig'], ['delivered', 'Abgeholt / verschickt']];

/** Word the admin types to confirm the anonymizing (Art. 17); shown in the dialog and in the message. */
export const ANONYMIZE_WORD = 'ANONYMISIEREN';
const SECONDS_PER_HOUR = 3600;
// Done columns (Finished, Picked up) show only the most recent ones – with years of orders there would otherwise be hundreds of cards
const DONE = new Set(['finished', 'delivered']);
const RECENT_DAYS = 30, RECENT_MIN = 10;
/** Sort value for open orders without a due date: to the end of the column */
const NO_DUE_DATE_SORT = '9999';
// Calendar: defaults for "too much on one day", search for the next free day, longest queryable period
const DEFAULT_MAX_ORDERS_PER_DAY = 3;
const DEFAULT_HOURS_PER_PRINTER = 16;
const FREE_DAY_SEARCH_DAYS = 60;
const MAX_CALENDAR_SPAN_DAYS = 400;
/** Random bytes of the guest link (base64url → 24 characters) and the allowed format on access */
const GUEST_TOKEN_BYTES = 18;
const GUEST_TOKEN_RE = /^[\w-]{20,40}$/;
// GDPR access request (Art. 15): these master data of the customer; when anonymizing they are cleared (except the name)
const CUST_FIELDS = ['name', 'contact_person', 'contact', 'street', 'zip', 'city', 'country', 'address', 'email', 'phone', 'vat_id', 'buyer_ref', 'notes'];
/** Note in the annual list (last row of the CSV) */
const YEAR_CSV_NOTE = 'Aufstellung aus Layerholm, keine Steuerberatung. Einnahmen nach Zahlungseingang; „darin USt“ anteilig aus der Rechnung. '
  + 'Mahngebühren ohne USt; Zeilen „Korrektur“ ändern nur die USt, kein Geld. '
  + 'Filament, Hotends, Druckplatten: Kaufpreis; Versand nur, wenn nicht auf die Posten verteilt; Wartung: eingetragene Kosten; '
  + 'Ausgaben ohne Zuordnung zu Gewerbe/privat und ohne Vorsteuer. Gekaufte Drucker und AMS stehen nicht in dieser Liste.';
/** Paid orders without an invoice have no frozen rate: says which rate the list takes. */
const YEAR_LOOSE_NOTE = 'Für bezahlte Projekte ohne Rechnung gilt der Steuersatz aus der Kalkulation oder vom Kunden, sonst der eingestellte, '
  + 'jeweils nach heutigem Stand; stimmt er für damals nicht, prüfe die Zeile.';

/**
 * Returns the amount with a decimal comma, empty without a value.
 * @param {number|string|null|undefined} value
 * @returns {string} amount with a decimal comma, empty without a value
 */
const csvAmount = (value) => (value == null || value === '' ? '' : round2(value).toFixed(2).replace('.', ','));
/** Names of the same columns for „Nur für mich“: nothing is asked for, offered or picked up. The stored keys are those of STAGES. */
const PERSONAL_NAMES = { request: 'Idee', quote: 'Geplant', delivered: 'Erledigt' };
/** Columns of the board as this installation calls them. @param {Record<string, any>} settings @returns {string[][]} */
export const stagesShown = (settings) => (usageKindOut(settings) === 'personal' ? STAGES.map(([k, l]) => [k, PERSONAL_NAMES[k] || l]) : STAGES);
/** Progress in the usage kinds "Only for me" and "For friends and acquaintances" (status link): three steps instead of the board columns */
export const PROGRESS = [['open', 'Offen'], ['printed', 'Gedruckt'], ['handed_over', 'Übergeben']];
/**
 * Progress of a project from its stage (board): Finished = printed, Picked up/shipped = handed over, otherwise open.
 * When handing over, handover says whether it was picked up or shipped.
 * @param {{ stage?: string|null, closed?: number, handover?: string|null }} project
 * @returns {{ stage: string, stages: Array<[string, string]> }}
 */
export function progressFrom(project) {
  const state = stageOf(project);
  const stage = state === 'finished' ? 'printed' : state === 'delivered' ? 'handed_over' : 'open';
  const last = project.handover === 'shipped' ? 'Übergeben (verschickt)' : project.handover === 'collected' ? 'Übergeben (abgeholt)' : 'Übergeben';
  return { stage, stages: PROGRESS.map(([k, l]) => /** @type {[string, string]} */ ([k, k === 'handed_over' ? last : l])) };
}
/**
 * Stage of a project on the board (without a valid stage: closed = delivered, otherwise request).
 * @param {{ stage?: string|null, closed?: number }} project
 * @returns {string}
 */
const stageOf = (project) => (STAGES.some(([k]) => k === project.stage) ? project.stage : project.closed ? 'delivered' : 'request');
/** Column name of a project on the board, as people read it. @param {{ stage?: string, closed?: any }} project @returns {string} */
export const stageName = (project) => (STAGES.find(([k]) => k === stageOf(project)) || STAGES[0])[1];
/**
 * Totals per column (always over all cards, even if not all cards are delivered).
 * @param {any[]} cards cards from boardCard
 * @returns {Record<string, { n: number, value: number, open: number }>} per stage
 */
function columnSums(cards) {
  const sums = Object.fromEntries(STAGES.map(([k]) => [k, { n: 0, value: 0, open: 0 }]));
  for (const card of cards) {
    const columnSum = sums[card.stage];
    columnSum.n++; columnSum.value += Number(card.price) || 0; columnSum.open += card.open;
  }
  for (const columnSum of Object.values(sums)) { columnSum.value = round2(columnSum.value); columnSum.open = round2(columnSum.open); }
  return sums;
}
/**
 * Cards of a column: open ones by due date (without a due date to the end), done ones newest first and truncated.
 * @param {any[]} cards all cards
 * @param {string} stage column
 * @param {string} full column to deliver completely, or 'all'
 * @param {string} since from this date, done cards count as "recent"
 * @returns {any[]} cards
 */
function columnCards(cards, stage, full, since) {
  const list = cards.filter((p) => p.stage === stage);
  if (!DONE.has(stage)) {
    return list.sort((a, b) => String(a.due_date || NO_DUE_DATE_SORT).localeCompare(String(b.due_date || NO_DUE_DATE_SORT)) || b.id - a.id);
  }
  list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
  if (full === stage || full === 'all') return list;
  const recent = list.filter((p) => p.date >= since);
  return recent.length >= RECENT_MIN ? recent : list.slice(0, RECENT_MIN);
}
/**
 * Annual list as CSV (semicolon, decimal-comma amounts, BOM for Excel) with totals and a note at the end.
 * Refunds to customers reduce the income (they are not expenses); notes count nowhere.
 * @param {any[][]} rows rows [date, kind, category, description, amount, of which VAT?]
 * @param {boolean} loose whether paid orders without an invoice are in the rows
 * @returns {string} CSV text
 */
function yearCsvText(rows, loose) {
  const isIncome = (r) => String(r[1]).startsWith('Einnahme');
  const isExpense = (r) => String(r[1]).startsWith('Ausgabe');
  const income = rows.filter(isIncome).reduce((sum, r) => sum + r[4], 0), expenses = rows.filter(isExpense).reduce((sum, r) => sum + r[4], 0);
  const incomeTax = rows.filter(isIncome).reduce((sum, r) => sum + (Number(r[5]) || 0), 0);
  const header = ['Datum', 'Art', 'Kategorie', 'Beschreibung', 'Betrag €', 'darin USt €'].join(';');
  const body = rows.map((r) => [csvCell(germanDay(r[0])), csvCell(r[1]), csvCell(r[2]), csvCell(r[3]), csvAmount(r[4]), r[5] != null ? csvAmount(r[5]) : ''].join(';'));
  const footer = ['',
    ['', '', '', 'Summe Einnahmen', csvAmount(income), csvAmount(incomeTax)].join(';'),
    ['', '', '', 'Summe Ausgaben', csvAmount(expenses), ''].join(';'),
    ['', '', '', 'Ergebnis', csvAmount(income + expenses), ''].join(';'),
    '', ['', '', '', YEAR_CSV_NOTE, '', ''].join(';'), ...(loose ? [['', '', '', csvCell(YEAR_LOOSE_NOTE), '', ''].join(';')] : [])];
  return '﻿' + [header, ...body, ...footer].join('\r\n'); // BOM: otherwise Excel does not detect UTF-8
}
/** Customer for the list: instead of all projects and receipts only their count (the customer card loads the customer with ?id=). @param {any} customer @returns {object} */
const slimCustomer = ({ projects, invoices, ...rest }) => ({ ...rest, project_count: projects.length, invoice_count: invoices.length });

/**
 * Calendar: order due dates per day and "too much on one day?".
 * Load of a day = orders with this due date (not yet picked up) and their still open print time from the
 * queue. Full if more orders than cal_max_orders (default 3) or more print hours than
 * active printers × cal_hours (default 16 h). The limits are only a hint – due dates can be set anyway.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, getSettings: () => Record<string, any>,
 *   customerNames: Map<number, string>, loadCustomerNames: () => void }} deps
 *   customerNames/loadCustomerNames = customer names from createSales (the same map, not copied)
 */
export function createSalesCalendar({ db, HttpError, getSettings, customerNames, loadCustomerNames }) {
  /** Limits for "too much on one day". @returns {{ max: number, hours: number, printers: number, per_printer: number }} */
  function calendarLimits() {
    const settings = getSettings();
    const printers = Math.max(1, activePrinters(db).length);
    const perDay = Number(settings.cal_hours) || DEFAULT_HOURS_PER_PRINTER;
    return { max: Number(settings.cal_max_orders) || DEFAULT_MAX_ORDERS_PER_DAY, hours: round2(printers * perDay), printers, per_printer: perDay };
  }
  /**
   * Orders with a due date in the period and load per day.
   * @param {string} from first day YYYY-MM-DD
   * @param {string} to last day YYYY-MM-DD
   * @returns {{ from: string, to: string, items: any[], days: Record<string, any>, limits: ReturnType<typeof calendarLimits> }}
   */
  function calendarOf(from, to) {
    loadCustomerNames();
    const limits = calendarLimits();
    const leftSeconds = new Map(db.prepare(`SELECT project_id, SUM(COALESCE(duration_s, 0) * COALESCE(qty, 1)) AS s FROM planned_prints
      WHERE project_id IS NOT NULL AND COALESCE(done, 0) = 0 GROUP BY project_id`).all().map((r) => [r.project_id, r.s]));
    const items = db.prepare('SELECT * FROM projects WHERE due_date >= ? AND due_date <= ? ORDER BY due_date, id').all(from, to).map((p) => ({
      id: p.id, name: p.name, stage: stageOf(p), customer: customerNames.get(p.customer_id) || p.quote_for || null, date: p.due_date,
      hours: round2((leftSeconds.get(p.id) || 0) / SECONDS_PER_HOUR), done: p.stage === 'delivered' || !!p.closed, price: p.price_agreed }));
    const days = {};
    for (const item of items) {
      if (item.done) continue; // picked-up orders no longer load the day
      const day = days[item.date] || (days[item.date] = { count: 0, hours: 0 });
      day.count++; day.hours = round2(day.hours + item.hours);
    }
    for (const day of Object.values(days)) day.full = day.count > limits.max || day.hours > limits.hours;
    return { from, to, items, days, limits };
  }
  /**
   * Next day (at most 60 days ahead) on which the order with its print time would still fit.
   * @param {string} date starting day
   * @param {number} ownHours own print hours
   * @param {any} limits limits
   * @returns {string|null} day
   */
  function nextFreeDay(date, ownHours, limits) {
    const span = calendarOf(date, addDays(date, FREE_DAY_SEARCH_DAYS));
    for (let i = 1; i <= FREE_DAY_SEARCH_DAYS; i++) {
      const day = addDays(date, i);
      const load = span.days[day] || { count: 0, hours: 0 };
      if (load.count + 1 <= limits.max && load.hours + ownHours <= limits.hours) return day;
    }
    return null;
  }
  /**
   * Check when setting a due date: what is already scheduled on that day (without the order itself), would it be too much?
   * @param {string} date day
   * @param {number|null} [projectId] the order whose due date is being set
   * @param {number|null} [wishId] the print wish belonging to it: its open queue entries count too, even if there is no project yet
   * @returns {{ date: string, count: number, hours: number, too_much: boolean, next_free: string|null, limits: ReturnType<typeof calendarLimits>, items: any[] }}
   *   day with too_much and next_free
   */
  function calendarTag(date, projectId = null, wishId = null) {
    const calendar = calendarOf(date, date);
    const others = calendar.items.filter((i) => i.id !== projectId && !i.done);
    // own open print time (the order may currently still be on another day)
    const ownSeconds = projectId || wishId ? Number(db.prepare(`SELECT COALESCE(SUM(COALESCE(duration_s, 0) * COALESCE(qty, 1)), 0) AS s FROM planned_prints
      WHERE (project_id = ? OR wish_id = ?) AND COALESCE(done, 0) = 0`).get(projectId || 0, wishId || 0).s) : 0;
    const own = { hours: round2(ownSeconds / SECONDS_PER_HOUR) };
    const hours = round2(others.reduce((sum, i) => sum + i.hours, 0) + own.hours);
    const count = others.length + 1;
    const tooMuch = count > calendar.limits.max || hours > calendar.limits.hours;
    const next = tooMuch ? nextFreeDay(date, own.hours, calendar.limits) : null;
    return { date, count, hours, too_much: tooMuch, next_free: next, limits: calendar.limits, items: others };
  }
  /**
   * Calendar: verkauf/kalender?from=&to= (at most ~1 year) · verkauf/kalender/tag?date=&project=
   * @param {any} req request
   * @param {string} sub 'tag' or empty
   * @param {URL} url
   * @returns {object} calendar or day
   */
  function calendarResponse(req, sub, url) {
    const isDate = (s) => isRealDate(s);
    if (sub === 'day') {
      const date = url.searchParams.get('date');
      if (!isDate(date)) throw new HttpError(400, 'Datum fehlt');
      const day = calendarTag(date, Number(url.searchParams.get('project')) || null);
      // "view only": as in the month view, without customer and price
      if (restricted(req.me)) day.items = day.items.map((i) => unseenItem(i, req.me));
      return day;
    }
    const from = url.searchParams.get('from'), to = url.searchParams.get('to');
    const spanTooLong = Date.parse(to) - Date.parse(from) > MAX_CALENDAR_SPAN_DAYS * DAY_MS;
    if (!isDate(from) || !isDate(to) || to < from || spanTooLong) throw new HttpError(400, 'Zeitraum ungültig');
    const result = calendarOf(from, to);
    if (restricted(req.me)) result.items = result.items.map((i) => unseenItem(i, req.me));
    return result;
  }
  return { calendarResponse, calendarTag };
}

/**
 * Evaluations for the year: prints per person and the annual list (income and expenses as CSV).
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any>, today: () => string, invoiceMod: any }} deps
 */
function createSalesYear({ db, getSettings, today, invoiceMod }) {
  /**
   * Prints per person in a year (count, grams, costs, hours).
   * @param {string|number} year year
   * @returns {object[]}
   */
  function persons(year) {
    const rows = db.prepare(`SELECT COALESCE(NULLIF(TRIM(person), ''), '(ohne Angabe)') AS person, COUNT(*) AS n,
        COALESCE(SUM(grams), 0) AS g, COALESCE(SUM(cost_total), 0) AS cost,
        COALESCE(SUM(duration_s), 0) AS s FROM prints WHERE date >= ? AND date < ? GROUP BY 1 ORDER BY cost DESC`)
      .all(`${year}-01-01`, `${Number(year) + 1}-01-01`);
    return rows.map((r) => ({ person: r.person, prints: r.n, grams: Math.round(r.g), cost: round2(r.cost), hours: round2(r.s / SECONDS_PER_HOUR) }));
  }
  /** Years in which there are any prints at all (for paging). @returns {number[]} */
  function printYears() {
    return db.prepare("SELECT DISTINCT substr(date, 1, 4) AS y FROM prints WHERE date GLOB '[0-9][0-9][0-9][0-9]-*' ORDER BY y").all().map((r) => Number(r.y));
  }

  // ---------- Annual list ----------
  // Row: [date, kind, category, description, amount, of which VAT?]
  /**
   * Rows of the paid orders without a valid invoice (lib/billing/project-money.js): the year of the payment received; VAT share from the rate
   * of the calculation, the customer or the settings (small business: none).
   * @param {string} year year
   * @param {any} settings settings
   * @returns {any[][]} rows
   */
  function looseProjectRows(year, settings) {
    const customerOf = db.prepare('SELECT name, vat_pct FROM customers WHERE id = ?');
    const marks = marksRead(db);
    return paidWithoutInvoice(db, year).map((project) => {
      const customer = project.customer_id ? customerOf.get(project.customer_id) : null;
      const vat = vatRate(project, settings, customer);
      const tax = vat ? round2(project.amount - netOutGross(project.amount, vat)) : 0;
      const who = project.customer_id ? ` · ${customer?.name || ''}` : '';
      const description = `${project.name}${project.invoice_no ? ` (Rechnung ${project.invoice_no})` : ''}${who}`;
      return sampleLine(marks, 'projects', project.id, [project.income_date, 'Einnahme', 'Projekt', description, project.amount, tax]);
    });
  }
  /** Sales prints without a project (note only, does not count), expenses and purchased spools. @param {string} year @param {any} settings @returns {any[][]} */
  function otherYearRows(year, settings) {
    const margin = Number(settings.default_margin_pct || 0);
    const start = `${year}-01-01`, end = `${Number(year) + 1}-01-01`; // period instead of substr(): uses the date indexes
    const rows = [], marks = marksRead(db);
    for (const print of db.prepare("SELECT * FROM prints WHERE sale = 1 AND project_id IS NULL AND date >= ? AND date < ?").all(start, end)) {
      rows.push(sampleLine(marks, 'prints', print.id, [print.date, 'Hinweis (nicht gezählt)', 'Verkaufs-Druck',
        `${print.name}: geschätzter Verkaufspreis laut Marge; erst mit Projekt/Rechnung eine Einnahme`, round2(sellingPrice(print.cost_total, margin))]));
    }
    for (const expense of db.prepare('SELECT * FROM expenses WHERE date >= ? AND date < ? ORDER BY date').all(start, end)) {
      // Sign as in the cost overview (allCosts): an expense with a minus is a credit note from the supplier and
      // reduces the expenses – with Math.abs it would be counted wrongly twice over (as an expense instead of a refund)
      const price = Number(expense.price || 0);
      const kind = price < 0 ? 'Ausgabe (Gutschrift)' : 'Ausgabe';
      rows.push(sampleLine(marks, 'expenses', expense.id, [expense.date, kind, categoryNow(expense.category), expense.description, -price]));
    }
    const boughtSpools = db.prepare(`SELECT * FROM spools WHERE price > 0 AND substr(purchase_date, 1, 4) = ?
      ORDER BY purchase_date`).all(year);
    for (const spool of boughtSpools) {
      const label = `${spool.manufacturer} ${spool.material} ${spool.color || ''}`.trim() + (spool.shop ? ` (${spool.shop})` : '');
      rows.push(sampleLine(marks, 'spools', spool.id, [spool.purchase_date, 'Ausgabe', 'Filament', label, -Math.abs(spool.price)]));
    }
    return [...rows, ...partYearRows(year)];
  }
  /**
   * Further expenses (lib/billing/bought-items.js): hotends, build plates, maintenance, undistributed shipping.
   * @param {string} year
   * @returns {any[][]}
   */
  function partYearRows(year) {
    const marks = marksRead(db);
    return boughtItems(db, year).map((b) => sampleLine(marks, b.table, b.id, [b.date, 'Ausgabe', b.category, boughtLabel(b), -b.price]));
  }
  /** Description of a bought item in the annual list. @param {import('./bought-items.js').Bought} b @returns {string} */
  function boughtLabel({ table, row }) {
    const shop = row.shop ? ` (${row.shop})` : '';
    if (table === 'hotends') return `${row.name || 'Hotend'} ${germanDecimal(row.size)} mm ${row.nozzle_type || ''}`.replace(/\s+/g, ' ').trim() + shop;
    if (table === 'plates') return [row.name, row.type].filter(Boolean).join(' · ') + shop;
    return table === 'maint_log' ? row.title : `Versand ${row.shop || ''}`.trim();
  }
  /**
   * Annual list: income by payment received (invoice book; orders without an invoice via "paid"), expenses (costs,
   * purchased spools, hotends and build plates, maintenance, undistributed shipping).
   * @param {string|number} year year
   * @returns {string} CSV text
   */
  function yearCsv(year) {
    const yearText = String(year);
    const settings = getSettings();
    const loose = looseProjectRows(yearText, settings);
    const rows = [...invoiceMod.yearRows(yearText), ...loose, ...marketYearRows(db, yearText), ...otherYearRows(yearText, settings)];
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    if (rows.some((row) => row.sample)) rows.push(['', 'Hinweis (nicht gezählt)', 'Beispieldaten', 'Diese Liste enthält Beispieldaten', 0]);
    if (testActive(db)) rows.push(['', 'Hinweis (nicht gezählt)', 'Testmodus', 'Testrechnungen und Testzahlungen stehen nicht in dieser Liste', 0]);
    return yearCsvText(rows, loose.length > 0);
  }
  /** ?year= of a request, otherwise the current year. @param {URL} url @returns {string} */
  const yearAsked = (url) => (/^\d{4}$/.test(url.searchParams.get('year') || '') ? String(url.searchParams.get('year')) : today().slice(0, 4));
  /** Send the annual list as a CSV download (?year=, otherwise the current year). @param {URL} url @param {any} res @returns {void} */
  function sendYearCsv(url, res) {
    const year = yearAsked(url);
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${yearListName(year)}"` });
    res.end(yearCsv(year));
  }
  /** Note for the export page; '' = the list of that year has no such order. @param {string} year @returns {string} */
  const yearHint = (year) => (looseProjectRows(year, getSettings()).length ? YEAR_LOOSE_NOTE : '');
  return { persons, printYears, yearCsv, sendYearCsv, yearHint: (url) => yearHint(yearAsked(url)) };
}

/**
 * Anonymize customers in the database: personal details removed (name → "Anonymisiert <no.>"), clear guest links and free
 * name entries of the orders. Shared by "Anonymize" and the deletion list (lib/db/delete-list.js).
 * @param {import('../core/types.js').Db} db
 * @param {Function} transaction all or nothing (helper from server.js)
 * @param {Record<string, any>} customer customer row with the name to remove
 * @param {number[]} [known] projects noted on the deletion list (the trash entry of a deleted one is gone by then)
 * @returns {{ label: string, projectIds: number[] }}
 */
export function customerAnonymizeDb(db, transaction, customer, known = []) {
  const columns = new Set(db.prepare('PRAGMA table_info(customers)').all().map((col) => col.name));
  const clear = CUST_FIELDS.filter((k) => k !== 'name' && columns.has(k));
  const label = `Anonymisiert ${customer.customer_no || `#${customer.id}`}`;
  const ids = customerProjectIds(db, customer.id, known);
  const projects = db.prepare('SELECT id, name FROM projects WHERE customer_id = ?').all(customer.id);
  const parts = namedParts(customer.name);
  /** Does the text name the customer? @param {unknown} text @returns {boolean} */
  const mentions = (text) => withoutNames(text, parts) !== String(text ?? '');
  transaction(() => {
    customerTracesRemove(db, customer, ids, { mentions, replaced: (text) => withoutNames(text, parts) });
    db.prepare(`UPDATE customers SET name = ?, ${clear.map((k) => `"${k}" = NULL`).join(', ')} WHERE id = ?`).run(label, customer.id);
    // Projects: free texts with names removed (note, "for whom"), customer name replaced in the project name (audit run 8, K8-03)
    for (const p of projects) {
      db.prepare('UPDATE projects SET public_token = NULL, quote_for = NULL, notes = NULL, person = NULL, name = ? WHERE id = ?').run(withoutNames(p.name, parts), p.id);
    }
    // Payment notes on the customer's receipts (free text, often with names); receipts and dunning notices themselves stay – retention duty
    db.prepare('UPDATE payments SET note = NULL WHERE invoice_id IN (SELECT id FROM invoices WHERE customer_id = ?)').run(customer.id);
  });
  return { label, projectIds: projects.map((p) => p.id) };
}

export { withoutNames };
/**
 * GDPR: access request (Art. 15) and anonymizing (Art. 17) of a customer.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: Function, readBody: Function,
 *   getSettings: () => Record<string, any>, transaction: Function, onAnonymized: (no: string, id: number) => void,
 *   beforeAnonymize: (no: string|null, id: number, projects: number[]) => void }} deps beforeAnonymize: onto the deletion list – if it throws, the customer stays
 */
function createSalesDsgvo({ db, HttpError, send, readBody, getSettings, transaction, onAnonymized, beforeAnonymize }) {
  /**
   * Load the customer or 404.
   * @param {number} id customer
   * @returns {any} customer row
   */
  function customerOrThrow(id) {
    const customer = mustExist(db.prepare('SELECT * FROM customers WHERE id = ?').get(id), 'Kunde nicht gefunden');
    return customer;
  }
  /**
   * Access request (Art. 15): master data, projects/orders, receipts with frozen recipient, payments, dunning notices, sent mails,
   * guest links, prints, queue,
   * quote photos, trash and log – readable, without internal calculation (lib/guests/customer-info.js).
   * @param {number} id customer
   * @returns {any} access information
   */
  function dsgvoInfo(id) {
    const customer = customerOrThrow(id);
    const settings = getSettings();
    const projects = db.prepare(`SELECT id, name, stage, closed, created_at, due_date, price_agreed, paid, invoice_no, public_token, notes,
      quote_for, person, handover FROM projects
      WHERE customer_id = ? ORDER BY created_at`).all(id).map((p) => realProject(db, p)); // without what a test did to them
    const receipts = infoReceipts(db, id), projectIds = customerProjectIds(db, id);
    const filledFields = CUST_FIELDS.filter((k) => customer[k] != null && customer[k] !== '').map((k) => [k, customer[k]]);
    return {
      kind: 'Auskunft nach Art. 15 DSGVO', created: new Date().toISOString(), controller: settings.biz_name || '',
      customer: { customer_no: customer.customer_no || null, ...Object.fromEntries(filledFields), customer_type: customerKindName(customer.customer_type),
        vat_pct: customer.vat_pct ?? null, created_at: customer.created_at },
      orders: projects.map((p) => ({ name: p.name, progress: stageOf(p), created_at: p.created_at, due_date: p.due_date || null, price: p.price_agreed ?? null,
        paid: !!p.paid, invoice: p.invoice_no || null, guest_link: !!p.public_token, note: p.notes || null,
        quote_for: p.quote_for || null, person: p.person || null, handover: p.handover || null })),
      receipts, payments: infoPayments(db, id), dunnings: infoDunnings(db, id), mails: infoMails(db, customersAddresses(customer, receipts)),
      ...infoWork(db, projectIds), ...infoTraces(db, customer, projectIds),
      notice: 'Rechnungen und Gutschriften müssen in der Regel 8 Jahre aufbewahrt werden (§ 147 AO, § 14b UStG) '
        + 'und werden deshalb beim Anonymisieren nicht gelöscht. Verschickte Mails stehen hier nur, solange das Protokoll sie noch enthält. '
        + 'Nicht durchsucht sind Angaben, die die Werkstatt selbst an anderer Stelle unter dem Namen eingetippt hat, zum Beispiel bei einer verliehenen Rolle '
        + 'oder auf dem Einkaufszettel. Die Werkstatt findet sie unter Einstellungen › Drucken für andere bei „Datenschutz: Namen in Freitexten“.',
    };
  }
  /**
   * Anonymizing (Art. 17): personal details removed, orders stay without names, receipts stay unchanged (retention duty).
   * @param {number} id customer
   * @param {any} body { confirm: 'ANONYMISIEREN' }
   * @param {any} me logged-in user
   * @returns {object} result
   */
  function anonymize(id, body, me) {
    const customer = customerOrThrow(id);
    if (String(body.confirm || '').trim().toUpperCase() !== ANONYMIZE_WORD) throw new HttpError(400, `Zur Bestätigung ${ANONYMIZE_WORD} eintippen`);
    beforeAnonymize(customer.customer_no ? String(customer.customer_no) : null, id, customerProjectIds(db, id)); // first note it (lib/db/delete-list.js), then anonymize
    const { label, projectIds } = customerAnonymizeDb(db, transaction, customer);
    const kept = db.prepare('SELECT COUNT(*) AS n FROM invoices WHERE customer_id = ?').get(id).n;
    console.log(`DSGVO: Kunde ${customer.customer_no || customer.id} anonymisiert (durch „${me.name}“)`);
    // Also clean copies outside the database (customer data snapshots in the receipt archive) – errors there must not
    // prevent the anonymizing (the archive remembers it as "pending")
    try { onAnonymized(String(customer.customer_no || ''), id); } catch (e) { console.error('Nach dem Anonymisieren:', errorText(e)); }
    return { ok: true, name: label, projects: projectIds.length, invoices_kept: kept };
  }
  /**
   * GDPR: access request (everything stored about a customer, as a file) and anonymizing – admin only.
   * @param {string} customerId customer ID from the URL
   * @param {string} method HTTP method
   * @param {any} req
   * @param {any} res
   * @returns {Promise<boolean>} handled?
   */
  async function handleDsgvo(customerId, method, req, res) {
    if (!req.me || req.me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    if (method === 'GET') {
      const report = dsgvoInfo(Number(customerId));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': attachmentHeader(`auskunft-kunde-${report.customer.customer_no || customerId}.json`) });
      res.end(JSON.stringify(report, null, 2));
      return true;
    }
    if (method === 'POST') { send(res, 200, anonymize(Number(customerId), await readBody(req), req.me)); return true; }
    return false;
  }
  return { handleDsgvo };
}

/**
 * Prepare the cards of the sales board and the customer list.
 * Returns: salesBoard, customers.
 * @param {{ boardProgress: () => (projectId: number) => any, customerNames: any, loadCustomerNames: any, today: () => string, db: import('../core/types.js').Db,
 *   getSettings: () => Record<string, any>, invoiceMod: any, slipCounts: () => Map<number, any> }} deps what is needed from the main part
 */
function createBoardCards(deps) {
  const { boardProgress, customerNames, loadCustomerNames, today, db, getSettings, invoiceMod, slipCounts } = deps;
  // ---------- Board ----------
  /**
   * Card of a project on the board.
   * @param {any} project project row
   * @param {{ costs: Map<number, number>, planned: Set<number>, progressOf: (projectId: number) => any, withdrawn: Set<number>, today: string,
   *   book: ReturnType<typeof projectBook>, maps: any, slips: Map<number, any> }} ctx data loaded beforehand
   * @returns {object} card
   */
  function boardCard(project, ctx) {
    const stage = stageOf(project);
    const open = DONE.has(stage) ? openOf(project, ctx) : 0;
    // Progress (queue per project) only for open projects – for closed ones it is irrelevant, and with
    // years of projects the calculation per project would otherwise cost seconds
    const progress = !project.closed && ctx.planned.has(project.id) ? ctx.progressOf(project.id) : null;
    // Date for done ones: invoice, otherwise due date, otherwise creation
    const date = project.invoice_date || project.due_date || String(project.created_at || '').slice(0, 10);
    return { id: project.id, name: project.name, stage, customer_id: project.customer_id,
      customer: customerNames.get(project.customer_id) || project.quote_for || null,
      price: agreedPrice(project), paid: !!project.paid, due_date: project.due_date, date, closed: !!project.closed,
      cost: round2(ctx.costs.get(project.id) || 0), progress, slip: ctx.slips.get(project.id) || null,
      link: !!project.public_token, invoice_no: project.invoice_no,
      overdue: !DONE.has(stage) && !!project.due_date && project.due_date < ctx.today, show_board: project.show_board ?? null,
      wish_withdrawn: ctx.withdrawn.has(project.id), open };
  }
  /**
   * What is still to be paid: with a valid invoice its open rest, without one what project-money.js says (nothing when ticked as paid).
   * @param {any} project project row
   * @param {{ book: ReturnType<typeof projectBook>, maps: any }} ctx
   * @returns {number}
   */
  function openOf(project, ctx) {
    const invoice = ctx.book.valid.get(project.id);
    if (invoice) return invoiceMod.status(invoice, ctx.maps).open;
    return project.paid ? 0 : openAmount(project, ctx.book);
  }
  /**
   * Board.
   * @param {string} [full] stage whose column is to be delivered completely ("show all"), or 'all'
   * @returns {object}
   */
  function salesBoard(full = '') {
    loadCustomerNames();
    const todayYmd = today();
    const since = addDays(todayYmd, -RECENT_DAYS);
    // Costs of all projects in one query (instead of one per project)
    const costs = new Map(db.prepare(`SELECT project_id, SUM(cost_total) AS c FROM prints
      WHERE project_id IS NOT NULL GROUP BY project_id`).all().map((r) => [r.project_id, r.c]));
    for (const [id, stock] of projectStock(db, getSettings())) costs.set(id, (Number(costs.get(id)) || 0) + stock.cost);
    // only projects with entries in the queue have a progress
    const planned = new Set(db.prepare('SELECT DISTINCT project_id FROM planned_prints WHERE project_id IS NOT NULL').all().map((r) => r.project_id));
    const ctx = { costs, planned, progressOf: boardProgress(), withdrawn: withdrawnProjects(db), today: todayYmd, book: projectBook(db, 'all'), maps: invoiceMod.loadMaps(),
      slips: slipCounts() };
    const cards = db.prepare('SELECT * FROM projects').all().filter(boardFilter(getSettings())).map((p) => boardCard(p, ctx));
    const projects = STAGES.flatMap(([stage]) => columnCards(cards, stage, full, since));
    return { projects, sums: columnSums(cards), recent_days: RECENT_DAYS };
  }

  // ---------- Customers ----------
  /**
   * Customers with projects, receipts, revenue and open amount.
   * @param {number} [onlyId] only this customer (0 = all)
   * @returns {object[]}
   */
  function customers(onlyId = 0) {
    const list = db.prepare(`SELECT * FROM customers ${onlyId ? 'WHERE id = ?' : ''} ORDER BY sortkey(name), id`).all(...(onlyId ? [onlyId] : []));
    // test invoices count here as long as the test runs, so a project with one is not counted a second time
    const projectMoney = projectBook(db, 'all');
    // Load payments and corrections once, fetch projects and receipts once and distribute them per customer (instead of queries per customer)
    const maps = invoiceMod.loadMaps(), reads = listScope(db);
    const projectsBy = groupBy(db.prepare(`SELECT id, name, stage, price_agreed, paid, closed, created_at, invoice_no, customer_id FROM projects
      WHERE customer_id IS NOT NULL ORDER BY created_at DESC`).all(), (p) => p.customer_id);
    const invoicesBy = groupBy(db.prepare(`SELECT ${STATUS_COLUMNS.join(', ')}, no, date, customer_id FROM invoices
      WHERE customer_id IS NOT NULL ORDER BY id DESC`).all(), (r) => r.customer_id);
    /** Sum over projects without a valid invoice. @param {any[]} projects @param {typeof looseAmount} amount */
    const sumLoose = (projects, amount) => projects.reduce((sum, p) => sum + amount(p, projectMoney), 0);
    return list.map((customer) => {
      const projects = projectsBy.get(customer.id) || [];
      // with a valid invoice: from the invoice book (payments); without one: via the "paid" checkbox on the project
      const book = invoiceMod.customerSums(customer.id, maps, reads);
      // keep_fees is read for the status only, the card does not get it
      const invoices = (invoicesBy.get(customer.id) || []).map(({ keep_fees, ...r }) => ({ ...r, ...invoiceMod.status({ ...r, keep_fees }, maps) }));
      return { ...customer, projects, invoices, overdue: book.overdue,
        revenue: round2(book.paid + sumLoose(projects.filter((p) => p.paid), looseAmount)),
        open: round2(book.open + sumLoose(projects.filter((p) => !p.paid), openAmount)) };
    });
  }

  return { salesBoard, customers };
}

/**
 * Without a way to report (tests): nothing is sent.
 * @param {string} _type
 * @param {string} _key
 * @param {Record<string, any>} _msg
 */
const NO_NOTIFY = (_type, _key, _msg) => {};
/**
 * Without the switches (tests): every function is off.
 * @param {string} _key
 * @returns {boolean}
 */
const NO_FEATURE = (_key) => false;

/**
 * Sales module.
 * Parts: createSalesCalendar (due dates per day), createSalesYear (prints per person, annual list), createSalesDsgvo
 * (access request, anonymizing); the board, customers, guest link and the routes stay here.
 * @param {object} deps  { db, HttpError, send, readBody, getSettings, plannedProgress, progressByProject, today, invoiceMod, transaction, onAnonymized }
 *   onAnonymized(customer number): after anonymizing – the receipt archive removes the customer from its customer data snapshots
 * @returns {Record<string, any>} routes and helpers (see the return value at the end)
 */
export function createSales({ db, HttpError, send, readBody, getSettings, plannedProgress, progressByProject, today, invoiceMod, transaction,
  onAnonymized = (/** @type {string} */ _no, /** @type {number} */ _id) => {}, beforeAnonymize = (/** @type {string|null} */ _no,
    /** @type {number} */ _id) => {}, slipCounts = () => new Map(), notify = NO_NOTIFY, featOn = NO_FEATURE }) {
  /** @type {Map<number, string>} customer names (id → name); shared by board and calendar */
  const customerNames = new Map();
  /** Reload customer names (id → name), for board and calendar. @returns {void} */
  const loadCustomerNames = () => {
    customerNames.clear();
    for (const customer of db.prepare('SELECT id, name FROM customers').all()) customerNames.set(customer.id, customer.name);
  };
  /** Progress from the queue; errors in it must not prevent the board and guest link. @param {number} projectId @returns {any} */
  const progressOrNull = (projectId) => { try { return plannedProgress(projectId); } catch { return null; } };
  const { calendarResponse } = createSalesCalendar({ db, HttpError, getSettings, customerNames, loadCustomerNames });
  const { persons, printYears, yearCsv, sendYearCsv, yearHint } = createSalesYear({ db, getSettings, today, invoiceMod });
  const { handleDsgvo } = createSalesDsgvo({ db, HttpError, send, readBody, getSettings, transaction, onAnonymized, beforeAnonymize });
  // Find names in free texts so that the data protection access request shows all places with the name (K8-04)
  const names = createNameSearch({ db, HttpError, transaction, readBody, send });

  /**
   * The same for all projects of the board at once. An error must not prevent the board: then the card has no progress.
   * @returns {(projectId: number) => any}
   */
  function boardProgress() {
    let of = null;
    try { of = progressByProject(); } catch { /* every card without progress */ }
    /** Progress of one project. @param {number} id */
    const progress = (id) => {
      try { return of ? of(id) : null; } catch { return null; /* broken entries of this project only */ }
    };
    return progress;
  }
  const { salesBoard, customers } = createBoardCards({ boardProgress, customerNames, loadCustomerNames, today, db, getSettings, invoiceMod, slipCounts });

  /**
   * GET sales/customers: without parameters all customers in full; ?id= only this one (as a list); ?limit= one page
   * ({ items, total, … }) with slim rows, searched (q) by name, number, city, e-mail and contact person.
   * @param {URL} url
   * @returns {object[] | { items: object[], total: number, offset: number, limit: number }}
   */
  function customersRoute(url) {
    const searchParams = url.searchParams;
    if (searchParams.has('id')) return customers(Math.max(0, Math.floor(Number(searchParams.get('id')))) || -1);
    const page = pageParams(searchParams);
    if (!page) return customers();
    const match = queryMatcher(page.q);
    const found = pageOf(customers().filter((c) => match(c.name, c.customer_no, c.city, c.email, c.contact_person)), page);
    return { ...found, items: found.items.map(slimCustomer) };
  }

  /** The offer as it would be written now, without the note of the workshop. @param {number} id */
  const offerOf = (id) => invoiceMod.offer(id, {}, false);
  const offers = createOfferRelease({ db, HttpError, today, notify, offerOf });
  const offerRoutes = createOfferRoutes({ db, HttpError, send, readBody, transaction, offers, /** Guest link of a released offer. */ link: (id) => link(id, true) });

  /**
   * Create a guest link (an existing key stays) or delete it.
   * @param {number} id project
   * @param {boolean} on create?
   * @returns {{ token: string|null }}
   */
  function link(id, on) {
    const project = mustExist(db.prepare('SELECT * FROM projects WHERE id = ?').get(id), 'Projekt nicht gefunden');
    const token = on ? (project.public_token || crypto.randomBytes(GUEST_TOKEN_BYTES).toString('base64url')) : null;
    db.prepare('UPDATE projects SET public_token = ? WHERE id = ?').run(token, id);
    return { token };
  }

  /** The project a key opens; closed projects are no longer public (the link stays stored in case they are reopened). @param {string} token */
  function projectOfKey(token) {
    if (!GUEST_TOKEN_RE.test(String(token || ''))) return null;
    const project = db.prepare('SELECT * FROM projects WHERE public_token = ?').get(token);
    return project && !project.closed ? project : null;
  }
  /** Released offer for the status page, only with „Angebot per Link annehmen“ on. @param {Record<string, any>} project */
  const offerShown = (project) => (featOn('offer_accept') && featOn('invoicing') ? offers.publicOffer(project) : null);
  /**
   * Public (guest link): only the bare minimum, no costs, no customer; a price only with a released offer.
   * @param {string} token key
   * @returns {object|null}
   */
  function publicView(token) {
    const project = projectOfKey(token);
    if (!project) return null;
    const progress = progressOrNull(project.id);
    const settings = getSettings();
    // "Only for me" / "For friends and acquaintances": open → printed → handed over; "I sell": the board columns as before
    const state = usageKindOut(settings) === 'selling' ? { stage: stageOf(project), stages: STAGES } : progressFrom(project);
    const offer = offerShown(project);
    // whoever reads an offer is past the request, even if the card on the board was not moved
    if (offer && state.stage === 'request') state.stage = 'quote';
    return { name: project.name, ...state, due_date: project.due_date || null,
      progress: progress ? { ready: progress.ready, total: progress.total } : null, from: settings.biz_name || 'Layerholm', updated: today(),
      offer };
  }
  /** The customer's answer to the offer; null = the key opens nothing. @param {string} token @param {Record<string, any>} body */
  function publicAnswer(token, body) {
    const project = projectOfKey(token);
    if (!project || !featOn('offer_accept') || !featOn('invoicing')) return null;
    offers.answer(project, body);
    return publicView(token);
  }
  // ---------- Routes ----------
  /**
   * Board for the response; "View only": stage and due date yes, customer, price, paid and invoice number no.
   * @param {any} req
   * @param {URL} url
   * @returns {object}
   */
  function boardResponse(req, url) {
    const people = peopleHidden(req.me), money = purchaseHidden(req.me);
    const full = url.searchParams.get('full') || '';
    const board = salesBoard(STAGES.some(([k]) => k === full) || full === 'all' ? full : '');
    const hidden = { ...(people && { customer_id: null, customer: null, link: false, invoice_no: null }),
      ...(money && { price: null, paid: false, cost: null, invoice_no: null, open: 0 }) };
    const projects = board.projects.map((p) => (people || money ? { ...p, ...hidden } : p));
    const sums = money ? Object.fromEntries(Object.entries(board.sums).map(([k, s]) => [k, { n: s.n, value: 0, open: 0 }])) : board.sums;
    return { stages: stagesShown(getSettings()), projects, sums, recent_days: board.recent_days, limited: people || money };
  }
  /**
   * Routes under /api/sales/<action>/<sub>.
   * @param {string} action first path part
   * @param {string} sub second path part (ID or subpage)
   * @param {string} method HTTP method
   * @param {URL} url
   * @param {any} req
   * @param {any} res
   * @returns {Promise<boolean>} true if handled
   */
  async function handle(action, sub, method, url, req, res) {
    if (method === 'GET' && action === 'board') { send(res, 200, boardResponse(req, url)); return true; }
    if (method === 'GET' && action === 'customers') { send(res, 200, customersRoute(url)); return true; }
    if (method === 'GET' && action === 'calendar') { send(res, 200, calendarResponse(req, sub, url)); return true; }
    if (action === 'gdpr' && sub && await handleDsgvo(sub, method, req, res)) return true;
    if (action === 'names' && !sub && await names.handle(method, url, req, res)) return true;
    if (await offerRoutes(action, sub, method, req, res)) return true;
    if (action === 'link' && sub && (method === 'POST' || method === 'DELETE')) { send(res, 200, link(Number(sub), method === 'POST')); return true; }
    if (method === 'GET' && action === 'people' && sub === 'years') { send(res, 200, printYears()); return true; }
    if (method === 'GET' && action === 'people') { send(res, 200, persons(url.searchParams.get('year') || today().slice(0, 4))); return true; }
    if (method === 'GET' && action === 'year.csv') { sendYearCsv(url, res); return true; }
    if (method === 'GET' && action === 'year-hint') { send(res, 200, { hint: yearHint(url) }); return true; }
    return false;
  }
  return { handle, publicView, publicAnswer, salesBoard, customers, yearCsv };
}
