'use strict';
/*
 * Layerholm – basics that (almost) every other file uses. Loads right after types.js.
 * Contents: fixed values, shorthands ($, $$), number/date formats, esc() against HTML injection, storage in the
 * browser (store), server calls (api), notices at the bottom (toast …), colors, status names, shared data (state),
 * saving files (saveBlob, downloadFile) and the signed-in account (me, isAdmin).
 * stock domain logic (FIELDS, loadSuggest, location helpers loc…, tareOf, undoChange) is in stock-basics.js.
 * All top-level names are global (classic script) – overview: `node tools/global-names.mjs` generates tools/global-names.md (not in Git).
 */
// Prefix: none – basic names without a prefix (exception: the list of prefix-free files in tools/global-names.mjs)

/* ---------- Fixed values ---------- */
const TOAST_MS = 6000;              // normal notice at the bottom
const TOAST_ERROR_MS = 10000;       // an error stays longer
const TOAST_LETTER_MS = 80;         // a long sentence stays as long as it takes to read …
const TOAST_LONG_MS = 15000;        // … but no longer than this
/** How long a notice stays. @param {string} msg @param {number} [least] @returns {number} */
const toastTime = (msg, least = TOAST_MS) => Math.min(TOAST_LONG_MS, Math.max(least, String(msg).length * TOAST_LETTER_MS));
const TOAST_FREE_MS = 1000;         // a notice nobody asked for looks again after this time whether the place is free
const TOAST_BUTTON_MS = 12000;      // notice with a button (undo) stays longer so it can be caught
const SPOOLS_MAX_AGE_MS = 60000;    // how long the cached spool list in ensureSpools() stays valid
const DEFAULT_SPOOL_G = 1000;       // spool without weight = 1 kg
const SAMPLE_MAX_G = 50;            // up to here a roll is a sample without its own spool (server: lib/util/util.js)
/** Is a roll of this nominal weight a sample? @param {unknown} weightG @returns {boolean} */
const isSampleSize = (weightG) => Number(weightG) > 0 && Number(weightG) <= SAMPLE_MAX_G;
const MS_PER_DAY = 86400000;
/**
 * Button that deletes a stored secret (wired by secretDeleteWire); hidden while nothing is stored.
 * @param {string} name
 * @param {string} label
 * @param {unknown} stored
 * @param {number} [id] record the secret belongs to
 * @returns {string} HTML
 */
const secretDeleteHtml = (name, label, stored, id) => `<button type="button" class="btn sm" data-secret-delete="${name}" data-id="${id ?? ''}"${
  stored ? '' : ' hidden'}>${label}</button>`;
/**
 * Delete buttons of stored secrets: ask first, then delete on the server.
 * @param {ParentNode} box
 * @param {string} name
 * @param {(button: HTMLElement) => Promise<unknown>} remove deletes on the server and redraws
 * @returns {void}
 */
function secretDeleteWire(box, name, remove) {
  $$(`[data-secret-delete="${name}"]`, box).forEach((button) => button.addEventListener('click', lockedClick(async () => {
    if (!confirm(`${button.textContent}?\n\nDie App vergisst den gespeicherten Wert. Brauchst du ihn wieder, trägst du ihn neu ein.`)) return;
    try { await remove(button); toast('Gelöscht'); } catch (e) { fail(e); }
  })));
}
/** Show or hide such a button after a save. @param {ParentNode} box @param {string} name @param {unknown} stored @returns {void} */
function secretDeleteShow(box, name, stored) {
  const button = /** @type {HTMLElement|null} */ ($(`[data-secret-delete="${name}"]`, box));
  if (button) button.hidden = !stored;
}
/** Singular or plural word for a count: plural(1, 'Tag', 'Tage') is 'Tag'; 0 takes the plural.
 * @param {unknown} n
 * @param {string} one
 * @param {string} many
 * @returns {string} */
const plural = (n, one, many) => (Number(n) === 1 ? one : many);
/** The number with its word: "1 Datei", "2 Dateien". @param {unknown} n
 * @param {string} one
 * @param {string} many */
const counted = (n, one, many) => `${n} ${plural(n, one, many)}`;
/** fmtNum with its noun; the noun follows the number as shown (1,04 days reads "1 Tag"). @returns {string} */
const countText = (/** @type {number} */ n, /** @type {number} */ digits, /** @type {string} */ one, /** @type {string} */ many) => {
  const shown = fmtNum(n, digits);
  return `${shown} ${shown === '1' ? one : many}`;
};
/** Usage line of a hotend or build plate. @param {{ prints: number, hours: number, grams: number, failed?: number, unrated?: number }} u @returns {string} */
const usageText = (u) => `${u.prints} ${plural(u.prints, 'Druck', 'Drucke')} · ${pagesFmtHours(u.hours)} · ${fmtNum(u.grams / 1000, 2)} kg${
  u.failed ? ` · ${u.failed} ${plural(u.failed, 'Fehldruck', 'Fehldrucke')}` : ''}${u.unrated ? ` · ${u.unrated} noch nicht bewertet` : ''}`;
const PRICE_EPSILON = 0.005;        // prices count as equal within half a cent
const FOCUS_DELAY_MS = 100;         // focus only once the window is open (otherwise the keyboard does not pop up)
const STOCK_EMPTY_PAGE = 150;       // this many used-up spools are shown first by the stock
const FORECAST_SOON_DAYS = 21;      // show the empty forecast only if it is due within 3 weeks
const FDB_SEARCH_DELAY_MS = 300;    // search the filament database only once typing pauses briefly
const FDB_MIN_QUERY = 2;
const PURCHASES_SHOWN = 30;         // "recent receipts"
const DEFAULT_SHIPPING_EUR = 4.95;  // shipping estimate when the server returns no value
const TARE_MIN_G = 20;              // plausible weight of an empty spool
const TARE_MAX_G = 3000;
const REMAINING_QUICK_STEPS = [25, 50, 100, 250]; // quick keys „− n g“ for the remaining weight
const SPOOL_STATUS_ORDER = { opened: 0, new: 1, empty: 2 }; // in lists: in use first
// next step of a spool: [new status, button label]
const SPOOL_NEXT_ACTION = { new: ['opened', 'Anbrechen'], opened: ['empty', 'Verbraucht'], empty: ['new', 'Zurückholen'] };
const FILAMENT_RADIUS_CM = 0.0875;  // 1,75-mm-Filament
const DEFAULT_DENSITY = 1.24;       // PLA, when neither the profile nor the material supplies a density
const CAPS_PER_PLATE = 16;
const CAP_HOLE_DEFAULT = '55';
const CAP_HOLE_MIN_MM = 30;
const CAP_HOLE_MAX_MM = 80;
const HEAT_CAP_FIRST_NO = 901;      // heat-resistant lids have numbers from 901 on
const CLIP_MAX_BYTES = 40 * 1024 * 1024;
const LOST_SCAN_MAX_AGE_MS = 5 * 60000;
const LIB_BADGE_INTERVAL_MS = 15000;
const PRINT_BADGE_INTERVAL_MS = 60000;
const WHATSNEW_RETRY_MS = 2000;
const WHATSNEW_MAX_TRIES = 150;

/**
 * First matching element (short form of querySelector).
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLElement|null}
 */
const $ = (sel, root = document) => root.querySelector(sel);
/**
 * All matching elements as a real array (short form of querySelectorAll).
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLElement[]}
 */
