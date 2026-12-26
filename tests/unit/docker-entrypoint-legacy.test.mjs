// german-all: allow legacy names (old add-on option names, old env switch word, old gateway data folder)
// Old names still work after the move to English names: the entrypoint reads them from legacy/aliases-p1.tsv.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SKIP, read, environment, run } from './docker-entrypoint.helpers.mjs';

test('Alias: GATEWAY_ENABLED accepts the old switch word, the old add-on options gast_pforte and druckordner_privat still count', SKIP, () => {
  const u = environment();
  /**
   * Value of an environment variable after the entrypoint evaluated it.
   * @param {string} name
   * @param {NodeJS.ProcessEnv} env
   * @returns {string}
   */
  function value(name, env) {
    return (run(u, `sh -c 'echo "V=\${${name}:-}"'`, env).stdout.match(/V=(.*)/)?.[1] ?? '?').trim();
  }
  assert.equal(value('GATEWAY_ENABLED', { GATEWAY_ENABLED: 'ja' }), '1');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), '{"gast_pforte": true}');
  assert.equal(value('GATEWAY_ENABLED', { GATEWAY_ENABLED: '' }), '1', 'old add-on option gast_pforte');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), '{"gast_pforte": false}');
  assert.equal(value('GATEWAY_ENABLED', { GATEWAY_ENABLED: '' }), '0');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), '{"druckordner_privat": true}');
  assert.equal(value('PRINTFILES_PRIVATE', { PRINTFILES_PRIVATE: '' }), '1', 'old add-on option druckordner_privat');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), '{"druckordner_privat": false}');
  assert.equal(value('PRINTFILES_PRIVATE', { PRINTFILES_PRIVATE: '' }), '');
});

// R32 E1b: data folder with the old file names ('pforte.db', 'sync-schluessel.json', 'trennung.json', 'dateien/') from an image with the user 'pforte'.
// Counter-check: with --create-key only when the key is missing (old state of the function) the old name would stay and a second key would be created.
test('Alter Datenordner: der Start benennt die Dateien um, behält den Schlüssel und legt keinen zweiten an', SKIP, () => {
  const u = environment();
  const dir = path.join(u.data, 'gateway');
  fs.mkdirSync(path.join(dir, 'dateien'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sync-schluessel.json'), '{"version":1,"schluessel":"' + 'ab'.repeat(32) + '"}');
  fs.writeFileSync(path.join(dir, 'pforte.db'), 'DB');
  fs.writeFileSync(path.join(dir, 'dateien', 'x.bin'), 'X');
  const r = run(u, 'gateway_prepare', { GATEWAY_ENABLED: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(!fs.existsSync(path.join(dir, 'sync-schluessel.json'))
    && !fs.existsSync(path.join(dir, 'pforte.db')) && !fs.existsSync(path.join(dir, 'dateien')), 'old names are gone');
  assert.match(read(path.join(dir, 'sync-key.json')), /abababab/, 'derselbe Schlüssel unter dem neuen Namen');
  assert.equal(read(path.join(dir, 'gateway.db')), 'DB');
  assert.equal(read(path.join(dir, 'files', 'x.bin')), 'X');
});
