// R9: Every Markdown link, every section reference (`docs/x.md §N`) and every file name in the docs hits something that exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDocLinks, GENERATED, sectionNumbers } from '../../tools/doc-links.mjs';
import { headings, slugify } from '../../tools/markdown.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Create a small example repository with deliberate errors.
 * @param {Record<string, string>} files Path -> content
 * @returns {string} root folder
 */
function fake(files) {
  const root = tempDir('doc-links-');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

test('R9: die Doku des Repositorys hat keine toten Verweise', () => {
  assert.deepEqual(checkDocLinks(), []);
});

test('R9: Anker entstehen wie bei GitHub', () => {
  assert.equal(slugify('5.6 Funktionsschalter'), '56-funktionsschalter');
  assert.equal(slugify('5.2 Der Kern (`lib/core/core.js`)'), '52-der-kern-libcorecorejs');
  assert.deepEqual(headings('# A\n## A\n```\n# kein Titel\n```').map((h) => h.anchor), ['a', 'a-1']);
  assert.deepEqual([...sectionNumbers('## 5. Eins\n### 5.6 Zwei\n### Ohne Nummer\n')], ['5', '5.6']);
});

test('R9 Gegenprobe: kaputte Links, Anker, Abschnitte und Dateinamen werden gefunden', () => {
  const root = fake({
    'README.md': '[ok](docs/a.md#1-eins) [tot](docs/fehlt.md) [anker](docs/a.md#gibt-es-nicht) `docs/a.md` `weg.js`\n',
    'docs/a.md': '# A\n\n## 1. Eins\n\n### 1.2 Zwei\n',
    'docs/architecture.md': '# Arch\n\n## 5. Fünf\n\nsiehe §9 und Abschnitt 5 und § 14 UStG\n',
    'tools/x.mjs': '// siehe docs/a.md §1.2 und docs/a.md §7 und CONTRIBUTING.md Abschnitt 5\n',
  });
  const found = checkDocLinks(root).join('\n');
  assert.match(found, /README\.md: link to missing file docs\/fehlt\.md/);
  assert.match(found, /README\.md: link to missing anchor docs\/a\.md#gibt-es-nicht/);
  assert.match(found, /README\.md: file "weg\.js"/);
  assert.match(found, /docs\/architecture\.md: reference "§9" matches no section/);
  assert.match(found, /tools\/x\.mjs: docs\/a\.md §7: section 7 does not exist/);
  assert.match(found, /tools\/x\.mjs: old reference "CONTRIBUTING\.md Abschnitt"/);
  assert.doesNotMatch(found, /docs\/a\.md#1-eins|§1\.2|Abschnitt 5 trifft|14 UStG|`docs\/a\.md`/);
  assert.equal(found.split('\n').length, 6, found);
});

test('R9: Verweise auf CONTRIBUTING.md mit Abschnittsnummer gibt es im Repository nicht mehr', () => {
  const text = fs.readFileSync(new URL('../../CONTRIBUTING.md', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /^## \d+\./m, 'CONTRIBUTING.md ist nur das Inhaltsverzeichnis, die Abschnitte stehen in docs/');
});

/**
 * All Markdown files of the repository that are subject to the header-sentence rule.
 * @returns {string[]}
 */
function docFiles() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  /** @param {string} dir @returns {string[]} */
  function walk(dir) {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) return ['.git', 'node_modules', 'data', 'public', 'lib', 'firmware'].includes(e.name) ? [] : walk(rel);
      return /\.md$/.test(e.name) ? [rel] : [];
    });
  }
  return walk('').filter((f) => !GENERATED.has(f)).map((f) => path.join(root, f));
}

/**
 * Do the first lines contain the "what is here ... what is elsewhere ..." header (German wording)?
 * @param {string} text
 * @returns {boolean}
 */
function hasHeader(text) {
  const head = text.split('\n').slice(0, 12).join(' ');
  return /Was hier steht: .+ Was woanders steht: /.test(head) || /What is here: .+ What is elsewhere: /.test(head);
}

test('R10: jede Doku-Datei beginnt mit „Was hier steht: … Was woanders steht: …“', () => {
  const files = docFiles();
  assert.ok(files.length >= 20, `Markdown-Dateien gefunden: ${files.length}`);
  const missing = files.filter((f) => !hasHeader(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(missing.map((f) => path.basename(f)), []);
});

test('R10 Gegenprobe: eine Datei ohne Kopfsatz fällt auf', () => {
  assert.equal(hasHeader('# Titel\n\nText ohne Kopfsatz\n'), false);
  assert.equal(hasHeader('# Titel\n\nWas hier steht: a. Was woanders steht: b.\n'), true);
  assert.equal(hasHeader('# Title\n\nWhat is here: a. What is elsewhere: b.\n'), true, 'englische Doku-Datei (CONTRIBUTING.md)');
});

test('m12-5: Dateiverweise mit Ordner in Kommentaren des Codes müssen auf eine Datei zeigen', () => {
  const root = fake({
    'layerholm/lib/a/a.js': '// siehe lib/a/a.js und lib/weg/fehlt.js und gateway/data/sync-schluessel.json\nconst x = "lib/weg/im-text.js";\n',
    'layerholm/public/b.js': '/**\n * Gegenstück: lib/a/gibt-es-nicht.js\n */\n',
    'tests/t.mjs': '// Beispiel tests/<name>-test.mjs\n',
    'tools/s.sh': '# siehe tools/weg.sh\n',
  });
  const found = checkDocLinks(root).join('\n');
  assert.match(found, /layerholm\/lib\/a\/a\.js:1: file "lib\/weg\/fehlt\.js" does not exist in the repository/);
  assert.match(found, /layerholm\/public\/b\.js:2: file "lib\/a\/gibt-es-nicht\.js"/);
  assert.match(found, /tools\/s\.sh:1: file "tools\/weg\.sh"/);
  assert.doesNotMatch(found, /im-text|sync-schluessel|a\/a\.js“|<name>/, 'Text im Code, erzeugte Dateien, vorhandene Dateien und Platzhalter sind in Ordnung');
  assert.equal(found.split('\n').length, 3, found);
});
