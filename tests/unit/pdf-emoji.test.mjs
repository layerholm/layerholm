// Unit test: an emoji in a name is left out of a PDF document instead of standing there as "??"; a letter the font lacks stays visible as "?".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawnText, resolveGlyph } from '../../layerholm/lib/pdf/ttf.js';

/** Stand-in for a text font: it has Latin letters, digits, the euro sign and nothing beyond. @param {number} cp @returns {number} glyph */
const latinFont = (cp) => (cp < 0x250 || cp === 0x20ac ? cp : 0);
/** The text as it stands in the document. @param {string} text @returns {string} */
const drawn = (text) => [...text].map((ch) => resolveGlyph(latinFont, ch.codePointAt(0) ?? 0)).filter((r) => r.g).map((r) => String.fromCodePoint(r.uni)).join('');

test('emoji, skin tones, flags and joined emoji are left out', () => {
  assert.equal(drawn('Drache🐉'), 'Drache');
  assert.equal(drawn('A👍🏽B❤️C👨‍👩‍👧D🇩🇪E'), 'ABCDE');
});

test('letters, umlauts, digits, the euro sign and © stay; a letter the font lacks is a question mark', () => {
  assert.equal(drawn('Größe 5 # € © ®'), 'Größe 5 # € © ®');
  assert.equal(drawn('漢'), '?');
});

test('a name of nothing but emoji stays visible as "?", so no line of a document is empty', () => {
  /** The glyph in that font. @param {number} cp */
  const resolve = (cp) => resolveGlyph(latinFont, cp);
  assert.equal(drawnText(resolve, '🐉'), '?');
  assert.equal(drawnText(resolve, '🐉 👍🏽'), '?');
  assert.equal(drawnText(resolve, 'Drache 🐉'), 'Drache 🐉');
  assert.equal(drawnText(resolve, ''), '');
  assert.equal(drawnText(resolve, '   '), '   ');
});
