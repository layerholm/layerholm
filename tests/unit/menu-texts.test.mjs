// Subtitles in the menu and in the settings must name what the page behind them really holds.
// source guard (file): the texts of menu tiles and settings groups are compared with what the pages behind them hold
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** Text of a file of the interface. @param {string} name file in public/ @returns {string} */
const read = (name) => readFileSync(new URL(`../../layerholm/public/${name}`, import.meta.url), 'utf8');

test('both "Handbuch & PDFs" tiles name every booklet of the list behind them', () => {
  const source = read('more.js');
  const books = [...source.matchAll(/\['[a-z]+\.pdf', '[^']*', '([^']+)'/g)].map((m) => m[1].split(' ')[0]);
  const subtitles = [...source.matchAll(/\['#pdfs', '[^']*', '[^']*', '([^']+)'/g)].map((m) => m[1]);
  assert.equal(books.length, 4);
  assert.equal(subtitles.length, 2);
  // the introduction is called "Layerholm vorgestellt" in the list and "Vorstellung" in the tiles
  for (const subtitle of subtitles) for (const word of books) assert.match(subtitle, word === 'Layerholm' ? /Vorstellung/ : new RegExp(word));
});

test('the price check is named only for the settings group that holds its form', () => {
  const settings = read('settings.js');
  const groups = Object.fromEntries([...settings.matchAll(/grpOpen\('(\w+)', '[^']*', '[^']*', '([^']+)'/g)].map((m) => [m[1], m[2]]));
  assert.match(groups.purchase, /Preisprüfung/);
  assert.doesNotMatch(groups.costs, /Preisprüfung/);
  assert.doesNotMatch(read('help-faq-1.js'), /Preisprüfung unter <b>Einstellungen › Druckkosten/);
});
