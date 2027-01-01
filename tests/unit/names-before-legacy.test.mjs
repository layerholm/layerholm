// german-all: allow legacy names (marker files of earlier versions carry old names)
// States from before an update have a retention period (90 days, k12-2); a marker of an open transition protects its copy for a short while, and the
// second marker of copies from before the beta goes with its copy. Run: node --test tests/unit/names-before-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { UPDATE_RE } from '../../layerholm/lib/core/package-info.js';
import { beforeOldRemove, BEFORE_DAYS } from '../../layerholm/lib/db/names-before.js';
import { OLD_MARK } from '../legacy/german-data.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/** Files that the 90-day rule removes, and those that stay (see the test below). */
const EXPECT_REMOVED = ['before-rollback-2026-01-01-010101.db', 'before-update-alt-old.db', 'before-update-alt.db', 'before-update-haengt.db',
  `before-update-waise-old.db${OLD_MARK.names}`, 'before-update-waise.db.names'];
const EXPECT_LEFT = ['before-2026-01-01-010101.db', 'before-update-jung.db', 'before-update-offen-old.db', `before-update-offen-old.db${OLD_MARK.open}`,
  'before-update-offen.db', 'before-update-offen.db.pending'];

test('Frist: Stände vor einem Update und Rückweg-Sicherungen nach 90 Tagen weg, junge und offene bleiben, Merkdatei geht mit', () => {
  const backups = path.join(tempDir('lh-nb-'), 'backups');
  fs.mkdirSync(backups);
  const old = Date.now() - (BEFORE_DAYS + 1) * 86400000;
  /**
   * Create a file with a modification time.
   * @param {string} name file name
   * @param {number} mtime time (ms)
   * @returns {void}
   */
  function put(name, mtime) { const p = path.join(backups, name); fs.writeFileSync(p, 'x'); fs.utimesSync(p, mtime / 1000, mtime / 1000); }
  put('before-update-alt.db', old); put('before-update-alt.db.names', old);
  put('before-update-alt-old.db', old); put(`before-update-alt-old.db${OLD_MARK.names}`, old); // marker of an earlier version: still read, still removed
  put('before-rollback-2026-01-01-010101.db', old);
  put('before-update-jung.db', Date.now()); put('before-update-waise.db.names', Date.now());
  put('before-update-offen.db', old); put('before-update-offen.db.pending', Date.now() - 3 * 86400000); // fresh marker protects the copy
  put('before-update-offen-old.db', old); put(`before-update-offen-old.db${OLD_MARK.open}`, Date.now() - 3 * 86400000); // the old marker protects too
  put('before-update-haengt.db', old); put('before-update-haengt.db.pending', Date.now() - 20 * 86400000); // k12d3-3: a stale marker does not
  put('before-2026-01-01-010101.db', old); // normal previous state: own rule (count), not this period
  put(`before-update-waise-old.db${OLD_MARK.names}`, Date.now());
  const removed = beforeOldRemove(backups, UPDATE_RE).sort();
  assert.deepEqual(removed, EXPECT_REMOVED);
  const left = fs.readdirSync(backups).sort();
  assert.deepEqual(left, EXPECT_LEFT);
});
