// Numbers of the settings that go into amounts. The settings page stores only readable ones; a value damaged in the
// database (text, a comma, a negative number) must not break a booking: the default counts, and the app says so.
import { DEFAULT_SETTINGS } from '../db/schema.js';
import { fieldLabel } from '../util/field-labels.js';

const MONEY_NUMBERS = ['power_price', 'feed_in_price', 'consumables_default_per_h', 'consumables_min_hours', 'failure_markup_pct', 'default_margin_pct',
  'quote_hourly_rate', 'quote_vat_pct', 'default_shipping'];

/** Can this stored value be calculated with? @param {unknown} value @returns {boolean} */
const readable = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)) && Number(value) >= 0;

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

/** The unreadable numbers. @param {Record<string, any>} settings values as read from the table @returns {string[]} */
const brokenKeys = (settings) => MONEY_NUMBERS.filter((key) => key in settings && !readable(settings[key]));

/**
 * Put the default (without one: 0) in place of every unreadable number.
 * @param {Record<string, any>} settings values as read from the table, changed in place
 * @param {string[]} broken the unreadable ones
 * @returns {string} what to tell the user, '' when everything is readable
 */
function repairNumbers(settings, broken) {
  if (!broken.length) return '';
  for (const key of broken) settings[key] = /** @type {Record<string, any>} */ (DEFAULT_SETTINGS)[key] ?? 0;
  const names = broken.map((key) => `„${fieldLabel(key)}“`).join(', ');
  return `Unlesbar gespeichert: ${names}. Layerholm rechnet dafür mit der Vorgabe. Trag den Wert in den Einstellungen neu ein.`;
}