const $$ = (sel, root = document) => [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(sel))];
/*
 * Form elements with the matching type – instead of casting `$('#x')` with `@type {HTMLInputElement}` everywhere.
 * They check nothing: if the element is missing they return null like $ (inputValue then throws on null `.value` as before).
 */
/**
 * Input field (input) by selector.
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLInputElement}
 */
const inputEl = (sel, root = document) => /** @type {HTMLInputElement} */ ($(sel, root));
/**
 * Current value of an input, select or text field (throws if the element does not exist).
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {string}
 */
const inputValue = (sel, root = document) => inputEl(sel, root).value;
/**
 * Select list (select) by selector.
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLSelectElement}
 */
const selectionField = (sel, root = document) => /** @type {HTMLSelectElement} */ ($(sel, root));
/**
 * Multi-line text field (textarea) by selector.
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLTextAreaElement}
 */
const textareaEl = (sel, root = document) => /** @type {HTMLTextAreaElement} */ ($(sel, root));
/**
 * Button (button) by selector.
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLButtonElement}
 */
const buttonEl = (sel, root = document) => /** @type {HTMLButtonElement} */ ($(sel, root));
/**
 * Form (form) by selector.
 * @param {string} sel CSS selector
 * @param {ParentNode} [root=document] search scope
 * @returns {HTMLFormElement}
 */
const formEl = (sel, root = document) => /** @type {HTMLFormElement} */ ($(sel, root));
const view = $('#view');

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
/**
 * Amount as euros in German format; invalid counts as 0. Negative amounts carry the minus sign (U+2212), as the document rows do.
 * @param {number|string|null} n amount
 * @returns {string}
 */
const fmtEur = (n) => (typeof me !== 'undefined' && me?.areas?.prices === false ? '– €' : eur.format(Number(n) || 0).replace('-', '−'));
/** Price of a stored item: 0 is the column default, so it reads "ohne Preis". @param {number|string|null} n amount @returns {string} */
const fmtItemPrice = (n) => (Number(n) || fmtEur(n) === '– €' ? fmtEur(n) : 'ohne Preis');
/**
 * Note where costs contain a spool without a price: its material counts as 0 €, nothing is estimated.
 * @param {Array<{ spool_id?: number|null, grams?: number, cost?: number, label?: string }>} items filament items of one or more prints
 * @param {string} [tail] further sentence, e.g. that a price does not change booked prints
 * @returns {string} HTML with a link to each such spool; empty when every spool item has a cost
 */
function unpricedSpoolsHtml(items, tail = '') {
  const free = new Map((items || []).filter((i) => i.spool_id && i.grams >= 1 && i.cost === 0).map((i) => [i.spool_id, i.label]));
  if (!free.size) return '';
  const links = [...free].map(([id, label]) => `<a href="#spool?id=${id}">${esc(label || 'Rolle')} ›</a>`).join(' · ');
  const head = free.size === 1 ? 'Eine Rolle ohne Preis ist dabei, ihr Material zählt mit 0 €.' : 'Rollen ohne Preis sind dabei, ihr Material zählt mit 0 €.';
  return `<div class="warn-txt small unpriced-note">${head}${tail ? ` ${tail}` : ''} ${links}</div>`;
}
/** Sentence for booked prints: a price entered later does not change them. */
const UNPRICED_BOOKED = 'Ein Preis an der Rolle gilt erst für neue Buchungen.';
/** Purchase amount or expense; empty when the server leaves it out for `Nur ansehen` (also for a sum over such amounts). @param {any} [n] number @returns {string} */
const fmtPaid = (n) => (n === undefined || Number.isNaN(n) ? '' : fmtEur(n));
/**
 * Number in German format with at most d decimal places; invalid counts as 0.
 * @param {number|string|null} n
 * @param {number} [d=1] at most this many decimal places
 * @returns {string}
 */
const fmtNum = (n, d = 1) => (Number(n) || 0).toLocaleString('de-DE', { maximumFractionDigits: d });
/** Percent with a no-break space: the sign never stands on another line than its figure. @param {number|string} n @returns {string} */
const fmtPct = (n) => `${n}\u00a0%`;
/** Grams per kilogram; from BELOW_KG_G on a weight reads as "1 kg" (999.6 g rounds up). */
const KG_G = 1000, BELOW_KG_G = 999.5;
/**
 * Weight as text: below 1 kg in whole grams ("50 g", never "0,1 kg"), from 1 kg on in kg.
 * @param {number|string|null} grams
 * @param {number} [d=1] at most this many decimal places for kg
 * @returns {string}
 */
const fmtWeight = (grams, d = 1) => ((Number(grams) || 0) < BELOW_KG_G ? `${fmtNum(grams, 1)}\u00a0g` : `${fmtNum(Number(grams) / KG_G, d)}\u00a0kg`);
/** fmtWeight for a value the server sends in kg. @param {number|string|null} kg @param {number} [d=1] @returns {string} */
const fmtKg = (kg, d = 1) => fmtWeight(Number(kg) * KG_G, d);
/**
 * ISO date (JJJJ-MM-TT) as TT.MM.JJJJ; empty = „–“. The result goes into HTML at many places, so it never holds characters of markup.
 * @param {string|null|undefined} s ISO date
 * @returns {string}
 */
