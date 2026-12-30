// After a locked button the keyboard focus is back on it, also when a window opened meanwhile (art finding A5 of audit run 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { lockSource, source } from './browser-source.mjs';

/** A page with one button and maybe one window; disabling a focused element drops its focus to the body, like a browser. */
function page() {
  const body = {}, listeners = [];
  const doc = { body, activeElement: body, open: null, querySelector: () => doc.open };
  const btn = {
    textContent: '', isConnected: true,
    /** Like element.focus(). */
    focus: () => { doc.activeElement = btn; },
    /** A disabled element loses the focus. */
    set disabled(on) { if (on && doc.activeElement === btn) doc.activeElement = body; },
  };
  const dialog = {
    open: true, contains: () => false, addEventListener: (_t, fn) => listeners.push(fn), removeEventListener: (_t, fn) => listeners.splice(listeners.indexOf(fn), 1),
  };
  const ctx = vm.createContext({ document: doc, fail: assert.fail });
  vm.runInContext(lockSource(), ctx);
  return { doc, btn, dialog, listeners, ctx };
}

test('without a window the focus is back right away', async () => {
  const { doc, btn, ctx } = page();
  btn.focus();
  await ctx.withBusy(btn, async () => {}, null);
  assert.equal(doc.activeElement, btn);
});

test('with a window opened meanwhile the focus is back after it closes', async () => {
  const { doc, btn, dialog, listeners, ctx } = page();
  btn.focus();
  await ctx.withBusy(btn, async () => { doc.open = dialog; }, null);
  assert.equal(doc.activeElement, doc.body, 'nothing is taken from the window');
  dialog.open = false;
  for (const fn of [...listeners]) fn();
  assert.equal(doc.activeElement, btn);
  assert.equal(listeners.length, 0);
});

test('a button that was not focused is left alone', async () => {
  const { doc, btn, ctx } = page();
  await ctx.withBusy(btn, async () => {}, null);
  assert.equal(doc.activeElement, doc.body);
});

test('the guest pages give the focus back to their locked button too', async () => {
  const { doc, btn } = page();
  /** The guest page locks by attribute. */
  const byAttribute = () => { btn.disabled = true; };
  /** Nothing to do: the button here has no attributes. */
  const release = () => {};
  Object.assign(btn, { setAttribute: byAttribute, removeAttribute: release });
  const lock = /^async function guestWithLock[\s\S]*?^}$/m.exec(source('../gateway/public/guest.js'))?.[0] ?? '';
  const ctx = vm.createContext({ document: doc });
  vm.runInContext(lock, ctx);
  btn.focus();
  await ctx.guestWithLock(btn, async () => {});
  assert.equal(doc.activeElement, btn);
});
