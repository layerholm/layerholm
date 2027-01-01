// Monthly report (function "monthly_report"): figures of a month – prints, filament, costs, purchases, income, stock.
//   GET  comfort/report?month=YYYY-MM    → figures + text of the report (preview in the app)
//   POST comfort/report?month=YYYY-MM    → send now (Telegram, ntfy or e-mail)
// Automatically, the report on the previous month is sent once on the 1st of a month from 9 am (German time)
// (notification type "report"; the key "report:YYYY-MM" prevents duplicate sending).
import { escHtml, formatEuro, errorText, plural, round2 } from '../util/util.js';
import { zonedNow, previousMonth } from '../util/local-time.js';
import { paidWithoutInvoice } from './project-money.js';
import { boughtItems } from './bought-items.js';
import { marketsBooked } from '../inventory/market.js';
import { lostSql, spoolFacts } from '../inventory/spool-facts.js';
import { markedSql, openOutcomeSql, succeededSql } from '../db/open-print.js';

const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const SECONDS_PER_HOUR = 3600;
// Send at the earliest at this hour (German time) on the 1st of the month – not in the middle of the night
const SHIPPING_AB_HOUR = 9;
// how often to check whether the report is due
const CHECK_INTERVAL_MS = 30 * 60000;

/** Format a number the German way (thousands dot, comma). @param {unknown} value @param {number} [decimals] @returns {string} */
const number = (value, decimals = 0) => Number(value || 0).toLocaleString('de-DE', {
  minimumFractionDigits: decimals, maximumFractionDigits: decimals,
});

/** Hours as shown with their noun. @param {string} shown formatted number */
const hoursText = (shown) => `${shown} ${shown === '1' ? 'Stunde' : 'Stunden'}`;

/**
 * Monthly report: calculation, sending as a notification and the route comfort/report.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   notify: Function, featOn: (key: string) => boolean }} deps
 * @returns {{ handleReport: (req: any, res: any, method: string, url: URL) => Promise<boolean> }}
 */
