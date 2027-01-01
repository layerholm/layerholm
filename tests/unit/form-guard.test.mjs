// Guard: every form of a page either compares with the server before it saves (form-changes.js), or stands here with the reason why
// it cannot write over another device's change. A new form without a line turns this red (audit run 18, p18g M3/N1).
// Edit windows of dialogs are covered by the PUT guard (put-guard.test.mjs).
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const DIR = new URL('../../layerholm/public/', import.meta.url);
const CODE = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(f, DIR), 'utf8')).join('\n').replace(/\r/g, '');

/** A function that compares: one of these, or a function calling one. */
const ASKS = /\bformChanges(Check|Settings|Save|One|List|Confirm|Texts)\(/;

/** form (id, else class) → { asks: the function that saves it } or { because: reason } */
const FORMS = {
  'auth-code-step': { because: 'sends the setup code just typed' },
  'auth-form': { because: 'sign-in, nothing stored is shown' },
  'acc-pw': { because: 'password change, the fields start empty' },
  'backup-form': { asks: 'backupSaver' },
  'backup-crypto': { because: 'sets a password, the fields start empty' },
  'heat-form': { asks: 'heatWireSettings' },
  'sm-form': { asks: 'haSmSave' },
  'ha-form': { asks: 'haSaver' },
  'hum-form': { asks: 'humiditySave' },
  'inflow-codeform': { because: 'reads a typed code, saves nothing' },
  'mail-form': { asks: 'interfaceSmtpSave' },
  'biz-form': { asks: 'invoiceWireBizSettings' },
  'ls-add': { because: 'adds a new folder, the fields start empty' },
  'ki-form': { asks: 'mailWireAiSave' },
  'more-q': { because: 'search' },
  'off-form': { asks: 'offsiteSaver' },
  'wish-write': { because: 'a new answer, carries seen_mark: the server refuses an outdated page' },
  'pv-form': { asks: 'pvSave' },
  'receiptarchive-form': { asks: 'receiptArchiveSaver' },
  'dun-cfg': { asks: 'dunningWireSettings' },
  'chnl-form': { asks: 'chnlSave' },
  'scaling-axes': { because: 'calculator, saves nothing' },
  'scaling-ratio': { because: 'calculator, saves nothing' },
  'zone-form': { asks: 'settingsEvSaveZone' },
  'prn-card': { asks: 'settingsEvSendPrinter' },
  'set-form': { asks: 'settingsEvSaveCost' },
  'price-form': { asks: 'spowerSavePrice' },
  'buy-form': { asks: 'settingsEvSaveBuy' },
  'prn-global': { asks: 'settingsEvWirePrinter' },
  'tl-form': { asks: 'settingsEvWireTimelapseAndQuiet' },
  'quiet-form': { asks: 'settingsEvWireTimelapseAndQuiet' },
  'tare-form': { asks: 'settingsEvSaveTare' },
  'smoke-form': { asks: 'settingsEvSaveSmoke' },
  'pw-form': { asks: 'settingsEvSavePowerConfig' },
  'idle-form': { asks: 'settingsEvWireIdle' },
  'cloud-form': { asks: 'settingsEvSaveCloud' },
  'nf-form': { asks: 'settingsEvSaveNotifyConfig' },
  'slight-form': { asks: 'slightSave' },
  'slip-shipping': { asks: 'slipShippingSave' },
  'i-codeform': { because: 'reads a typed code, saves nothing' },
  'shimp-cols': { because: 'reads the uploaded file again and remembers its columns, changes no record' },
  'stor-form': { asks: 'storageWire' },
  'vat-rates-form': { asks: 'taxRateSave' },
  'tariff-form': { asks: 'tariffSave' },
};

/** Text of a top-level function. @param {string} name @returns {string} */
function body(name) {
  const at = CODE.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (at < 0) return '';
  return CODE.slice(at, CODE.indexOf('\n}', at));
}

/** Does this function compare, itself or through one it calls? @param {string} name @param {number} depth @returns {boolean} */
function compares(name, depth = 2) {
  const text = body(name);
  if (ASKS.test(text)) return true;
  return depth > 0 && [...text.matchAll(/\b(\w+)\(/g)].some(([, called]) => called !== name && compares(called, depth - 1));
}

/** Keys of all forms in the page code; the windows that only close (method="dialog") do not save. @returns {string[]} */
function forms() {
  const tags = [...CODE.matchAll(/<form\b([^>]*)>/g)].map((m) => m[1]).filter((t) => !t.includes('method="dialog"'));
  return [...new Set(tags.map((t) => /\bid="([\w-]+)"/.exec(t)?.[1] || /\bclass="([^"]+)"/.exec(t)?.[1].split(' ').pop() || t))].sort();
}

// source guard: every form of a page must compare with the server before it saves; a new form must be listed here
test('every form of a page is listed', () => {
  assert.deepEqual(forms(), Object.keys(FORMS).sort());
});

// source guard: every form of a page must compare with the server before it saves; a new form must be listed here
test('a form that is said to compare does so', () => {
  for (const [form, how] of Object.entries(FORMS)) {
    if (how.asks) assert.ok(compares(how.asks), `${form}: ${how.asks} does not compare with the server`);
    else assert.ok(how.because.length > 5, `${form} needs a reason`);
  }
});

// source guard: every form of a page must compare with the server before it saves; a new form must be listed here
test('the empty spool weights ask about the server value, not only about what was typed', () => {
  assert.ok(compares('settingsEvTareFree', 0));
  assert.ok(body('settingsEvSaveTare').includes('settingsEvTareFree('));
});
