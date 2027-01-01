// Settings that cannot be read. The settings page stores only readable ones; a value damaged in the database (text, a comma,
// a negative number, a broken list) must not break a booking: the default counts, and the app says so.
import { DEFAULT_SETTINGS } from '../db/schema.js';
import { fieldLabel } from '../util/field-labels.js';
import { MULTICOLOR_CHOICE } from './terms.js';

const MONEY_NUMBERS = ['power_price', 'feed_in_price', 'consumables_default_per_h', 'consumables_min_hours', 'failure_markup_pct', 'default_margin_pct',
  'abrasive_wear_cost', 'abrasive_wear_maint',
  'quote_hourly_rate', 'quote_vat_pct', 'default_shipping'];
/** The other numbers: without a usable one the app reads them as never set */
const PLAIN_NUMBERS = ['price_check_hours', 'drying_weeks', 'backup_keep_days', 'ams_hum_max', 'camera_gap_s', 'shelf_days', 'order_lead_days',
  'timelapse_interval', 'timelapse_keep_days', 'storage_min_free_mb', 'storage_warn_free_mb', 'storage_archive_max_mb', 'cal_max_orders', 'cal_hours',
  'heat_warn_count', 'heat_warn_watts', 'biz_pay_days', 'dun_pay_days', 'dun_flat_fee'];
/** Every number setting that is replaced when damaged (tests/unit/stored-numbers.test.mjs asks for each new one) */
export const CHECKED_NUMBERS = new Set([...MONEY_NUMBERS, ...PLAIN_NUMBERS]);
/** These two may be left empty on purpose */
const MAY_BE_EMPTY = new Set(['biz_pay_days', 'dun_flat_fee']);

/** Can this stored value be calculated with? @param {unknown} value @returns {boolean} */
const readable = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)) && Number(value) >= 0;

/** Is this a plain object, as quiet hours and material texts are? @param {unknown} v @returns {boolean} */
const isTable = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** A list of dunning numbers, also as the text "7;14;21". @param {unknown} v @returns {boolean} */
const isNumberList = (v) => Array.isArray(v) || (typeof v === 'string' && /^[\d\s;,.]*$/.test(v));
/** What a setting that is no number must look like @type {Record<string, (v: any) => boolean>} */
const SHAPES = { vat_rates: Array.isArray, mail_templates: Array.isArray, sales_channels: Array.isArray, dun_days: isNumberList, dun_fees: isNumberList,
  quiet_hours: isTable, material_help: isTable, multicolor_name: (v) => MULTICOLOR_CHOICE.includes(v), einvoice_format: (v) => ['xrechnung', 'zugferd'].includes(v) };

/** Is this other setting unreadable? @param {string} key @param {unknown} value @returns {boolean} */
function otherBroken(key, value) {
  if (Object.hasOwn(SHAPES, key)) return !SHAPES[key](value);
  return !(readable(value) || (MAY_BE_EMPTY.has(key) && (value === '' || value === null)));
}

/**
 * The check for the settings of one database: it remembers what it found and writes it once into the log.
 * @param {() => object} read reads the settings, which runs the check when the database changed
 */
export function numberRepair(read) {
  let told = '', unreadable = /** @type {string[]} */ ([]);
  return {
    /** Put the defaults into values just read from the table. @param {Record<string, any>} settings @returns {Record<string, any>} the same object */
    apply(settings) {
      unreadable = brokenKeys(settings);
      const note = repairNumbers(settings, unreadable);
      if (note && note !== told) console.warn(`Einstellungen: ${note}`);
      told = note;
      return settings;
    },
    /** What is unreadable now, '' = everything readable. @returns {string} */
    note: () => { read(); return told; },
    /** The settings that hold something unreadable now. @returns {string[]} */
    keys: () => { read(); return unreadable; },
  };
}

/** The unreadable settings. @param {Record<string, any>} settings values as read from the table @returns {string[]} */
const brokenKeys = (settings) => [...MONEY_NUMBERS.filter((key) => key in settings && !readable(settings[key])),
  ...[...PLAIN_NUMBERS, ...Object.keys(SHAPES)].filter((key) => key in settings && otherBroken(key, settings[key]))];

/**
 * Put the default in place of every unreadable value. Amounts without one become 0, everything else then counts as never set.
 * @param {Record<string, any>} settings values as read from the table, changed in place
 * @param {string[]} broken the unreadable ones
 * @returns {string} what to tell the user, '' when everything is readable
 */
function repairNumbers(settings, broken) {
  if (!broken.length) return '';
  const defaults = /** @type {Record<string, any>} */ (DEFAULT_SETTINGS);
  for (const key of broken) {
    if (key in defaults || MONEY_NUMBERS.includes(key)) settings[key] = defaults[key] ?? 0; else delete settings[key];
  }
  const names = broken.map((key) => `„${fieldLabel(key)}“`).join(', ');
  return `Unlesbar gespeichert: ${names}. Layerholm rechnet dafür mit der Vorgabe. Trag den Wert in den Einstellungen neu ein.`;
}
