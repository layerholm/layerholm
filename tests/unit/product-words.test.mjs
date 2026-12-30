// The words people type for printing into stock find the finished parts: list of functions, help and FAQ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Text of a browser script. @param {string} file */
const read = (file) => fs.readFileSync(path.join(PUBLIC, file), 'utf8');
const ASKED = 'lagerdruck vorrat vorproduktion markt shop'.split(' ');

// source guard: the asked words must stand in the texts of the help topic and the FAQ entry
test('search words of the feature, help topic and FAQ entry know the asked words', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('search-words.js'), ctx);
  const words = vm.runInContext('SEARCH_WORDS.product_stock', ctx) || '';
  const help = /id: 'products'[^\n]*\n\s*kw: '([^']*)'/.exec(read('help-data.js'))?.[1] || '';
  const faq = read('help-faq-2.js').split('\n').find((line) => line.includes('nachdrucken produkt farbe')) || '';
  for (const word of ASKED) {
    for (const [where, text] of [['functions', words], ['help', help], ['FAQ', faq]]) assert.ok(text.includes(word), `${where}: ${word}`);
  }
});
