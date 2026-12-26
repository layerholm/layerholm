// A jump to a section of the settings whose function is off names that function and leads to its switch (public/settings-jump.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

/** jumpToSwitch() with the functions of the page it calls; `off` are the switched-off functions. */
function jump(off) {
  const text = source('settings-jump.js');
  const toasts = [];
  const ctx = vm.createContext({ location: {}, toast: (m) => toasts.push(m), feat: (k) => !off.includes(k), featTitle: (k) => `Titel ${k}`,
    jumpTarget: (g, f) => `#settings?g=${g}&f=${f}` });
  const needs = text.slice(text.indexOf('const JUMP_SECTION_NEEDS'), text.indexOf('};', text.indexOf('const JUMP_SECTION_NEEDS')) + 2);
  vm.runInContext(`${needs}\n${cut(text, 'function jumpToSwitch')}`, ctx);
  return { ctx, toasts, run: vm.runInContext('jumpToSwitch', ctx) };
}

test('a section that is not drawn because its function is off: name it and go to the switch', () => {
  const { ctx, toasts, run } = jump(['timelapse']);
  assert.equal(run(null, 'tl-form'), true);
  assert.match(toasts[0], /Funktion „Titel timelapse“ ausgeschaltet/);
  assert.equal(ctx.location.hash, '#settings?g=features&f=f_timelapse');
});

test('a hidden group names its function too', () => {
  const { toasts, run } = jump([]);
  assert.equal(run({ hidden: true, dataset: { need: 'power,pv' } }, 'x'), true);
  assert.match(toasts[0], /„Titel power“/);
});

test('a section that exists is not redirected', () => {
  const { toasts, run } = jump([]);
  assert.equal(run(null, 'tl-form'), false);
  assert.equal(run({ hidden: false, dataset: {} }, 'anything'), false);
  assert.equal(toasts.length, 0);
});