const fmtDate = (s) => (s ? String(s).replace(/[<>&"']/g, '').split('-').reverse().join('.') : '–');
/**
 * A disabled button loses the keyboard focus to the page, and a window opened meanwhile gives it back to the page on closing (art A5).
 * Call before disabling; the returned function, called after enabling, puts the focus back on the button, after the window if one is open.
 * @param {HTMLElement} btn
 * @returns {() => void}
 */
function focusReturn(btn) {
  if (typeof document !== 'object' || document.activeElement !== btn) return () => {};
  return () => {
    const dialog = /** @type {HTMLDialogElement|null} */ (document.querySelector('dialog[open]'));
    /** Once no window is open any more. */
    const back = () => {
      if (dialog?.open) return;
      dialog?.removeEventListener('close', back);
      if (btn.isConnected && document.activeElement === document.body) btn.focus({ preventScroll: true });
    };
    if (dialog && !dialog.contains(btn)) dialog.addEventListener('close', back);
    else if (document.activeElement === document.body && btn.isConnected) btn.focus({ preventScroll: true });
  };
}
/**
 * Block a button during a request and show "…" (or text); always release it afterwards – even after an error that
 * appears as a notice (fail). For new buttons instead of a hand-written disabled = true (concept 01.12., stage 4).
 * staysBlocked: stay blocked after success (with the label the action set, e.g. a check mark) – for buttons that only count once
 * or whose view is redrawn, closed or left afterwards (otherwise the old button would be clickable again until then:
 * booking/saving twice); only an error releases it. If the action catches its own errors, it always stays blocked.
 * An action that returns false has done nothing (a question was cancelled): the button is released.
 * @param {HTMLButtonElement} btn
 * @param {() => Promise<unknown>} action
 * @param {string|null} [text] label during the request; null = keep the label (buttons with an image)
 * @param {{ staysBlocked?: boolean }} [options]
 * @returns {Promise<void>}
 */
async function withBusy(btn, action, text = '…', { staysBlocked = false } = {}) {
  const before = btn.textContent, refocus = focusReturn(btn);
  btn.disabled = true;
  if (text !== null) btn.textContent = text;
  try {
    if (await action() !== false && staysBlocked) return;
  } catch (err) { fail(err); }
  btn.disabled = false;
  if (text !== null) btn.textContent = before;
  refocus();
}
/**
 * Click handler for a button that creates, counts or books something: locked while the action runs, so a double tap acts once.
 * @param {(e: Event) => unknown} action
 * @returns {(e: Event) => void}
 */
const lockedClick = (action) => (e) => { withBusy(/** @type {HTMLButtonElement} */ (e.currentTarget), async () => action(e), null); };
/**
 * Submit handler of a form in the page: while the action runs the form takes no second submit, a double tap acts once.
 * @param {(e: SubmitEvent) => unknown} action
 * @returns {(e: SubmitEvent) => void}
 */
const lockedSubmit = (action) => (e) => {
  e.preventDefault();
  const form = /** @type {HTMLFormElement} */ (e.currentTarget), buttonEl = /** @type {HTMLButtonElement|null} */ (e.submitter);
  if (form.dataset.busy) return;
  form.dataset.busy = '1';
  const refocus = buttonEl && focusReturn(buttonEl);
  if (buttonEl) buttonEl.disabled = true;
  (async () => {
    try { await action(e); } catch (err) { fail(err); }
    delete form.dataset.busy;
    if (buttonEl) buttonEl.disabled = false;
    refocus?.();
  })();
};
/** Time with year: „01.12.2026, 14:05“ */
const TIME_WITH_YEAR = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
/** Time without year (short lists, readings): „01.12., 14:05“ */
const TIME_WITHOUT_YEAR = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' };
/**
 * Timestamp (ISO) for display – one version instead of seven identical format specs (concept 01.12., stage 4).
 * @param {string|number|null|undefined} iso time
 * @param {{ withoutYear?: boolean, replacement?: string }} [options] replacement: text to show when there is no timestamp
 * @returns {string}
 */
const fmtDateTime = (iso, { withoutYear = false, replacement = '' } = {}) =>
  (iso ? new Date(iso).toLocaleString('de-DE', /** @type {Intl.DateTimeFormatOptions} */ (withoutYear ? TIME_WITHOUT_YEAR : TIME_WITH_YEAR)) : replacement);
/** Bytes per GB and per MB (binary prefix like the server) */
const BYTES_PER_GB = 1073741824, BYTES_PER_MB = 1048576, BYTES_PER_KB = 1024;
/** below this size fmtBytes shows one decimal place */
const BYTES_MB_COMMA_UNDER = 10 * BYTES_PER_MB;
/**
 * Readable size: "1.2 GB", "3.4 MB", "120 MB"; no value gives "–" (storage, backup, library, status, wishes, purchase receipts).
 * @param {number|null|undefined} b size in bytes
 * @returns {string}
 */
const fmtBytes = (b) => {
  if (b == null) return '–';
  if (b >= BYTES_PER_GB) return `${fmtNum(b / BYTES_PER_GB, 1)}\u00a0GB`;
  if (b < BYTES_PER_MB) return `${Math.max(0, b) === 0 ? 0 : Math.max(1, Math.round(b / BYTES_PER_KB))}\u00a0KB`; // small files not as "0 MB"
  return `${fmtNum(Math.max(0, b) / BYTES_PER_MB, b < BYTES_MB_COMMA_UNDER ? 1 : 0)}\u00a0MB`;
};
/**
 * Read file as data: URL (logo, mail attachment).
 * @param {Blob} file
 * @returns {Promise<string>}
 */
const fileAsDataUrl = (file) => new Promise((ok, bad) => {
  const reader = new FileReader();
  reader.onload = () => ok(String(reader.result));
  reader.onerror = () => bad(new Error('Datei nicht lesbar'));
  reader.readAsDataURL(file);
});
/**
 * Date as YYYY-MM-DD in local time (toISOString would be UTC – one day too early between 0 and 2 a.m.)
 * @param {Date} d
 * @returns {string} JJJJ-MM-TT
 */
const localIsoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Today's date (local time) as JJJJ-MM-TT. @returns {string} */
const today = () => localIsoDate(new Date());
/** The day n days from today as JJJJ-MM-TT. @param {number} n @returns {string} */
const daysFromToday = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localIsoDate(d); };
// Limits of every date field, the same as on the server (lib/util/util.js DATE_MIN, dateMax): a year like 3024 is a typo
const DATE_INPUT_MIN = '1990-01-01';
const DATE_INPUT_YEARS_AHEAD = 30;
// Days a wish or pickup appointment may lie ahead (lib/guests/wish-appointment.js MAX_APPOINTMENT_DAYS)
const DATE_APPOINTMENT_DAYS = 366;
/** min and max of a date field. @param {string} [max] @param {string} [min] @returns {string} HTML attributes */
const dateAttrs = (max = `${new Date().getFullYear() + DATE_INPUT_YEARS_AHEAD}-12-31`, min = DATE_INPUT_MIN) => ` min="${min}" max="${max}"`;
/** Limits of a date that already happened (receipt, booking): at most tomorrow. @returns {string} HTML attributes */
const documentDateAttrs = () => dateAttrs(daysFromToday(1));
// A–Z, numbers sorted naturally (AMS 2 Pro 2 before AMS 2 Pro 10)
const azCollator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
/**
 * Comparison for sort(): A–Z, numbers sorted naturally (AMS 2 Pro 2 before AMS 2 Pro 10), empty values as ''.
 * @param {string|number|null|undefined} a
 * @param {string|number|null|undefined} b
 * @returns {number}
 */
const sortAZ = (a, b) => azCollator.compare(String(a || ''), String(b || ''));
let textCutCharacters = null;
/** `text` cut to at most `max` units, never half an emoji (server: shared/cut-text.js). @param {unknown} text @param {number} max @returns {string} */
function textCut(text, max) {
  const full = String(text);
  if (full.length <= max) return full;
  textCutCharacters ||= new Intl.Segmenter();
  return full.slice(0, textCutCharacters.segment(full).containing(max).index);
}
/** Make text safe for HTML output (& < > " ' escaped); null/undefined = ''. @param {string|number|boolean|null|undefined} v @returns {string} */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/**
 * Read a number from an input (German comma, thousands dots, €, spaces allowed): grams, pieces, metres - „1.000“ is a thousand,
 * „1.5“ and „0.400“ stay decimals. Fill such a field with a comma as decimal separator. Invalid = 0.
 * @param {string|number|null|undefined} v
 * @returns {number}
 */
const parseNum = (v) => {
  const n = readNumberText(v, true);
  return Number.isFinite(n) ? n : 0;
};
/**
 * What was typed, for a request: null = empty, the number if readable, otherwise the text itself, so that the server refuses it
 * instead of storing a silent 0.
 * @param {string|number|null|undefined} v
 * @returns {string|number|null}
 */
const typedNumber = (v) => {
  if (String(v ?? '').trim() === '') return null;
  const n = readNumberText(v, true);
  return Number.isFinite(n) ? n : String(v);
};
/**
 * Value for a text field that parseNum or the server reads again: a number gets a decimal comma, so that 12.345 g is not read as
 * twelve thousand; typed text stays exactly as typed. Fields for grams, pieces and metres are text fields, never type="number":
 * that hands on „1,000“ as "1.000".
 * @param {string|number|null|undefined} v
 * @returns {string}
 */
const numberText = (v) => (typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''));
/** Attributes of a text field for a quantity: keypad with a comma, and the browser rejects text that is not a number. */
const QUANTITY_ATTRS = 'inputmode="decimal" pattern="\\s*[0-9]+([.,][0-9]+)*\\s*" title="Zahl, z. B. 1000 oder 12,5"';
/**
 * Amount of money from an input – same rules as the server (lib/util/util.js parseAmount): additionally "1.234"
 * (groups of three, no leading zero) counts as over a thousand euros. Invalid = 0.
 * @param {string|number|null|undefined} v
 * @returns {number}
 */
const parseMoney = (v) => {
  // like the server (lib/util/util.js parseAmount): no exponent notation, at most MAX_AMOUNT_INPUT (audit run 9, F9c-02)
  if (typeof v !== 'number' && /[eE]/.test(String(v ?? ''))) return 0;
  const n = readNumberText(v, true);
  return Number.isFinite(n) && Math.abs(n) <= MAX_AMOUNT_INPUT ? n : 0;
};
/** largest amount of an input – one billion euros, like the server-side maximum amount in lib/util/util.js */
const MAX_AMOUNT_INPUT = 1e9;
/**
 * Read number text: if both a dot and a comma occur, the later one is the decimal separator ("1.234,56", "1,234.56"); a lone comma
 * is a decimal comma. With thousandDots (quantities and amounts) "1.234" counts as a thousand.
 * @param {string|number|null|undefined} v
 * @param {boolean} thousandDots
 * @returns {number} NaN if it is not a number
 */
function readNumberText(v, thousandDots) {
  if (typeof v === 'number') return v;
  // "7,-" and "7.–" mean whole euros, like the server (lib/util/util.js wholeEuros)
  const s = String(v ?? '').trim().replace(/\s|€/g, '').replace(/(\d[.,])[-‐-―−]{1,2}$/, '$100');
  if (!s) return NaN;
  if (thousandDots && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ''));
  const decimalSep = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  const thousandSep = decimalSep === ',' ? '.' : ',';
  return Number(s.split(thousandSep).join('').replace(',', '.'));
}
// sellingPrice, grossFromNet, netFromGrossRaw, roundCent, colorRgb, colorDistancePerceived, colorDistanceHex and the color thresholds come
// from the server (/gen/rules.js built from lib/billing/money-rules.js and lib/inventory/color-rules.js) – one version for server and browser (J8-05, J7-6)
const store = {
  /**
   * Read a value from localStorage (JSON); if it is missing or unreadable, the default applies.
   * @param {string} k key
   * @param {any} [def] default
   * @returns {any}
   */
  get(k, def) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : def;
    } catch { return def; }
  },
  // without storage (private window, full): settings then only last until reload
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* see above */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* see above */ } },
};

