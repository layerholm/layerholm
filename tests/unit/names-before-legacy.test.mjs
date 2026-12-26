// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Way-back findings bt12-8, bt12-9, k12-2: Before the names switch exactly one copy is made (with a marker file for the way back), it needs space
// (otherwise the switch aborts before anything happens), and states from before an update have a retention period (90 days).
// Control check: with the state before the change there is no marker file, no space check and no retention period (tests red).
// Run: node --test tests/unit/names-before-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeUpdateSave, beforeUpdateTryEncrypted, UPDATE_RE } from '../../layerholm/lib/core/package-info.js';
import { spaceCheck, beforeOldRemove, markRead, BEFORE_DAYS } from '../../layerholm/lib/db/names-before.js';
import { OLD_MARK } from '../legacy/german-data.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
/** Date of the check. @returns {string} */
function today() { return '2026-12-15'; }

/**
 * Fresh folder with the old database.
 * @returns {{ db: DatabaseSync, backups: string }}
 */
function setup() {
  const dir = tempDir('lh-nb-');
  fs.copyFileSync(FIXTURE, path.join(dir, 'layerholm.db'));
  return { db: new DatabaseSync(path.join(dir, 'layerholm.db')), backups: path.join(dir, 'backups') };
}

test('Umstieg der Namen: genau eine Kopie, mit Merkdatei, auch in der Entwicklung', () => {
  const { db, backups } = setup();
  const pre = beforeUpdateSave(db, backups, today, 'Entwicklung', { names: true });
  assert.ok(pre && fs.existsSync(pre));
  const files = fs.readdirSync(backups).filter((f) => /^before-.*\.db$/.test(f));
  assert.equal(files.length, 1, 'eine Kopie, nicht zwei (bt12-9)');
  assert.match(files[0], UPDATE_RE);
  const mark = markRead(pre);
  assert.equal(mark?.kind, 'names');
  assert.equal(mark?.toVersion, 'Entwicklung');
  const copy = new DatabaseSync(pre, { readOnly: true });
  assert.ok(copy.prepare("SELECT 1 FROM sqlite_master WHERE name = 'pforte_gaeste'").get(), 'Kopie trägt noch die alten Namen');
  copy.close();
});

test('ohne Umstieg der Namen in der Entwicklung: keine Kopie (wie bisher)', () => {
  const { db, backups } = setup();
  assert.equal(beforeUpdateSave(db, backups, today, 'Entwicklung'), null);
});

test('zu wenig Platz: Fehler vor dem Kopieren, nichts liegt im Ordner, Try meldet false', async () => {
  const { db, backups } = setup();
  assert.throws(() => spaceCheck(db, backups, () => ({ bavail: 1, bsize: 1 })), /zu wenig freier Platz/);
  assert.doesNotThrow(() => spaceCheck(db, backups, () => ({ bavail: 1e12, bsize: 1 })));
  fs.rmSync(backups, { recursive: true, force: true });
  fs.writeFileSync(backups, 'ich bin eine Datei, kein Ordner'); // the folder cannot be created: copy fails
  assert.equal(await beforeUpdateTryEncrypted(db, backups, today, '2026.12.1', { names: true }), false);
});

/** Files that the 90-day rule removes, and those that stay (see the test below). */
const EXPECT_REMOVED = ['before-rollback-2026-01-01-010101.db', 'before-update-alt-old.db', 'before-update-alt.db', 'before-update-haengt.db',
  `before-update-waise-old.db${OLD_MARK.names}`, 'before-update-waise.db.names'];
const EXPECT_LEFT = ['before-2026-01-01-010101.db', 'before-update-jung.db', 'before-update-offen-old.db', `before-update-offen-old.db${OLD_MARK.open}`,
  'before-update-offen.db', 'before-update-offen.db.pending'];

test('Frist: Stände vor einem Update und Rückweg-Sicherungen nach 90 Tagen weg, junge und offene bleiben, Merkdatei geht mit', () => {
  const { backups } = setup();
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
