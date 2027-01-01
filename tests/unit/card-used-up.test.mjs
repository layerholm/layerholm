// A new roll can be marked as used up too: the spool card offers it among the other actions.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts, iconHtml } from './browser-source.mjs';

/** Buttons of the card of a roll with this status. @param {string} status @param {boolean} [viewer] @returns {string} */
function buttons(status, viewer = false) {
  const page = loadScripts(['spool-card.js'], { iconHtml, ICON: { edit: '', scale: '' }, terms: String, feat: () => false, viewerOnly: () => viewer,
    spoolReelPossible: () => false, stockCanAirtight: () => false });
  return page.cardButtonsHtml({ id: 1, status });
}

test('„Verbraucht“ for a new roll, not twice for an opened one, not for „Nur ansehen“', () => {
  assert.match(buttons('new'), /data-card="empty">Verbraucht</);
  assert.doesNotMatch(buttons('opened'), /data-card="empty"/);
  assert.doesNotMatch(buttons('new', true), /data-card="empty"/);
});