/** Booking was queued offline: its own error so windows still close (otherwise one taps again) @returns {Error & { queued: boolean }} */
const queuedError = () => Object.assign(new Error(
  '📴 Server nicht erreichbar. Die App hat die Buchung auf diesem Gerät vorgemerkt und fragt nach, sobald der Server wieder da ist.'), { queued: true });
// Reverse proxy reports "server gone" (502/503 with no answer from the app: the request never arrived) → treated like offline.
// Not 504: there the app has often already carried out the booking and only the answer came too late – otherwise it would be booked twice.
const PROXY_DOWN_STATUS = [502, 503];
/**
 * Queue a write request on the device (feature "offline"); true = queued
 * @param {string} method HTTP method
 * @param {string} url path without „/api/“
 * @param {object|undefined} body request data
 * @returns {boolean}
 */
function apiQueueOffline(method, url, body) {
  return method !== 'GET' && offlineQueue(method, url, body);
}
/** Offline read (sw.js): the answer came from the device's storage @param {Response} res @returns {void} */
function apiMarkOffline(res) {
  offlineMark(apiSwHeader(res, 'offline') ? apiSwHeader(res, 'cached-at') || '?' : null);
}
/**
 * Marker header of sw.js.
 * @param {Response} res
 * @param {'offline'|'cached-at'} name
 * @returns {string|null}
 */
function apiSwHeader(res, name) {
  return res.headers.get(`x-layerholm-${name}`);
}
/**
 * Session expired or signed out → clear the offline storage and show the sign-in
 * @param {{ auth?: boolean, setup?: boolean }} data server answer on 401
 * @returns {void}
 */
function apiSessionExpired(data) {
  try { if (window.caches) caches.delete('lh-offline-v2'); } catch { /* without the Cache API there is nothing to clear */ }
  authShowLogin(!!data.setup);
}
const API_NO_CONNECTION = 'Keine Verbindung zu Layerholm. Prüfe WLAN oder Netzwerk und versuche es noch einmal.';
// The browser reports a server it cannot reach in English ("Failed to fetch", "Load failed"): every caller of fetch gets this instead.
if (window.fetch) {
  const browserFetch = window.fetch.bind(window);
  window.fetch = (...args) => browserFetch(...args).catch((e) => { throw e.name === 'TypeError' ? new Error(API_NO_CONNECTION, { cause: e }) : e; });
}
/** The error of a refused request, with what the server says about it. @param {any} data answer of the server @param {number} status @returns {Error} */
const apiError = (data, status) => Object.assign(new Error((data && data.error) || `Fehler ${status}`), { hint: (data && data.hint) || '',
  certificate: (data && data.certificate) || null, duplicate: !!(data && data.duplicate), lent: !!(data && data.lent), in_slot: !!(data && data.in_slot),
  occupied: (data && data.occupied) || null, alarm: !!(data && data.alarm), confirm: !!(data && data.confirm),
  reason: (data && data.reason) || '', status });
/** Tell leave-guard.js that the server stored something: what was typed before is safe. @param {number} sent time of the request @returns {void} */
function apiSaved(sent) { document.dispatchEvent(new CustomEvent('layerholm:saved', { detail: sent })); }
/**
 * Request to the app's own API (/api/…), data to and fro as JSON.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} url  path without „/api/“, e.g. 'spools/12'
 * @param {object} [body]
 * @returns {Promise<any>} answer of the server (or null on an empty answer)
 * @throws {Error} error message of the server; booking queued offline: error with `queued: true`
 */
