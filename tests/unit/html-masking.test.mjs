// HTML escaping in the UI (concept 01.12., F6): pages without app helpers (guest.html, invitation.html, order.html) have
// their own versions of esc. Each must escape the same five characters as esc in public/basics.js – including ', so that a
// later attribute in single quotes stays safe.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Escape functions in the form `const xEsc = (s) => String(…).replace(…);` (one line) */
const ESC_DEF = /^const (\w*[eE]sc) = (\(\w+\) => String\(.*\)\.replace\(.*\));$/gm;
const PROBE = `<a href='x' title="y">&</a>`;

/**
 * All escape functions of the UI (excluding vendor/) with file and executable function.
 * @returns {Array<{ file: string, name: string, fn: (s: unknown) => string }>}
 */
function masker() {
  const out = [];
  for (const file of fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
    for (const m of text.matchAll(ESC_DEF)) out.push({ file, name: m[1], fn: vm.runInNewContext(m[2]) });
  }
  return out;
}

test('jede eigene esc-Fassung maskiert wie esc in basics.js (auch einfache Anführungszeichen)', () => {
  const all = masker();
  const template = all.find((m) => m.file === 'basics.js' && m.name === 'esc');
  assert.ok(template, 'esc in basics.js gefunden');
  const expected = template.fn(PROBE);
  assert.ok(!expected.includes("'") && !expected.includes('"') && !expected.includes('<'), expected);
  for (const name of ['orderEsc']) assert.ok(all.some((m) => m.name === name), `${name} gefunden`);
  for (const m of all) assert.equal(m.fn(PROBE), expected, `${m.file} ${m.name}`);
  for (const m of all) assert.equal(m.fn(null), '', `${m.file} ${m.name}: null → leer`);
});
