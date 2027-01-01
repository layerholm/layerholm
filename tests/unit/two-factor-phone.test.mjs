// Setting up the second factor on the same phone: a link into the code app and a button that copies the key, for accounts and guests.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts, guestHeadSource } from './browser-source.mjs';

const URI = 'otpauth://totp/Layerholm:chef?secret=ABCDEFGH&issuer=Layerholm';

test('accounts: the setup window has the link and the copy button', () => {
  /** The sign-in script with what it expects from its page. */
  const page = loadScripts(['auth-ui.js'], { ROUTES: {}, esc: (t) => t, window: { addEventListener: () => {} }, document: { addEventListener: () => {} } });
  const html = page.authTwoFaSetupBodyHtml({ secret: 'ABCD EFGH', uri: URI, svg: '' });
  assert.match(html, /<a class="btn sm" href="otpauth:\/\/totp\/[^"]+">In der Code-App öffnen<\/a>/);
  assert.match(html, /Schlüssel kopieren/);
});

test('guests: the copy button puts the key without spaces on the clipboard', async () => {
  const copied = [];
  /** Just enough of an element. @param {string} tag @returns {any} */
  const element = (tag) => ({ tag, handlers: {}, addEventListener(event, fn) { this.handlers[event] = fn; } });
  const ctx = vm.createContext({ document: { createElement: element }, navigator: { clipboard: { writeText: async (t) => copied.push(t) } } });
  vm.runInContext(guestHeadSource(), ctx);
  const parts = ctx.guestFactorKey(URI, 'ABCD EFGH');
  const button = parts.find((p) => p.tag === 'button');
  assert.equal(button.textContent, 'Schlüssel kopieren');
  assert.equal(button.type, 'button');
  await button.handlers.click();
  assert.deepEqual(copied, ['ABCDEFGH']);
});
