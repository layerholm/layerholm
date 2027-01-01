// Choosing a project: every list A to Z, a search from the length on at which other lists get one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts } from './browser-source.mjs';

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
/** The component with what it needs from the app. */
const page = () => vm.runInContext('({ projectPickSorted, projectPickSort, projectPickHits, projectPickHitsHtml })', loadScripts(['search-words.js', 'project-pick.js'], {
  sortAZ: (/** @type {string} */ a, /** @type {string} */ b) => collator.compare(a, b), esc: String, SETTINGS_LIST_SEARCH_FROM: 10,
  counted: (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}`,
}));
/** @param {string[]} names */
const projects = (names) => names.map((name, i) => ({ value: String(i + 1), name }));
/** A select as the sorting reads it. @param {[string, string][]} entries @param {string} value */
const select = (entries, value) => {
  const node = { value, options: entries.map(([v, textContent]) => ({ value: v, textContent })),
    /** Append moves a node to the end. @param {...any} moved */
    append(...moved) { node.options = [...node.options.filter((o) => !moved.includes(o)), ...moved]; } };
  return node;
};

test('A to Z with umlauts, upper and lower case and natural numbers', () => {
  const names = page().projectPickSorted(projects(['Zahnrad', 'auftrag 10', 'Ölkanne', 'Auftrag 2', 'Otto', 'Äpfel', 'apfel'])).map((p) => p.name);
  assert.deepEqual([...names], ['Äpfel', 'apfel', 'Auftrag 2', 'auftrag 10', 'Ölkanne', 'Otto', 'Zahnrad']);
});

test('the list keeps „kein Projekt“ first and „+ Neues Projekt …“ last, the choice stays', () => {
  const list = select([['1', '📁 Zebra'], ['2', '📁 Anker'], ['', 'kein Projekt'], ['none', 'ohne Projekt'], ['__new', '+ Neues Projekt …']], '1');
  page().projectPickSort(list);
  assert.deepEqual(list.options.map((o) => o.value), ['', '2', '1', 'none', '__new']);
  assert.equal(list.value, '1');
});

test('search: parts of words in any order, umlauts also as „ue“ or without dots, nothing for nothing', () => {
  const { projectPickHits } = page(), list = projects(['Halter Müller', 'Mueller Dose', 'Lampe', ...Array.from({ length: 20 }, (_, i) => `Series ${i + 1}`)]);
  /** @param {string} q */
  const found = (q) => [...projectPickHits(list, q)].map((p) => p.name);
  assert.deepEqual(found('müll halt'), ['Halter Müller']);
  assert.deepEqual(found('muell'), ['Halter Müller', 'Mueller Dose']);
  assert.deepEqual(found('MÜLL'), ['Halter Müller', 'Mueller Dose']);
  assert.deepEqual(found('muller'), ['Halter Müller']);
  assert.equal(found('series').length, 20);
  assert.deepEqual(found('   '), []);
  assert.deepEqual(found('xyz'), []);
});

test('at most 8 lines to tap, and the list says how many more match', () => {
  const { projectPickHitsHtml } = page(), names = Array.from({ length: 20 }, (_, i) => `Series ${i + 1}`);
  /** @param {number} n */
  const html = (n) => projectPickHitsHtml(projects(names.slice(0, n)));
  assert.equal(html(20).split('data-projectpick').length - 1, 8);
  assert.match(html(20), /12 weitere Projekte passen/);
  assert.match(html(9), /1 weiteres Projekt passt/);
  assert.doesNotMatch(html(8), /weitere/);
});
