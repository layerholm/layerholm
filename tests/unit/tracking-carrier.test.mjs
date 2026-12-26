// Twelve digits are used by DHL and by FedEx: the app does not claim one of them. Control: before, every such number was DHL.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

const ctx = vm.createContext({});
vm.runInContext(cut(source('shipment-tracking.js'), 'function trackingGuessCarrier'), ctx);

test('12 digits: collector unless the shop name says which carrier', () => {
  assert.equal(ctx.trackingGuessCarrier('123456789012'), 'other');
  assert.equal(ctx.trackingGuessCarrier('123456789012', 'DHL Shop'), 'dhl');
  assert.equal(ctx.trackingGuessCarrier('123456789012', 'FedEx'), 'fedex');
});

test('clear forms stay', () => {
  assert.equal(ctx.trackingGuessCarrier('00340434161094000000'), 'dhl');
  assert.equal(ctx.trackingGuessCarrier('123456789012345'), 'fedex');
});
