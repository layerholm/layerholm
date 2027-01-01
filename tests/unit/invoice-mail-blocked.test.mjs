// The send window offers no e-invoice form the document lacks details for: the choice is visible, but off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

test('a blocked e-invoice form cannot be chosen as attachment', () => {
  const ctx = loadScripts(['invoice-mail.js'], { esc: String, testModeOn: () => false, byRole: String, state: { settings: {} } });
  const formats = [['xrechnung', 'XRechnung'], ['zugferd', 'ZUGFeRD'], ['pdf', 'nur PDF']];
  const html = ctx.invoiceMailBodyHtml({ d: { einvoice_blocked: ['xrechnung'] }, templates: [], subject: '', text: '', formats, defaultFormat: 'zugferd' });
  assert.match(html, /<option value="xrechnung" disabled>XRechnung \(Angaben fehlen\)<\/option>/);
  assert.match(html, /<option value="zugferd" selected>ZUGFeRD<\/option>/);
});