async function api(method, url, body) {
  const sent = performance.now();
  let res, data = null;
  try {
    res = await fetch('/api/' + url, { method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    // server not reachable: queue the booking on the device, ask again later
    if (apiQueueOffline(method, url, body)) throw queuedError();
    throw new Error(errorText(e.message), { cause: e });
  }
  apiMarkOffline(res);
  try { data = await res.json(); } catch { /* empty answer or no JSON: data stays null */ }
  if (!data && PROXY_DOWN_STATUS.includes(res.status) && apiQueueOffline(method, url, body)) throw queuedError();
  if (res.status === 401 && data && data.auth) apiSessionExpired(data);
  if (!res.ok) {
    if (data && (data.alarm || data.reason === 'bin_taken')) return apiAsks(method, url, body, apiError(data, res.status));
    throw apiError(data, res.status);
  }
  if (method !== 'GET' && !url.startsWith('invoices/preview/')) apiSaved(sent); // a preview stores nothing, what was typed stays unsaved
  return data;
}

/**
 * The server asks before it does it: a smoke alarm, or a taken compartment (bins.js).
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} url
 * @param {any} body
 * @param {any} question
 * @returns {Promise<any>}
 */
const apiAsks = (method, url, body, question) => (question.alarm ? apiDespiteAlarm : binsAskTaken)(method, url, body, question);

/**
 * The server asks first: the smoke detector reports an alarm. With a yes the request goes out again.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} url path without „/api/“
 * @param {object} body
 * @param {Error} question the answer of the server, its message is the question
 * @returns {Promise<any>} answer of the server
 */
async function apiDespiteAlarm(method, url, body, question) {
  if (!confirm(question.message)) throw new Error('Nicht eingeschaltet, der Rauchmelder meldet Alarm');
  return api(method, url, { ...body, despite_alarm: true });
}

/**
 * A late answer belongs to the part of the page that asked for it. Once that part is gone (page left or drawn anew) the answer is dropped and the
 * code waiting for it never runs: nothing throws on a missing field, and nothing is drawn into another page that has the same ids.
 * @template T
 * @param {Element|null} part element that stood there when the request was sent
 * @param {Promise<T>} request
 * @returns {Promise<T>}
 */
function whenShown(part, request) {
  /** A promise that never settles: whoever waits for it just stops. @returns {Promise<T>} */
  const dropped = () => new Promise(() => {});
  return request.then((v) => (part?.isConnected ? v : dropped()), (e) => {
    if (!part?.isConnected) return dropped();
    throw e;
  });
}

/** How long a window or page holds back its first drawing for extras that stand above its buttons */
const LATE_WAIT_MS = 400;
/**
 * Wait for what belongs above the buttons, but never long: what takes longer must be put where it moves nothing.
 * @param {Promise<unknown>[]} asked
 * @returns {Promise<void>} when all have answered, after LATE_WAIT_MS at the latest
 */
const waitShort = (asked) => new Promise((done) => {
  const timer = setTimeout(done, LATE_WAIT_MS);
  Promise.allSettled(asked).then(() => { clearTimeout(timer); done(); });
});

/** After the finger is lifted the browser still has to deliver the click */
const CLICK_AFTER_MS = 50;
/** While a finger or mouse button is down: resolves after it was lifted and the click has arrived */
let pointerReleased = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => {
    pointerReleased = new Promise((done) => {
      /** The press is over. @returns {void} */
      const over = () => {
        for (const type of ['pointerup', 'pointercancel']) document.removeEventListener(type, over, true);
        setTimeout(() => { pointerReleased = null; done(); }, CLICK_AFTER_MS);
      };
      for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, over, true);
    });
  }, true);
}
/**
 * Wait before drawing anew by itself: a button replaced between press and release gets no click.
 * @returns {Promise<void>}
 */
const pointerFree = () => pointerReleased || Promise.resolve();
/**
 * Before a part of the page is drawn anew by itself: what someone has opened (or closed) in it stays that way. Lists count as the same
 * when class and position among those of the class match.
 * @param {ParentNode} now what is on the screen
 * @param {ParentNode} next what replaces it
 * @returns {void}
 */
function keepOpenLists(now, next) {
  /** Lists by class and position. @param {ParentNode} root @returns {Map<string, HTMLDetailsElement>} */
  const byKey = (root) => {
    /** @type {Map<string, HTMLDetailsElement>} */ const out = new Map();
    for (const d of root.querySelectorAll('details')) { let i = 0; while (out.has(`${d.className}#${i}`)) i++; out.set(`${d.className}#${i}`, d); }
    return out;
  };
  const before = byKey(now);
  for (const [key, d] of byKey(next)) { const old = before.get(key); if (old) d.open = old.open; }
}

/**
 * A booking that the server asks about first ("booked before"): ask the person, then send it again with the permission.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} url path without „/api/“
 * @param {object} body
 * @returns {Promise<any>} answer of the server
 */
async function apiBookOnce(method, url, body) {
  try { return await api(method, url, body); } catch (e) {
    if (!e.duplicate || !confirm(`${e.message}\n\nTrotzdem noch einmal buchen?`)) throw e;
    return api(method, url, { ...body, allow_duplicate: true });
  }
}

/** Timer of the notice (shared by toast and toastWithButton) */
let appToastTimer = 0;
let appToastEl = null; // kept here: a window that is redrawn or removed takes the element out of the page
const appToastWindows = new Set(); // windows the action of the notice has opened: its time does not run while one is open
let appToastOwn = false; // false once the person did something outside those windows: a later window belongs to another action
/** The element of the notice, also while it is out of the page. @returns {HTMLElement} */
const toastNode = () => appToastEl || (appToastEl = toastHold($('#toast')));
/**
 * The notice waits while the mouse is moved onto it; one that appears below a resting pointer or finger runs out as usual.
 * A tap closes it, unless it has a button.
 * @param {HTMLElement} t the message element
 * @returns {HTMLElement}
 */
function toastHold(t) {
  t?.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') clearTimeout(appToastTimer); });
  t?.addEventListener('pointerleave', () => { if (t.classList.contains('has-btn')) toastRunOut(t); else toastLeave(t, TOAST_MS); });
  t?.addEventListener('click', () => { if (!t.classList.contains('has-btn')) t.classList.remove('show'); });
  return t;
}
/** Take the notice away after this time. @param {HTMLElement} t the message element @param {number} ms @returns {void} */
function toastLeave(t, ms) {
  clearTimeout(appToastTimer);
  appToastTimer = setTimeout(() => t.classList.remove('show', 'has-btn'), ms);
}
/** The window opened last, the only one that takes taps and keys (forms.js numbers them). @returns {HTMLElement|null} */
const toastWindow = () => /** @type {any[]} */ ([...document.querySelectorAll('dialog[open]')]).sort((a, b) => (b.formOpened || 0) - (a.formOpened || 0))[0] || null;
/**
 * An open window covers everything below it and locks it: then the message moves INTO that window (toastPlace says where).
 * @param {HTMLElement} t the message element
 * @param {HTMLElement|null} [dlg] window that holds it; none = the page
 * @returns {void}
 */
function toastLift(t, dlg = toastWindow()) {
  const home = dlg || document.body;
  if (t.parentNode !== home) home.appendChild(t);
}
/** Space between a window and its notice, or between the notice and the buttons below it */
const TOAST_GAP_PX = 8;
/**
 * Place the notice of an open window so that it never moves a button or a field, neither when it comes nor when it goes: it takes no space of
 * the window (style.css). It hangs below the window where the screen has room, otherwise it lies on the content above the buttons.
 * @param {HTMLElement|null} [t] the message element
 * @param {boolean} [mayPad] false while only the screen changes its size: the window keeps its content as it is
 * @returns {void}
 */
function toastPlace(t = appToastEl, mayPad = true) {
  const dlg = /** @type {HTMLElement|null} */ (t?.parentElement);
  if (!dlg || dlg === document.body || !t.classList.contains('show')) return;
  t.classList.add('over');
  const scrolls = dlg.scrollHeight > dlg.clientHeight; // a window that scrolls as a whole would cut off what hangs below it
  const below = !scrolls && window.innerHeight - dlg.getBoundingClientRect().bottom >= t.offsetHeight + 2 * TOAST_GAP_PX;
  t.classList.toggle('over', !below);
  const foot = /** @type {HTMLElement|null} */ (dlg.querySelector('.m-foot'));
  t.style.bottom = below ? '' : `${(foot ? foot.offsetHeight : 0) + TOAST_GAP_PX}px`;
  if (mayPad && !below) toastMakeRoom(t, dlg); // a plain notice as well: what it covers can be scrolled into sight
}
/**
 * A notice stays a while: what lies under it can be scrolled into sight. The space is never taken back while the window is open,
 * because that would move the content.
 * @param {HTMLElement} t the message element
 * @param {HTMLElement} dlg window
 * @returns {void}
 */
