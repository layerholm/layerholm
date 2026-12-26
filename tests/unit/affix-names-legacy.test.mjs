// german-all: allow legacy names (files saved before the English names are still read and removed)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanStaleFiles } from '../../layerholm/lib/backup/network-target.js';
import { createPhotoStorage } from '../../layerholm/lib/gateway/gateway-pickup.js';
import { photoRemove, finishedPhotoName } from '../../layerholm/lib/guests/wish-photo.js';
import { tempDir } from '../../tools/temp-run.mjs';

test('temporary files of the network target: old and new names are removed, others stay', () => {
  const dir = tempDir('lh-affix-');
  for (const name of ['.netz-ab12.tmp', '.net-cd34.tmp', 'keep.tmp']) fs.writeFileSync(path.join(dir, name), 'x');
  assert.equal(cleanStaleFiles(dir, Date.now() + 3600e3), 2);
  assert.deepEqual(fs.readdirSync(dir), ['keep.tmp']);
});

test('a photo of a finished print saved under the former name is still read and goes with its wish', () => {
  const dir = tempDir('lh-affix-'), folder = path.join(dir, 'wish-photos');
  fs.mkdirSync(folder);
  const former = path.join(folder, '7-fertig.png'), today = path.join(folder, finishedPhotoName(7, 'jpg'));
  fs.writeFileSync(former, 'old'); fs.writeFileSync(today, 'new');
  const storage = createPhotoStorage({ db: /** @type {any} */ ({}), dataDir: dir });
  assert.equal(String(storage.read({ finished_photo: '7-fertig.png' })), 'old');
  assert.equal(storage.mime({ finished_photo: '7-fertig.png' }), 'image/png');
  photoRemove(dir, 7);
  assert.deepEqual(fs.readdirSync(folder), []);
});
