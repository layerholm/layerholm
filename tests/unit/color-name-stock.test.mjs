// One colour, one name: a colour of a print file is called what the spool of the stock is called, on the server and in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { colorNameLike, colorRulesScript, stockColorNames } from '../../layerholm/lib/inventory/color-rules.js';

const SPOOLS = [{ color: 'Silber', color_hex: '#C0C0C0FF' }, { color: 'Grün', color_hex: '#15803d' },
  { color: 'Klar', color_hex: '#ffffff00' }, { color: null, color_hex: '#ff0000' }];
/** Name from the code the browser gets. */
const inBrowser = vm.runInNewContext(`${colorRulesScript()}\ncolorNameLike`);

test('the name of the spool counts, also for a nearly equal colour; without one the coarse name', () => {
  for (const name of [colorNameLike, inBrowser]) {
    assert.deepEqual(['#c0c0c0', '#c2c2c2', '#15803d'].map((hex) => name(hex, SPOOLS)), ['Silber', 'Silber', 'Grün']);
    assert.deepEqual(['#ffffff', '#ff0000', '#808080', ''].map((hex) => name(hex, SPOOLS)), ['Weiß', 'Rot', 'Grau', ''], 'clear and nameless spools give no name');
  }
});

test('two spools of the same colour: the same name in any order', () => {
  const two = [{ color: 'Silber', color_hex: '#c0c0c0' }, { color: 'Alu', color_hex: '#c0c0c0' }];
  assert.deepEqual([colorNameLike('#c0c0c0', two), colorNameLike('#c0c0c0', two.reverse())], ['Alu', 'Alu']);
});

test('the server reads the stock only when a name is asked for', () => {
  const db = new DatabaseSync(':memory:');
  const nameOf = stockColorNames(db);
  db.exec('CREATE TABLE spools (color TEXT, color_hex TEXT)');
  db.prepare('INSERT INTO spools VALUES (?, ?)').run(SPOOLS[0].color, SPOOLS[0].color_hex);
  assert.equal(nameOf('#c0c0c0'), 'Silber');
});
