// The browser compares a spool without colour code by the same value as the server (p16a-3): both read the word list of the colour dot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { hexFromColorName, spoolHex } from '../../layerholm/lib/inventory/color-names.js';

const source = fs.readFileSync(new URL('../../layerholm/public/basics.js', import.meta.url), 'utf8');
/** One top-level declaration of basics.js. @param {string} start first words of it @param {string} end last line of it @returns {string} */
const part = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)) + end.length);
const browser = vm.createContext({});
vm.runInContext([part('const COLOR_WORDS', '\n];'), part('const HEX_RE', '/i;'), part('const normHex', "return '#' + h;\n};"), part('const spoolHex', ")?.[0]);"),
  part('const noColorCodeText', 'Farbcode`);'), 'globalThis.words = COLOR_WORDS; globalThis.spoolHex = spoolHex; globalThis.text = noColorCodeText;'].join('\n'), browser);

test('server and browser take the same colour from every name', () => {
  for (const name of [...browser.words.map((w) => w[0]), 'Jade White', 'Mattes Schwarz', 'Fantasie', '', null]) {
    assert.equal(browser.spoolHex({ color: name }) || null, hexFromColorName(name), String(name));
  }
  assert.equal(spoolHex({ color: 'Schwarz', color_hex: '#123456' }), '#123456', 'the stored code wins');
  assert.equal(browser.spoolHex({ color: 'Schwarz', color_hex: '#123456' }), '#123456');
});

test('the note names the spool', () => {
  assert.equal(browser.text(['Sunlu PLA']), 'Rolle Sunlu PLA hat keinen Farbcode');
  assert.equal(browser.text(['A', 'B']), 'Rollen A, B haben keinen Farbcode');
  assert.equal(browser.text([]), '');
});
