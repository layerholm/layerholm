// The restore of the Home Assistant copy on the setup screen answers with the same notes as the other restores.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHaCopyRoute } from '../../layerholm/lib/backup/migration-ha-copy.js';
import { HA_COPY_WAITS } from '../../layerholm/lib/backup/ha-backup.js';
import { tempDir } from '../../tools/temp-run.mjs';

test('HA copy: missing receipts, test notice and what is never taken over are in the answer', async () => {
  const dir = tempDir('lh-ha-note-');
  fs.writeFileSync(path.join(dir, HA_COPY_WAITS), 'x');
  /** @type {any} */ let answer;
  const route = createHaCopyRoute(/** @type {any} */ ({
    DATA_DIR: dir, HttpError: Error, userCount: () => 0, setupCode: { require() { } }, afterImport() { }, onlyAdmin() { },
    /** Keeps the answer of the route. */
    send: (/** @type {any} */ _res, /** @type {number} */ _status, /** @type {any} */ body) => { answer = body; },
    /** The body of the request. */
    readJson: async () => ({ password: 'p' }),
    /** The restore, already done. */
    importer: { importFile: async () => ({ tables: 3, files: 0, receiptsMissing: 2, testNotice: 'Testhinweis.', packageLeftOut: 'keine Dateien' }) },
  }));
  await route(/** @type {any} */ ({ method: 'POST', headers: {} }), /** @type {any} */ ({}), null);
  assert.equal(answer.receipts_missing, 2);
  assert.equal(answer.test_notice, 'Testhinweis.');
  assert.equal(answer.package_note, 'Papierkorb und Änderungsprotokoll übernimmt Layerholm aus dem Paket nicht.');
});
