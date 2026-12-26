// german-all: allow legacy names (old settings file name pforte.env)
// Configuration, key file and database of the guest gateway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { folder } from './gateway-config.helpers.mjs';

// R32 E1a: the file used to be pforte.env. Counter-check: without the fallback in config.js (OLD_ENV_FILE) the first test below reads nothing, the second nothing.
test('E1a: nur pforte.env da: sie gilt weiter und die Konfiguration meldet den neuen Namen', () => {
  const d = folder();
  fs.writeFileSync(path.join(d, 'pforte.env'), 'GATEWAY_ENABLED=1\nGATEWAY_PORT=4200\n');
  const k = loadConfig({ GATEWAY_DATA_DIR: d });
  assert.deepEqual([k.enabled, k.port], [true, 4200]);
  assert.equal(k.legacyLines.length, 1);
  assert.match(k.legacyLines[0], /pforte\.env ist veraltet.*gateway\.env/);
});

test('E1a: gateway.env und pforte.env da: gateway.env gilt, pforte.env wird ignoriert und gemeldet', () => {
  const d = folder();
  fs.writeFileSync(path.join(d, 'pforte.env'), 'GATEWAY_PORT=4200\n');
  fs.writeFileSync(path.join(d, 'gateway.env'), 'GATEWAY_PORT=4400\n');
  const k = loadConfig({ GATEWAY_DATA_DIR: d });
  assert.equal(k.port, 4400);
  assert.match(k.legacyLines.join('\n'), /pforte\.env ist veraltet und wird ignoriert/);
});

test('E1a: the old switch words ja and an still turn the gateway on, nein and aus keep it off', () => {
  const d = folder();
  for (const w of ['JA', 'an']) assert.equal(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: w }).enabled, true, w);
  for (const w of ['nein', 'aus']) assert.equal(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: w }).enabled, false, w);
});
