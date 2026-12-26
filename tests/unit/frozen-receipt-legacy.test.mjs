// german-all: allow legacy names (receipts issued before package 5 store the recipient's customer type and the small-amount flag under their old names)
// Frozen receipts (invoices.data) are never rewritten. New receipts carry customer_type and small_amount; older ones carry the old fields, which are read as a fallback
// (layerholm/legacy/aliases-p5.tsv, kind json-key). Run: node --test tests/unit/frozen-receipt-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { frozenField } from '../../layerholm/lib/billing/invoice-basics.js';
import { customerKindFrom } from '../../layerholm/lib/billing/dunning-fees.js';

test('an old receipt keeps its customer type and its small-amount flag (Gegenprobe: without the fallback every old recipient would count as private)', () => {
  assert.equal(customerKindFrom({ kundenart: 'company' }), 'company');
  assert.equal(customerKindFrom({ kundenart: 'club' }), 'club');
  assert.equal(frozenField({ kleinbetrag: true }, 'small_amount'), true);
});

test('the new field wins when both exist; an unknown old word is private; a missing field stays undefined', () => {
  assert.equal(customerKindFrom({ customer_type: 'authority', kundenart: 'company' }), 'authority');
  assert.equal(customerKindFrom({ kundenart: 'unsinn' }), 'private');
  assert.equal(frozenField({ small_amount: false, kleinbetrag: true }, 'small_amount'), false);
  assert.equal(frozenField({}, 'small_amount'), undefined);
  assert.equal(frozenField(null, 'customer_type'), undefined);
});
