// Look of the guest pages chosen by the owner on 27.12.2026: mark in the header, jump links in the privacy notice, delete button in the danger color,
// full-width main button on phones; pictures in the booklets have a description.
// source guard (file): wiring of the guest pages and a forbidden pattern over the booklets; colors and widths are measured in guest-look-edge-test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { guestHeadSource } from './browser-source.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** File of the repository. @param {...string} p @returns {string} */
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
/** File of the guest pages. @param {string} name @returns {string} */
const gateway = (name) => read('layerholm', 'gateway', 'public', name);

/** Minimal element: children, attributes. @param {string} tag @returns {any} */
const el = (tag) => ({ tag, children: [], attributes: {}, append(...c) { this.children.push(...c); }, setAttribute(k, v) { this.attributes[k] = v; } });
/** The element and everything in it. @param {any} e @returns {any[]} */
const all = (e) => [e, ...e.children.flatMap(all)];

test('Datenschutzseite: jeder Sprunglink trifft genau eine Überschrift mit demselben Text', () => {
  const ctx = vm.createContext({ document: { createElement: el } });
  vm.runInContext(`${guestHeadSource()}${gateway('privacy-text.js')}\nthis.full = privacyFull;`, ctx);
  const target = el('div');
  ctx.full(target, {});
  const nodes = all(target), links = nodes.filter((e) => e.tag === 'a'), headings = nodes.filter((e) => e.tag === 'h2');
  assert.equal(links.length, 8);
  assert.equal(headings.length, 8);
  for (const a of links) assert.deepEqual(headings.filter((h) => `#${h.id}` === a.href).map((h) => h.textContent), [a.textContent]);
});

test('Kopf der Pforte: Bildmarke liegt bei der Pforte und ist als Seite eingetragen', () => {
  const src = /picture\.src = '\/([^']+)'/.exec(gateway('guest-head.js'))?.[1];
  assert.ok(src, 'der Kopf hat ein Bild');
  assert.match(gateway(src), /<svg /);
  assert.ok(read('layerholm', 'gateway', 'lib', 'guest-api.js').includes(`'/${src}': '${src}'`));
});

test('Knöpfe: Konto löschen ist ein Gefahrenknopf, Neuer Wunsch am Handy volle Breite', () => {
  assert.match(gateway('guest.js'), /'Konto löschen …', 'danger'/);
  assert.match(gateway('guest-wishes.js'), /'Neuer Wunsch', 'main-action'/);
  assert.match(gateway('gateway.css'), /@media \(max-width: 599px\) \{ \.card button\.main-action \{ width: 100%; \} \}/);
});

test('Hefte: jedes Bild hat eine Beschreibung', () => {
  for (const file of fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md'))) {
    const without = read('docs', file).split('\n').filter((l) => /<img(?![^>]*\balt="[^"]+")/.test(l) || /!\[\]\(/.test(l));
    assert.deepEqual(without, [], `${file}: Bild ohne Beschreibung`);
  }
});
