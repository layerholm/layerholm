// Media package (lib/backup/backup.js mediaDue/buildMedia/pruneLocal, lib/core/package-info.js importFile) through the module with stubs:
//   - nightly package only database + purchase receipts, never photos
//   - photos/clips once a week as their own media package layerholm-media-YYYY-MM-DD.tar (without database)
//   - old note pointing to a nightly package (previous version) → a media package right away
//   - locally only the two newest media packages stay (and always the current one); if the current one is on the NAS, only one (BT8-07)
//   - complete backup on → no media package; if it fails for more than 14 days → media package again
//   - NAS copy removes its own half-written intermediate files of aborted runs (BT9-02)
//   - space tight: first clean up by levels, then build the nightly package (BT9-01)
//   - at start all intermediate files including journals are removed (BT9b-04); media package skipped → message and notice (BT9b-07)
//   - restoring a media package puts back only photos/clips, the database stays untouched
//   - leftover intermediate files (older than 1 day) are deleted, fresh ones and real backups are not
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { createBackup, cleanBackupLeftovers } from '../layerholm/lib/backup/backup.js';
import { createPackageImport, IN_USE } from '../layerholm/lib/core/package-info.js';
import { createOffsite } from '../layerholm/lib/backup/offsite.js';
import { ok, tempDir } from './helpers.mjs';
import { backupDependencies, settingsImStorage, tarEntries } from './backup-stub.mjs';
import { BEFORE_SNAPSHOT_MEDIA, BEFORE_JOURNAL } from './legacy/german-data.mjs';

const dir = tempDir('med-'); const D = path.join(dir, 'd'), B = path.join(D, 'backups');
for (const p of [D, B, path.join(D, 'photos'), path.join(D, 'clips'), path.join(D, 'purchase-receipts')]) fs.mkdirSync(p, { recursive: true });
fs.writeFileSync(path.join(D, 'photos', 'f1.jpg'), 'x'.repeat(1000)); fs.writeFileSync(path.join(D, 'clips', 'c1.bin'), 'c');
fs.writeFileSync(path.join(D, 'purchase-receipts', 'k.pdf'), 'y');
const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
const { getSettings, setKey } = settingsImStorage(db);
let day = '2026-11-01';
/** Space check of the stub (BT9-01: "tight" in the test while many nightly packages exist). @returns {boolean} */
let spaceOk = () => true;
/**
 * Create a backup with stubs.
 * @param {(n: number) => boolean} canWrite space check
 * @param {(kind: string, key: string, m: any) => Promise<void>} [notify] notification channel
 * @returns {ReturnType<typeof createBackup>}
 */
const backupWith = (canWrite, notify = async () => {}) => createBackup(
  backupDependencies({ db, DATA_DIR: D, BACKUP_DIR: B, getSettings, today: () => day, canWrite, notify }));
const s = backupWith(() => spaceOk());
const list = tarEntries;
const mediaTar = (d) => path.join(B, `layerholm-media-${d}.tar`);
const night = (d) => path.join(B, `layerholm-${d}.tar`);

