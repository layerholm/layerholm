// Cancelling a stocktaking takes nothing back: the question names what is saved already.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../../layerholm/public/stocktaking.js', import.meta.url), 'utf8');
/** The text of one top-level function of the file. @param {string} name */
const source = (name) => code.match(new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?^}`, 'm'))[0];

test('the question names the moved, weighed and new spools, each spool once', () => {
  const inv = { loc: 'Regal', expected: [], found: [] };
  const page = vm.createContext({ inv, plural: (n, one, many) => (n === 1 ? one : many) });
  const ask = vm.runInContext(`${source('invNoteSaved')}\n${source('invCancelQuestion')}
    const ctx = { inv, save() {} };
    const before = invCancelQuestion(inv);
    invNoteSaved(ctx, 'moved', 3); invNoteSaved(ctx, 'moved', 3); invNoteSaved(ctx, 'moved', 4); invNoteSaved(ctx, 'weighed', 3);
    invNoteSaved(ctx, 'booked'); invNoteSaved(ctx, 'booked');
    [before, invCancelQuestion(inv)]`, page);
  assert.equal(ask[0], 'Inventur abbrechen? Nichts ändert sich.');
  assert.match(ask[1], /Nur die Haken verfallen/);
  assert.match(ask[1], /2 Rollen hierher umgebucht\n• 1 Rolle neu gewogen\n• 2 Rollen neu nachgebucht/);
});

test('every way that saves during a stocktaking notes it, and both cancel buttons ask with it', () => {
  for (const [name, kind] of [['invMoveHere', 'moved'], ['invBookNew', 'booked'], ['invWireRows', 'weighed']]) {
    // source guard: every place that saves during a stocktaking must note it, the page itself needs a browser to run
    assert.match(source(name), new RegExp(`invNoteSaved\\(ctx, '${kind}'`), name);
  }
  // source guard: both cancel buttons ask the same question
  assert.equal(code.match(/confirm\(invCancelQuestion\(inv\)\)/g).length, 2);
});
