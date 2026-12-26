// sec13b-5: the check value of the gateway covers legacy/ too, and updating an older gateway reports nothing.
// Run: node --test tests/unit/gateway-integrity-legacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { programHash, FOLDER_BEFORE_LEGACY } from '../../layerholm/gateway/lib/integrity.js';
import { createSecurityReporter } from '../../layerholm/lib/gateway/gateway-security.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Practice program folder of a gateway. @returns {string} */
function program() {
  const dir = tempDir('lh-integrity-');
  for (const f of ['server.js', 'lib/a.js', 'public/b.js', 'legacy/c.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '// one\n');
  }
  return dir;
}

test('a changed file in legacy/ changes the check value', () => {
  const dir = program();
  const before = programHash(dir), old = programHash(dir, FOLDER_BEFORE_LEGACY);
  fs.writeFileSync(path.join(dir, 'legacy/c.js'), '// two\n');
  assert.notEqual(programHash(dir), before);
  assert.equal(programHash(dir, FOLDER_BEFORE_LEGACY), old, 'the value for an older app stays what it was');
});

test('the real gateway has a legacy folder that is part of the value', () => {
  const real = path.join(import.meta.dirname, '../../layerholm/gateway');
  assert.ok(fs.readdirSync(path.join(real, 'legacy')).length);
  assert.notEqual(programHash(real), programHash(real, FOLDER_BEFORE_LEGACY));
});

test('app: updating an older gateway reports nothing, a change in legacy/ under the same version does', () => {
  /** @type {Record<string, string>} */
  let card = {};
  const sent = /** @type {string[]} */ ([]);
  let time = 0;
  /** Stand-in for the table alert_state. */
  const storage = { read: () => card, /** Store. @param {Record<string, string>} m */ write: (m) => { card = m; } };
  /** A clock that moves past the hourly limit with every look. */
  const now = () => (time += 4000000);
  const report = createSecurityReporter({ notify: (kind) => sent.push(kind), storage, now });
  const [a, b, c] = ['a', 'b', 'c'].map((x) => x.repeat(64));
  report({ gateway_version: '0.11.0', integrity: a }); // older gateway
  report({ gateway_version: '0.11.0', integrity: a, integrity_full: b }); // after its update
  assert.equal(sent.length, 0);
  report({ gateway_version: '0.11.0', integrity: a, integrity_full: c });
  assert.equal(sent.length, 1);
});
