// The red note of a refused save goes as soon as somebody types or saves again (public/forms.js).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

test('typing and saving again remove the old note', () => {
  const listeners = {};
  let note;
  /** A note in the window that goes when it is removed. */
  const show = () => { note = { remove: show.gone }; };
  /** Takes it away. */
  show.gone = () => { note = null; };
  show();
  /** Window form that records its listeners. */
  const form = { addEventListener: (type, fn, capture) => { assert.equal(capture, true); listeners[type] = fn; }, querySelector: () => note };
  const ctx = vm.createContext({});
  vm.runInContext(`${cut(source('forms.js'), 'function formHintWire')}\nglobalThis.wire = formHintWire;`, ctx);
  ctx.wire(form);
  for (const type of ['input', 'submit']) {
    show();
    listeners[type]();
    assert.equal(note, null, type);
  }
  assert.match(source('forms.js'), /\n {2}formHintWire\(form\);\n/); // source guard: the window wires it, the effect is checked above
});
