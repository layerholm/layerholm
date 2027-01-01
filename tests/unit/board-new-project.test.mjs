// A project created on the board is on the board: the tick „Auf der Tafel zeigen“ comes set, whatever the usage type says.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

test('„+ Projekt“ on the board opens the dialog with the tick set', () => {
  const clicks = {}, opened = [];
  const page = loadScripts(['sales.js'], {
    ROUTES: {}, view: {}, $$: () => [], store: { get: () => null }, projectEdit: (p) => opened.push(p),
    /** Remembers what is wired to each selector. */
    $: (sel) => ({ addEventListener: (event, fn) => { clicks[sel] = fn; } }),
  });
  page.salesWireBoardControls();
  clicks['#salesboard-add']();
  assert.equal(opened[0].stage, 'request');
  assert.ok(opened[0].show_board);
});
