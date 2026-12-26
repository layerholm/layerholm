// german-all: allow legacy names (old key file name pforte-schluessel.json)
// R32 E1b: key file of the gateway: the field is "key" (files from before say "schluessel"), the copy for the app is gateway-key.json (pforte-schluessel.json before).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { keyFilePath } from '../../layerholm/lib/gateway/gateway-start.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** @returns {string} new temp folder */
const dir = () => tempDir('gw-key-');
const HEX = 'ab'.repeat(32);

test('keyFilePath: a configured old name keeps working; a missing file falls back to the other name in the same folder', () => {
  const d = dir();
  const oldF = path.join(d, 'pforte-schluessel.json'), newF = path.join(d, 'gateway-key.json');
  assert.equal(keyFilePath(oldF), oldF, 'nothing there: the configured path stays (the error message names it)');
  fs.writeFileSync(oldF, '{}');
  assert.equal(keyFilePath(oldF), oldF, 'the configured old file exists: used');
  assert.equal(keyFilePath(newF), oldF, 'the new name configured but only the old file there: the old one');
  fs.writeFileSync(newF, '{}');
  assert.equal(keyFilePath(newF), newF);
  assert.equal(keyFilePath(oldF), oldF, 'both there: what is configured wins');
});
