// german-all: allow legacy names (old header, old file names and old prefixes are the test data of this alias test)
// Names of backup files, the password header and the data files of the Home Assistant copy and the gateway key (names-p4c): the new ones are written,
// the old ones stay readable for good (lib/core/legacy/package-files.json, data-files.json), the way back gives them back.
import scenario from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { passwordOutHead } from '../../layerholm/lib/backup/migration-ha-copy.js';
import { BEFORE_PLAIN_RE, ROLLBACK_RE, UPDATE_RE, INFO_NAMES, beforeNew, beforeOld, isBeforeName } from '../../layerholm/lib/core/package-names.js';
import { HA_COPY, HA_COPY_WAITS } from '../../layerholm/lib/backup/ha-backup.js';
import { dataFoldersMigrate, dataFoldersBack, filesUnknownTo, KEY_COPY } from '../../layerholm/lib/core/data-names.js';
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
    assert.equal(beforeNew(old), now);
    assert.equal(beforeOld(now), old);
    assert.ok(isBeforeName(old) && isBeforeName(now), old);
  }
  assert.ok(BEFORE_PLAIN_RE.test('vorher-2026-01-01-010101.db') && BEFORE_PLAIN_RE.test('before-2026-01-01-010101.db'));
  assert.ok(ROLLBACK_RE.test('vorher-rueckweg-2026-01-01-010101.db') && ROLLBACK_RE.test('before-rollback-2026-01-01-010101.db'));
  assert.ok(UPDATE_RE.test('vorher-update-x.db') && UPDATE_RE.test('before-update-x.db'));
  assert.ok(!BEFORE_PLAIN_RE.test('before-update-x.db') && !ROLLBACK_RE.test('before-update-x.db') && !UPDATE_RE.test('before-x.db'), 'Gegenprobe');
  assert.deepEqual(INFO_NAMES, ['layerholm-migration.json', 'layerholm-umzug.json'], 'new info file first, the old one stays readable');
});

scenario('data files: ha-backup and the key copy get new names at start and old names on the way back; Gegenprobe: a previous version that knows them keeps them', () => {
  const dir = tempDir('lh-pn-');
  const files = { 'ha-sicherung.db': HA_COPY, 'ha-sicherung-wiederherstellen.db': HA_COPY_WAITS };
  assert.deepEqual([HA_COPY, HA_COPY_WAITS], ['ha-backup.db', 'ha-backup-restore.db']);
  for (const old of Object.keys(files)) fs.writeFileSync(path.join(dir, old), old);
  dataFoldersMigrate(dir, { log: quiet, env: {} });
  for (const [old, now] of Object.entries(files)) assert.ok(fs.existsSync(path.join(dir, now)) && !fs.existsSync(path.join(dir, old)), now);
  // the previous version of this test does not know the new names: they go back
  const previous = tempDir('lh-pn-prev-');
  assert.ok(Object.keys(files).every((old) => filesUnknownTo(previous).includes(old)), 'without a data-names.js or table it knows none');
  dataFoldersBack(dir, { only: filesUnknownTo(previous), log: quiet });
  for (const [old, now] of Object.entries(files)) assert.ok(fs.existsSync(path.join(dir, old)) && !fs.existsSync(path.join(dir, now)), old);
  // a previous version that carries the table knows them
  fs.mkdirSync(path.join(previous, 'lib', 'core', 'legacy'), { recursive: true });
  fs.copyFileSync(new URL('../../layerholm/lib/core/legacy/data-files.json', import.meta.url), path.join(previous, 'lib', 'core', 'legacy', 'data-files.json'));
  assert.deepEqual(filesUnknownTo(previous), [], 'a version with the table keeps the new names');
  assert.deepEqual(Object.entries(KEY_COPY), [['pforte-schluessel.json', 'gateway-key.json']]);
});
