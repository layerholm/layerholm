// german-all: allow legacy names (tests that the old stored names of the library and the profiles are still read)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileWithFallback, dropOldFiles, legacyNamesOf } from '../../layerholm/lib/library/library-legacy.js';
import { sourceFrom, SOURCE_FIELD, INTERNAL_FIELDS } from '../../layerholm/lib/profiles/profile-model.js';
import { tempDir } from '../../tools/temp-run.mjs';

test('thumbnail: an old-named file is found, the new one wins, writing the new one removes the old one', () => {
  const dir = tempDir('lib-legacy-');
  try {
    const old = path.join(dir, 'vorschau.png');
    fs.writeFileSync(old, 'old');
    assert.equal(fileWithFallback(dir, 'preview.png'), old);
    fs.writeFileSync(path.join(dir, 'preview.png'), 'new');
    assert.equal(fileWithFallback(dir, 'preview.png'), path.join(dir, 'preview.png'));
    dropOldFiles(dir, 'preview.png');
    assert.equal(fs.existsSync(old), false);
    assert.equal(fileWithFallback(dir, 'nothing.png'), path.join(dir, 'nothing.png'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stored profile JSON with the old source field is still read and never compared as a value', () => {
  assert.deepEqual(legacyNamesOf('json-key', SOURCE_FIELD), ['layerholm_quelle']);
  assert.equal(sourceFrom({ layerholm_quelle: 'orca' }), 'orca');
  assert.equal(sourceFrom({ [SOURCE_FIELD]: 'cura', layerholm_quelle: 'orca' }), 'cura');
  assert.ok(INTERNAL_FIELDS.has('layerholm_quelle'));
});