try {
  // Transition: the note still points to a nightly package with photos (earlier version) → a media package right away
  fs.writeFileSync(night('2026-10-30'), 'old'); setKey('backup_media', { date: '2026-10-30', file: 'layerholm-2026-10-30.tar' });
  const res = [];
  for (const d of ['2026-11-01', '2026-11-02', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-15', '2026-11-22']) {
    day = d; await s.buildNightly(night(d));
    res.push(`${d}: ${fs.existsSync(mediaTar(d)) ? 'media' : '-'}`);
  }
  ok(res.join(' | ') === '2026-11-01: media | 2026-11-02: - | 2026-11-07: - | 2026-11-08: media | 2026-11-09: - | 2026-11-15: media | 2026-11-22: media',
    `media package right after the transition, then once a week (${res.join(' | ')})`);
  const nightly = list(night('2026-11-08'));
  ok(nightly.includes('layerholm.db') && nightly.includes('purchase-receipts/k.pdf') && !nightly.some((n) => n.startsWith('photos/') || n.startsWith('clips/')),
    `nightly package: database + purchase receipts, no photos/clips (${nightly.join(',')})`);
  const media = list(mediaTar('2026-11-08'));
  ok(media.includes('photos/f1.jpg') && media.includes('clips/c1.bin') && !media.includes('layerholm.db') && media.includes('purchase-receipts/k.pdf'),
    `media package: photos, clips and all receipts, without database (${media.join(',')})`);

  // Cleanup: only the two newest media packages stay; the old nightly package with photos falls under the normal levels
  // BT9e-02: a package that is being restored right now is not deleted by the normal cleanup either
  IN_USE.add('layerholm-media-2026-11-08.tar');
  const protectedNames = s.pruneLocal();
  IN_USE.clear();
  ok(fs.existsSync(mediaTar('2026-11-08')) && !protectedNames.includes('layerholm-media-2026-11-08.tar'),
    `a media package being restored stays during cleanup (deleted: ${protectedNames.join(',')})`);
  const removed = [...protectedNames, ...s.pruneLocal()];
  const left = fs.readdirSync(B).filter((n) => n.startsWith('layerholm-media-')).sort();
  ok(left.join(',') === 'layerholm-media-2026-11-15.tar,layerholm-media-2026-11-22.tar' && removed.includes('layerholm-media-2026-11-01.tar'),
    `locally the two newest media packages stay (${left.join(',')})`);

  // BT8-07 (decision of 02.12.): if the current media package is on the NAS, only one stays locally
  /** Media packages in the local backup folder, sorted, comma-separated. @returns {string} */
  const localMedia = () => fs.readdirSync(B).filter((n) => n.startsWith('layerholm-media-')).sort().join(',');
  setKey('offsite_media', { file: 'layerholm-media-2026-11-15.tar' }); s.pruneLocal();
  ok(localMedia() === 'layerholm-media-2026-11-15.tar,layerholm-media-2026-11-22.tar',
    `NAS has only an older media package → still two locally (control; ${localMedia()})`);
  // real copy into a target folder: afterwards the current one is on the NAS, locally only the newest stays
  const nas = path.join(dir, 'nas'); fs.mkdirSync(nas);
  // BT9-02: a half file of an aborted run lies in the target – foreign files with a similar name stay
  for (const n of ['.layerholm-2026-11-20.tar.0a1b2c3d.part', '.foreign.0a1b2c3d.part']) fs.writeFileSync(path.join(nas, n), 'half');
  setKey('offsite', { enabled: true, target: nas }); db.exec("DELETE FROM settings WHERE key = 'offsite_media'");
  /** Notifications stay quiet in the test. @returns {Promise<void>} */
  const stillReport = async () => {};
  /** Day of the check. @returns {string} */
  const today = () => day;
  const off = createOffsite({ db, DATA_DIR: D, getSettings, notify: stillReport, HttpError: Error, today: today });
  const copy = await off.run(night('2026-11-22'), { manual: true });
  ok(fs.existsSync(path.join(nas, 'layerholm-media-2026-11-22.tar')) && localMedia() === 'layerholm-media-2026-11-22.tar' && copy.removed >= 1
    && getSettings().offsite_media?.file === 'layerholm-media-2026-11-22.tar', `after the NAS copy only the newest media package locally (${localMedia()})`);
  ok(!fs.existsSync(path.join(nas, '.layerholm-2026-11-20.tar.0a1b2c3d.part')) && fs.existsSync(path.join(nas, '.foreign.0a1b2c3d.part')),
    'NAS copy removes its own leftover intermediate file, the foreign one stays (BT9-02)');
  s.pruneLocal();
  ok(localMedia() === 'layerholm-media-2026-11-22.tar', `cleanup afterwards keeps it (exactly one, ${localMedia()})`);
  // BT9c-02: restored from the HA backup today → the automatic NAS copy pauses, the good package on the NAS stays
  fs.writeFileSync(path.join(nas, 'layerholm-2026-11-22.tar'), 'good'); setKey('ha_restored', day);
  const suspended = await off.run(night('2026-11-22'));
  ok(suspended === null && fs.readFileSync(path.join(nas, 'layerholm-2026-11-22.tar'), 'utf8') === 'good', 'after HA restore: no NAS copy today (BT9c-02)');
  setKey('ha_restored', '2000-01-01');
  setKey('offsite', { enabled: false, target: '' });

  // Complete backup on (running): no media package any more
  setKey('complete_plan', { enabled: true }); day = '2026-11-30'; await s.buildNightly(night(day));
  ok(!fs.existsSync(mediaTar(day)), 'complete backup on → no media package');
  // failing for 3 days: no media package yet; for 20 days: one again
  const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString();
  setKey('complete_status', { ok: false, failed_at: iso(0), fail_since: iso(3) }); day = '2026-12-01'; await s.buildNightly(night(day));
  ok(!fs.existsSync(mediaTar(day)) && !s.completeBroken(), 'complete backup fails for only 3 days → no media package yet');
  setKey('complete_status', { ok: false, failed_at: iso(0), fail_since: iso(20) }); day = '2026-12-02'; await s.buildNightly(night(day));
  ok(fs.existsSync(mediaTar(day)) && s.completeBroken() && s.overview().warnings.some((text) => /seit über 14 Tagen/.test(text)),
    'complete backup fails for 20 days → photos/clips in the media package again, warning in the overview');

  // Restore: puts back only photos/clips, database and other folders stay
  fs.rmSync(path.join(D, 'photos', 'f1.jpg')); fs.writeFileSync(path.join(D, 'purchase-receipts', 'k.pdf'), 'new');
  let restored = 0;
  const imp = createPackageImport({ db, DATA_DIR: D, HttpError: Error, trash: { restoreBackup: () => { restored++; return { tables: 1 }; } }, today: () => day });
  const r = await imp.importFile(mediaTar(day));
  ok(r.media && r.tables === 0 && restored === 0 && fs.readFileSync(path.join(D, 'photos', 'f1.jpg'), 'utf8').length === 1000
    && fs.readFileSync(path.join(D, 'purchase-receipts', 'k.pdf'), 'utf8') === 'new', `restore media package: photo back, database untouched (${JSON.stringify(r)})`);

  // BT9-01: space tight because many old nightly packages exist → first clean up by levels, then back up (do not skip)
  /** Nightly packages in the backup folder. @returns {string[]} */
  const nightPackets = () => fs.readdirSync(B).filter((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n));
  for (let i = 0; i < 40; i++) fs.writeFileSync(night(new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10)), 'old');
  const before = nightPackets().length;
  spaceOk = () => nightPackets().length < 30;
  day = '2026-12-03'; const built = await s.buildNightly(night(day));
  ok(built && fs.existsSync(night(day)) && nightPackets().length < before,
    `space tight: surplus packages gone, today's nightly package built (${before} → ${nightPackets().length}, ${built})`);
  spaceOk = () => true;

  // Leftovers of a crash: old intermediate files gone, fresh ones and real backups stay
  const old = Date.now() / 1000 - 2 * 86400;
  for (const n of ['.night-1.db', '.complete-2.db', 'layerholm-2026-12-03.tar.tmp', '.night-3.db.tmp', '.restore-4-abc.db']) {
    fs.writeFileSync(path.join(B, n), 'rest'); fs.utimesSync(path.join(B, n), old, old);
  }
  fs.mkdirSync(path.join(B, '.restore-4-abc-files', 'photos'), { recursive: true }); fs.utimesSync(path.join(B, '.restore-4-abc-files'), old, old);
  fs.writeFileSync(path.join(B, '.night-9.db'), 'running right now'); fs.utimesSync(night('2026-11-22'), old, old);
  const n = cleanBackupLeftovers(B);
  const after = fs.readdirSync(B);
  ok(n === 6 && after.includes('.night-9.db') && after.includes('layerholm-2026-11-22.tar') && !after.some((x) => /^\.(complete|restore)|\.tmp$|^\.night-1\./.test(x)),
    `intermediate files older than 1 day deleted (${n}), fresh ones and real backups stay`);
  // BT9b-04: at start (age 0) all leftovers gone, journals too – real backups and the "Stand vorher" snapshot stay
  const leftovers = ['.night-9.db-journal', BEFORE_JOURNAL, 'layerholm-2026-12-03.tar.tmp', '.night-5.db.tmp-journal'];
  for (const r of leftovers) fs.writeFileSync(path.join(B, r), 'rest');
  fs.writeFileSync(path.join(B, BEFORE_SNAPSHOT_MEDIA), 'state');
  const atStart = cleanBackupLeftovers(B, Date.now(), 0), listing = fs.readdirSync(B);
  ok(atStart === 5 && !listing.some((x) => /^\.|-journal$|\.tmp$/.test(x)) && listing.includes(BEFORE_SNAPSHOT_MEDIA)
    && listing.includes(path.basename(night(day))),
    `at start all intermediate files including journals gone (${atStart}: ${listing.join(', ')})`);
  // BT9b-07: media package is skipped for lack of space → message and notice in the overview until it is written again
  const messages = [];
  const s2 = backupWith((n) => n < 500, async (k, key, m) => { messages.push(m.title); });
  day = '2026-12-20';
  await s2.buildNightly(night(day));
  const hint = s2.overview().warnings.find((line) => /Fotos und Clips sind seit/.test(line));
  ok(!fs.existsSync(mediaTar(day)) && messages.some((t) => /Fotos und Clips nicht gesichert/.test(t)) && /20\.12\.2026/.test(hint || ''),
    `media package skipped: reported and shown in the overview (${messages.join(', ')} | ${hint})`);
  day = '2026-12-28';
  await s.buildNightly(night(day));
  ok(fs.existsSync(mediaTar(day)) && !s.overview().warnings.some((text) => /Fotos und Clips sind seit/.test(text)), 'written again: notice gone');
  // the message starts with the cause of the write error and has to start like a sentence
  const texts = [];
  const s3 = backupWith(() => true, async (k, key, m) => { texts.push(m.text); });
  day = '2027-01-20';
  fs.mkdirSync(mediaTar(day));
  await s3.buildNightly(night(day));
  ok(texts.length === 1 && /^\p{Lu}/u.test(texts[0]), `cause of the write error starts with a capital (${texts.join(' | ')})`);
} catch (e) {
  ok(false, `aborted: ${e.stack}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
