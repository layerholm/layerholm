// Tables of the generic CRUD (/api/<table>): typed fields per table (TABLES), input checks (cleanValue,
// cleanRecord), status rules, basic access (insert, getRow) and the one transaction helper for all modules.
// Created in server.js (createTablesAccess); rules on create/update live in lib/db/tables-rules.js.
import { parseAmount, isPlausibleDate, dateProblem, round2, today, germanDecimal, countsAsOpened, DEFAULT_SPOOL_G, INV_NOTE } from '../util/util.js';
import { HttpError } from '../http/http-error.js';
import { cleanPackQty } from '../inventory/pack-price.js';
import { isNoSerial } from '../printers/bambu-nozzles.js';
import { mwstInputOk, MWST_ERROR } from '../billing/invoice-basics.js';
import { cleanExtra, readDefs } from '../core/extra-fields.js';
import { CUSTOMER_KINDS } from '../billing/dunning-fees.js';
import { strictNumber } from '../core/input-values.js';
import { checkTableNumber } from './table-numbers.js';
import { fieldLabel } from '../util/field-labels.js';
import { checkText, TEXT_LONG_MAX } from '../http/text-limits.js';
import { cutText } from '../../shared/cut-text.js';
import { cleanPrinterList } from '../printing/plate-printers.js';

/** @typedef {import('../core/types.js').DbRow} DbRow Record as SQLite returns it */
/** @typedef {keyof typeof import('./tables.js').TABLES} TableName One of the tables in TABLES */

// ---------- Table definitions ----------
export const SPOOL_STATUS = ['new', 'opened', 'empty'];
export const HOTEND_STATUS = ['stock', 'installed', 'defective', 'retired'];

