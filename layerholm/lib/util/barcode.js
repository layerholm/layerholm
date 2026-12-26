// Barcodes and batch numbers: one uniform spelling for remembering and searching (lib/inventory/variety-profile.js), and
// pulling the batch number from the label (e.g. filament Unger "C29/005") out of recognized text (lib/labels/label-number.js).

/** Digits of an EAN-13 (hand scanners and cameras deliver UPC-A sometimes with, sometimes without a leading 0) */
const EAN13_DIGITS = 13;
const UPC_A_DIGITS = 12;
const GTIN14_DIGITS = 14;

/**
 * Code for comparing: plain digit strings (EAN/UPC) without spaces and uniformly as EAN-13 (UPC-A 12 → with a 0 in front,
 * GTIN-14 with a leading 0 → without), otherwise Code 128 or a typed-in number (e.g. "C33/023") in upper case.
 * @param {any} value raw code
 * @returns {string} code without whitespace and separators
 */
export function normCode(value) {
  const s = String(value || '').trim().toUpperCase();
  if (!/^[\d\s-]+$/.test(s)) return s.replace(/[^A-Z0-9/-]/g, '');
  const digits = s.replace(/\D/g, '');
  if (digits.length === UPC_A_DIGITS) return `0${digits}`;
  if (digits.length === GTIN14_DIGITS && digits[0] === '0') return digits.slice(1);
  return digits;
}

/**
 * Spellings under which a code may already be remembered: the uniform one and the older one without a leading 0 (UPC-A, 12 digits),
 * so that codes typed in or read earlier are still found.
 * @param {string} code result of normCode
 * @returns {string[]}
 */
export function codeVariants(code) {
  const list = [code];
  if (/^\d+$/.test(code) && code.length === EAN13_DIGITS && code[0] === '0') list.push(code.slice(1));
  return list;
}

/** Batch number like "C29/005": C, one to three digits, slash, three to four digits – text recognition often confuses O/0, I/l/1 and "/" */
const CHARGE_RE = /(?<![A-Za-z0-9])C\s?([0-9OoIl]{1,3})\s?[/|\\Il]\s?([0-9OoIl]{3,4})(?![0-9A-Za-z])/i;

/**
 * Smooth out digits from a reading (letter mix-ups back to digits).
 * @param {string} s
 * @returns {string}
 */
const digitsFrom = (s) => s.replace(/[Oo]/g, '0').replace(/[Il]/g, '1');

/**
 * Batch number from the label out of recognized text (text recognition), e.g. "… net weight 1Kg  C29/005" → "C29/005".
 * @param {string} text recognized text of the label
 * @returns {string|null} number in the spelling of the label, or null
 */
export function findBatchesNumber(text) {
  const hit = CHARGE_RE.exec(String(text || '').replace(/[‐-―−]/g, '-'));
  return hit ? `C${digitsFrom(hit[1])}/${digitsFrom(hit[2])}` : null;
}
