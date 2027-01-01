// Dunning (function 'dunning'): write to open, overdue invoices – payment reminder, 1st and 2nd reminder.
// Configurable per level: after how many days past the due date (or past the previous level) it becomes due, and which
// dunning fee is added. Every reminder is saved (when, which level, open amount, new deadline) and can be downloaded
// as PDF or sent by email (lib/mail/routes-mail.js, mail/beleg with dunning_id).
//   GET  invoices/reminder-list        overdue invoices with last and suggested level
//   GET  invoices/reminders/<invoice>  reminders of one invoice
//   GET  invoices/reminders?level&status&year&q  all sent reminders, filtered (lib/billing/dunning-list.js)
//   POST invoices/<invoice>/reminder   new reminder { level, fee, text, pay_days }
//   GET  invoices/reminder/<id>/pdf    reminder as PDF
// Why no default interest: the calculation depends on the customer (consumer/business) and on the base interest rate –
// better a fixed, self-configured dunning fee; interest can be mentioned in the text.
// Data is stored in the table 'dunnings'; settings dun_days, dun_fees, dun_pay_days, dun_flat_fee (names stay,
// because the database and backups know them that way). How high the fee per level may be (first level free, private customer
// at most 5 € in total – clubs likewise –, company/authority flat rate once per invoice up to 40 €) is calculated by lib/billing/dunning-fees.js.
import { receiptPdf } from '../pdf/receipt-pdf.js';
import { fileMark } from '../db/sample-marks.js';
import { round2, parseAmount, attachmentHeader, formatEuro } from '../util/util.js';
import { createDunningList } from './dunning-list.js';
import { customerKindFrom, feeFrame, flatRateOut } from './dunning-fees.js';
import { mustExist, mustHaveRow } from '../http/http-error.js';
import { strictNumber } from '../core/input-values.js';
import { addDays, MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { DUPLICATE_SECONDS, HALF_CENT } from './invoice-basics.js';
import { cutText } from '../../shared/cut-text.js';

const DUNNING_LEVELS = [
  { level: 1, title: 'Zahlungserinnerung' },
  { level: 2, title: '1. Mahnung' },
  { level: 3, title: '2. Mahnung' },
];
const MAX_DUNNING_LEVEL = DUNNING_LEVELS.length;
// Defaults while nothing is set in the settings: days after the due date (level 1) or after the previous level
const DEFAULT_WAIT_DAYS = [7, 14, 14];
// Private customers: actual costs only (postage, paper); the first level is always free (lib/billing/dunning-fees.js)
const DEFAULT_FEES = [0, 2, 2];
const DEFAULT_PAY_DAYS = 10; // new payment deadline counted from the dunning date
const MAX_PAY_DAYS = 60;
const MAX_TEXT_CHARS = 3000;

/** Letter text per dunning level; '{frist}' is replaced by the new payment deadline */
const DEFAULT_TEXTS = {
  1: 'sicher ist es Ihrer Aufmerksamkeit entgangen: Für die unten genannte Rechnung konnten wir noch keinen Zahlungseingang feststellen. '
    + 'Bitte überweisen Sie den offenen Betrag bis zum {frist}. '
    + 'Sollte sich Ihre Zahlung mit diesem Schreiben überschnitten haben, betrachten Sie es bitte als gegenstandslos.',
  2: 'leider ist der unten genannte Betrag trotz unserer Zahlungserinnerung noch offen. Bitte überweisen Sie ihn bis zum {frist}.',
  3: 'trotz Erinnerung und Mahnung ist der unten genannte Betrag weiterhin offen. Wir bitten Sie dringend, ihn bis zum {frist} zu begleichen. '
    + 'Danach behalten wir uns weitere Schritte vor.',
};

/**
 * Returns whole days from fromYmd to toYmd.
 * @param {string} fromYmd
 * @param {string} toYmd
 * @returns {number} whole days from fromYmd to toYmd
 */
const daysBetween = (fromYmd, toYmd) => Math.round((Date.parse(`${toYmd}T12:00:00Z`) - Date.parse(`${fromYmd}T12:00:00Z`)) / DAY_MS);
/**
 * Returns 'TT.MM.JJJJ' (German date format).
 * @param {string} ymd 'JJJJ-MM-TT' (ISO date)
 * @returns {string} 'TT.MM.JJJJ' (German date format)
 */
const dateDe = (ymd) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}`;
/**
 * Name of a dunning level.
 * @param {number} level Dunning level 1–3
 * @returns {string}
 */
const levelTitle = (level) => DUNNING_LEVELS[level - 1].title;
/**
 * Double-click guard for reminders without a level (audit run 9, F9c-10): without `level`, create simply took the next level –
 * two quick requests produced the 1st and 2nd reminder on the same day. With a level, the 409 check on the next level already applies.
 * @param {import('../core/types.js').Db} db
 * @param {number} invoiceId Invoice
 * @param {unknown} level Level from the request
 * @returns {boolean} true if a reminder for this invoice was created just now and no level is given
 */
function justDunned(db, invoiceId, level) {
  if (level !== undefined && level !== '') return false;
  return Boolean(db.prepare(`SELECT 1 FROM dunnings WHERE invoice_id = ? AND created_at >= datetime('now', '-${DUPLICATE_SECONDS} seconds')`).get(invoiceId));
}
/**
 * Settings: list of three numbers; invalid entries fall back to the default.
 * @param {unknown} value saved list
 * @param {number[]} fallback Defaults
 * @returns {number[]}
 */
function numberList(value, fallback) {
  const list = Array.isArray(value) ? value : [];
  return fallback.map((def, i) => (Number.isFinite(Number(list[i])) && Number(list[i]) >= 0 ? Number(list[i]) : def));
}

/**
 * @typedef {object} DunningSettings
 * @property {number[]} waitDays Days until the respective level
 * @property {number[]} fees Dunning fee per level
 * @property {number} payDays new payment deadline in days
 * @property {number} flat_fee Flat rate for company/authority (at most 40 €)
 */

/** Invoices that may be due; test invoices at once, so the reminders can be tried out. */
const DUE_INVOICES = `SELECT * FROM invoices WHERE type = 'invoice' AND cancelled_by IS NULL AND (due_date < ? OR is_test = 1)
  ORDER BY due_date`;

/**
 * The invoices whose next reminder is due, only what „Wartet auf dich“ says about them; a fixed number of reads however many invoices there are.
 * @param {object} ctx
 * @param {any} ctx.db
 * @param {string} ctx.day today
 * @param {any} ctx.cfg waiting times of the levels
 * @param {any} ctx.invoiceMod
 * @param {(invoice: any, state: any, cfg: any, last: any) => { level: number|null, due: boolean }} ctx.nextStep
 * @returns {Record<string, any>[]} id, no, due_date, next_level, next_title
 */
function waitingOverdue({ db, day, cfg, invoiceMod, nextStep }) {
  const maps = invoiceMod.loadMaps();
  const last = new Map(db.prepare('SELECT * FROM dunnings ORDER BY level, id').all().map((/** @type {any} */ row) => [row.invoice_id, row]));
  return db.prepare(DUE_INVOICES).all(day).filter((/** @type {any} */ inv) => !inv.is_test).flatMap((/** @type {any} */ inv) => {
    const state = invoiceMod.status(inv, maps);
    if (state.status !== 'overdue') return [];
    const step = nextStep(inv, state, cfg, last.get(inv.id) ?? null);
    return step.level && step.due ? [{ id: inv.id, no: inv.no, due_date: state.due_date, next_level: step.level, next_title: levelTitle(step.level) }] : [];
  });
}

/** Reminders of an invoice (for the list). @param {any} db @param {string} id of the invoice @param {(row: any) => number} totalDue @returns {any[]} */
function dunningsOf(db, id, totalDue) {
  const rows = db.prepare('SELECT * FROM dunnings WHERE invoice_id = ? ORDER BY id').all(Number(id));
  return rows.map((/** @type {any} */ row) => ({ ...row, title: levelTitle(row.level), total_due: totalDue(row) }));
}

/**
 * Lines of the reminder: open invoice amount, fees of earlier reminders (stay open and are carried onto the
 * new one), fee of this reminder.
 * @param {any} dunning
 * @param {any} invoice frozen invoice data
 * @param {string} dueDate
 * @param {number} earlierFees fees of earlier reminders
 * @returns {Array<{ pos: number, text: string, sub?: string, qty: number, piece: number, net: number }>}
 */
function dunningLines(dunning, invoice, dueDate, earlierFees) {
  const due = dueDate < dunning.date ? `fällig seit ${dateDe(dueDate)}` : `fällig am ${dateDe(dueDate)}`; // a test invoice can be dunned before it is due
  /** @type {Array<{ pos: number, text: string, sub?: string, qty: number, piece: number, net: number }>} */
  const lines = [{ pos: 1, text: `Rechnung ${invoice.no} vom ${dateDe(invoice.date)}`, sub: due, qty: 1,
    piece: dunning.open_amount, net: dunning.open_amount }];
  if (earlierFees > 0) lines.push({ pos: lines.length + 1, text: 'Mahngebühren früherer Mahnungen', qty: 1, piece: earlierFees, net: earlierFees });
  if (dunning.fee > 0) lines.push({ pos: lines.length + 1, text: 'Mahngebühr', qty: 1, piece: dunning.fee, net: dunning.fee });
  return lines;
}

/**
 * A window sends the open amount it showed: after a payment in between, no letter goes out with figures nobody saw.
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {any} body
 * @param {number} open open amount now
 * @returns {void}
 * @throws {HttpError} 409 if it differs
 */
function assertSeen(HttpError, body, open) {
  if (body.open_seen !== undefined && Math.abs(Number(body.open_seen) - open) > HALF_CENT) {
    throw new HttpError(409, `Inzwischen hat sich der offene Betrag geändert, er ist jetzt ${formatEuro(open)}. Erstell die Mahnung neu.`);
  }
}

/** Every reminder, per invoice with the highest level last. @param {any} db @returns {Map<number, any[]>} */
function remindersByInvoice(db) {
  /** @type {Map<number, any[]>} */
  const sent = new Map();
  for (const row of db.prepare('SELECT * FROM dunnings ORDER BY level, id').all()) {
    if (!sent.has(row.invoice_id)) sent.set(row.invoice_id, []);
    sent.get(row.invoice_id)?.push(row);
  }
  return sent;
}

/** @typedef {ReturnType<typeof claimFigures>} ClaimFigures */
/**
 * What the reminders and the fee frame need about every claim, read at once: the list asks for hundreds of invoices.
 * @param {any} db
 */
function claimFigures(db) {
  const sent = remindersByInvoice(db);
  // Fees withheld when earlier invoices of the same project were cancelled ('keep_fees'). They count towards the
  // maximum: the flat rate applies once per claim, not per newly issued invoice (audit run 3, F3-3).
  const retained = new Map(db.prepare(`SELECT neu.id, SUM(d.fee) AS s FROM dunnings d JOIN invoices alt ON alt.id = d.invoice_id
    JOIN invoices neu ON neu.project_id = alt.project_id AND neu.id <> alt.id
    WHERE alt.cancelled_by IS NOT NULL AND alt.keep_fees = 1 GROUP BY neu.id`).all().map((/** @type {any} */ r) => [r.id, r.s]));
  // the field on the customer (current state, changeable in the customer dialog); without a customer, the one in the frozen recipient
  const customers = new Map(db.prepare('SELECT i.id, c.customer_type FROM invoices i JOIN customers c ON c.id = i.customer_id').all()
    .map((/** @type {any} */ r) => [r.id, r]));
  return {
    /** Highest reminder so far, null = none. @param {number} id @returns {any} */
    last: (id) => sent.get(id)?.at(-1) ?? null,
    /** Sum of the fees of the reminders before this level. @param {number} id @param {number} level @returns {number} */
    earlier: (id, level) => round2((sent.get(id) || []).reduce((sum, d) => (d.level < level ? sum + d.fee : sum), 0)),
    /** Fees kept from cancelled invoices of the same project. @param {number} id @returns {number} */
    retained: (id) => round2(retained.get(id) || 0),
    /** Customer kind, otherwise private (lib/billing/dunning-fees.js). @param {number} id @param {any} to @returns {string} */
    kind: (id, to) => customerKindFrom(customers.get(id) || to),
  };
}

/**
 * May the invoice be dunned? Not cancelled, something still open and due – without a due date there is no default (the
 * UI only shows overdue ones anyway; this now also applies to the API).
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {string} day today
 * @param {any} inv Row from invoices
 * @param {any} state Status of the invoice
 * @returns {void}
 * @throws {HttpError} 400 with reason
 */
function assertDunnable(HttpError, day, inv, state) {
  if (inv.cancelled_by) throw new HttpError(400, 'Die Rechnung ist storniert, nichts zu mahnen');
  if (state.open <= 0) throw new HttpError(400, 'Die Rechnung ist bezahlt, nichts zu mahnen');
  if (!inv.is_test && (!state.due_date || state.due_date >= day)) {
    throw new HttpError(400, `Die Rechnung ist noch nicht fällig${state.due_date ? ` (fällig am ${state.due_date.split('-').reverse().join('.')})` : ''}`);
  }
}
/**
 * Dunning fee: without a value, the suggestion of the level; comma allowed. More than the frame allows (first level free,
 * cap per customer kind) is rejected with 400 and the reason.
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {any} body
 * @param {{ suggestion: number, max: number, reason: string }} frame from frameFor
 * @returns {number}
 */
function feeFor(HttpError, body, frame) {
  const fee = body.fee === undefined || body.fee === '' ? frame.suggestion : parseAmount(body.fee);
  if (!Number.isFinite(fee) || fee < 0) throw new HttpError(400, 'Mahngebühr: Betrag ab 0 € angeben');
  if (round2(fee) > frame.max) throw new HttpError(400, `Mahngebühr höchstens ${String(frame.max).replace('.', ',')} €: ${frame.reason}`);
  return fee;
}
/**
 * Answer with the next reminder as PDF, marked as preview; nothing is stored.
 * @param {any} res
 * @param {Record<string, any>} data as pdfData makes it for a stored reminder
 * @param {any} fonts
 * @returns {void}
 */
function sendPreviewPdf(res, data, fonts) {
  const pdf = receiptPdf({ ...data, no: 'Vorschau', preview: true }, { fonts });
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': attachmentHeader('Vorschau_Mahnung.pdf'), 'Cache-Control': 'no-store' });
  res.end(pdf);
}
/**
 * Dunning.
 * @param {object} deps  { db, HttpError, send, readBody, today, getSettings, invoiceMod } – invoiceMod from createInvoice()
 * @returns {Record<string, any>} Routes and helpers (see return value at the end)
 */
export function createDunning({ db, HttpError, send, readBody, today, getSettings, invoiceMod }) {
  db.exec(`CREATE TABLE IF NOT EXISTS dunnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, level INTEGER NOT NULL, date TEXT NOT NULL,
      pay_until TEXT NOT NULL, fee REAL NOT NULL DEFAULT 0, open_amount REAL NOT NULL, text TEXT, created_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS dunnings_invoice ON dunnings (invoice_id, level);`);
  // sent reminders with filters (level, status, year, search) – lib/billing/dunning-list.js
  const dunningList = createDunningList({ db, invoiceMod, levelTitle, totalDue: (row) => totalDue(row) });

  /** Configured waiting times, fees and payment deadline (with defaults). @returns {DunningSettings} */
  function config() {
    const st = getSettings();
    return { waitDays: numberList(st.dun_days, DEFAULT_WAIT_DAYS), fees: numberList(st.dun_fees, DEFAULT_FEES),
      payDays: Number(st.dun_pay_days) > 0 ? Number(st.dun_pay_days) : DEFAULT_PAY_DAYS, flat_fee: flatRateOut(st.dun_flat_fee) };
  }

  /**
   * Returns the highest reminder so far for the invoice.
   * @param {number} invoiceId
   * @returns {any|null} highest reminder so far for the invoice
   */
  const lastDunning = (invoiceId) => db.prepare('SELECT * FROM dunnings WHERE invoice_id = ? ORDER BY level DESC, id DESC LIMIT 1').get(invoiceId) || null;

  /**
   * Which level would be next, and is it already due?
   * @param {any} invoice Row from invoices
   * @param {any} state Status of the invoice (invoiceMod.status)
   * @param {DunningSettings} cfg
   * @returns {{ level: number|null, last: any, due: boolean, waited: number }} level null = all levels sent
   */
  function nextStep(invoice, state, cfg, last = lastDunning(invoice.id)) {
    const level = last ? last.level + 1 : 1;
    if (level > MAX_DUNNING_LEVEL) return { level: null, last, due: false, waited: 0 };
    const since = last ? last.date : state.due_date;
    const waited = since ? daysBetween(since, today()) : 0;
    return { level, last, waited, due: waited >= cfg.waitDays[level - 1] };
  }

  /**
   * Entry of the dunning list.
   * @param {any} inv Row from invoices
   * @param {any} state Status of the invoice
   * @param {DunningSettings} cfg
   * @param {ClaimFigures} claim
   * @returns {Record<string, any>}
   */
  function overdueEntry(inv, state, cfg, claim) {
    const step = nextStep(inv, state, cfg, claim.last(inv.id));
    const info = invoiceMod.receiptInfo(inv.id);
    return { id: inv.id, no: inv.no, date: inv.date, due_date: state.due_date, open: state.open, fees_open: state.fees_open,
      total_due: round2(state.open + state.fees_open), ...(info.sample ? { sample: true } : {}), customer: info.to.name || '', email: info.to.email || '',
      // last reminder with the name of its level (notice 'since the last reminder (payment reminder)', list row)
      days_overdue: daysBetween(state.due_date, today()), last: step.last && { ...step.last, title: levelTitle(step.last.level) },
      next_level: step.level, next_title: step.level ? levelTitle(step.level) : null,
      next_due: step.due, ...feesInfo(inv.id, info.to, cfg, claim),
      // for the notice 'only X of Y days waited so far' (dunning earlier stays allowed – decision of the user)
      next_waited: step.waited, next_wait_days: step.level ? cfg.waitDays[step.level - 1] : 0 };
  }
  /**
   * Sum of the fees of earlier reminders of an invoice (before level `level`; without level: all).
   * @param {number} invoiceId
   * @param {number} [level]
   * @returns {number}
   */
  const feesBefore = (invoiceId, level = MAX_DUNNING_LEVEL + 1) => round2(db.prepare('SELECT COALESCE(SUM(fee), 0) AS s FROM dunnings WHERE invoice_id = ? AND level < ?')
    .get(invoiceId, level).s);
  /**
   * Fee frame of a level for this invoice (customer kind on the customer).
   * @param {number} invoiceId
   * @param {any} to Recipient of the invoice
   * @param {number} level
   * @param {DunningSettings} cfg
   * @param {ClaimFigures} claim
   * @returns {{ suggestion: number, max: number, reason: string }}
   */
  const frameFor = (invoiceId, to, level, cfg, claim) => feeFrame({ kind: claim.kind(invoiceId, to), level,
    earlier: claim.earlier(invoiceId, level) + claim.retained(invoiceId), fees: cfg.fees, flatFee: cfg.flat_fee });
  /**
   * For the dunning list: customer kind and, per level, suggestion and maximum amount (the dialog suggests anew when the level changes).
   * @param {number} invoiceId
   * @param {any} to Recipient of the invoice
   * @param {DunningSettings} cfg
   * @param {ClaimFigures} claim
   * @returns {Record<string, any>}
   */
  function feesInfo(invoiceId, to, cfg, claim) {
    const frame = DUNNING_LEVELS.map((s) => frameFor(invoiceId, to, s.level, cfg, claim)), last = claim.last(invoiceId);
    const next = last && last.level < MAX_DUNNING_LEVEL ? last.level + 1 : 1; // all levels sent: the frame of the first one, as before
    return { customer_kind: claim.kind(invoiceId, to), fee_rules: frame, next_fee: frame[next - 1].suggestion };
  }
  /** Overdue invoices with last and suggested dunning level. @returns {Record<string, any>[]} */
  function overdueList() {
    const cfg = config();
    const maps = invoiceMod.loadMaps(), claim = claimFigures(db);
    const invoices = db.prepare(DUE_INVOICES).all(today());
    return invoices.map((inv) => ({ inv, state: invoiceMod.status(inv, maps) }))
      .filter((x) => (x.inv.is_test ? x.state.open > 0 : x.state.status === 'overdue'))
      .map(({ inv, state }) => ({ ...overdueEntry(inv, state, cfg, claim), ...(inv.is_test ? { test: true, days_overdue: 0, next_due: true } : {}) }));
  }

  /**
   * The next reminder, checked and worked out without storing it: creating and preview share it.
   * @param {number} invoiceId
   * @param {any} body { level?, fee?, text?, pay_days?, open_seen? }
   * @returns {{ invoice_id: number, level: number, date: string, pay_until: string, fee: number, open_amount: number, text: string|null }}
   */
  function drawUp(invoiceId, body) {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    if (!inv || inv.type !== 'invoice') throw new HttpError(404, 'Rechnung nicht gefunden');
    const state = invoiceMod.status(inv);
    assertDunnable(HttpError, today(), inv, state); assertSeen(HttpError, body, state.open);
    const cfg = config();
    const step = nextStep(inv, state, cfg);
    if (!step.level) throw new HttpError(400, 'Alle Mahnstufen sind schon erstellt');
    // Only the next level (no duplicate/skipped ones, no '2.5'); requests do not overtake each other – create runs in one go without await.
    const level = step.level;
    if (body.level !== undefined && body.level !== '' && Number(body.level) !== level) throw new HttpError(409, `Als Nächstes ist die ${levelTitle(level)} dran`);
    if (justDunned(db, invoiceId, body.level)) throw new HttpError(409, 'Zu dieser Rechnung wurde gerade eben schon gemahnt');
    const fee = feeFor(HttpError, body, frameFor(invoiceId, invoiceMod.receiptInfo(invoiceId).to, level, cfg, claimFigures(db)));
    const payDays = strictNumber(body.pay_days, 'Zahlungsziel (Tage)', { min: 1, max: MAX_PAY_DAYS, whole: true }) ?? cfg.payDays;
    const payUntil = addDays(state.due_date > today() ? state.due_date : today(), payDays); // early test dunning: never before the due date
    const text = cutText(String(body.text || '').trim(), MAX_TEXT_CHARS) || null;
    return { invoice_id: invoiceId, level, date: today(), pay_until: payUntil, fee: round2(fee), open_amount: state.open, text };
  }
  /**
   * Save a new reminder.
   * @param {number} invoiceId
   * @param {any} body see drawUp
   * @param {string|undefined} user who creates it
   * @returns {any} saved reminder
   */
  function create(invoiceId, body, user) {
    const d = drawUp(invoiceId, body);
    const id = Number(db.prepare('INSERT INTO dunnings (invoice_id, level, date, pay_until, fee, open_amount, text, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(d.invoice_id, d.level, d.date, d.pay_until, d.fee, d.open_amount, d.text, user || null).lastInsertRowid);
    return getDunning(id);
  }

  /**
   * What this reminder claims: open amount, fees of earlier reminders and its own fee (the PDF total). Window, list, mail and PDF take it from here.
   * @param {any} dunning saved reminder
   * @returns {number}
   */
  const totalDue = (dunning) => round2(dunning.open_amount + feesBefore(dunning.invoice_id, dunning.level) + dunning.fee);
  /** Saved reminder including the title of the level and its total. @param {number} id @returns {any} */
  function getDunning(id) {
    const row = mustExist(db.prepare('SELECT * FROM dunnings WHERE id = ?').get(id), 'Mahnung nicht gefunden');
    const total_due = totalDue(row);
    return { ...row, title: levelTitle(row.level), total_due, fees_due: round2(total_due - row.open_amount) };
  }

  /**
   * Document data for the PDF: like an invoice, but type 'dunning' (no tax lines, 'open amount').
   * @param {any} dunning saved reminder
   * @returns {any}
   */
  function pdfData(dunning) {
    const invoice = invoiceMod.invoiceData(dunning.invoice_id);
    // due date from the invoice ledger (authoritative), not from the saved document
    const dueDate = (db.prepare('SELECT due_date FROM invoices WHERE id = ?').get(dunning.invoice_id) || {}).due_date || invoice.due_date;
    const text = (dunning.text || DEFAULT_TEXTS[dunning.level]).replace(/\{frist\}/g, dateDe(dunning.pay_until));
    const lines = dunningLines(dunning, invoice, dueDate, feesBefore(dunning.invoice_id, dunning.level));
    return invoiceMod.withLogo({ ...invoice, type: 'dunning', title: levelTitle(dunning.level), no: `${invoice.no}-M${dunning.level}`, date: dunning.date,
      due_date: dunning.pay_until, ref: { no: invoice.no, date: invoice.date }, lines, total: totalDue(dunning),
      letter: `Sehr geehrte Damen und Herren,\n\n${text}`, note: '' });
  }
  /** Reminder as PDF. @param {number} id @returns {{ name: string, pdf: Buffer, dunning: any, data: any }} */
  function pdf(id) {
    const dunning = getDunning(id);
    const data = pdfData(dunning);
    return { name: `${fileMark(data)}${data.title.replace(/[^\wäöüÄÖÜß-]+/g, '')}_${data.no}.pdf`, pdf: receiptPdf(data, { fonts: invoiceMod.fonts() }), dunning, data };
  }
  /**
   * For email sending (lib/mail/routes-mail.js): attachment, recipient, subject line.
   * @param {number} id
   * @returns {{ attachment: { filename: string, contentType: string, content: Buffer }, to: string, label: string }}
   */
  function mailParts(id) {
    const r = pdf(id);
    return { attachment: { filename: r.name, contentType: 'application/pdf', content: r.pdf }, to: r.data.to.email || '', label: `${r.data.title} zu Rechnung ${r.data.ref.no}` };
  }

  /** Reminder for the daily notice: invoices whose next level is due. @returns {Record<string, any>[]} */
  const dueReminders = () => overdueList().filter((entry) => !entry.test && entry.next_level && entry.next_due);

  /** For „Wartet auf dich“. @returns {Record<string, any>[]} */
  const waitingReminders = () => waitingOverdue({ db, day: today(), cfg: config(), invoiceMod, nextStep });
  /**
   * Routes under /api/invoices/… (dunning).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts Path parts
   * @returns {Promise<boolean>} true if handled
   */
  async function handle(req, res, parts) {
    const [area, a, b, c] = parts;
    if (area !== 'invoices') return false;
    const m = req.method;
    if (m === 'GET' && a === 'reminder-list') { send(res, 200, { levels: DUNNING_LEVELS, config: config(), items: overdueList(), texts: DEFAULT_TEXTS }); return true; }
    if (m === 'GET' && a === 'reminders' && b) { mustHaveRow(db, 'invoices', Number(b), 'Rechnung nicht gefunden'); send(res, 200, dunningsOf(db, b, totalDue)); return true; }
    if (m === 'GET' && a === 'reminders') { send(res, 200, dunningList.list(Object.fromEntries(new URL(req.url, 'http://x').searchParams))); return true; }
    if (m === 'GET' && a === 'reminder' && b && c === 'pdf') {
      const out = pdf(Number(b));
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': attachmentHeader(out.name), 'Cache-Control': 'no-store' });
      res.end(out.pdf);
      return true;
    }
    if (m === 'POST' && a === 'preview' && b === 'reminder') {
      sendPreviewPdf(res, pdfData(drawUp(Number(c), await readBody(req))), invoiceMod.fonts());
      return true;
    }
    if (m === 'POST' && Number(a) && b === 'reminder') { send(res, 201, create(Number(a), await readBody(req), req.me && req.me.name)); return true; }
    return false;
  }
  return { handle, mailParts, dueReminders, waitingReminders, levelTitle };
}
