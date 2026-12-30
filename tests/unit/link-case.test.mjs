// Capital letters only inside the QR code (art finding A6 of audit run 1): the address the app shows, copies and writes to a chip is small,
// the printed code stays in capitals (smaller modules).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';
import { parseQrLink } from '../../layerholm/lib/util/qr-link.js';

/** One function or one-line constant of a page script. @param {string} file @param {RegExp} part @returns {string} */
const cut = (file, part) => part.exec(source(file))?.[0] ?? '';

/** The page functions that build an address, with a configured or the called address. @param {string} [configured] */
function links(configured = '') {
  const ctx = vm.createContext({ state: { settings: { qr_base: configured } }, location: { origin: 'http://lager.local:8321' } });
  vm.runInContext([cut('qr-print.js', /^function qrBase\(\)[\s\S]*?^}/m), cut('printer-sticker.js', /^const pstickerUrl = .*$/m),
    cut('nfc.js', /^function nfcStickerUrl\([\s\S]*?^}/m)].join('\n'), ctx);
  return { sticker: vm.runInContext('pstickerUrl', ctx)(3), chip: vm.runInContext('nfcStickerUrl', ctx)('R', '7') };
}

test('the address of a sticker and of a chip is written small', () => {
  assert.deepEqual(links(), { sticker: 'http://lager.local:8321/G3', chip: 'http://lager.local:8321/R/7' });
  assert.equal(links('HTTP://Layerholm.HOME/').sticker, 'http://layerholm.home/G3');
});

test('the small address is read back like the printed one', () => {
  assert.deepEqual(parseQrLink(links().sticker), parseQrLink(links().sticker.toUpperCase()));
});

// source guard: no page script writes the address of the codes in capitals
test('no page shows the address of the codes in capitals', () => {
  for (const file of ['qr-print.js', 'settings.js', 'settings-events.js', 'printer-sticker.js', 'spool-card.js', 'nfc.js']) {
    const lines = source(file).split('\n').filter((l) => /(qr_base|qrBase|#qr-base)/.test(l));
    assert.ok(!lines.some((l) => l.includes('toUpperCase')), `${file}: ${lines.join(' | ')}`);
  }
  assert.doesNotMatch(source('settings-events.js'), /replace\(\/\(\?<!\\\/\)\\\/\+\$\/, ''\)\.toUpperCase/);
});
