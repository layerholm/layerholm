// german-all: allow legacy names (the previous gateway reads the old key file name and the old field)
// Way back to the gateway from before the English names: a key file that this version wrote (only "key") must be readable by the previous gateway.
// The second test loads the reader of the previous version from the git history, so writer of the way back and old reader run together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { putKeyOn, loadKey } from '../../layerholm/gateway/lib/keys.js';
import { gatewayDataNamesBack } from '../../layerholm/gateway/legacy/data-names.js';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Last commit whose gateway reads only the old names */
const PREVIOUS = 'c6f261cd~1';

/** A data folder with a fresh key of this version, then the way back. @returns {{ file: string, key: string, lines: string[] }} */
function keyAfterWayBack() {
  const dir = tempDir('gw-keyback-');
  putKeyOn(path.join(dir, 'sync-key.json'), 2);
  const key = loadKey(path.join(dir, 'sync-key.json')).key.toString('hex');
  const lines = [];
  gatewayDataNamesBack(dir, (line) => lines.push(line));
  return { file: path.join(dir, 'sync-schluessel.json'), key, lines };
}

test('the way back adds the old field to the key file and keeps "key"; a second run and a broken file change nothing', () => {
  const { file, key, lines } = keyAfterWayBack();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 2, key, schluessel: key });
  assert.equal(loadKey(file).key.toString('hex'), key, 'this version still reads it (a later update)');
  assert.ok(lines.some((l) => l.includes('„schluessel“')) && !lines.join().includes(key), 'the log names the field, never the key');
  const before = fs.readFileSync(file, 'utf8');
  gatewayDataNamesBack(path.dirname(file));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const broken = tempDir('gw-keyback-');
  fs.writeFileSync(path.join(broken, 'sync-key.json'), '{kaputt');
  gatewayDataNamesBack(broken);
  assert.equal(fs.readFileSync(path.join(broken, 'sync-schluessel.json'), 'utf8'), '{kaputt');
});

test('the REAL previous gateway reads the key after the way back', async (t) => {
  const show = spawnSync('git', ['-c', 'safe.directory=*', 'show', `${PREVIOUS}:layerholm/gateway/lib/keys.js`], { timeout: 300000, cwd: ROOT, encoding: 'utf8' });
  if (show.status !== 0) return t.skip(`commit ${PREVIOUS} not in this clone`);
  const old = path.join(tempDir('gw-keyold-'), 'keys.mjs');
  fs.writeFileSync(old, show.stdout);
  const { ladeKey } = await import(pathToFileURL(old).href);
  const { file, key } = keyAfterWayBack();
  assert.equal(ladeKey(file).schluessel.toString('hex'), key);
  assert.equal(ladeKey(file).version, 2);
});