export const TABLES = {
  spools: {
    fields: {
      manufacturer: 'text!', material: 'text!', color: 'text', weight_g: 'quantity',
      price: 'price', purchase_date: 'date', shop: 'text', location: 'text',
      status: 'text', opened_at: 'date', emptied_at: 'date', notes: 'text',
      remaining_g: 'quantity', color_hex: 'hex', more_colors: 'hexlist', list_price: 'amount_nonneg', dried_at: 'date', is_sample: 'bool',
      missing_at: 'date', missing_prev: 'text', tare_g: 'quantity', reel_id: 'int', sealed: 'bool', unpacked_at: 'date',
      airtight_since: 'date', airtight_days: 'days', airtight_base: 'date', lot: 'text', lent_to: 'text', lent_at: 'date', lent_until: 'date',
      refill: 'bool', // refill without its own spool (empty-spool reconciliation in lib/inventory/stock-care.js)
      extra: 'extra', // custom extra fields (lib/core/extra-fields.js)
      custom_kind: 'int', // own kind for „Nur für“ (table own_kinds)
      bin: 'int', bin_place: 'int', // compartment of the place and the place it belongs to (lib/inventory/bins.js sets both)
      heavier_from: 'quantity', // remainder before a much heavier weighing of the scale (lib/scale/scale-book.js)
    },
    order: 'sortkey(material), sortkey(color), sortkey(manufacturer), purchase_date, id',
  },
  hotends: {
    fields: {
      manufacturer: 'text', name: 'text!', nozzle_type: 'text', flow: 'text', size: 'num',
      price: 'price', purchase_date: 'date', shop: 'text', location: 'text',
      status: 'text', retired_at: 'date', notes: 'text', printer_id: 'int',
      tool_slot: 'int', changer: 'bool', slot_compartment: 'int', // tool slot in the printer (lib/printers/hotend-slot.js)
      serial: 'hotendserial', // serial number as the printer reports it (uppercase, without spaces/hyphens), see lib/printers/hotend-detection.js
    },
    order: 'sortkey(name), size, sortkey(nozzle_type), sortkey(flow), purchase_date, id',
  },
  expenses: {
    fields: {
      date: 'date!', category: 'text!', description: 'text!', price: 'money', shop: 'text', notes: 'text',
      counts_for_print: 'bool', warranty_until: 'date', order_no: 'text', printer_id: 'int',
    },
    order: 'date DESC, id DESC',
  },
  shopping: {
    fields: {
      kind: 'text', manufacturer: 'text', material: 'text', color: 'text', description: 'text',
      qty: 'int', url: 'url', price: 'amount_nonneg', notes: 'text', target_price: 'amount_nonneg', url2: 'url', wish: 'bool',
      prio: 'int', group_id: 'int', refill: 'bool', pack_qty: 'pack', pack_qty2: 'pack', custom_kind: 'int',
    },
    order: 'kind DESC, sortkey(material), sortkey(manufacturer), sortkey(color), sortkey(description)',
  },
  // Project folder for shopping and wish lists; the importance of the folder applies to all parts in it
  shop_groups: {
    fields: { name: 'text!', prio: 'int', notes: 'text' },
    order: 'prio DESC, sortkey(name)',
  },
  locations: {
    // capacity = max. rolls (empty = no limit); parent_id = "is located in"; parent_slots = occupied places in the parent location
    // only_accessories = 1: location only for accessories and spare parts, never filament (lib/inventory/storage-location-kind.js)
    // only_status = comma list of 'new', 'opened', 'refill_new', 'sample'; materials = comma list (empty = all); rules for the placement suggestion
    fields: { name: 'text!', sort: 'int', is_dry: 'dry', capacity: 'int', parent_id: 'int', parent_slots: 'int',
      only_status: 'text', materials: 'text', only_accessories: 'bool', product_store: 'int', custom_kinds: 'text', bins: 'int', bin_columns: 'int',
      desiccant: 'text', desiccant_g: 'int', desiccant_at: 'date', desiccant_days: 'int', desiccant_rh: 'int' },
    order: 'position IS NULL, position, sortkey(name)', // by name until somebody sorts by hand (lib/inventory/location-order.js)
  },
  // own kinds under „Nur für“ (lib/inventory/own-kinds.js): spools.custom_kind and locations.custom_kinds point here by id
  own_kinds: {
    fields: { name: 'text!' },
    order: 'sortkey(name)',
  },
  printers: {
    fields: { name: 'text!', price: 'price', purchase_date: 'date', lifetime_hours: 'quantity', power_w: 'quantity', active: 'bool', notes: 'text' },
    order: 'id',
  },
  plates: {
    fields: {
      name: 'text!', type: 'text', price: 'price', purchase_date: 'date', shop: 'text', is_default: 'bool', retired: 'bool', notes: 'text',
      color: 'hex', printer_id: 'int', size: 'text', other_printers: 'printers',
    },
    order: 'retired, sortkey(name)',
  },
  projects: {
    fields: { name: 'text!', margin_pct: 'num', notes: 'text', closed: 'bool',
      quote_qty: 'int', quote_labor_h: 'num', quote_rate: 'amount', quote_extra: 'amount', quote_vat: 'vat', quote_round: 'num', quote_basis: 'text',
      quote_for: 'text', quote_channel: 'text', quote_packaging: 'amount', due_date: 'date', show_board: 'boolnull',
      customer_id: 'int', stage: 'text', price_agreed: 'price', paid: 'bool', person: 'text', handover: 'text' },
    order: 'closed, created_at DESC, id DESC', // id: the same creation time (import, scripts) stays unambiguous when paging
  },
  // Expense share as a note (feature `expense_share`): only for you, no receipts, no numbers, no taxes
  overhead_contributions: {
    fields: { date: 'date!', amount: 'price', person: 'text', project_id: 'int', note: 'text' },
    order: 'date DESC, id DESC',
  },
  customers: {
    // address = old free-text address (fallback only); invoices use the individual fields
    fields: { name: 'text!', contact: 'text', address: 'text', notes: 'text', contact_person: 'text', street: 'text', zip: 'text', city: 'text', country: 'text',
      // vat_pct = default tax rate (empty = setting); customer_type controls the reminder fees (lib/billing/dunning-fees.js)
      email: 'text', phone: 'text', vat_id: 'text', buyer_ref: 'text', vat_pct: 'vat', customer_type: 'customer_type' },
    order: 'sortkey(name)',
  },
  ams_units: {
    fields: { name: 'text!', type: 'text', slots: 'int', sort: 'int', printer_id: 'int', serial: 'serial',
      desiccant: 'text', desiccant_g: 'int', desiccant_at: 'date', desiccant_days: 'int' },
    order: 'sort, sortkey(name)',
  },
};

