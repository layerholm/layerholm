// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 stage 2: new backups carry English names (layerholm-media-…, layerholm-complete-…, layerholm-migration-…,
// identification file layerholm-migration.json). Packages with the old names ('layerholm-medien-…', '-komplett-…', '-umzug-…', 'layerholm-umzug.json',
// old folders and files inside) stay readable and restorable. The full run with real old packages: tests/state-old-restore-legacy-test.mjs
// and tests/old-names-legacy-test.mjs. Negative check: without the old alternatives in the patterns the "old" checks here would be red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_RE, COMPLETE_RE, NIGHT_RE, createPackageReader, writePackage, tarHeader, tarPad } from '../../layerholm/lib/core/package-info.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { HttpError } from './http-fakes.mjs';

test('Media and complete packages: new and old names are recognized, foreign ones are not', () => {
  for (const n of ['layerholm-media-2026-12-15.tar', 'layerholm-medien-2026-12-14.tar']) assert.ok(MEDIA_RE.test(n), n);
  for (const n of ['layerholm-complete-2026-12-15-0300.tar', 'layerholm-komplett-2026-12-14-0300.tar']) assert.ok(COMPLETE_RE.test(n), n);
  for (const n of ['layerholm-media-2026-12-15.tar.part', 'layerholm-medias-2026-12-15.tar', 'other-media-2026-12-15.tar', 'layerholm-complete-2026-12-15.tar']) {
    assert.ok(!MEDIA_RE.test(n) && !COMPLETE_RE.test(n), n);
  }
  assert.ok(NIGHT_RE.test('layerholm-2026-12-15.tar') && NIGHT_RE.test('druckwerk-2026-01-01.db'), 'night packages are named as before');
});

/**
 * Write a package with an identification file as the first entry (the way writePackage does it, with a freely chosen name).
 * @param {string} file Target file
 * @param {string} infoName Name of the identification file
 * @param {Record<string, any>} info Content
 * @returns {void}
 */
function packageWithInfo(file, infoName, info) {
  const json = Buffer.from(JSON.stringify(info));
  fs.writeFileSync(file, Buffer.concat([tarHeader(infoName, json.length, Date.now()), json, tarPad(json.length), Buffer.alloc(1024)]));
}

test('Identification file: layerholm-migration.json and the earlier layerholm-umzug.json are read', async () => {
  const reader = createPackageReader({ HttpError: /** @type {any} */ (HttpError) });
  const dir = tempDir('lh-bn-');
  for (const [name, art] of [['layerholm-migration.json', 'media'], ['layerholm-umzug.json', 'medien']]) {
    const f = path.join(dir, `${art}.tar`);
    packageWithInfo(f, name, { version: 'x', art });
    assert.equal((await reader.readInfo(f))?.art, art, name);
  }
  const other = path.join(dir, 'foreign.tar');
  packageWithInfo(other, 'something.json', { art: 'media' });
  assert.equal(await reader.readInfo(other), null, 'foreign file: no identification');
});

test('tarTarget: old folder and file names and the prefix directory of old packages are mapped to the new ones, new ones stay', () => {
  const reader = createPackageReader({ HttpError: /** @type {any} */ (HttpError) });
  /** Target of an entry in the staging folder. @param {string} name Name in the package @returns {string|null} */
  function target(name) { return reader.tarTarget(name, '0', 'DB', 'S', false); }
  /** Check the target. @param {string} a Name in the package @param {string[]|null} b expected target under S @returns {void} */
  function same(a, b) { assert.equal(target(a), b === null ? null : path.join('S', ...b)); }
  same('layerholm-umzug-2026-12-14/kaufbelege/k.pdf', ['purchase-receipts', 'k.pdf']);
  same('layerholm-migration-2026-12-15/purchase-receipts/k.pdf', ['purchase-receipts', 'k.pdf']);
  same('fotos/f1.jpg', ['photos', 'f1.jpg']);
  same('photos/f1.jpg', ['photos', 'f1.jpg']);
  same('pforte-kapseln.json', ['_files', 'gateway-capsules.json']);
  same('gateway-capsules.json', ['_files', 'gateway-capsules.json']);
  same('pforte/x.json', null);
});

test('writePackage writes the new identification file first', async () => {
  const dir = tempDir('lh-bn-');
  const out = path.join(dir, 'p.tar');
  const stream = fs.createWriteStream(out);
  await writePackage(stream, { dbFile: null, info: { art: 'media' }, files: [] });
  await new Promise((r) => stream.end(r));
  const reader = createPackageReader({ HttpError: /** @type {any} */ (HttpError) });
  assert.equal((await reader.readInfo(out))?.art, 'media');
  assert.match(fs.readFileSync(out).subarray(0, 100).toString('latin1'), /^layerholm-migration\.json/);
});
