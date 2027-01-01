// Point M, part 2: "receipts only on change" (owner decision 07.12.) – nightly packages take only new/changed purchase receipts,
// all receipts are in the media package; restoring from nightly plus media package is complete in both orders,
// a nightly package alone reports the missing receipts. Call: node tests/backup-receipts-test.mjs
import { MAGIC } from '../layerholm/lib/auth/encryption.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { createBackup, receiptsToChange, RECEIPTS_FULL, RECEIPTS_ONLY_NEW } from '../layerholm/lib/backup/backup.js';
import { createPackageImport } from '../layerholm/lib/core/package-info.js';
import { keyCreate } from '../layerholm/lib/auth/encryption.js';
import { ok, tempDir } from './helpers.mjs';
import { backupDependencies, settingsImStorage, tarEntries } from './backup-stub.mjs';

const dir = tempDir('rec-');
const SCHEMA = `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE spools (id INTEGER PRIMARY KEY, n TEXT);
  CREATE TABLE purchase_receipt_docs (id INTEGER PRIMARY KEY, file TEXT); PRAGMA user_version = 23;`;
/** Data folder with an in-memory database. */
function environment(name) {
  const D = path.join(dir, name), B = path.join(D, 'backups');
  for (const p of [D, B, path.join(D, 'purchase-receipts')]) fs.mkdirSync(p, { recursive: true });
  const db = new DatabaseSync(':memory:'); db.exec(SCHEMA);
  return { D, B, db, ...settingsImStorage(db) };
}
const q = environment('source');
let day = '2026-11-01';
const key = { active: () => null, writeKey: () => null, status: () => ({ state: 'off' }) };
/** Backup of the source installation; encrypted with a key. @param {any} encryption @returns {ReturnType<typeof createBackup>} */
const backupWith = (encryption) => createBackup(backupDependencies({ db: q.db, DATA_DIR: q.D, BACKUP_DIR: q.B, getSettings: q.getSettings,
  vacuumInto: async (f) => { q.db.exec(`VACUUM INTO '${f}'`); return f; }, today: () => day, encryption }));
const s = backupWith(key);
/** Create a receipt (file + row); mtime in hours from now. */
const receipt = (name, content, hours = 0) => {
  const p = path.join(q.D, 'purchase-receipts', name); fs.writeFileSync(p, content);
  if (hours) fs.utimesSync(p, new Date(Date.now() + hours * 3600000), new Date(Date.now() + hours * 3600000));
  if (!q.db.prepare('SELECT 1 FROM purchase_receipt_docs WHERE file = ?').get(name)) q.db.prepare('INSERT INTO purchase_receipt_docs (file) VALUES (?)').run(name);
};
/** Path of a nightly package. @param {string} d date @returns {string} */
const night = (d) => path.join(q.B, `layerholm-${d}.tar`);
/** Path of a media package. @param {string} d date @returns {string} */
const media = (d) => path.join(q.B, `layerholm-media-${d}.tar`);
/** Receipt names in a package, sorted. @param {string} f @returns {string} */
const receiptsIn = (f) => tarEntries(f).filter((n) => n.startsWith('purchase-receipts/')).map((n) => n.slice(18)).sort().join(',');