/**
 * VAT rate of the calculation: empty, 0 or 1–100 %; a typo like −19 or 190 would otherwise only show on the
 * finalized invoice.
 * @param {number|null} rate Parsed rate (null = empty)
 * @returns {number|null}
 * @throws {HttpError} 400 outside the range
 */
function checkedVat(rate) {
  if (!mwstInputOk(rate)) throw new HttpError(400, MWST_ERROR);
  return rate;
}

const TRUE_VALUES = [true, 1, '1', 'on', 'true'];
/**
 * Checkbox that may be "undecided" (projects.show_board, lib/core/project-board.js): if the value is missing or empty, it stays empty (null).
 * @param {unknown} value Input
 * @returns {0|1|null}
 */
function boolOrEmpty(value) {
  return value === undefined || value === null || value === '' ? null : TRUE_VALUES.includes(/** @type {string|number|boolean} */ (value)) ? 1 : 0;
}
/**
 * Amount of money that may stay empty (list price, target price, hourly rate …): `1.234` = 1234 € as with all amounts (audit run 9, F9b-04).
 * @param {unknown} value Input
 * @param {string} field Field name for the message
 * @returns {number|null} null = empty
 */
function amountOrEmpty(value, field) {
  const n = strictNumber(value, fieldLabel(field));
  return n === null ? null : round2(n);
}
/**
 * Agreed price: amount of money, not negative (otherwise the sales board and the annual list silently skip it).
 * @param {number|null} amount Parsed amount (null = empty)
 * @returns {number}
 * @throws {HttpError} 400 on a negative amount
 */
function checkedPrice(amount) {
  if (amount !== null && amount < 0) throw new HttpError(400, 'Der Preis darf nicht negativ sein');
  return amount === null ? 0 : round2(amount);
}
/** One dot with three digits ("1.500"): a thousand for amounts, a decimal for hours and percent */
const ONE_DOT_GROUP = /^-?\d{1,3}\.\d{3}$/;
/**
 * Hours, percent, sizes: "1.500" is one and a half here, not 1500 like an amount; unreadable input is refused.
 * @param {unknown} value
 * @param {string} field
 * @returns {number|null}
 */
function decimalNumber(value, field) {
  return strictNumber(typeof value === 'string' && ONE_DOT_GROUP.test(value.trim()) ? Number(value) : value, fieldLabel(field));
}

/** Rolls per pack: not given (on create) = single roll, otherwise 1 to 100. @param {unknown} value @param {string} field @returns {number} */
const cleanPack = (value, field) => (value === undefined ? 1 : cleanPackQty(typeof value === 'object' && value !== null ? '?' : value, field, HttpError));
/**
 * Whole number: empty allowed, unreadable or fractions refused. Ranges come from table-numbers.js.
 * @param {unknown} value Input
 * @param {string} field Field name for the message
 * @returns {number|null}
 */
const wholeNumber = (value, field) => strictNumber(value, fieldLabel(field), { whole: true });
/**
 * Quantity (weight, power, runtime): empty allowed, rounded to whole units; the range is checked per table (table-numbers.js).
 * Negative values produced negative electricity costs or rolls with −5 g (audit run 9, F9d-08).
 * @param {unknown} value Input
 * @param {string} field Field name for the message
 * @returns {number|null}
 */
function quantityOrEmpty(value, field) {
  const n = strictNumber(value, fieldLabel(field), { min: 0 });
  return n === null ? null : Math.round(n);
}
/**
 * Purchase price that may stay empty (list, target, list-item price), never negative (audit run 9, F9c-09: roll/list item with −5 €).
 * @param {unknown} value Input
 * @param {string} field
 * @returns {number|null}
 */
function amountNeverNegative(value, field) {
  const amount = amountOrEmpty(value, field);
  return amount === null ? null : checkedPrice(amount);
}

