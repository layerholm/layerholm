// german-all: allow legacy names (the search finds a text by the word the app said before)
// Words a layman understands: the old words still find the new texts, and the report text has headings without "##".
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';
import { reportText } from '../../layerholm/lib/core/report-text.js';

const page = vm.createContext({ String });
vm.runInContext(source('search-words.js'), page);
const finds = vm.runInContext('searchMatches', page);

test('a search for a word the app said before finds the text with the new one', () => {
  for (const [text, old] of [['Der Gast-Zugang zeigt beide Texte', 'pforte'], ['Anteil Druckerpreis 0,20 €', 'abschreibung'], ['Weggegeben: 3', 'abgegeben'],
    ['Neues Projekt anlegen', 'auftrag'], ['GitHub-Seite öffnen', 'issue']]) {
    assert.ok(finds(text, old), `„${old}“ finds „${text}“`);
    assert.ok(finds(text, text.split(' ')[0]), 'the new word still finds it');
  }
  assert.ok(!finds('Lager und Rollen', 'pforte'), 'a text without the new word gets no old one');
});

test('the report text has underlined headings, which GitHub renders, and no "##"', () => {
  for (const kind of ['bug', 'wish', 'diagnosis']) {
    const text = reportText({ kind });
    assert.doesNotMatch(text, /#/);
    assert.match(text, /^(\S.*): Beschreibung\n-{3,}$/m);
    for (const [, before] of text.matchAll(/(.*)\n.+\n-{3,}\n/g)) assert.equal(before, '', 'an empty line before every heading, else GitHub joins the lines');
  }
});