function toastMakeRoom(t, dlg) {
  const body = /** @type {HTMLElement|null} */ (dlg.querySelector('.m-body'));
  if (body && body.scrollHeight > body.clientHeight) body.style.paddingBottom = `${t.offsetHeight + 2 * TOAST_GAP_PX}px`;
}
if (typeof window !== 'undefined') window.addEventListener?.('resize', () => toastPlace(appToastEl, false));
/**
 * Short notice at the bottom of the screen. An offer to undo stays: the notice then appears above it.
 * @param {string} msg
 * @param {number} [least] shortest time in ms
 * @returns {void}
 */
function toast(msg, least = TOAST_MS) {
  const t = toastNode();
  if (t.classList.contains('show') && t.classList.contains('has-btn')) { toastAbove(t, msg, least); return; }
  toastLift(t);
  t.classList.remove('has-btn');
  t.classList.add('show');
  t.textContent = msg;
  toastPlace(t);
  toastLeave(t, toastTime(msg, least));
}
/** A further line on the notice that offers "undo". @param {HTMLElement} t the message element @param {string} msg @param {number} least @returns {void} */
function toastAbove(t, msg, least) {
  toastLift(t);
  t.querySelector('.toast-note')?.remove();
  t.insertAdjacentHTML('afterbegin', `<span class="toast-note">${esc(msg)}</span>`);
  const note = t.querySelector('.toast-note');
  toastPlace(t);
  setTimeout(() => { note.remove(); toastPlace(t); }, toastTime(msg, least));
}
/** Let the notice with a button run out, unless a window of its action is open. @param {HTMLElement} t the message element @returns {void} */
function toastRunOut(t) {
  clearTimeout(appToastTimer);
  if (!appToastWindows.size) toastLeave(t, TOAST_BUTTON_MS);
}
/** A window has opened: does it belong to the action of the notice? @param {HTMLElement} dlg @returns {void} */
function toastWindowOpened(dlg) {
  if (!appToastOwn || !appToastEl?.classList.contains('has-btn')) return;
  appToastWindows.add(dlg);
  clearTimeout(appToastTimer);
}
/** Windows were opened, closed, redrawn or removed: the notice moves along and its time runs again. @returns {void} */
function toastWindowsChanged() {
  const t = appToastEl;
  if (!t) return;
  const held = appToastWindows.size;
  for (const d of appToastWindows) if (!d.open || !d.isConnected) appToastWindows.delete(d);
  if (held && !appToastWindows.size && t.classList.contains('has-btn')) toastRunOut(t);
  const dlg = t.classList.contains('show') ? toastWindow() : null;
  if (!t.isConnected || (t.classList.contains('show') && t.parentNode !== (dlg || document.body))) toastLift(t, dlg);
  toastPlace(t);
}
/** A tap or key outside the notice and its windows: what opens from now on is another action. @param {Event} ev @returns {void} */
function toastUserActed(ev) {
  const at = ev.target instanceof Element ? ev.target : null;
  if (!at?.closest('#toast') && !appToastWindows.has(at?.closest('dialog'))) appToastOwn = false;
}
/**
 * shared part of undoToast/actionToast: notice with a button that fires once
 * @param {string} msg notice text
 * @param {string} label label of the button
 * @param {function(HTMLElement): any} onClick receives the toast element
 * @returns {void}
 */
function toastWithButton(msg, label, onClick) {
  const t = toastNode();
  appToastWindows.clear();
  appToastOwn = true;
  toastLift(t);
  t.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-undo">${esc(label)}</button>`;
  t.classList.add('show', 'has-btn');
  toastPlace(t);
  toastRunOut(t);
  t.querySelector('.toast-undo').addEventListener('click', () => toastPressed(t, label, onClick), { once: true });
}
/**
 * A notice nobody has asked for (a new badge): it never takes the place of a button that is still offered and waits until no window is open.
 * @param {string} msg notice text
 * @param {string} label label of the button
 * @param {function(HTMLElement): any} onClick receives the toast element
 * @param {() => void} shown runs once the notice is there
 * @returns {void}
 */
function toastWhenFree(msg, label, onClick, shown) {
  const t = toastNode();
  if (t.classList.contains('show') || document.querySelector('dialog[open]')) {
    setTimeout(() => toastWhenFree(msg, label, onClick, shown), TOAST_FREE_MS);
    return;
  }
  toastWithButton(msg, label, onClick);
  appToastOwn = false; // no action of the person: a window opened from now on does not belong to it
  toastLeavesWithPage(t);
  shown();
}
/** It is no answer to anything on the page: the next page is free of it. @param {HTMLElement} t the message element @returns {void} */
function toastLeavesWithPage(t) {
  const button = t.querySelector('.toast-undo');
  window.addEventListener('hashchange', () => { if (t.querySelector('.toast-undo') === button) t.classList.remove('show', 'has-btn'); }, { once: true });
}
/**
 * The button of the notice. After a successful "undo" the windows that asked about the undone action close as well.
 * @param {HTMLElement} t the message element
 * @param {string} label label of the button
 * @param {function(HTMLElement): any} onClick answers false when nothing happened
 * @returns {Promise<void>}
 */
async function toastPressed(t, label, onClick) {
  const asked = label === 'Rückgängig' ? [...appToastWindows] : [];
  appToastWindows.clear();
  t.classList.remove('show', 'has-btn');
  if (await onClick(t) === false) return;
  for (const d of asked) if (d.open) d.close();
}
/** What the notice says after an entry came back from the trash, with what could not come back as it was. @param {string} done @param {any} back */
const restoredText = (done, back) => (back?.notes?.length ? `${done}. ${back.notes.join(' ')}` : done);
/**
 * After deleting: briefly offer "undo" (fetches the entry back from the recycle bin).
 * @param {string} msg
 * @param {{trash_id?: number}|null} r  response of the DELETE call
 * @param {Function} [after]  redraw afterwards
 * @returns {void}
 */
function undoToast(msg, r, after) {
  if (!r || !r.trash_id) return toast(msg);
  toastWithButton(msg, 'Rückgängig', async () => {
    try {
      const back = await api('POST', `trash/${r.trash_id}/restore`);
      toast(restoredText('Wiederhergestellt', back));
      if (after) after();
      return true;
    } catch (e) { fail(e); return false; }
  });
}
// "Undo" for changes to spools (undoChange): stock-basics.js
/**
 * Notice with its own button (e.g. "undo" after moving).
 * @param {string} msg
 * @param {string} label  label of the button
 * @param {() => any} fn  runs on tap (errors are shown)
 * @returns {void}
 */
function actionToast(msg, label, fn) {
  toastWithButton(msg, label, async () => {
    try { return await fn(); } catch (e) { fail(e); return false; }
  });
}
/** Write an error to the console and show it as a notice. @param {Error} e @returns {void} */
function fail(e) { console.error(e); toast(errorText(e.message), TOAST_ERROR_MS); }
/**
 * Translate English technical messages into an understandable sentence (run 10, l10-15: "bad port"); everything else stays as it is.
 * @param {string|undefined} text message
 * @returns {string}
 */
