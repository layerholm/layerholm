// german-all: allow legacy names (this test checks that the old header name 'X-Druckbar' is still sent next to X-Printable)
// Archive download: the printable flag travels in X-Printable; scripts that read the old name keep working.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { serveArchiveDownload } from '../../layerholm/lib/printing/prints-archive-download.js';
import { oldHeaderNames } from '../../layerholm/lib/core/legacy-values.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Stand-in: the model key of a name.
 * @returns {string}
 */
function modelKey() {
  return 'k';
}

/**
 * Stand-in: the groups of the archive.
 * @returns {{ key: string }[]}
 */
function groups() {
  return [{ key: 'k' }];
}

/**
 * Stand-in: the group with its file.
 * @returns {{ file: string }}
 */
function withFile() {
  return { file: 'a.3mf' };
}

/**
 * Stand-in: a safe file name stays as it is.
 * @param {string} name file name
 * @returns {string}
 */
function safeName(name) {
  return name;
}

/**
 * Call the download with a stand-in response and a one-file archive.
 * @param {boolean} sliced is the file printable
 * @returns {Promise<Record<string, any>>} the headers that were sent
 */
async function download(sliced) {
  const dir = tempDir('lh-hdr-');
  fs.writeFileSync(path.join(dir, 'a.3mf'), 'x');
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE prints (id INTEGER PRIMARY KEY, name TEXT, file_name TEXT); INSERT INTO prints (id, name, file_name) VALUES (1, 'a', 'a.3mf')");
  const parts = { db, designKey: modelKey, archiveGroups: groups, withFile, ARCHIVE_DIR: dir, safeName, slicedPath: () => sliced, HttpError: Error };
  let headers = {};
  const res = Object.assign(new PassThrough(), {
    /**
     * Take the headers that the download sends.
     * @param {number} _code status
     * @param {Record<string, any>} h headers
     */
    writeHead(_code, h) {
      headers = h;
    },
  });
  serveArchiveDownload(/** @type {any} */ (res), new URL('http://h/api/archive/download?id=1'), /** @type {any} */ (parts));
  await new Promise((resolve) => { res.on('close', resolve); res.resume(); });
  return headers;
}

test('the old header name is listed as an alias of the new one', () => {
  assert.deepEqual(oldHeaderNames('X-Printable'), ['X-Druckbar']);
  assert.deepEqual(oldHeaderNames('X-Other'), [], 'counterproof: another header has no old name');
});

test('both names carry the same flag', async () => {
  const yes = await download(true), no = await download(false);
  assert.equal(yes['X-Printable'], '1');
  assert.equal(yes['X-Druckbar'], '1');
  assert.equal(no['X-Printable'], '0');
  assert.equal(no['X-Druckbar'], '0');
});
