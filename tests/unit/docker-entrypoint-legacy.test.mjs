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

// A data folder of the gateway from before the beta (old file names): the gateway does not start, the log says why, and the files stay as they are.
// Counter-check: without the case line in gateway_prepare the log speaks of a key that cannot be created.
test('Alter Datenordner: der Gast-Zugang startet nicht, sagt warum und lässt die Dateien liegen', SKIP, () => {
  const u = environment();
  const dir = path.join(u.data, 'gateway');
  fs.mkdirSync(path.join(dir, 'dateien'), { recursive: true });
  const files = { 'sync-schluessel.json': '{"version":1,"schluessel":"' + 'ab'.repeat(32) + '"}', 'pforte.db': 'DB', 'dateien/x.bin': 'X' };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const r = run(u, 'gateway_prepare', { GATEWAY_ENABLED: '1' });
  assert.equal(r.status, 4, r.stderr + r.stdout);
  assert.match(r.stdout, /Warnung: .*vor dem 26\.12\.2026.*v2026\.12\.29/);
  assert.doesNotMatch(r.stdout, /nicht anlegbar/);
  for (const [name, text] of Object.entries(files)) assert.equal(read(path.join(dir, name)), text);
  assert.ok(!fs.existsSync(path.join(dir, 'gateway.db')) && !fs.existsSync(path.join(dir, 'sync-key.json')));
});

/** gateway_only with a preparation that ends with this value; the start itself is only printed. @param {number} code */
function only(code) {
  return run(environment(), `id() { :; }; gateway_prepare() { return ${code}; }; gateway_selftest() { :; }; exec() { echo "START $*"; }\ngateway_only`, { GATEWAY_ENABLED: '1' });
}

test('GATEWAY_ONLY: data from before the beta still start the gateway, which stays idle; the container does not restart over and over', SKIP, () => {
  const r = only(4);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /^START su-exec gateway .*server\.js$/m);
  assert.doesNotMatch(only(1).stdout, /START/, 'counter-check: any other failure ends the container as before');
});
