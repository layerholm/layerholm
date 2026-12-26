// german-all: allow legacy names (this test feeds the counter with deliberately German trap names)
// The places the counter did not read before 22.12.2026: camelCase strings, addresses without a leading slash and inside template literals,
// selectors of the $() helpers, name= and value= attributes, CSS attribute values, variables inside shell strings and Inno Setup code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanFile } from '../../tools/german-all-scan.mjs';

/** Names of the hits in a text of a file. @param {string} file @param {string} text @returns {string[]} */
const names = (file, text) => scanFile(file, text).hits.map((h) => h.name).sort();
const JS = 'layerholm/public/x.js';

test('camelCase strings, addresses and helper selectors are read', () => {
  assert.deepEqual(names(JS, "store.get('setLagerOpen');"), ['setLagerOpen']);
  assert.deepEqual(names(JS, "api('GET', 'wishes/rueckfrage'); go('#settings?g=drucker');"), ['drucker', 'rueckfrage']);
  assert.deepEqual(names(JS, 'api(`wishes/${id}/rueckfrage`); api(`stats?zeitraum=${p}`);'), ['rueckfrage', 'zeitraum']);
  assert.deepEqual(names(JS, "$('#lager-box'); $$('.warteschlange');"), ['lager-box', 'warteschlange']);
});

test('name=, value= and CSS attribute values are read', () => {
  assert.deepEqual(names(JS, 'const h = `<input name="lager_ort" value="verbaut">`;'), ['lager_ort', 'verbaut']);
  assert.ok(names('layerholm/public/x.css', 'details[data-grp="andere"] { color: red; }').includes('andere'));
});

test('variables inside shell strings and names of Inno Setup code are read', () => {
  assert.deepEqual(names('tools/x.sh', 'echo "$anzahl Dateien in ${ordner}"'), ['anzahl', 'ordner']);
  assert.deepEqual(names('tools/x.iss', "[Code]\nprocedure NamenRueckweg;\nbegin\n  Log('Ordner leer'); // alles\nend;\n"), ['NamenRueckweg']);
});

test('English spellings of the same places stay clean, visible text is not read', () => {
  assert.deepEqual(names(JS, "store.get('setStockOpen'); api('GET', 'wishes/question'); $('#stock-box'); const t = 'text/html';"), []);
  assert.deepEqual(names(JS, 'const h = `<input name="stock" value="installed"><p>Drei Rollen im Lager</p>`; const v = "Im Lager/Regal";'), []);
  assert.deepEqual(names('tools/x.sh', 'echo "$count files in ${folder}"'), []);
});

test('path words of another site are not ours', () => {
  assert.deepEqual(names(JS, 'const u = (n) => `https://www.example.de/empfangen/verfolgen?code=${n}`;'), []);
});
