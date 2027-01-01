// A variety without a stored price is not „never bought“: rolls entered by hand were bought all the same.

import test from 'node:test';
import assert from 'node:assert/strict';
import { source, cut } from './browser-source.mjs';

test('shopping list and suggestion name the missing price', () => {
  const compare = new Function('fmtEur', 'fmtDate', 'esc', `${cut(source('purchase.js'), 'function purchasePriceCompare')} return purchasePriceCompare;`)(String, String, String);
  assert.match(compare({ kind: 'spool', last_price: null }), /Kein Preis gespeichert/);
  const grouping = cut(source('order-suggestion.js'), 'function suggestionGroups');
  const groups = new Function(`${grouping} return suggestionGroups;`)()([{ best: null }]);
  assert.deepEqual([...groups.keys()], ['Ohne gespeicherten Preis']);
});
