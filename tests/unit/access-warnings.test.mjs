// Docs, help and dialogs name what the code does: what ends with an account or a reset, and every printer brand

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

/** A file of the repository as one line of text. */
const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').replace(/['`] \+\s+['`]/g, '').replace(/\s+/g, ' ');

// source guard: these are sentences for people; the code that deletes is checked in tests/demo-test.mjs
test('every text about "reset everything" names API keys, webhooks and assistants', () => {
  for (const file of ['demo.js', 'help-faq-1.js', 'help-data.js']) {
    const hits = read(`layerholm/public/${file}`).match(/auch API-Schlüssel, Webhooks und verbundene Assistenten/g) || [];
    assert.ok(hits.length >= 1, file);
  }
  assert.match(read('layerholm/public/demo.js'), /Weg sind auch:<\/b> API-Schlüssel, Webhooks und verbundene Assistenten/);
});

// source guard: passkeys.js (accessRemove) ends passkeys and assistant connections together
test('the account warnings name the connected assistants', () => {
  const ui = read('layerholm/public/auth-ui.js');
  assert.match(ui, /löscht seine Passkeys und trennt seine verbundenen Assistenten/);
  assert.match(ui, /Passkeys und verbundene Assistenten gehen mit/);
  assert.match(read('docs/handbook.md'), /jemand das Konto löscht oder ihm die Admin-Rolle nimmt/);
});

test('the question before deleting a user reads as one clean text', () => {
  const ask = vm.runInNewContext(`${/^const authDeleteQuestion = [\s\S]*?';\r?\n/m.exec(source('auth-ui.js'))?.[0]} authDeleteQuestion`);
  const text = ask('Kim');
  assert.match(text, /^Benutzer „Kim“ löschen\? Das geht nicht rückgängig\. Passkeys und verbundene Assistenten des Kontos sind danach weg\.\n\nAn Notizzetteln, /);
  assert.match(text, /Reparaturen, Auftragszetteln und Reset-Links/);
  assert.doesNotMatch(text, /['+`]/);
});

// source guard: the printer lists of the booklets and the help
test('where the docs name Raise3D as read only, they name Elegoo and Flashforge too', () => {
  for (const file of ['docs/handbook.md', 'docs/setup.md', 'docs/introduction.md', 'docs/quickstart.md', 'README.md']) {
    const text = read(file);
    assert.ok(text.includes('Raise3D') && text.includes('Elegoo') && text.includes('Flashforge'), file);
  }
  const setup = read('docs/setup.md');
  assert.match(setup, /<td><b>Elegoo Centauri Carbon<\/b>/);
  assert.match(setup, /<td><b>Flashforge Adventurer 5M, 5M Pro, AD5X<\/b>/);
});