export function createMonthlyReport({ db, HttpError, send, notify, featOn }) {
  /**
   * Income by payment receipt, the same as the annual list: payments for invoices minus refunds plus the paid orders without an invoice.
   * @param {string} month "YYYY-MM"
   * @returns {{ n: number, loose: number, markets: number, v: number }|null} n invoices, loose orders without an invoice, closed markets,
   *   v sum – null if invoices, board and markets give nothing to count
   */
  function monthIncome(month) {
    const markets = marketsBooked(db, month), orders = featOn('invoicing') || featOn('board');
    if (!orders && !markets.length) return null;
    const book = orders ? invoiceIncome(`${month}%`) : null, loose = orders ? paidWithoutInvoice(db, month) : [];
    const stalls = markets.reduce((sum, m) => sum + Number(m.income_amount), 0);
    return { n: Number(book?.n) || 0, loose: loose.length, markets: markets.length,
      v: round2(loose.reduce((sum, p) => sum + p.amount, (Number(book?.v) || 0) + stalls)) };
  }
  /** Payments on invoices of a month minus refunds. @param {string} like month pattern "YYYY-MM%" @returns {Record<string, any>|null} */
  function invoiceIncome(like) {
    try {
      return db.prepare(`SELECT SUM(type = 'invoice' AND ABS(v) >= 0.005) AS n, SUM(CASE WHEN type = 'invoice' THEN v ELSE -v END) AS v
          FROM (SELECT i.type, SUM(p.amount) AS v FROM payments p JOIN invoices i ON i.id = p.invoice_id
            WHERE p.date LIKE ? AND i.is_test IS NOT 1 GROUP BY i.id)`).get(like) ?? null;
    } catch { return null; /* this database has no invoice tables */ }
  }
  /** Line about the money that came in ("" without any). @param {ReturnType<typeof monthIncome>} income @returns {string} */
  function incomeLine(income) {
    if (!income || !income.v) return '';
    const parts = [income.n ? `${number(income.n)} ${plural(income.n, 'Rechnung', 'Rechnungen')}` : '',
      income.loose ? `${number(income.loose)} ${plural(income.loose, 'Projekt', 'Projekte')} ohne Rechnung` : '',
      income.markets ? `${number(income.markets)} ${plural(income.markets, 'Markt', 'Märkte')}` : ''].filter(Boolean);
    return `💰 Zahlungseingänge ${formatEuro(income.v)} (${parts.join(', ')})`;
  }

  /**
   * „Sonstige Ausgaben“ of a month: the sources of the annual list without the filament, which has its own line.
   * @param {string} like month pattern "YYYY-MM%"
   * @returns {{ v: number, n: number }}
   */
  function otherSpending(like) {
    const listed = db.prepare('SELECT price FROM expenses WHERE date LIKE ?').all(like).map((e) => Number(e.price || 0));
    const all = [...listed, ...boughtItems(db, like.slice(0, -1)).map((b) => b.price)];
    return { v: round2(all.reduce((sum, price) => sum + price, 0)), n: all.length };
  }

  /**
   * Raw figures of a month from the database.
   * @param {string} like month pattern "YYYY-MM%"
   * @returns {Record<string, any>} prints, materials, top, expenses, bought, emptied, income, stock
   */
  function monthFigures(like) {
    spoolFacts(db);
    return {
      prints: db.prepare(`SELECT COUNT(*) AS n, SUM(${succeededSql('prints')}) AS ok, SUM(${openOutcomeSql('prints')}) AS unrated, SUM(${markedSql('prints')}) AS marked,
        SUM(duration_s) AS s, SUM(grams) AS g, SUM(cost_total) AS cost
        FROM prints WHERE date LIKE ?`).get(like),
      materials: db.prepare(`SELECT COALESCE(s.material, 'ohne Rolle') AS mat, SUM(i.grams) AS g FROM print_items i JOIN prints p ON p.id = i.print_id
      LEFT JOIN spool_facts s ON s.id = i.spool_id WHERE p.date LIKE ? GROUP BY mat ORDER BY g DESC LIMIT 4`).all(like),
      top: db.prepare('SELECT name, COUNT(*) AS n FROM prints WHERE date LIKE ? GROUP BY name ORDER BY n DESC, name LIMIT 3').all(like),
      expenses: otherSpending(like),
      // samples are no stock: they count in no number of spools, their price still counts as money spent
      bought: db.prepare('SELECT SUM(COALESCE(is_sample, 0) = 0) AS n, SUM(price) AS v FROM spools WHERE purchase_date LIKE ?').get(like),
      emptied: db.prepare(`SELECT COUNT(*) AS n FROM spools WHERE emptied_at LIKE ? AND COALESCE(is_sample, 0) = 0 AND NOT ${lostSql()}`).get(like).n,
      income: monthIncome(like.slice(0, -1)),
      stock: db.prepare("SELECT COUNT(*) AS n FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0").get().n,
    };
  }

  /** Line about the prints of the month (count, failed prints, hours). @param {{ n: number, ok: number, unrated: number, marked?: number, s: number }} prints */
  function printsLine(prints) {
    if (!prints.n) return '🖨 Keine Drucke in diesem Monat';
    const open = prints.unrated || 0, failed = (prints.n || 0) - (prints.ok || 0) - open - (prints.marked || 0);
    const parts = [failed ? `${number(failed)} ${plural(failed, 'Fehldruck', 'Fehldrucke')}` : '', open ? `${number(open)} noch nicht bewertet` : ''].filter(Boolean);
    const failedText = parts.length ? ` (${parts.join(', ')})` : ', alle gelungen';
    return `🖨 <b>${number(prints.n)} ${plural(prints.n, 'Druck', 'Drucke')}</b>${failedText}, ${hoursText(number((prints.s || 0) / SECONDS_PER_HOUR, 1))}`;
  }

  /**
   * Lines of the report (HTML for Telegram; empty lines are dropped).
   * @param {Record<string, any>} figures result of monthFigures
   * @returns {string[]}
   */
  function reportLines({ prints, materials, top, expenses, bought, emptied, income, stock }) {
    const materialText = materials.length ? `: ${materials.map((m) => `${escHtml(m.mat)} ${number(m.g)} g`).join(', ')}` : '';
    return [
      printsLine(prints),
      prints.g ? `🧵 ${number(prints.g)} g Filament${materialText}` : '',
      prints.cost ? `💶 Druckkosten ${formatEuro(prints.cost)}` : '',
      top.length && prints.n ? `⭐ Am häufigsten: ${top.map((t) => `${escHtml(t.name)} (${t.n}×)`).join(', ')}` : '',
      bought.n ? `📦 ${number(bought.n)} ${plural(bought.n, 'Rolle', 'Rollen')} gekauft für ${formatEuro(bought.v)}` : '',
      emptied ? `🗑 ${number(emptied)} ${plural(emptied, 'Rolle', 'Rollen')} leer gedruckt` : '',
      expenses.n && featOn('costs') ? `🧾 Sonstige Ausgaben ${formatEuro(expenses.v)} (${number(expenses.n)} Posten)` : '',
      incomeLine(income),
      `🏬 Im Lager: ${number(stock)} ${plural(stock, 'Rolle', 'Rollen')}`,
    ].filter(Boolean);
  }

  /**
   * Monthly report (prints, filament, costs, purchases, income, stock).
   * @param {string} month "YYYY-MM"
   * @returns {{ month: string, title: string, html: string, text: string, data: object }}
   */
  function report(month) {
    if (!/^\d{4}-\d{2}$/.test(month || '')) throw new HttpError(400, 'Monat als JJJJ-MM');
    const figures = monthFigures(`${month}%`);
    const { prints, materials, top, expenses, bought, emptied, income, stock } = figures;
    const [year, monthNumber] = month.split('-').map(Number);
    const lines = reportLines(figures);
    return { month, title: `📊 Dein ${MONTH_NAMES[monthNumber - 1]} ${year}`, html: lines.join('\n'), text: lines.join('\n').replace(/<[^<>]+>/g, ''),
      data: { prints: prints.n || 0, ok: prints.ok || 0, hours: (prints.s || 0) / SECONDS_PER_HOUR, grams: prints.g || 0, cost: prints.cost || 0,
        materials, top, bought, emptied, expenses, income, stock } };
  }

  /**
   * Send the report as a notification.
   * @param {string} month "YYYY-MM"
   * @param {boolean} manual true = triggered by hand (without key, so it may go out several times)
   * @returns {Promise<any>} result of notify (false = not sent)
   */
  async function sendReport(month, manual) {
    const built = report(month);
    return notify('report', manual ? null : `report:${month}`, { title: built.title, html: built.html, text: built.text, hash: '#analysis' });
  }

  setInterval(() => {
    if (!featOn('monthly_report')) return;
    const now = zonedNow();
    if (now.day !== 1 || now.hour < SHIPPING_AB_HOUR) return;
    sendReport(previousMonth(), false).catch((e) => console.error('Monatsbericht:', errorText(e)));
  }, CHECK_INTERVAL_MS).unref();

  /**
   * GET/POST comfort/report.
   * @param {any} req request
   * @param {any} res response
   * @param {string} method HTTP method
   * @param {URL} url address with ?month=
   * @returns {Promise<boolean>} true if answered
   */
  async function handleReport(req, res, method, url) {
    if (!featOn('monthly_report')) throw new HttpError(403, 'Monatsbericht ist unter Einstellungen › Funktionen abgeschaltet');
    const month = url.searchParams.get('month') || previousMonth();
    if (method === 'GET') { send(res, 200, report(month)); return true; }
    if (method !== 'POST') return false;
    const sent = await sendReport(month, true);
    if (!sent) throw new HttpError(400, 'Nicht gesendet: Benachrichtigungen (Telegram, ntfy oder E-Mail) einrichten und die Art „Monatsbericht“ anlassen');
    send(res, 200, { ok: true });
    return true;
  }

  return { handleReport };
}