/**
 * Check the customer type (lib/billing/dunning-fees.js): empty = private, otherwise one from CUSTOMER_KINDS.
 * @param {*} value Input value
 * @returns {string}
 * @throws {HttpError} 400 on an unknown customer type
 */
function cleanCustomerKind(value) {
  const kind = String(value ?? '').trim().toLowerCase();
  if (!kind) return 'private';
  if (!CUSTOMER_KINDS.includes(kind)) throw new HttpError(400, 'Kundenart: private, company, club oder authority');
  return kind;
}

// Serial number of a hotend: as the printer reports it, form unknown, so only visible ASCII characters, at most 64
const HOTEND_SERIAL_RE = /^[!-~]{1,64}$/;
/**
 * Check and normalize the serial number of a hotend (uppercase, without spaces/hyphens like seriesNorm in lib/printers/hotend-slot.js).
 * @param {*} value Input value
 * @returns {string|null} null if empty
 * @throws {HttpError} 400 on an invalid serial number
 */
function cleanHotendSerial(value) {
  const serial = (value === null || value === undefined ? '' : String(value).trim()).toUpperCase().replace(/[\s-]/g, '');
  if (!serial || isNoSerial(serial)) return null;
  if (!HOTEND_SERIAL_RE.test(serial)) throw new HttpError(400, 'Seriennummer: höchstens 64 Zeichen, nur Buchstaben, Ziffern und einfache Zeichen');
  return serial;
}

/** This many characters of an unreadable input are shown in the error message */
const INPUT_SHOW = 20;
/**
 * Amount of money from an input, the same rules as everywhere for amounts (lib/util/util.js parseAmount):
 * `1.234` and `1.234,56` are over a thousand euros.
 * @param {*} v Input value
 * @param {string} [field] Field of a record, named in the message (a window can have more than one amount)
 * @returns {number|null} Amount or null if empty
 * @throws {HttpError} 400 on an unreadable or too large amount; before, it silently became 0 € (audit run 9, F9d-02)
 */
function parseMoney(v, field) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = typeof v === 'object' || typeof v === 'boolean' ? NaN : parseAmount(v); // a list would read like its text
  const name = field && fieldLabel(field) !== field ? `${fieldLabel(field)}: ` : '';
  if (!Number.isFinite(n)) throw new HttpError(400, `${name}Betrag „${cutText(String(v), INPUT_SHOW)}“ als Zahl angeben, z. B. 12,50`);
  return n;
}

/**
 * Booking out: keep "status|remaining weight|airtight since" (the last only if packed) so that "restore" brings them back. "done" and the date of a stocktaking belong to the
 * booking out before: a spool that was opened again and is emptied now starts afresh.
 * @param {DbRow} rec Change (is adjusted)
 * @param {DbRow} existing Previous record ({} on create)
 * @returns {void}
 */
function rememberBeforeEmpty(rec, existing) {
  if (!existing.status) return; // a new or imported record keeps what it brings
  if (existing.status === 'empty') { delete rec.missing_prev; delete rec.missing_at; return; }
  rec.missing_prev = `${existing.status}|${existing.remaining_g ?? ''}${existing.airtight_since ? `|${existing.airtight_since}` : ''}`;
  if (!('missing_at' in rec)) rec.missing_at = null;
  if (!rec.missing_at) forgetInventoryNote(rec, existing); // used up for real: the note of an earlier stocktaking would call it lost
}

/** @param {DbRow} rec Change (is adjusted) @param {DbRow} existing Previous record */
function forgetInventoryNote(rec, existing) {
  const notes = String(('notes' in rec ? rec.notes : existing.notes) || '');
  if (INV_NOTE.test(notes)) rec.notes = notes.replace(INV_NOTE, '').trim() || null;
}

/**
 * A used-up spool is in use again: what was kept for the way back and the note of the stocktaking go.
 * @param {DbRow} rec Change (is adjusted)
 * @param {DbRow} existing Previous record
 * @returns {void}
 */
function forgetBookingOut(rec, existing) {
  if (!('missing_prev' in rec)) rec.missing_prev = null;
  if (!('missing_at' in rec)) rec.missing_at = null;
  forgetInventoryNote(rec, existing);
}

