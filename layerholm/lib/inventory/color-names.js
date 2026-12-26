// Colour code for a colour name such as "Verkehrsrot", for places outside the browser (the offer for guests).
// Entry point: hexFromColorName. The word list lives once, in public/basics.js (COLOR_WORDS, the app draws its colour dots from it);
// this file reads that literal, so the guest page never shows another colour than the app.
import fs from 'node:fs';
import vm from 'node:vm';

const SHORT_HEX = 3; // #abc stands for #aabbcc
const SOURCE = new URL('../../public/basics.js', import.meta.url);
/** @type {[string, string][]|null} */
let words = null;

/** Read the list once, at the first use. @returns {[string, string][]} [word, CSS colour] */
function colorWords() {
  if (!words) {
    const literal = /const COLOR_WORDS = (\[[\s\S]*?\n\]);/.exec(fs.readFileSync(SOURCE, 'utf8'));
    words = vm.runInNewContext(String(literal?.[1]));
  }
  return /** @type {[string, string][]} */ (words);
}

/**
 * Colour code #rrggbb for a colour name (first hit in the name, as in the app); null without a hit. A gradient gives its first colour.
 * @param {unknown} name colour name
 * @returns {string|null}
 */
export function hexFromColorName(name) {
  const text = String(name || '').toLowerCase();
  const hit = colorWords().find(([word]) => text.includes(word));
  const hex = hit && /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(hit[1])?.[1];
  if (!hex) return null;
  return `#${hex.length === SHORT_HEX ? [...hex].map((c) => c + c).join('') : hex}`.toLowerCase();
}

/**
 * Colour code of a spool for COMPARING: the stored one, without one the code the app knows for the colour name (the one of the colour dot).
 * Nothing is stored from it, and automatic bookings do not use it.
 * @param {{ color_hex?: string|null, color?: unknown }} spool
 * @returns {string|null} null = neither a code nor a known name
 */
export const spoolHex = (spool) => spool.color_hex || hexFromColorName(spool.color);
