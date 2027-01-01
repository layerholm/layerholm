// german-all: allow legacy names (old German wire words)
// namen2: the 28 ambiguous wire words are English inside both programs (INTERNAL_ENGLISH); no code of app or gateway link uses a German one.
// Run: node --test tests/unit/names2-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { keysFromWire9, keysToWire9 } from '../../layerholm/shared/sync-names.js';

const ROOT = path.join(import.meta.dirname, '..', '..', 'layerholm');
/** The German words that became English inside with namen2 (the ones listed after the block of the earlier packages). */
const WORDS = ['abgelehnt', 'alternativen', 'art', 'ausschluss', 'begruendung', 'ereignisse', 'farbe', 'fragen', 'gedruckt', 'grund', 'hinweis', 'katalog', 'katalog_version',
  'materialien', 'mehr', 'nachricht', 'nachrichten', 'nutzlast', 'offen', 'protokoll', 'punkte', 'rueckfrage', 'seit', 'von', 'vorschlag', 'wiederholt', 'wuensche', 'zeit'];

test('wire words: every word of the block is English inside and German on wire 9, both directions (counter-check: an unlisted word stays)', () => {
  for (const word of WORDS) {
    const inner = Object.keys(keysFromWire9({ [word]: 1 }))[0];
    assert.notEqual(inner, word, `${word} has an English name inside`);
    assert.deepEqual(keysToWire9({ [inner]: 1 }), { [word]: 1 }, `${inner} goes out as ${word}`);
    assert.deepEqual(keysFromWire9({ [word]: 1 }), { [inner]: 1 }, `${word} comes in as ${inner}`);
  }
  assert.deepEqual(keysFromWire9({ unknown_word: 1 }), { unknown_word: 1 }, 'a word that is not listed is not guessed');
});

/**
 * All .js files below a folder.
 * @param {string} dir
 * @returns {string[]}
 */
function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? jsFiles(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}
/**
 * Property use of one of the 28 words: `.word` or `word:` as a key (text in quotes is left out).
 * @param {string} text
 * @returns {string[]}
 */
function germanUse(text) {
  const names = WORDS.join('|');
  return [...text.replace(/'[^'\n]*'/g, "''").matchAll(new RegExp(`(?:\\.(${names})\\b(?!\\()|[{,]\\s*(${names})\\s*:)`, 'g'))].map((m) => m[1] || m[2] || '');
}

test('code: the gateway link names the 28 words in English (Art. 15 documents, stored forms and tables keep their German names)', () => {
  // json-keys.js: stored forms; gateway-wish-send.js: the column art of wish_messages; the others: tables, Art. 15, the guest dialect
  const allowed = new Set(['sync-names.js', 'json-keys.js', 'gateway-wish-send.js', 'guest-names.js', 'gateway-names.js', 'gateway-info.js', 'info-guest.js']);
  const files = [path.join(ROOT, 'gateway', 'lib'), path.join(ROOT, 'lib', 'gateway')].flatMap(jsFiles).filter((file) => !allowed.has(path.basename(file)));
  const used = files.map((file) => [path.relative(ROOT, file), [...new Set(germanUse(fs.readFileSync(file, 'utf8')))]]);
  const found = used.filter(([, uses]) => uses.length).map(([file, uses]) => `${file}: ${uses.join(', ')}`);
  assert.deepEqual(found, [], 'a German name of the block is used as a property');
  assert.deepEqual(germanUse('const x = e.art; const y = { von: 1 };'), ['art', 'von'], 'counter-check: the scan finds one');
});