function errorText(text) {
  const t = String(text || '');
  // the browser's own words when the server cannot be reached
  if (/failed to fetch|networkerror|load failed/i.test(t)) return API_NO_CONNECTION;
  if (/unexpected (token|end of)/i.test(t)) return 'Layerholm hat nicht verständlich geantwortet. Warte kurz und versuche es noch einmal.';
  if (/\bbad port\b/i.test(t)) return t.replace(/bad port/i, 'Dieser Port ist gesperrt. Prüfe Adresse und Port am Drucker');
  return t || 'Fehler';
}

/* ---------- Colors ---------- */
const COLOR_WORDS = [
  ['transparent', 'linear-gradient(135deg,#eef 0 45%,#cfd8e3 55%)'], ['klar', 'linear-gradient(135deg,#eef 0 45%,#cfd8e3 55%)'],
  ['natur', '#efe6cf'], ['birke', '#d9c29a'], ['holz', '#b48a5a'], ['wood', '#b48a5a'],
  ['perlweiß', '#f3efe6'], ['weiß', '#f8f8f6'], ['weiss', '#f8f8f6'], ['white', '#f8f8f6'],
  ['schwarz', '#1c1c1c'], ['black', '#1c1c1c'],
  ['dunkelgrau', '#4b5057'], ['hellgrau', '#bcc1c6'], ['grau', '#8a9097'], ['grey', '#8a9097'], ['gray', '#8a9097'],
  ['silber', '#c7cbd0'], ['edelstahl', 'linear-gradient(135deg,#9aa1a8,#e3e6e9,#8d949b)'],
  ['gold', '#c9a23a'], ['bronze', '#a46b35'], ['kupfer', '#b8693d'],
  ['verkehrsrot', '#c1121c'], ['rot', '#d42a2a'], ['red', '#d42a2a'],
  ['magenta', '#d1258a'], ['pink', '#ef7fb5'], ['rosa', '#f4a8c5'],
  ['lavendel', '#b49ad8'], ['violett', '#7a4fc0'], ['lila', '#8b55c7'], ['purple', '#8b55c7'],
  ['cyan', '#18b6cf'], ['türkis', '#1fb5a8'], ['tuerkis', '#1fb5a8'], ['hellblau', '#7cc3ee'], ['kleinblau', '#3d6fd8'],
  ['dunkelblau', '#1d3b7a'], ['blau', '#2f6fd6'], ['blue', '#2f6fd6'],
  ['olivgrün', '#6f7a3a'], ['oliv', '#6f7a3a'], ['grasgrün', '#4caf3d'], ['earth green', '#5d7b4f'], ['dunkelgrün', '#1f6b3a'], ['grün', '#2e9e4e'], ['green', '#2e9e4e'],
  ['leuchtgelb', '#f3f22a'], ['leuchtendes gelb', '#f7e017'], ['gelb', '#f4cf1d'], ['yellow', '#f4cf1d'],
  ['orange', '#f07c1b'],
  ['schokobraun', '#5a3622'], ['braun', '#7b4b2a'], ['beige', '#d8c7a5'],
];
/**
 * Settings form could not be loaded: show the error and block saving (otherwise empty fields would be saved)
 * @param {HTMLFormElement|null} form
 * @param {Error} e
 * @returns {void}
 */
function formLoadFailed(form, e) {
  fail(e);
  if (form) /** @type {NodeListOf<HTMLButtonElement>} */ (form.querySelectorAll('button[type="submit"], button:not([type]), input, select')).forEach((el) => {
    el.disabled = true; });
}
/** Lock the save button until the stored values are in the form (saving earlier would replace them with empty fields). @param {Element} form */
function formAwait(form) {
  const buttons = /** @type {NodeListOf<HTMLButtonElement>} */ (form.querySelectorAll('button[type="submit"], button:not([type])'));
  buttons.forEach((b) => { b.disabled = true; });
  return () => buttons.forEach((b) => { b.disabled = false; });
}
/** Lock a field whose stored value could not be loaded: a locked field is not sent, so saving keeps what is stored. @param {HTMLInputElement} field */
function formFieldUnread(field) {
  field.disabled = true;
}
// Make a color value safe for data-css: only real color specs (#hex, rgb()/hsl(), color names, var(--x), gradients without url()).
// Values also come from printers or imported data – a "red;position:fixed" could otherwise smuggle in further styles.
// Only characters that cannot append another declaration (no ; : " ' \ < >), plus no url()/expression().
const CSS_COL_RE = /^[#\w\s.,%()/+-]{1,600}$/;
/**
 * Make a color value safe for data-css (see CSS_COL_RE); anything unsuitable is replaced by fb.
 * @param {string|null|undefined} v color specification
 * @param {string} [fb='#888'] fallback color
 * @returns {string}
 */
function cssCol(v, fb = '#888') { const s = String(v ?? '').trim(); return s && CSS_COL_RE.test(s) && !/url|expression|image-set/i.test(s) ? s : fb; }
/**
 * Guess a CSS color from a color name (COLOR_WORDS, first hit in the name); otherwise gray.
 * @param {string|null|undefined} name color name
 * @returns {string}
 */
function colorCss(name) {
  const s = String(name || '').toLowerCase();
  for (const [w, c] of COLOR_WORDS) if (s.includes(w)) return c;
  return '#9ca3af';
}
/** Color code of a spool for comparing: the stored one, without one that of the color dot; '' = the app does not know the name. */
const spoolHex = (s) => normHex(s.color_hex) || normHex(/#[0-9a-f]{6}|#[0-9a-f]{3}/i.exec(COLOR_WORDS.find(([w]) => String(s.color || '').toLowerCase()
  .includes(w))?.[1] || '')?.[0]);
/** Is the color of this spool only a guess from its name? Said while the tidy hints are on. */
const spoolHexGuessed = (s) => feat('tidy_hints') && !s.color_hex && Boolean(spoolHex(s));
const SPOOL_HEX_GUESS_TEXT = 'Farbe aus dem Namen geschätzt';
/** Note that names the spools whose color the app cannot compare. @param {string[]|undefined} names @returns {string} */
const noColorCodeText = (names) => (!names?.length ? '' : names.length === 1 ? `Rolle ${names[0]} hat keinen Farbcode` : `Rollen ${names.join(', ')} haben keinen Farbcode`);
// Color codes: #RGB, #RGBA, #RRGGBB or #RRGGBBAA (AA = opacity, e.g. for clear filament)
const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/**
 * Normalize a color code: #rrggbb or #rrggbbaa in lowercase, full opacity without suffix; invalid = ''.
 * @param {string|null|undefined} v
 * @returns {string}
 */