try {
  receipt('old1.pdf', 'v1'); receipt('old2.pdf', 'old2');
  // 1. Control/safety: without a reference point (no media package with receipts yet) all receipts go into the nightly package
  await s.buildNightly(night('2026-11-01'));
  ok(fs.existsSync(media('2026-11-01')), 'without a reference point a media package is created right away (it is the reference point of the nightly packages)');
  ok(receiptsIn(night('2026-11-01')) === 'old1.pdf,old2.pdf', `first nightly package: all receipts (${receiptsIn(night('2026-11-01'))})`);
  ok(receiptsIn(media('2026-11-01')) === 'old1.pdf,old2.pdf', 'media package contains all receipts');
  ok(q.getSettings()[RECEIPTS_FULL]?.kind === 'media', 'reference point noted');

  // 2. only new/changed: move the reference point into the future so that the fresh test files count as "old" (ctime cannot be set back)
  q.setKey(RECEIPTS_FULL, { at: new Date(Date.now() + 30 * 60000).toISOString(), kind: 'media', file: 'x' });
  receipt('recent.pdf', 'new', 2); receipt('old1.pdf', 'v2', 2); // new file + changed file (later time)
  day = '2026-11-02'; await s.buildNightly(night('2026-11-02'));
  ok(receiptsIn(night('2026-11-02')) === 'old1.pdf,recent.pdf', `nightly package: only new and changed receipts (${receiptsIn(night('2026-11-02'))})`);
  ok(!fs.existsSync(media('2026-11-02')), 'no new media package before the week is over');

  // 3. Restore: the database of the night has four receipts; the target is an empty installation
  /** Second installation with import. */
  function target(name) {
    const z = environment(name);
    /** Import the database: only the receipt rows. @param {string} f @returns {{ tables: number }} */
    const importValue = (f) => { z.db.exec(`ATTACH DATABASE '${f}' AS bk; INSERT INTO purchase_receipt_docs SELECT * FROM bk.purchase_receipt_docs;
      DETACH DATABASE bk`); return { tables: 1 }; };
    const trash = { restoreBackup: importValue };
    /** Error class with a status code like HttpError. */
    class StatusError extends Error { constructor(st, m) { super(m); this.status = st; } }
    return { ...z, imp: createPackageImport({ db: z.db, DATA_DIR: z.D, HttpError: StatusError, trash, today: () => day }) };
  }
/** Receipt files of an installation. @param {{ D: string }} z @returns {string} */
  const list = (z) => fs.readdirSync(path.join(z.D, 'purchase-receipts')).sort().join(',');
  const a = target('target-a');
  const ra = await a.imp.importFile(night('2026-11-02'));
  ok(ra.receiptsMissing === 1 && list(a) === 'old1.pdf,recent.pdf', `nightly package alone: missing receipts are reported (${ra.receiptsMissing} missing: old2.pdf)`);
  const rm = await a.imp.importFile(media('2026-11-01'));
  ok(rm.receiptsMissing === 0 && list(a) === 'old1.pdf,old2.pdf,recent.pdf', `then media package: complete (${list(a)})`);
  ok(fs.readFileSync(path.join(a.D, 'purchase-receipts', 'old1.pdf'), 'utf8') === 'v2', 'media package does not overwrite the newer receipt from the nightly package');
  const b = target('target-b');
  await b.imp.importFile(media('2026-11-01'));
  const rb = await b.imp.importFile(night('2026-11-02'));
  ok(rb.receiptsMissing === 0 && list(b) === 'old1.pdf,old2.pdf,recent.pdf' && fs.readFileSync(path.join(b.D, 'purchase-receipts', 'old1.pdf'), 'utf8') === 'v2',
    'media package first, then nightly package: complete, newer state wins');

  // 4. Control: switch off → all receipts in every nightly package
  q.setKey(RECEIPTS_ONLY_NEW, false);
  day = '2026-11-03'; await s.buildNightly(night('2026-11-03'));
  ok(receiptsIn(night('2026-11-03')) === 'old1.pdf,old2.pdf,recent.pdf', 'switch off: all receipts as before');
  q.setKey(RECEIPTS_ONLY_NEW, true);

  // 5. receiptsToChange on its own (renaming/status change counts via ctime, other files stay untouched)
  /** Path of a receipt in the data folder. @param {string} n file name @returns {string} */
  const rd = (n) => path.join(q.D, 'purchase-receipts', n);
  const r = await receiptsToChange([['layerholm.db', rd('old2.pdf'), 1], ['purchase-receipts/old2.pdf', rd('old2.pdf'), 1],
    ['purchase-receipts/gone.pdf', rd('gone.pdf'), 1]], Date.now() + 3600000);
  ok(r.files.map((f) => f[0]).join(',') === 'layerholm.db,purchase-receipts/gone.pdf' && r.skipped === 1,
    'helper function: old receipts gone, other files and unreadable ones stay');

  // 6. encrypted: same selection, media package and nightly package are encrypted and fully restorable
  const S = await keyCreate('A long password 12');
  const s2 = backupWith({ active: () => S, writeKey: () => S, status: () => ({ state: 'active' }) });
  q.setKey(RECEIPTS_FULL, { at: '', kind: '' }); // reference point gone → media package + all receipts
  day = '2026-11-04'; await s2.buildNightly(night('2026-11-04'));
  const c = target('target-c');
  const e1 = fs.readFileSync(media('2026-11-04')).subarray(0, 12).toString(), e2 = fs.readFileSync(night('2026-11-04')).subarray(0, 12).toString();
  ok(e1 === String(MAGIC) && e2 === String(MAGIC), 'nightly and media package encrypted');
  const rc = await c.imp.importFile(night('2026-11-04'), { password: 'A long password 12' });
  const rc2 = await c.imp.importFile(media('2026-11-04'), { password: 'A long password 12' });
  ok(rc.receiptsMissing === 0 && rc2.media === true && list(c) === 'old1.pdf,old2.pdf,recent.pdf', 'encrypted: night + media restored, receipts complete');
  let error = '';
  try { await target('target-d').imp.importFile(media('2026-11-04'), { password: 'wrong password 99' }); } catch (e) { error = e.message; }
  ok(/passt nicht/.test(error), 'media package with wrong password rejected');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
