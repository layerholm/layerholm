// A tap on a link to another page takes the old notice along; „Rückgängig“ stays in reach.

import test from 'node:test';
import assert from 'node:assert/strict';
import { source, cut } from './browser-source.mjs';

/** Is the notice still shown after a tap on a link to `href`? @param {string|null} button label of its button @param {string} [href] @returns {boolean} */
function shownAfter(button, href = '#ams') {
  const shown = new Set(['show']);
  const t = { querySelector: () => (button ? { textContent: button } : null), classList: { remove: (...names) => names.forEach((n) => shown.delete(n)) } };
  const run = new Function('toastNode', 'location', `${cut(source('router.js'), 'function routerDropNotice')}; return routerDropNotice;`)(() => t, { hash: '#stock' });
  run({ target: { closest: () => (href ? { getAttribute: () => href } : null) } });
  return shown.has('show');
}

test('the notice of the page left behind goes, „Rückgängig“ and taps elsewhere keep it', () => {
  assert.equal(shownAfter(null), false);
  assert.equal(shownAfter('AMS anlegen'), false);
  assert.equal(shownAfter('Rückgängig'), true);
  assert.equal(shownAfter(null, '#stock'), true);
  assert.equal(shownAfter(null, ''), true);
});
