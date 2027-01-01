// The number in the circle of a group is explained below the stock list.

import test from 'node:test';
import assert from 'node:assert/strict';
import { source, cut } from './browser-source.mjs';

// source guard: the legend is a constant of the page script, the function that draws the list is run with it
test('the grouped list ends with the meaning of the circle', () => {
  const text = source('stock-list.js');
  const legend = /^const LIST_COUNT_LEGEND = [\s\S]*?;\r?$/m.exec(text)?.[0];
  assert.ok(legend);
  const body = new Function('listFlatSort', 'listLimitEmpty', 'listGroupSpools', 'listSectionHtml', 'sortAZ', 'STOCK_EMPTY_PAGE',
    `${cut(text, 'function listBodyHtml')} ${legend} return listBodyHtml;`)(() => null, (list) => ({ list, hiddenEmpty: 0 }), () => new Map(), () => '', () => 0, 50);
  assert.match(body([], '', {}), /Zahl im Kreis = Rollen im Lager:/);
});