/**
 * A change of a roll that names only some details keeps status and details consistent: a remainder alone brings a used-up roll
 * back (as "Zurückholen" does), contradictions are refused. A stored remainder sent back unchanged (undo, a whole record) passes.
 * @param {Record<string, any>} rec Change (is adjusted)
 * @param {Record<string, any>} existing Previous record ({} on create)
 * @throws {HttpError} 400 on "used up" with a remainder, or an opened roll that shall be shrink-wrapped
 */
function completeSpoolChange(rec, existing) {
  if (rec.status === 'empty' && rec.remaining_g > 0 && rec.remaining_g !== existing.remaining_g) {
    throw new HttpError(400, 'Eine verbrauchte Rolle hat keinen Rest. Trag 0 g ein oder wähl den Status „Angebrochen“.');
  }
  if ('status' in rec) return;
  if (existing.status === 'opened' && rec.sealed && !existing.sealed) {
    throw new HttpError(400, 'Die Rolle ist angebrochen und kann nicht eingeschweißt sein. Wähl dafür den Status „Neu“.');
  }
  if (existing.status === 'empty' && 'remaining_g' in rec) rec.status = rec.remaining_g > 0 ? 'opened' : 'empty';
}

/**
 * A new roll that is opened without a weighed remainder is still full: the stock and its value stay the same.
 * @param {Record<string, any>} rec Change (is adjusted)
 * @param {Record<string, any>} existing Previous record ({} on create)
 */
function keepFullWeight(rec, existing) {
  if (existing.status !== 'new' || ('remaining_g' in rec ? rec.remaining_g : existing.remaining_g) != null) return;
  rec.remaining_g = rec.weight_g || existing.weight_g || DEFAULT_SPOOL_G;
}

/** Storage place "dry": 1 dry, -1 not dry, 0 nothing said (then the place it lies in counts). @param {unknown} value @returns {number} */
const dryValue = (value) => {
  if (String(value) === '-1') return -1;
  return Number([true, 1, '1', 'on', 'true'].includes(/** @type {any} */ (value)));
};
/**
 * Status of a roll that is saved. A new roll that gets a remainder clearly below full is opened, not new (l13-8) – only when the
 * remainder is entered now. Without a status it is new.
 * @param {Record<string, any>} rec Change
 * @param {Record<string, any>} existing Previous record ({} on create)
 * @returns {string}
 */
function spoolStatusOf(rec, existing) {
  const status = rec.status || 'new', rest = rec.remaining_g;
  const entered = rest != null && rest !== 0 && rest !== existing.remaining_g && (!existing.status || existing.status === 'new');
  return status === 'new' && entered && countsAsOpened(Number(rest), rec.weight_g ?? existing.weight_g) ? 'opened' : status;
}

const MORE_COLORS_MAX = 2; // further colors beside color_hex
/**
 * Cleaner for the further colors of a two- or three-color filament: at most two codes, as text "#aabbcc,#ddeeff" or as a list.
 * @param {(value: unknown) => string|null} cleanHex check of one code
 * @returns {(value: unknown) => string|null} normalized codes, comma-separated, or null = one color
 */
