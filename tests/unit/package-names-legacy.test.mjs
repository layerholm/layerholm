// german-all: allow legacy names (old header, old file names and old prefixes are the test data of this alias test)
// Names of backup files, the password header and the data files of the Home Assistant copy and the gateway key (names-p4c): the new ones are written,
// the old ones stay readable for good (lib/core/legacy/package-files.json, data-files.json), the way back gives them back.
import scenario from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { passwordOutHead } from '../../layerholm/lib/backup/migration-ha-copy.js';
import { BEFORE_PLAIN_RE, ROLLBACK_RE, UPDATE_RE, INFO_NAMES, beforeOld } from '../../layerholm/lib/core/package-names.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** No output. @returns {void} */
function quiet() {}

scenario('password header: new and old name are read, the new one first; Gegenprobe: another header and broken encoding give nothing', () => {
  /** Password read from the given headers. @param {Record<string, string>} headers request headers @returns {string} */
  const head = (headers) => passwordOutHead(/** @type {any} */ ({ headers }));
  assert.equal(head({ 'x-package-password': encodeURIComponent('Pä ss') }), 'Pä ss');
  assert.equal(head({ 'x-paket-passwort': encodeURIComponent('Pä ss') }), 'Pä ss');
  assert.equal(head({ 'x-package-password': 'neu', 'x-paket-passwort': 'alt' }), 'neu');
  assert.equal(head({ 'x-other': 'x' }), '');
  assert.equal(head({ 'x-paket-passwort': '%E0%A4%A' }), '');
});

scenario('state copies: both prefixes are recognised and translated, other names are not', () => {
  for (const [old, now] of [['vorher-2026-01-01-010101.db', 'before-2026-01-01-010101.db'], ['vorher-update-1.2.3.db', 'before-update-1.2.3.db'],
    ['vorher-rueckweg-2026-01-01-010101.db', 'before-rollback-2026-01-01-010101.db']]) {
    assert.equal(beforeOld(now), old);
  }
  assert.ok(BEFORE_PLAIN_RE.test('vorher-2026-01-01-010101.db') && BEFORE_PLAIN_RE.test('before-2026-01-01-010101.db'));
  assert.ok(ROLLBACK_RE.test('vorher-rueckweg-2026-01-01-010101.db') && ROLLBACK_RE.test('before-rollback-2026-01-01-010101.db'));
  assert.ok(UPDATE_RE.test('vorher-update-x.db') && UPDATE_RE.test('before-update-x.db'));
  assert.ok(!BEFORE_PLAIN_RE.test('before-update-x.db') && !ROLLBACK_RE.test('before-update-x.db') && !UPDATE_RE.test('before-x.db'), 'Gegenprobe');
  assert.deepEqual(INFO_NAMES, ['layerholm-migration.json', 'layerholm-umzug.json'], 'new info file first, the old one stays readable');
});

