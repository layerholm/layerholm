// Small helper functions and constants that several modules need – one place instead of copies per file.
// Deliberately NOT here: the various "norm" variants – they normalise differently depending on purpose.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { isIPv4 } from 'node:net';
import { roundCent } from '../billing/money-rules.js';
import { addDays } from './time-units.js';
import { MAX_CAMERA_IMAGE_BYTES } from './image-signature.js';

/** An IPv4 address has this many parts */
const IPV4_PARTS = 4;

/**
 * A typed device address that looks like an IP address but cannot be one (192.168.1.999, 192.168.l.50, a space inside).
 * Names, ports, paths, shares and IPv6 pass. A value that is already stored passes too, so it never blocks saving the other fields.
 * @param {unknown} value Name, IP or URL as typed
 * @param {unknown} [stored] Value stored so far
 * @returns {boolean} true = refuse
 */
export function brokenAddress(value, stored = '') {
  const text = String(value ?? '').trim();
  if (text === String(stored ?? '').trim()) return false;
  const authority = text.replace(/^([a-z][a-z0-9+.-]*:\/\/|[\\/]{2})/i, '').split(/[\\/?#]/)[0].split('@').pop() || '';
  if (authority.startsWith('[') || authority.split(':').length > 2) return false;
  const host = authority.split(':')[0];
  const parts = host.split('.');
  const nearlyIp = parts.length === IPV4_PARTS && parts.every((p) => /^\w{0,3}$/.test(p)) && parts.filter((p) => /^\d+$/.test(p)).length >= 2;
  return /\s/.test(host) || ((/^[\d.]+$/.test(host) || nearlyIp) && !isIPv4(host));
}
/** Is an address typed without its http:// or https:// in front? @param {string} value @returns {boolean} */
export const schemeMissing = (value) => !!value && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value);
/** Message for that case. @param {string} label field as the user knows it @param {string} example @returns {string} */
export const schemeMissingText = (label, example) => `${label}: Schreib http:// oder https:// davor (Beispiel: ${example})`;
/** Nominal weight of a spool in grams if none is entered (the usual 1 kg spool) */
/** Singular or plural word for a count: plural(1, 'Tag', 'Tage') is 'Tag'; 0 takes the plural.
 * @param {unknown} n
 * @param {string} one
 * @param {string} many
 * @returns {string} */
export const plural = (n, one, many) => (Number(n) === 1 ? one : many);
/** A reason without its closing full stop, for a sentence that goes on after it. @param {unknown} text @returns {string} */
export const withoutEndDot = (text) => String(text).replace(/(?<!\.)\.$/, '');
/** How often something happened, as the German interface says it. @param {number} n @returns {string} */
export const timesText = (n) => (n === 1 ? 'genau einmal' : `${n} Mal`);
/** The number with its word: "1 Datei", "2 Dateien". @param {unknown} n
 * @param {string} one
 * @param {string} many */
export const counted = (n, one, many) => `${n} ${plural(n, one, many)}`;
export const DEFAULT_SPOOL_G = 1000;
/** Rolls up to this nominal weight are samples without a spool of their own: empty weight 0, unless the user winds them on a spool */
export const SAMPLE_MAX_G = 50;
/**
 * Filter for proposals: a lent spool is not on the shelf. With the function "lent" off there is no way to take it back, so it counts.
 * @param {boolean} lentOn function "lent"
 * @returns {(spool: Record<string, any>) => boolean} true = may be proposed
 */
export const onShelf = (lentOn) => (spool) => !(lentOn && spool.lent_to);
/** SQL condition on spools: a normal roll, neither marked as a sample nor that small. Price averages count only these. */
export const NORMAL_SPOOL_SQL = `is_sample IS NOT 1 AND COALESCE(weight_g, ${SAMPLE_MAX_G} + 1) > ${SAMPLE_MAX_G}`;
/** this much below a full sample a spool still counts as new */
export const OPENED_TOLERANCE_G = 5;
/** A real roll is often off by some grams (empty weight from a list): below both limits it still counts as new. */
const NEW_TOLERANCE_G = 20, NEW_TOLERANCE_SHARE = 0.05;
/**
 * Is so much missing from a full roll that it counts as opened? Samples up to 50 g keep the small limit. One rule for every way a remainder
 * is entered: scale, new roll, import, goods receipt.
 * @param {number} remaining filament left in grams
 * @param {unknown} weightG nominal weight (empty = DEFAULT_SPOOL_G)
 * @returns {boolean}
 */
export function countsAsOpened(remaining, weightG) {
  const full = Number(weightG) || DEFAULT_SPOOL_G;
  const tolerance = full <= SAMPLE_MAX_G ? OPENED_TOLERANCE_G : Math.max(NEW_TOLERANCE_G, full * NEW_TOLERANCE_SHARE);
  return remaining < full - tolerance;
}
/** Is a roll of this nominal weight a sample? @param {unknown} weightG @returns {boolean} */
export const isSampleSize = (weightG) => Number(weightG) > 0 && Number(weightG) <= SAMPLE_MAX_G;
/** Share of the nominal weight below which a small roll counts as almost empty */
const LOW_SHARE = 4;
/**
 * Limit for "almost empty" of one roll: the set value, but at most a quarter of the roll (a 50 g sample would otherwise be low from the start).
 * @param {unknown} weightG nominal weight
 * @param {number} lowG set limit
 * @returns {number} grams
 */
export const lowLimit = (weightG, lowG) => Math.min(lowG, Math.floor((Number(weightG) || DEFAULT_SPOOL_G) / LOW_SHARE));

/**
 * Compare secrets (password hash, key, signature) in constant time: the response time does not reveal how many
 * characters already match. Compares bytes (UTF-8) and checks the length first – otherwise timingSafeEqual would throw for unequal
 * byte length (e.g. umlauts) instead of returning "false".
 * @param {string|Buffer} a
 * @param {string|Buffer} b
 * @returns {boolean}
 */
export function sameConstantTime(a, b) {
  const x = Buffer.isBuffer(a) ? a : Buffer.from(String(a)), y = Buffer.isBuffer(b) ? b : Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Send a notification (Telegram, e-mail …) without a delivery failure disturbing the flow: the notification is a hint, the
 * actual work is already done. Also catches errors that notify throws immediately; delivery failures go to the server log.
 * @param {(...a: any[]) => any} notify notification channel from the core (typed slightly differently per module)
 * @param {string} kind kind of notification (e.g. 'backup', 'print')
 * @param {string|null} key identical keys are not reported twice
 * @param {Record<string, any>} message { title, text, hash?, priority? }
 * @returns {Promise<void>}
 */
export const quietReport = (notify, kind, key, message) => Promise.resolve().then(() => notify(kind, key, message))
  .then(() => undefined, (e) => { console.error(`Meldung (${kind}) nicht verschickt:`, errorText(e)); });

/** Grams for notifications and bot: "1.234,5 g" (one decimal, German thousands dots). @param {number} grams @returns {string} */
export const formatGramsText = (grams) => `${Number(grams).toLocaleString('de-DE', { maximumFractionDigits: 1 })} g`;

/** Limit a percentage to 0–100 (invalid → 0). @param {unknown} value @returns {number} */
export const percentLimited = (value) => Math.max(0, Math.min(100, Number(value) || 0));

/** Hours per day and number system when reading the local hour */
const HOURS_PER_DAY = 24, TEN = 10;
/**
 * Hour (0 to 23) in local time. Newer locale data returns "18 o'clock" instead of "18", hence parseInt instead of Number
 * (with Number that would be NaN and every comparison with the hour would be wrong, e.g. the quiet hours of notifications).
 * @param {string} timezone z. B. 'Europe/Berlin'
 * @param {Date} [time] default: now
 * @returns {number}
 */
export const hourInTimeZone = (timezone, time = new Date()) => Number.parseInt(
  time.toLocaleString('de-DE', { timeZone: timezone, hour: '2-digit', hour12: false }), TEN) % HOURS_PER_DAY;
/** TZ at process start, before any setTimeZone: in the add-on the supervisor sets its zone here. */
const PROCESS_TZ = process.env.TZ;

/**
 * Time zone for displays, day boundaries and notifications, independent of the time zone of the container or of Windows.
 * Priority: setting in the app, then TZ_DISPLAY from the environment, then Europe/Berlin (lib/core/time-zone.js chooses and sets it).
 * Live binding: whoever imports TZ sees a change immediately, without a restart.
 */
export let TZ = startZone();

/** Is the name a zone the runtime knows? @param {unknown} name @returns {boolean} */
function knownZone(name) {
  try { if (name) { new Intl.DateTimeFormat('sv-SE', { timeZone: String(name) }); return true; } } catch { /* invalid name */ }
  return false;
}

/**
 * Zone from the environment: TZ_DISPLAY if valid. Only in the Home Assistant add-on then the supervisor zone (TZ of the
 * container); in Docker and on Linux TZ is often UTC or empty and does not count.
 * @param {Record<string, string|undefined>} [env]
 * @param {string|undefined} [processZone] TZ at start
 * @param {boolean} [addon] runs as an add-on (SUPERVISOR_TOKEN or /data/options.json)
 * @returns {{ zone: string, supervisor: boolean }} zone is empty if the environment names none
 */
export function environmentZone(env = process.env, processZone = PROCESS_TZ, addon = !!env.SUPERVISOR_TOKEN || fs.existsSync('/data/options.json')) {
  if (knownZone(env.TZ_DISPLAY)) return { zone: String(env.TZ_DISPLAY), supervisor: false };
  if (addon && knownZone(processZone)) return { zone: String(processZone), supervisor: true };
  return { zone: '', supervisor: false };
}

/** Zone at load time: environment, otherwise Europe/Berlin (a typo in TZ_DISPLAY must not prevent startup). @returns {string} */
function startZone() {
  return environmentZone().zone || 'Europe/Berlin';
}
/**
 * Formatter for the day date of a zone.
 * @param {string} zone
 * @returns {Intl.DateTimeFormat}
 */
const dayFormat = (zone) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
// Date always in the configured zone (default German time) – not in the time zone of the container: otherwise prints and
// invoices between 0 and 2 a.m. would get the previous day's date (and on New Year's Eve the invoice number of the old year)
let todayFormat = dayFormat(TZ);

/**
 * Switch the time zone: TZ, day date and the process zone (so that Date methods such as getHours are correct too).
 * The name must be valid (lib/core/time-zone.js checks it beforehand).
 * @param {string} zone IANA name, e.g. 'America/New_York'
 * @returns {void}
 */
export function setTimeZone(zone) {
  todayFormat = dayFormat(zone); // throws for an invalid name before anything is changed
  TZ = zone;
  process.env.TZ = zone;
}

/**
 * Today's date in German time.
 * @returns {string} YYYY-MM-DD
 */
export const today = () => todayFormat.format(new Date());
/** Day of a stored moment in local time, as today() names it: 23:30 UTC may be tomorrow here. @param {string} iso @returns {string} */
export const localDay = (iso) => todayFormat.format(new Date(iso));

/** Thousands dots in a number written with a decimal comma and at most three decimals ("1234,50" → "1.234,50"). @param {string} text @returns {string} */
export const groupThousands = (text) => text.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/**
 * Amount as text for people: thousands dots, comma, euro sign and the minus sign (U+2212), e.g. "−1.234,50 €" (empty/invalid = 0,00 €).
 * Files for programs (CSV, XML) have their own formats without thousands dots.
 * @param {unknown} value
 * @returns {string}
 */
export const formatEuro = (value) => `${groupThousands(roundedAmount(value).toFixed(2).replace('.', ',').replace('-', '−'))} €`;
/** Amount rounded to the cent commercially (j12d3-2: toFixed alone rounds 1.005 to 1.00); invalid values stay as toFixed showed them. @param {unknown} value @returns {number} */
const roundedAmount = (value) => { const n = Number(value || 0), r = round2(n); return Number.isFinite(r) ? r : n; };
/**
 * Text up to the first "(" ("Bambu PLA Basic (0.4 nozzle)" → "Bambu PLA Basic ") – with indexOf instead of /\(.*$/, which runs
 * quadratically when a line break follows (audit run 6, ReDoS list).
 * @param {string} s
 * @returns {string}
 */
export const beforeBracket = (s) => { const i = s.indexOf('('); return i < 0 ? s : s.slice(0, i); };
/** Position of the next line break from "from" on, otherwise the text length. @param {string} s @param {number} from @returns {number} */
const linesEnd = (s, from) => { const k = s.indexOf('\n', from); return k < 0 ? s.length : k; };
/**
 * Bracket pairs like /\(.*?\)/g (from "(" to the next ")" on the same line), but linear: the pattern restarts at every position with many "("
 * without ")" and runs quadratically.
 * @param {string} s
 * @returns {Array<[number, number]>} positions of "(" and ")"
 */
export function bracketPairs(s) {
  /** @type {Array<[number, number]>} */
  const out = [];
  let i = s.indexOf('('), closeIdx = -1, nl = -1;
  while (i >= 0) {
    if (closeIdx <= i) closeIdx = s.indexOf(')', i + 1);
    if (closeIdx < 0) break;
    if (nl <= i) nl = linesEnd(s, i + 1);
    if (nl < closeIdx) { i = s.indexOf('(', nl + 1); continue; }
    out.push([i, closeIdx]);
    i = s.indexOf('(', closeIdx + 1);
  }
  return out;
}
/** Text without bracketed parts – like s.replace(/\(.*?\)/g, replacement), but linear. @param {string} s @param {string} [replacement] @returns {string} */
export function withoutBrackets(s, replacement = '') {
  let out = '', ab = 0;
  for (const [a, z] of bracketPairs(s)) { out += s.slice(ab, a) + replacement; ab = z + 1; }
  return out + s.slice(ab);
}
/**
 * JSON block from the first "{" to the last "}" of a program output (otherwise "{}") – instead of /\{.*\}/s, which runs quadratically with many "{"
 * without "}" (audit run 6, ReDoS list).
 * @param {string} s
 * @returns {string}
 */
export const jsonBlock = (s) => { const a = s.indexOf('{'), b = s.lastIndexOf('}'); return a >= 0 && b > a ? s.slice(a, b + 1) : '{}'; };
/**
 * Fixed path of Windows PowerShell (audit run 6, A2-24: "powershell.exe" without a path searches the working directory and PATH first –
 * a file of the same name placed there would run with the rights of the service).
 * @returns {string}
 */
export const windowsPowershell = () => `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;

/**
 * CSV cell for Excel/LibreOffice (separator ";"): text starting with = + - @ would be executed by Excel as a formula –
 * it gets a ' in front (plain numbers like "-12,5" stay numbers). Semicolon, quotation mark and line break → wrapped in "…".
 * @param {unknown} value
 * @returns {string}
 */
export const csvCell = (value) => {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?[\d.,]+$/.test(text)) text = `'${text}`;
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Text for HTML (Telegram messages, SVG labels): escape & < >. @param {unknown} s @returns {string} */
export const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Split a colour code: one version for server and browser in lib/inventory/color-rules.js (the old name stays for the callers)
export { colorRgb as hexRgb } from '../inventory/color-rules.js';

/**
 * Read an amount from an input the way people type it: "1.234,56", "1234,56", "1,234.56", "12.50", "12".
 * If both period and comma occur, the later one is the decimal separator; "1.234" (groups of three) is one thousand two hundred…
 * @param {unknown} value
 * More than MAX_AMOUNT (also Infinity, 1e308 as a JSON number) is not an amount – round2 would otherwise turn it into Infinity and an
 * invoice with an amount of zero (audit run 9, F9c-02).
 * @returns {number} NaN if it is not a number
 */
export function parseAmount(value) {
  const n = amountRaw(value);
  return Math.abs(n) <= MAX_AMOUNT ? n : NaN;
}
/** "7,-" and "7.–" mean whole euros: every kind of dash after the separator reads as two zeros. @param {string} s without spaces @returns {string} */
export const wholeEuros = (s) => s.replace(/(\d[.,])[-‐-―−]{1,2}$/, (_, head) => `${head}00`);
/** largest amount an input may have (one billion euros) */
export const MAX_AMOUNT = 1e9;
/** Read an amount without a limit (see parseAmount). @param {unknown} value @returns {number} */
function amountRaw(value) {
  if (typeof value === 'number') return value; // already a number (JSON): 1.234 really is 1.234 then
  const s = wholeEuros(String(value ?? '').trim().replace(/[\s€]/g, ''));
  if (!/^-?[\d.,]+$/.test(s)) return NaN;

  const decimalSep = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  // only periods in groups of three ("1.234") = thousands; "0.400" (leading zero) stays a decimal number
  const onlyThousandDots = decimalSep === '.' && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s);
  if (onlyThousandDots) return Number(s.replace(/\./g, ''));
  const thousandSep = decimalSep === ',' ? '.' : ',';
  // Thousands separator only in groups of three before the decimal separator: "1,5.0" would otherwise be 15 (audit run 9, F9e-08)
  const [ganz] = s.split(decimalSep === '.' && s.includes('.') ? /\.(?=\d*$)/ : /,(?=\d*$)/);
  if (ganz.includes(thousandSep) && !/^-?\d{1,3}([.,]\d{3})+$/.test(ganz)) return NaN;
  return Number(s.split(thousandSep).join('').replace(',', '.'));
}

/**
 * Decimal number with comma for display and form ("0.98" → "0,98", 12.5 → "12,5"); anything else stays as it is.
 * One version for profiles, inflow and goods receipt (concept 01.12., F3).
 * @param {unknown} v
 * @returns {string}
 */
export const germanDecimal = (v) => String(v ?? '').trim().replace(/^(-?\d+)\.(\d+)$/, '$1,$2');

/**
 * Round commercially to the cent: the same function as in the browser (roundCent in lib/billing/money-rules.js).
 * @type {(n: number | string) => number}
 */
export const round2 = roundCent;

/** Kilograms to the gram: three decimal places. */
const THOUSANDTHS = 1000;
/** Round to three decimal places. @param {number} n @returns {number} */
export const round3 = (n) => Math.round(n * THOUSANDTHS) / THOUSANDTHS;

/** This many lines of the stack trace go into the log (message + locations) */
const STACK_LINES = 6;
/**
 * Read JSON, return the default for unreadable text – instead of try { JSON.parse } catch in many places (audit run 9, J9-10).
 * Meant for stored fields (settings, lists in columns) where a broken value must not disturb anything.
 * @template T
 * @param {string|null|undefined} text
 * @param {T} defaults result if text is not valid JSON
 * @returns {any} parsed value or the default
 */
export function jsonOr(text, defaults) {
  try { return JSON.parse(/** @type {string} */ (text)); } catch { return defaults; } // broken stored value: use the default
}

/**
 * Error for the background log: for real programming errors (TypeError, ReferenceError, RangeError, SyntaxError)
 * with a shortened stack trace – otherwise only "Cannot read properties of undefined" appears with no file and line. Expected
 * errors (device unreachable, HttpError) keep the short message. "fetch failed" (network unreachable) is not a programming error either,
 * although fetch throws a TypeError for it: message with the cause (e.g. ECONNREFUSED) instead of a stack trace.
 * @param {unknown} e caught error
 * @returns {string}
 */
export function errorText(e) {
  if (e instanceof TypeError && e.message === 'fetch failed') {
    const reason = /** @type {any} */ (e.cause);
    return reason ? `fetch failed (${reason.code || reason.message || reason})` : e.message;
  }
  const bug = e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError;
  if (bug && e.stack) return e.stack.split('\n').slice(0, STACK_LINES).join('\n');
  return e instanceof Error ? e.message : String(e);
}

/**
 * Round to one decimal place (grams, hours, kg) – simply via Math.round, not commercially like round2.
 * @param {number} n value
 * @returns {number}
 */
export const round1 = (n) => Math.round(n * 10) / 10;

// Selling price from cost and margin: one version for server and browser in lib/billing/money-rules.js
export { sellingPrice } from '../billing/money-rules.js';

/**
 * Display name of a spool: manufacturer, material, colour (empty parts are dropped).
 * @param {{ manufacturer?: string|null, material?: string|null, color?: string|null }} spool spool
 * @returns {string}
 */
export const spoolLabel = (spool) => [spool.manufacturer, spool.material, spool.color].filter(Boolean).join(' ');

/** Cost category as it is called now: stored expenses and old files may still say „Hotends & Düsen“. @param {string} category @returns {string} */
export const categoryNow = (category) => (category === 'Hotends & Düsen' ? 'Düsen & Hotends' : category);

/** Own public IPv6 address (not link-local, not ULA)? @param {import('node:os').NetworkInterfaceInfo} a @returns {boolean} */
export const isPublicOwnV6 = (a) => a.family === 'IPv6' && !a.internal && !/^(fe80|fc|fd)/i.test(a.address);

/** Real calendar date YYYY-MM-DD? Checks more than the format: 2026-02-30 or 2026-13-01 do not exist. @param {unknown} value @returns {boolean} */
export function isRealDate(value) {
  const s = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Earliest date any field accepts (nothing in a 3D print workshop is older; 0202 or 1026 are typos). */
export const DATE_MIN = '1990-01-01';
/** Planned dates (delivery, warranty, loan) reach at most this many years ahead: the longest warranty is 20 years. */
const DATE_YEARS_AHEAD = 30;
/** Characters of the year in a date. */
const YEAR_CHARS = 4;
/** Latest date any field accepts. @returns {string} */
export const dateMax = () => `${Number(today().slice(0, YEAR_CHARS)) + DATE_YEARS_AHEAD}-12-31`;
/** A real calendar date in a sensible year? The forms state the same limits (public/basics.js). @param {unknown} value @returns {boolean} */
export const isPlausibleDate = (value) => isRealDate(value) && String(value) >= DATE_MIN && String(value) <= dateMax();
/** "YYYY-MM-DD…" as TT.MM.JJJJ for texts people read; anything else unchanged, empty stays empty. @param {unknown} ymd @returns {string} */
export const germanDay = (ymd) => String(ymd ?? '').replace(/^(\d{4})-(\d{2})-(\d{2}).*$/s, '$3.$2.$1');
/** Why a date is refused: there is no such day, or it lies outside the limits. @param {unknown} value @param {string} field @returns {string} */
export const dateProblem = (value, field) => (isRealDate(value) ? dateRangeMessage(field) : `Ungültiges Datum in „${field}“`);
/** Latest day of a document that already exists (receipt, booking): tomorrow, so that time zones do not reject today's. @returns {string} */
export const latestDocumentDate = () => addDays(today(), 1);
/** Message for a date outside the limits. @param {string} field field name @returns {string} */
export const dateRangeMessage = (field) => `Datum in „${field}“ liegt außerhalb von ${DATE_MIN.slice(0, YEAR_CHARS)} bis ${dateMax().slice(0, YEAR_CHARS)}`;

/** Day of something done today or earlier or planned (drying, maintenance): empty = today, outside the limits = 400.
 * @param {unknown} value
 * @param {new (status: number, message: string) => Error} HttpError
 * @returns {string} */
export function dayOrToday(value, HttpError) {
  const day = String(value || today());
  if (!isPlausibleDate(day)) throw new HttpError(400, dateProblem(day, 'Datum'));
  return day;
}

/** Code for a currency the app cannot name (ISO 4217 "no currency"): never a euro amount, never an invented code. */
export const UNKNOWN_CURRENCY = 'XXX';
/** A currency as a message names it. @param {string} code @returns {string} */
export const currencyName = (code) => (code === UNKNOWN_CURRENCY ? 'fremder Währung' : code);
/** Other spellings of a currency as shops, mails and receipts write them. Crowns count only with their country. */
const CURRENCY_SPELLINGS = { '€': 'EUR', EURO: 'EUR', EUROS: 'EUR', $: 'USD', US$: 'USD', DOLLAR: 'USD', 'US DOLLAR': 'USD', '£': 'GBP', PFUND: 'GBP',
  'PFUND STERLING': 'GBP', 'BRITISCHE PFUND': 'GBP', 'BRITISCHES PFUND': 'GBP', 'FR.': 'CHF', SFR: 'CHF', 'SFR.': 'CHF', FRANKEN: 'CHF',
  'SCHWEIZER FRANKEN': 'CHF', 'ZŁ': 'PLN', 'ZŁOTY': 'PLN', ZLOTY: 'PLN', 'KČ': 'CZK', FT: 'HUF', '¥': 'JPY', YEN: 'JPY', KR: 'KR',
  'SCHWEDISCHE KRONE': 'SEK', 'SCHWEDISCHE KRONEN': 'SEK', 'NORWEGISCHE KRONE': 'NOK', 'NORWEGISCHE KRONEN': 'NOK', 'DÄNISCHE KRONE': 'DKK',
  'DÄNISCHE KRONEN': 'DKK', 'TSCHECHISCHE KRONE': 'CZK', 'TSCHECHISCHE KRONEN': 'CZK' };
/** A three-letter code with nothing but signs around it: "EUR.", "EUR (€)". */
const BARE_CODE = /^([A-Z]{3})[^\p{L}]*$/u;
/** Currency code of a shop, mail or receipt ("€" is EUR, "$" is USD); null = none named. @param {unknown} value @returns {string|null} */
export function currencyCode(value) {
  const s = String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, ' ');
  if (!s) return null;
  if (Object.hasOwn(CURRENCY_SPELLINGS, s)) return CURRENCY_SPELLINGS[/** @type {keyof typeof CURRENCY_SPELLINGS} */ (s)];
  return BARE_CODE.exec(s)?.[1] ?? UNKNOWN_CURRENCY;
}

/**
 * "Content-Disposition" header for a download: ASCII fallback name (without " \ and control characters, umlauts → _)
 * plus filename* per RFC 6266/5987 with the real name in UTF-8. Never a 500 error because of characters outside latin1.
 * @param {string | null | undefined} name file name
 * @returns {string}
 */
export const attachmentHeader = (name) => {
  const n = String(name || 'file').replace(/[\u0000-\u001f\u007f/\\]/g, '_');
  const ascii = n.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(n).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
};

/**
 * Wait.
 * @param {number} ms milliseconds
 * @returns {Promise<void>}
 */
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Median of a list of numbers (for an even count, the mean of the two middle values).
 * @param {number[]} values
 * @returns {number|null} null for an empty list
 */
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Group a list by a key (order is kept). @template T, K @param {T[]} rows @param {(row: T) => K} keyOf @returns {Map<K, T[]>} */
export function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

/** A request with `redirect: 'error'` met a redirect: credentials and content never go on to another address. @param {any} e @returns {boolean} */
export const redirectRefused = (e) => /unexpected redirect/.test(e?.cause?.message || '');
/** What the owner reads then */
export const REDIRECT_TEXT = 'die Adresse leitet weiter. Trag die Zieladresse ein';

/**
 * fetch for a device or service: a missing answer is described in words (the raw error says "fetch failed" or "aborted due to timeout").
 * @param {string} name what is asked, shown to the owner
 * @param {string} url address
 * @param {RequestInit} options request
 * @returns {Promise<Response>}
 * @throws {Error} if there is no answer
 */
export async function fetchExplained(name, url, options) {
  try { return await fetch(url, options); } catch (e) {
    const slow = /** @type {Error} */ (e).name === 'TimeoutError';
    if (redirectRefused(e)) throw new Error(`${name}: ${REDIRECT_TEXT}.`, { cause: e });
    throw new Error(`${name}: ${slow ? 'keine Antwort in der vorgegebenen Zeit' : 'nicht erreichbar'}. Prüf die Adresse und die Verbindung.`, { cause: e });
  }
}
/** Largest answer of a device that jsonExplained reads; Home Assistant with all states is the biggest and asks for more */
const DEVICE_ANSWER_BYTES = 5 * 1024 * 1024;
/** Does the address carry a login (http://name:password@…)? fetch refuses such an address every time. @param {string} address @returns {boolean} */
export function hasLogin(address) {
  try { const u = new URL(address); return !!(u.username || u.password); } catch { return false; /* no address at all: checked elsewhere */ }
}
/** What to do about an address with a login */
export const LOGIN_TEXT = 'Trag die Adresse ohne Benutzer und Passwort ein. Eine Anmeldung in der Adresse (name:passwort@…) geht hier nicht.';

/**
 * JSON body of a device or service; anything else (a login page, half an answer, far too much) is named as such.
 * @param {string} name what was asked
 * @param {Response} response answer
 * @param {number} [maxBytes] largest answer
 * @returns {Promise<any>}
 * @throws {Error} if the body is too large or not JSON
 */
export async function jsonExplained(name, response, maxBytes = DEVICE_ANSWER_BYTES) {
  const body = await readWithLimit(response, maxBytes, `${name}: Antwort`);
  try { return JSON.parse(body.toString('utf8')); } catch (e) { throw new Error(`${name}: unverständliche Antwort. Prüf die Adresse.`, { cause: e }); }
}

/**
 * Read the response, but at most maxBytes (camera images): larger responses are aborted without reading them completely.
 * @param {Response} r response
 * @param {number} [maxBytes] limit in bytes (default 10 MB like lib/util/image-signature.js)
 * @param {string} [what] subject word of the error message
 * @returns {Promise<Buffer>}
 */
export async function readWithLimit(r, maxBytes = MAX_CAMERA_IMAGE_BYTES, what = 'Kamera: Bild') {
  const len = Number(r.headers.get('content-length') || 0);
  if (len > maxBytes || !r.body) { await r.body?.cancel().catch(() => { /* not needed */ }); if (len > maxBytes) throw new Error(`${what} zu groß`); return Buffer.alloc(0); }
  const { parts, sum } = await collect(r.body, maxBytes).catch(() => { throw new Error(`${what} kam nicht vollständig an (Übertragung abgebrochen)`); });
  if (sum > maxBytes) throw new Error(`${what} zu groß`);
  return Buffer.concat(parts);
}

/**
 * Read a body up to the limit.
 * @param {AsyncIterable<Uint8Array>} body
 * @param {number} maxBytes
 * @returns {Promise<{ parts: Buffer[], sum: number }>} sum above maxBytes: too large
 */
async function collect(body, maxBytes) {
  const parts = [];
  let sum = 0;
  for await (const piece of body) {
    sum += piece.length;
    if (sum > maxBytes) break; // leaving the loop also aborts the download
    parts.push(Buffer.from(piece));
  }
  return { parts, sum };
}

/** Number, or null for empty and unreadable values (printers report both). @param {unknown} v @returns {number|null} */
export const numberOrNull = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/** The number a Home Assistant state stands for; empty, "unknown", "unavailable" and other words are no value. @param {unknown} s */
export const haNumber = (s) => numberOrNull(String(s ?? '').trim());
/** What a sensor said that is no number. @param {unknown} s @returns {string} */
export const haSaid = (s) => (String(s ?? '').trim() ? `Sensor meldet „${String(s).trim()}“ statt einer Zahl` : 'Sensor meldet keinen Wert');

/** Briefly give other requests precedence. @returns {Promise<void>} */
export const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

/** Does this table exist? @param {import('../core/types.js').Db} db @param {string} name @returns {boolean} */
export const tableExists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

/** Note a stocktaking leaves on a booked-out spool; group 2 = date */
export const INV_NOTE = /(?<!\s)\s*(·\s*)?bei Inventur (\d{1,2}\.\d{1,2}\.\d{4}) nicht gefunden/;

/**
 * Why a file cannot be read back. Nothing readable in it at all means it is no package, for example a damaged .db.
 * @param {number} files number of files found in it
 * @returns {string}
 */
export const noDatabaseText = (files) => (files ? 'Im Paket fehlt die Datenbank (layerholm.db)'
  : 'Die Datei ist beschädigt oder keine Sicherung von Layerholm (weder Datenbank noch Paket). Nimm eine andere Sicherung');