function hexList(cleanHex) {
  return (value) => {
    const list = String(value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    if (list.length > MORE_COLORS_MAX) throw new HttpError(400, 'Höchstens zwei weitere Farben');
    return list.map(cleanHex).join(',') || null;
  };
}

/**
 * Check inputs and basic database access (fields per table, status rules, insert, getRow, transaction).
 * @param {object} deps Dependencies from server.js
 * @param {import('../core/types.js').Db} deps.db Database
 */
export function createTablesAccess({ db }) {
  /**
   * Returns the date DD.MM.YYYY.
   * @param {string} isoDate Date YYYY-MM-DD
   * @returns {string} Date DD.MM.YYYY
   */
  const germanDate = (isoDate) => String(isoDate).split('-').reverse().join('.');

  /**
   * Read a number from an input; German format (`1.234,56`, `12,5`) and `€` are allowed.
   * @param {*} v Input value
   * @returns {number|null} Number or null if empty or not a number
   */
  function parseNumber(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v).trim().replace(/\s|€/g, '');
    // both characters (`1.234,56` / `1,234.56`): the later one is the decimal separator; only a comma: decimal comma
    const normalized = s.includes(',') && s.includes('.') ? String(parseAmount(s)) : s.replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }

  const HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
  const HTTP_SCHEME_RE = /^https?:\/\//i;
  const HEX_COLOR_RE = /^([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

  /**
   * Returns trimmed text ('' for null/undefined)
   * @param {*} value Input value
   * @returns {string} Trimmed text ('' for null/undefined)
   */
  const trimmedOrEmpty = (value) => (value === null || value === undefined ? '' : String(value).trim());

  /**
   * Returns trimmed text or null if empty.
   * @param {*} value Input value
   * @returns {string|null} Trimmed text or null if empty
   */
  function cleanText(value, field = 'Text') {
    const text = checkText(value, field);
    return text === '' ? null : text;
  }

  /**
   * Returns the date YYYY-MM-DD or null.
   * @param {*} value Input value (date, possibly with a time, which is cut off)
   * @param {string} field Field name for the error message
   * @returns {string|null} Date YYYY-MM-DD or null
   * @throws {HttpError} 400 on an invalid date
   */
  function cleanDate(value, field) {
    const date = value ? String(value).slice(0, 10) : null;
    if (date && !isPlausibleDate(date)) throw new HttpError(400, dateProblem(date, fieldLabel(field)));
    return date;
  }

  /**
   * Check a link: without a scheme https:// is prepended; other schemes (javascript: …) are not allowed.
   * @param {*} value Input value
   * @returns {string|null} Link or null if empty
   * @throws {HttpError} 400 on a scheme other than http/https
   */
  function cleanUrl(value) {
    let link = checkText(value, 'Link', TEXT_LONG_MAX);
    if (!link) return null;
    if (!HAS_SCHEME_RE.test(link)) link = 'https://' + link;
    if (!HTTP_SCHEME_RE.test(link)) throw new HttpError(400, 'Link muss mit http:// oder https:// beginnen');
    return link;
  }

  /**
   * Check a color code: #RGB/#RGBA are written out, full opacity (ff) is dropped; #RRGGBBAA = transparent.
   * @param {*} value Input value, with or without #
   * @returns {string|null} '#rrggbb' or '#rrggbbaa', or null if empty
   * @throws {HttpError} 400 on an invalid color code
   */
  function cleanHex(value) {
    const digits = trimmedOrEmpty(value).replace(/^#/, '');
    if (!digits) return null;
    if (!HEX_COLOR_RE.test(digits)) throw new HttpError(400, 'Farbcode als #RRGGBB angeben (durchsichtig: #RRGGBBAA)');
    const isShortForm = digits.length <= 4;
    let hex = (isShortForm ? digits.split('').map((c) => c + c).join('') : digits).toLowerCase();
    if (hex.length === 8 && hex.endsWith('ff')) hex = hex.slice(0, 6);
    return '#' + hex;
  }

  // Serial number (AMS): only digits and uppercase letters; spaces and hyphens from typing are dropped
  const SERIAL_RE = /^[0-9A-Z]{6,32}$/;
  /**
   * Check and normalize a serial number (uppercase, without spaces/separators).
   * @param {*} value Input value
   * @returns {string|null} null if empty
   * @throws {HttpError} 400 on an invalid serial number
   */
  function cleanSerial(value) {
    const serial = trimmedOrEmpty(value).toUpperCase().replace(/[\s-]/g, '');
    if (!serial) return null;
    if (!SERIAL_RE.test(serial)) throw new HttpError(400, 'Seriennummer: 6 bis 32 Zeichen, nur Ziffern und Buchstaben');
    return serial;
  }

  /**
   * Check the custom extra fields of a roll (lib/core/extra-fields.js); errors there become 400.
   * @param {*} value Extra fields from the request
   * @returns {*} Cleaned extra fields
   * @throws {HttpError} 400 on invalid extra fields
   */
  function cleanExtraFields(value) {
    try { return cleanExtra(readDefs(db), 'spool', value); } catch (e) { throw new HttpError(400, e.message); }
  }

  /** Cleaning per field type (types from TABLES, without the `!` for required fields) */
  const VALUE_CLEANERS = {
    text: cleanText,
    date: cleanDate, int: wholeNumber, days: (/** @type {unknown} */ value, /** @type {string} */ field) => wholeNumber(value, field) ?? 0, // never empty
    money: (/** @type {unknown} */ value, /** @type {string} */ field) => { const n = parseMoney(value, field); return n === null ? 0 : round2(n); },
    price: (/** @type {unknown} */ value, /** @type {string} */ field) => checkedPrice(parseMoney(value, field)),
    vat: (value, field) => checkedVat(decimalNumber(typeof value === 'string' ? value.replace('%', '') : value, field)),
    url: cleanUrl, hex: cleanHex, hexlist: hexList(cleanHex),
    serial: cleanSerial,
    hotendserial: cleanHotendSerial,
    num: decimalNumber,
    amount: amountOrEmpty, boolnull: boolOrEmpty, amount_nonneg: amountNeverNegative, bool: (value) => (TRUE_VALUES.includes(value) ? 1 : 0),
    dry: dryValue, quantity: quantityOrEmpty, pack: cleanPack,
    extra: cleanExtraFields, customer_type: cleanCustomerKind, printers: cleanPrinterList,
  };

  /**
   * Check and convert an input value to match the field type.
   * @param {string} type Field type, e.g. 'text', 'date!' (with `!` = required field)
   * @param {*} value Input value from the request
   * @param {string} field Field name for error messages
   * @returns {*} Cleaned value (null = empty)
   */
  function cleanValue(type, value, field) {
    const required = type.endsWith('!');
    const cleaner = VALUE_CLEANERS[type.replace('!', '')];
    const out = cleaner ? cleaner(value, field) : undefined;
    if (required && (out === null || out === undefined)) throw new HttpError(400, `Feld „${fieldLabel(field)}“ fehlt`);
    return out;
  }

  /**
   * Print plate "is in the printer": only one per printer. Plates without a printer assignment form their own group.
   * @param {number} id Plate that is now in the printer
   * @returns {void}
   */
  function clearOtherDefaultPlates(id) {
    const p = db.prepare('SELECT printer_id FROM plates WHERE id = ?').get(id);
    if (!p) return;
    db.prepare('UPDATE plates SET is_default = 0 WHERE id <> ? AND COALESCE(printer_id, 0) = ?').run(id, p.printer_id || 0);
  }

  /**
   * Check and convert all fields of a table from the input.
   * @param {TableName} table Table from TABLES
   * @param {Record<string, any>} body Input from the request
   * @param {boolean} partial true = only the fields sent along (update), false = all fields (create)
   * @param {DbRow} [existing] the record that is being changed
   * @returns {DbRow} Cleaned record
   */
  function cleanRecord(table, body, partial, existing) {
    const def = TABLES[table].fields;
    const out = {};
    for (const [field, type] of Object.entries(def)) {
      if (partial && !(field in body)) continue;
      out[field] = cleanValue(type, body[field], field);
      checkTableNumber(table, field, out[field], existing);
    }
    return out;
  }

  /**
   * Roll: set the date fields to match the status (opened on, empty on, remaining weight).
   * @param {DbRow} rec Change (is adjusted)
   * @param {DbRow} existing Previous record ({} on create)
   * @returns {void}
   * @throws {HttpError} 400 on an unknown status
   */
  function applySpoolStatus(rec, existing) {
    rec.status = spoolStatusOf(rec, existing);
    if (!SPOOL_STATUS.includes(rec.status)) throw new HttpError(400, 'Ungültiger Status');
    const opened = 'opened_at' in rec ? rec.opened_at : existing.opened_at;
    const emptied = 'emptied_at' in rec ? rec.emptied_at : existing.emptied_at;
    if (rec.status === 'new') {
      rec.opened_at = null; rec.emptied_at = null;
      if (('remaining_g' in rec ? rec.remaining_g : existing.remaining_g) === 0) rec.remaining_g = null; // back from "used up": no 0 g
    }
    if (rec.status === 'opened') { rec.opened_at = opened || today(); rec.emptied_at = null; rec.sealed = 0; keepFullWeight(rec, existing); }
    if (rec.status === 'empty') { rememberBeforeEmpty(rec, existing); rec.opened_at = opened || null; rec.emptied_at = emptied || today(); rec.remaining_g = 0; }
    else if (existing.status === 'empty') forgetBookingOut(rec, existing);
  }

  /**
   * Hotend: set "retired on" to match the status.
   * @param {DbRow} rec Change (is adjusted)
   * @param {DbRow} existing Previous record ({} on create)
   * @returns {void}
   * @throws {HttpError} 400 on an unknown status
   */
  function applyHotendStatus(rec, existing) {
    if (!rec.status) rec.status = 'stock';
    if (!HOTEND_STATUS.includes(rec.status)) throw new HttpError(400, 'Ungültiger Status');
    const retired = 'retired_at' in rec ? rec.retired_at : existing.retired_at;
    rec.retired_at = (rec.status === 'defective' || rec.status === 'retired') ? (retired || today()) : null;
  }

  /**
   * Status logic: maintain the date fields automatically (only when the status is sent along).
   * @param {string} table Table ('spools' and 'hotends' have rules, otherwise unchanged)
   * @param {DbRow} rec Change (is adjusted)
   * @param {DbRow} [existing] Previous record
   * @returns {DbRow} The same rec
   */
  function applyStatusRules(table, rec, existing = {}) {
    if (table === 'spools') completeSpoolChange(rec, existing);
    if (!('status' in rec) && !(table === 'spools' && 'remaining_g' in rec && spoolStatusOf(rec, existing) === 'opened')) return rec; // a remainder alone can open a roll
    if (table === 'spools') applySpoolStatus(rec, existing); else if (table === 'hotends') applyHotendStatus(rec, existing);
    return rec;
  }

  /**
   * Insert a record (column names come only from the code, never from the request).
   * @param {string} table Table name
   * @param {DbRow} rec Columns and values
   * @returns {number} New ID
   */
  function insert(table, rec) {
    const keys = Object.keys(rec);
    const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
    const r = db.prepare(sql).run(...keys.map((k) => rec[k]));
    return Number(r.lastInsertRowid);
  }

  /**
   * Returns a record or undefined if it does not exist.
   * @param {string} table Table name
   * @param {number} id Record ID
   * @returns {DbRow|undefined} Record or undefined if it does not exist
   */
  function getRow(table, id) {
    return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  }

  let txSeq = 0, txDepth = 0;
  // Is a transaction running right now? (for caches that must not remember anything meanwhile; lib/core/settings.js getSettings)
  transaction.active = () => (typeof db.isTransaction === 'boolean' ? db.isTransaction : txDepth > 0);
  /**
   * The one transaction helper for all modules: if a transaction is already running (also one that someone opened with a raw BEGIN;
   * db.isTransaction knows), a savepoint is used. A failing ROLLBACK (SQLite already
   * rolled back itself) never masks the actual error.
   * @template T
   * @param {() => T} fn Work inside the transaction
   * @returns {T} Result of fn
   */
  function transaction(fn) {
    // older Node 22 versions do not know db.isTransaction yet → then our own counter
    const nested = typeof db.isTransaction === 'boolean' ? db.isTransaction : txDepth > 0;
    const sp = `sp${++txSeq}`;
    db.exec(nested ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
    txDepth++;
    try {
      const r = fn();
      txDepth--;
      db.exec(nested ? `RELEASE ${sp}` : 'COMMIT');
      return r;
    } catch (e) {
      txDepth = Math.max(0, txDepth - 1);
      try { db.exec(nested ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK'); } catch { /* already rolled back */ }
      throw e;
    }
  }

  return { germanDecimal, germanDate, parseNumber, parseMoney, cleanValue, clearOtherDefaultPlates, cleanRecord, applyStatusRules, insert, getRow, transaction };
}
