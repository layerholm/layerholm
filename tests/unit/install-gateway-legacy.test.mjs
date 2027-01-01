// german-all: allow legacy names (the old settings variable PFORTE_ENV of gateway-https.sh)
// Gateway steps of install.sh around names: every version since v2026.12.26 has the current names, so nothing is renamed any more; the app only
// gets its copy of the key. Counter-check: gw_key_copy() { return 0; } turns the first two tests red.
// Usage: node --test tests/unit/   (skipped without bash)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import '../legacy/alias-file.mjs';
import { slash, environment, run, read, SKIP } from './install-gateway.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * A gateway in the program folder and in its data folder (with a key); the data folder of the app has no copy of it.
 * @returns {ReturnType<typeof environment>}
 */
function installed() {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_ENABLED=1\n');
  fs.writeFileSync(path.join(u.pdir, 'sync-key.json'), '{"key":"x"}');
  return u;
}

test('NO_GATEWAY=1: the app gets its copy of the key, it stays switched on', SKIP, () => {
  const u = installed();
  const r = run(u, 'gateway_setup', { NO_GATEWAY: '1' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(path.join(u.data, 'gateway-key.json')), '{"key":"x"}');
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_ENABLED=1$/m);
});

test('gw_key_copy: the copy goes into the data folder that applies at the call (--rollback takes over an own DATA_DIR late)', SKIP, () => {
  const u = installed();
  const own = path.join(u.w, 'own');
  fs.mkdirSync(own);
  const r = run(u, `gw_paths_set; DATA_DIR='${slash(own)}'; gw_key_copy`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(own, 'gateway-key.json')) && !fs.existsSync(path.join(u.data, 'gateway-key.json')));
});

test('gateway-https.sh: the old variable PFORTE_ENV still names the settings file', SKIP, () => {
  const tmp = tempDir('lh-ihttps-old-');
  const envFile = path.join(tmp, 'gateway.env');
  fs.writeFileSync(envFile, 'GATEWAY_ENABLED=1\nGATEWAY_PROXY = 0\n');
  const script = slash(fileURLToPath(new URL('../../layerholm/gateway/gateway-https.sh', import.meta.url)));
  const env = { ...process.env, PFORTE_ENV: slash(envFile), CADDYFILE: slash(path.join(tmp, 'Caddyfile')), LAYERHOLM_ROOT: slash(tmp) };
  assert.equal(spawnSync('bash', [script, 'guests.example.de'], { timeout: 300000, encoding: 'utf8', env }).status, 0);
  assert.match(read(envFile), /^GATEWAY_PROXY=1$/m, 'the file named by the old variable is the one that changes');
});
