// What the visible texts call tried or untried has to match what ran on the author's installation (table in docs/introduction.md).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Text of a file, line breaks and the marks of quotes folded away. @param {string} file @returns {string} */
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r?\n(> ?)?\s*/g, ' ');
const FILES = ['README.md', 'docs/introduction.md', 'docs/handbook.md', 'docs/setup.md', 'layerholm/INSTALLATION.md', 
  'layerholm/OPERATION.md', 'layerholm/LEGACY-NAMES.md', 'layerholm/gateway/HTTPS-GUIDE.md',
  'layerholm/public/help-faq-1.js', 'layerholm/public/help-faq-2.js', 'scale/README.md', 'scale/BUILD.md'];
// Claims that were wrong: the gateway ran from the internet with real guests, the scale reads chips, the Proxmox installation is in daily use
const WRONG = [/Internet hat noch niemand geprüft/, /Nur mit Attrappen geprüft/, /ebenso wenig das Lesen von Chips/,
  /Wiegen ohne Chip sind an einer echten Waage noch ungeprüft/, /nur mit einer nach(gebildeten|gestellten) Waage/, /Wiegen mit und ohne Chip ist dort/];

// source guard: the texts are the thing under test
test('no text still calls something untried that ran on the installation', () => {
  for (const file of FILES) for (const claim of WRONG) assert.doesNotMatch(read(file), claim, file);
});

// source guard: the texts are the thing under test
test('what only runs in automatic tests says so in the introduction and the handbook', () => {
  const sentence = /Rechnungen, Mahnungen, Kunden, Modellbibliothek, Webhooks(,| und) API-Schlüssel (und die neuen Funktionen )?laufen bisher nur in automatischen Tests/;
  for (const file of ['docs/introduction.md', 'docs/handbook.md']) assert.match(read(file), sentence, file);
});

// source guard: the descriptions are texts
test('actions on a real printer that nobody tried are marked at their switches', () => {
  const features = read('layerholm/lib/core/features.js');
  for (const id of ['direct_send', 'bambu_send', 'ams_slot_edit']) {
    const entry = features.slice(features.indexOf(`key: '${id}'`), features.indexOf(`key: '${id}'`) + 700);
    assert.match(entry, /UNTESTED_TEXT/, id);
  }
});