const normHex = (v) => {
  const s = String(v || '').trim().replace(/^#/, '');
  if (!HEX_RE.test(s)) return '';
  let h = (s.length <= 4 ? s.split('').map((c) => c + c).join('') : s).toLowerCase();
  if (h.length === 8 && h.endsWith('ff')) h = h.slice(0, 6);
  return '#' + h;
};
/** Color code with opacity (#rrggbbaa) = translucent filament. @param {string|null|undefined} h @returns {boolean} */
const isClearHex = (h) => normHex(h).length === 9;
/**
 * Color dot as HTML; color code before color name, transparent colors get the class "clear".
 * @param {string|null|undefined} color color name
 * @param {string} [cls=''] additional CSS class
 * @param {string|null} [hex=null] color code
 * @param {string|null} [more=null] further colors of the roll (spool-colors.js): the dot is split into fields
 * @returns {string} HTML
 */
const dot = (color, cls = '', hex = null, more = null) => {
  const c = normHex(hex) || colorCss(color), split = moreColors(more).length ? `;background:${colorFill(c, more)}` : '';
  return `<span class="dot ${cls}${c.length === 9 || /^#[0-9a-f]{8}$/i.test(c) ? ' clear' : ''}" data-css="--c:${cssCol(c)}${split}"></span>`;
};
/**
 * Start value for <input type=color> (#rrggbb) from a color code or color name.
 * @param {string|null|undefined} hex color code
 * @param {string|null} [name] color name
 * @returns {string}
 */
const pickerValue = (hex, name) => {
  const h = normHex(hex);
  if (h) return h.slice(0, 7);
  const c = colorCss(name);
  return /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : '#9ca3af';
};

/* ---------- Status ---------- */
const SPOOL_STATUS = { new: 'Neu', opened: 'Angebrochen', empty: 'Verbraucht' };
const HOTEND_STATUS = { stock: 'Im Lager', installed: 'Verbaut', defective: 'Defekt', retired: 'Ausgemustert' };
/**
 * Status as colored label.
 * @param {string} status status key
 * @param {Object<string, string>} map key → display text (e.g. SPOOL_STATUS)
 * @returns {string} HTML
 */
const pill = (status, map) => `<span class="pill ${esc(status)}">${esc(map[status] || status)}</span>`;
/** Booked out by a stocktaking that did not find it (older versions left only the note); the server's rule: lostSql in spool-facts.js. @param {any} s @returns {boolean} */
const spoolLost = (s) => s.status === 'empty' && (!!s.missing_at || /bei Inventur .* nicht gefunden/.test(s.notes || ''));
/** Status of a spool as coloured label: a lost one was not used up. @param {any} s @returns {string} HTML */
const spoolPill = (s) => pill(s.status, spoolLost(s) ? { empty: 'Fehlbestand' } : SPOOL_STATUS);

/** An icon with a short word below it: on a phone a tooltip cannot be read. @param {string} icon SVG @param {string} word @returns {string} HTML */
const iconCaption = (icon, word) => `${icon}<span class="ic-cap" aria-hidden="true">${word}</span>`;
const ICON = {
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  scale: '<svg viewBox="0 0 24 24"><path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0zM19 8l-2.5 6a2.5 2.5 0 0 0 5 0z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

/* ---------- Data ---------- */
// Cache, not a "model": spools fills renderStock/renderAms/renderSettings (may be stale or empty!),
// suggest/locations/sorts/settings/amsUnits/tare are filled by loadSuggest(). Dialogs reachable from anywhere
// fetch the spools themselves with ensureSpools().
const state = { suggest: {}, spools: [], hotends: [], expenses: [], purchases: [], stats: null, locations: /** @type {StorageLocation[]} */ ([]),
  /** Locations only for accessories and spare parts (no filament), see locationsSet */
  accessoryLocations: /** @type {StorageLocation[]} */ ([]), productLocations: /** @type {StorageLocation[]} */ ([]), sorts: [], settings: {}, amsUnits: [], tare: [], reels: [],
  /** Own kinds under „Nur für“ (own-kinds.js) */
  ownKinds: /** @type {{ id: number, name: string }[]} */ ([]),
  /** Network share to the print folder (samba, ha, none), '' until read; see termsShareAddress */
  share: '',
  /** Nozzle coverage of the slicer profiles (profile.js, feature "profile_gaps") */
  profileCoverage: /** @type {ProfileCoverage|null} */ (null) };
let spoolsAt = 0; // when ensureSpools last loaded
/** Fetch the spool list if the cache is empty or too old. @param {number} [maxAgeMs] @returns {Promise<Spool[]>} */
async function ensureSpools(maxAgeMs = SPOOLS_MAX_AGE_MS) {
  if (state.spools.length && Date.now() - spoolsAt < maxAgeMs) return state.spools;
  try { state.spools = await api('GET', 'spools'); spoolsAt = Date.now(); } catch { /* server unreachable: old state stays */ }
  return state.spools;
}
// empty spool weight (tareOf), loadSuggest, form fields (FIELDS) and location helpers (loc…): stock-basics.js

/**
 * File name the server gives in Content-Disposition: filename*=UTF-8''… (with umlauts) before filename="…".
 * @param {Response} r
 * @param {string} fallback when the answer names none
 * @returns {string}
 */
function headerFileName(r, fallback) {
  const cd = r.headers.get('Content-Disposition') || '';
  const star = cd.match(/filename\*=UTF-8''([^;\s]+)/i);
  return star ? decodeURIComponent(star[1]) : (cd.match(/filename="?([^";]+)"?/)?.[1] || fallback);
}
/**
 * Load a file from the server and save it – errors as a notice instead of an empty page
 * @param {string} url address
 * @returns {Promise<string>} name of the saved file
 */
async function downloadFile(url) {
  const r = await fetch(url);
  if (!r.ok) { let msg = 'Download fehlgeschlagen'; try { msg = (await r.json()).error || msg; } catch {
    /* no JSON error message: general text stays */ } throw new Error(msg); }
  const name = headerFileName(r, 'download.3mf');
  saveBlob(name, await r.blob());
  return name;
}
/**
 * Save data (Blob) as a file – via an invisible download link; usable from all files
 * @param {string} name file name
 * @param {Blob} blob
 * @returns {void}
 */
function saveBlob(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- Signed-in account ---------- */
// Set at start by authEnsureLogin() (auth-ui.js): { id, name, role, role_label }. Stays null as long as
// nobody is signed in – then everyone counts as admin (see isAdmin).
let me = null;
/** May the signed-in account do everything? Without user management (me empty) everyone counts as admin. @returns {boolean} */
const isAdmin = () => !me || me.role === 'admin';
/**
 * Upload raw data (image, file) – bypassing api(), because the content is not JSON.
 * @returns {Promise<object>} JSON response of the server
 * @param {string} method HTTP method
 * @param {string} url address
 * @param {Blob} body content (image or file)
 * @param {string} contentType Content-Type
 */
async function apiUploadRaw(method, url, body, contentType) {
  const response = await fetch(url, { method, body, headers: { 'Content-Type': contentType } });
  const reply = await response.json();
  if (!response.ok) throw new Error(reply.error || `HTTP ${response.status}`);
  return reply;
}

/** For a row, tile, text or shape that does something on click but is no real button: Tab reaches it, Enter and Space press it (keyPressAsClick). */
const PRESSABLE = 'tabindex="0" role="button"';
/**
 * Enter and Space act like a click on everything marked PRESSABLE, and on the rows of a table that open something.
 * @param {KeyboardEvent} ev
 * @returns {void}
 */
function keyPressAsClick(ev) {
  const el = /** @type {Element|null} */ (ev.target);
  if ((ev.key !== 'Enter' && ev.key !== ' ') || !el?.matches?.('[role="button"]:not(button), tr[data-tp]')) return;
  ev.preventDefault();
  const mark = [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  el.dispatchEvent(new MouseEvent('click', { bubbles: true })); // SVG elements have no click()
  // a list that was drawn anew keeps the place of the keyboard
  if (!el.isConnected && mark) /** @type {HTMLElement|null} */ (document.querySelector(mark))?.focus({ preventScroll: true });
}
document.addEventListener('keydown', keyPressAsClick);
