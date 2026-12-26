// G8: Markdown converter (tools/markdown.mjs) and the booklets built from it (docs/handbook.md, setup.md, introduction.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { headings, renderMarkdown, slugify } from '../../tools/markdown.mjs';
import { spawnSync } from 'node:child_process';
import { bookBody, pdfWithoutStamps, withMarkdownToc } from '../../tools/build-booklets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BOOKS = ['handbook.md', 'setup.md', 'introduction.md', 'quickstart.md'];
/** Fewest sections a booklet has (the quick start has one per step) */
const FEWEST_SECTIONS = { 'quickstart.md': 4 };

/**
 * Read the Markdown file of a booklet.
 * @param {string} name file name in docs/
 * @returns {string}
 */
function readBook(name) {
  return fs.readFileSync(path.join(ROOT, 'docs', name), 'utf8').replace(/\r\n/g, '\n');
}

test('No raw Markdown marks in a booklet (inside HTML blocks the converter leaves them as they are)', () => {
  const cases = [...BOOKS.map((name) => [name, readBook(name)]), ['probe', '<ul>\n    <li>mit **Anlegen** und `X=1`</li>\n</ul>\n']];
  const raw = cases.map(([name, md]) => {
    const text = bookBody(md).replace(/<(style|pre|code)\b[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '');
    return [name, [...text.matchAll(/.{0,40}(?:\*\*|`).{0,20}/g)].map((m) => m[0])];
  });
  // source guard: the text is the product: the built booklet is checked, no app code
  assert.equal(raw.pop()[1].length > 0, true, 'the probe with raw marks is recognized');
  // source guard: the text is the product: the built booklet is checked, no app code
  for (const [name, places] of raw) assert.deepEqual(places, [], name);
});

test('G8: Überschrift mit Kapitelnummer, Anker wie bei GitHub', () => {
  const html = renderMarkdown('## 4. Lager und Rollen\n\n### Hinweise\n');
  assert.match(html, /<h2 id="4-lager-und-rollen"><span class="nr">4<\/span>Lager und Rollen<\/h2>/);
  assert.match(html, /<h3 id="hinweise">Hinweise<\/h3>/);
  assert.equal(headings('## 4. Lager und Rollen\n')[0].anchor, slugify('4. Lager und Rollen'));
});

test('G8: Absätze, Auszeichnung, Links, Listen und Tabellen', () => {
  const md = 'Ein **fetter** Satz mit *Schräg*, `<code>` und [Link](#x).\n\n- eins\n- zwei\n  - innen\n\n1. erst\n2. dann\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
  const html = renderMarkdown(md);
  assert.match(html, /<p>Ein <b>fetter<\/b> Satz mit <i>Schräg<\/i>, <code>&lt;code&gt;<\/code> und <a href="#x">Link<\/a>\.<\/p>/);
  assert.match(html, /<ul>\n<li>eins<\/li>\n<li>zwei\n<ul>\n<li>innen<\/li>\n<\/ul>\n<\/li>\n<\/ul>/);
  assert.match(html, /<ol>\n<li>erst<\/li>\n<li>dann<\/li>\n<\/ol>/);
  assert.match(html, /<table>\n<thead>\n<tr><th>A<\/th><th>B<\/th><\/tr>\n<\/thead>\n<tbody>\n<tr><td>1<\/td><td>2<\/td><\/tr>\n<\/tbody>\n<\/table>/);
});

test('G8: Behälter mit Klasse und Anker, „tight“ ohne Absatz, Klasse für den nächsten Block', () => {
  const md = '<!--{section .kap #k4}-->\n\n<!--{div .tip tight}-->\n**Tipp:** Text\n<!--{/div}-->\n\n<!--{.lead}-->\nEinleitung\n\n<!--{/section}-->\n';
  const html = renderMarkdown(md);
  assert.match(html, /<section class="kap" id="k4">\n<div class="tip">\n<b>Tipp:<\/b> Text\n<\/div>\n<p class="lead">Einleitung<\/p>\n<\/section>/);
});

test('G8: rohes HTML und Codeblöcke bleiben unverändert, Code wird maskiert', () => {
  const html = renderMarkdown('<figure class="desk"><img src="a.jpg" alt=""></figure>\n\n```\na < b && c\n```\n');
  assert.match(html, /<figure class="desk"><img src="a.jpg" alt=""><\/figure>/);
  assert.match(html, /<pre>a &lt; b &amp;&amp; c<\/pre>/);
});

test('G8 Gegenprobe: ein Stern im Text ohne Gegenstück wird nicht zu Kursivschrift', () => {
  assert.doesNotMatch(renderMarkdown('5 * 3 und 4 * 2\n'), /<i>/);
  assert.match(renderMarkdown('Ein \\*Stern\\* bleibt\n'), /\*Stern\*/);
});

// source guard: the committed booklets are the data: their table of contents must match their headings
test('G8: das Inhaltsverzeichnis jedes Hefts ist aktuell und führt auf vorhandene Überschriften', () => {
  for (const name of BOOKS.slice(0, 2)) {
    const md = readBook(name);
    assert.equal(withMarkdownToc(md), md, `${name}: Inhaltsverzeichnis veraltet, node tools/build-booklets.mjs starten`);
    const anchors = new Set(headings(md).map((h) => h.anchor));
    const links = [...md.matchAll(/^- \[[^\]]+\]\(#([^)]+)\)$/gm)].map((m) => m[1]);
    assert.ok(links.length >= 20, `${name}: Einträge im Verzeichnis: ${links.length}`);
    assert.deepEqual(links.filter((a) => !anchors.has(a)), []);
  }
});

// source guard: withMarkdownToc runs on a changed copy of the handbook, the checks look at what it returns
test('G8 Gegenprobe: eine geänderte Überschrift macht das Verzeichnis ungültig', () => {
  const md = readBook('handbook.md');
  const changed = md.replace('## 4. Lager und Rollen', '## 4. Lager, Rollen und mehr');
  assert.notEqual(changed, md);
  assert.notEqual(withMarkdownToc(md), withMarkdownToc(changed));
  assert.match(withMarkdownToc(changed), /\[4\. Lager, Rollen und mehr\]\(#4-lager-rollen-und-mehr\)/);
});

// source guard: references of the committed booklets to image files and section ids
test('G8: alle Bilder der Hefte gibt es, Kapitel-IDs sind eindeutig', () => {
  for (const name of BOOKS) {
    const md = readBook(name);
    const missing = [...md.matchAll(/src="([^"]+)"/g)].map((m) => m[1]).filter((s) => !fs.existsSync(path.join(ROOT, 'docs', s)));
    assert.deepEqual(missing, [], `${name}: Bilder fehlen`);
    const ids = [...bookBody(md).matchAll(/<section[^>]* id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${name}: doppelte Abschnitts-IDs`);
    assert.ok(ids.length >= (FEWEST_SECTIONS[name] || 9), `${name}: Abschnitte: ${ids.length}`);
  }
});

// source guard: bookBody runs on the real handbook, the checks look at the HTML it returns
test('G8: im Heft stehen Bildpfade relativ zu booklets/, in der Markdown-Datei relativ zu docs/', () => {
  const html = bookBody(readBook('handbook.md'));
  assert.match(html, /src="images\/desk-stock\.jpg"/);
  assert.doesNotMatch(html, /\.\.\/booklets\//);
});

/**
 * Minimal PDF with timestamps and identifier.
 * @param {string} date Date for CreationDate and ModDate
 * @param {string} id identifier
 * @param {string} body content
 * @returns {Buffer}
 */
function fakePdf(date, id, body) {
  return Buffer.from(`%PDF-1.4\n<< /CreationDate (D:${date}) /ModDate (D:${date}) >>\n/ID [<${id}> <${id}>]\n${body}`, 'latin1');
}

/**
 * Check whether git ignores a file.
 * @param {string} file path in the repository
 * @returns {boolean}
 */
function ignoredByGit(file) {
  // A worktree whose git dir lives on another drive or a network share is "dubious ownership" for git (exit 128); that says
  // nothing about .gitignore, so trust this one checkout for this read-only question and fail loudly on any other git error.
  const r = spawnSync('git', ['-c', `safe.directory=${ROOT.replace(/\\/g, '/')}`, 'check-ignore', '-q', file], { timeout: 300000, cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0 && r.status !== 1) throw new Error(`git check-ignore ${file}: Rückgabe ${r.status} ${r.stderr || ''}`);
  return r.status === 0;
}

test('R12: PDFs, die sich nur in Zeitstempeln unterscheiden, gelten als gleich', () => {
  assert.equal(pdfWithoutStamps(fakePdf('20261201', 'AAAA', 'Inhalt')), pdfWithoutStamps(fakePdf('20261215', 'BBBB', 'Inhalt')));
});

test('R12 Gegenprobe: ein anderer Inhalt fällt trotz gleicher Zeitstempel auf', () => {
  assert.notEqual(pdfWithoutStamps(fakePdf('20261201', 'AAAA', 'Inhalt eins')), pdfWithoutStamps(fakePdf('20261201', 'AAAA', 'Inhalt zwei')));
});

test('R12: der Bericht von tools/global-names.mjs und die gebauten HTML-Hefte stehen in .gitignore, ein Werkzeug nicht', { skip: !fs.existsSync(path.join(ROOT, '.git')) }, () => {
  assert.equal(ignoredByGit('tools/global-names.md'), true);
  assert.equal(ignoredByGit('booklets/Layerholm-Handbuch.html'), true);
  assert.equal(ignoredByGit('tools/global-names.mjs'), false);
});

test('ad12-2: Kopfzeile steht in <thead>, auch bei Tabellen, die als HTML im Text stehen (Druck wiederholt sie je Seite)', () => {
  const raw = renderMarkdown('<table class="t">\n<tr><th>A</th><th>B</th></tr>\n<tr><td>1</td><td>2</td></tr>\n</table>\n');
  assert.match(raw, /<table class="t">\s*<thead>\n<tr><th>A<\/th><th>B<\/th><\/tr>\n<\/thead>\n<tr><td>1/);
  const withoutHead = renderMarkdown('<table>\n<tr><td>x</td><th>y</th></tr>\n</table>\n');
  assert.doesNotMatch(withoutHead, /thead/);
});
