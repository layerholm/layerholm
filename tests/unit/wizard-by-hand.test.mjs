// Assistant step "Drucker verbinden": "Von Hand eintragen" says what happens next and leads to "Weiter".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

test('the click marks the way on', () => {
  const box = { innerHTML: '' }, listener = {};
  /** The button "Von Hand eintragen": keeps what is wired to it. */
  const hand = { addEventListener: (_t, f) => { listener.click = f; } };
  let focused = 0;
  /** "Weiter". */
  const next = { focus: () => { focused += 1; } };
  /** Stands for everything the wiring calls and the test does not look at. */
  const nothing = () => {};
  const byId = { '#wz-found': box, '#wz-hand': hand, '#wz-find': { addEventListener: nothing }, '#modal form [type="submit"]': next };
  const ctx = vm.createContext({ $: (s) => byId[s] || null, esc: String, authPick: null, authByHand: false, authWizardRemember: nothing,
    authWizardWireWithoutPrinter: nothing, authWizardSearchPrinters: nothing });
  const text = source('setup.js');
  for (const name of ['authWizardShowFoundPrinter', 'authWizardWirePrinterSearch']) vm.runInContext(cut(text, `function ${name}`), ctx);
  ctx.authWizardWirePrinterSearch();
  listener.click();
  assert.match(box.innerHTML, /Tipp auf <b>Weiter<\/b>/);
  assert.equal(focused, 1);
});
