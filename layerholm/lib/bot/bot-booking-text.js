// Reading a booking sentence such as "40 g vom schwarzen PLA" or "verbrauch 40 schwarz pla". Pure text work, no data:
// lib/bot/bot-booking.js finds the roll. A sentence that is not clearly a booking gives null, so the bot treats it as before.

import { round2 } from '../util/util.js';

const GRAMS_PER_KG = 1000;
/** More than this fits on no roll (grams). */
export const MAX_BOOK_G = 100000;

const VERB_FIRST = /^(?:bitte\s+)?(?:verbrauch|verbraucht|buche|buch|abbuchen)(?![a-zäöü])[\s:]*/i;
const VERB_LAST = /\s+(?:verbraucht|abbuchen|abgebucht|buchen)$/i;
const UNIT = '(kg|kilogramm|kilo|gramm|gr|g)(?![a-zäöü])';
const AMOUNT = '([-−]?\\s?\\d[\\d.,]*)';
const AMOUNT_FIRST = new RegExp(`^${AMOUNT}(?:\\s*${UNIT})?(?=\\s|$)\\s*(.*)$`, 'i');
const AMOUNT_LAST = new RegExp(`^(.*?)\\s+${AMOUNT}\\s*${UNIT}$`, 'i');
const I_HAVE = /^ich\s+habe?\s+/i;
const FROM = /^(?:vom|von|aus|bei)(?![a-zäöü])\s*/i;
const SPOOL_NUMBER = /^(?:(?:der|die|dem)\s+)?(?:(rolle|spule|deckel)\s*(?:nr\.?|nummer)?\s*#?\s*|#)(\d{1,9})$/i;
const SECOND_AMOUNT = new RegExp(`\\d\\s*${UNIT}`, 'i');
const FILLER = new Set(('der die das dem den des ein eine einer einem einen mein meine meiner meinem meinen rolle spule filament von vom').split(' '));

/**
 * Grams from a typed number with decimal comma, thousands points and kg.
 * @param {string} typed number as typed
 * @param {string} [unit] g or kg as typed
 * @returns {number} NaN if it is no number
 */
export function gramsTyped(typed, unit = '') {
  const text = typed.replace('−', '-').replace(/\s/g, '').replace(/[.,]$/, '');
  const plain = /^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(text) ? text.replace(/\./g, '') : text;
  const value = Number(plain.replace(',', '.'));
  return round2(value * (/^k/i.test(unit) ? GRAMS_PER_KG : 1));
}

/**
 * The words that name the roll, or its number.
 * @param {string} rest sentence without verb and amount
 * @returns {{ from: boolean, query: string, id: number|null, cap: number|null, words: string[] }}
 */
function target(rest) {
  const from = FROM.test(rest);
  const query = rest.replace(FROM, '').trim();
  const number = query.match(SPOOL_NUMBER);
  const cap = number && /^deckel$/i.test(number[1] || '') ? Number(number[2]) : null;
  const id = number && cap === null ? Number(number[2]) : null;
  const words = number ? [] : query.split(/\s+/).filter((w) => w && !FILLER.has(w.toLowerCase()));
  return { from, query, id, cap, words };
}

/**
 * Amount and target of a sentence without its verb.
 * @param {string} body
 * @param {boolean} verb the sentence had a booking verb
 * @returns {{ amount: string, unit: string, rest: string }|null}
 */
function split(body, verb) {
  const first = body.match(AMOUNT_FIRST);
  if (first) {
    const [, amount, unit = '', rest] = first;
    return { amount, unit, rest: rest.trim() };
  }
  const last = body.match(AMOUNT_LAST);
  if (!last || !(verb || SPOOL_NUMBER.test(last[1].replace(FROM, '').trim()))) return null;
  const [, rest, amount, unit] = last;
  return { amount, unit, rest: rest.trim() };
}

/**
 * Read a message as a booking.
 * @param {string} text message
 * @returns {null | { error: 'unclear'|'negative'|'zero'|'huge'|'several' } | { grams: number, verb: boolean, from: boolean, query: string,
 *   id: number|null, cap: number|null, words: string[] }} null = not a booking
 */
export function readBooking(text) {
  const sentence = text.trim().replace(/[.!\s]+$/, '').replace(I_HAVE, '');
  if (!sentence || sentence.includes('?') || sentence.includes('\n')) return null;
  const verb = VERB_FIRST.test(sentence) || VERB_LAST.test(sentence);
  const parts = split(sentence.replace(VERB_FIRST, '').replace(VERB_LAST, '').trim(), verb);
  if (!parts) return verb && /\d/.test(sentence) ? { error: 'unclear' } : null;
  if (!verb && !parts.unit) return null;
  const grams = gramsTyped(parts.amount, parts.unit);
  if (!Number.isFinite(grams)) return { error: 'unclear' };
  if (grams <= 0) return { error: grams < 0 ? 'negative' : 'zero' };
  if (grams > MAX_BOOK_G) return { error: 'huge' };
  if (SECOND_AMOUNT.test(parts.rest)) return { error: 'several' };
  return { grams, verb, ...target(parts.rest) };
}
