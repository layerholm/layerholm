// Data backup (Settings › Backup):
//  1. nightly backup package (layerholm-YYYY-MM-DD.tar in the migration format, lib/core/package-info.js): database + small,
//     irreplaceable files (purchase receipts, custom graphics). Older plain .db backups remain valid.
//     Photos and clips: without a (working) complete backup, a separate media package once a week,
//     layerholm-media-YYYY-MM-DD.tar without a database; only the two newest are kept locally and on the NAS.
//  2. Complete backup to the NAS (feature off until enabled): everything like a migration package including the library,
//     print archive, queue and timelapse - on its own schedule, never during a print, progress shown in the status.
//     Target = target of the NAS copy (lib/backup/offsite.js), subfolder of the complete kind; written as a stream (lib/backup/network-target.js).
//  3. Retention by tiers (lib/core/retention.js) - separate for local, NAS copy and complete backup.
//  4. Overview of what is backed up where, with warnings (status page and settings).
// Long jobs run with streams or in the worker (VACUUM INTO) - the server stays reachable meanwhile.
import { rejectOwnFolder } from './offsite.js';
import { storedTime } from '../util/clock.js';
import fs from 'node:fs';
import { clockAhead } from '../util/ago.js';
import { errorText, TZ } from '../util/util.js';
import { writeCause, closeStream } from '../core/write-failure.js';
import { zoneParts, zoneInstant } from '../util/local-time.js';
import { databasePath } from '../db/database-name.js';
import path from 'node:path';
import { NIGHT_FOLDER, NIGHT_MEDIA_FOLDER, COMPLETE_FOLDER, packageFilesFor, NIGHT_RE, COMPLETE_RE, COMPLETE_SUBFOLDER, MEDIA_RE, MEDIA_KIND, collectFiles,
  writePackage, packageOutput, IN_USE, UPDATE_RE } from '../core/package-info.js';
import { beforeOldClean } from '../db/names-before.js';
import { checkWithKey } from '../auth/encryption.js';
import { BEFORE_ANY } from '../core/package-names.js';
import { photoViews } from './photo-source.js';
import { pickKeep, dateOfName, levelsFor, checkLevels, surplusMedia, mediaLokalKeep } from '../core/retention.js';
import { createNetworkTarget } from './network-target.js';
import { oldPartFiles } from './network-target-smb.js';
import { settingSet } from '../core/setting-save.js';
import { NAS_TO_MIGRATION, migrationConfirmed } from '../db/trash.js';
import { wordNew } from './old-words.js';
import { DEVICE_KEY } from '../util/device-id.js';
import { legacyNamesOf } from '../library/library-legacy.js';
import { inOneStep } from '../db/all-or-nothing.js';

const MINUTE_MS = 60000, HOUR_MS = 3600000, DAY_MS = 86400000;
const MB = 1048576;
/** Notice while the NAS copy and complete backup are off after a migration (lib/db/trash.js nasToMigrationOut) */
const MIGRATION_HINT = 'Nach dem Umzug sind NAS-Kopie und Komplettsicherung aus: Prüfe, ob diese Installation auf dasselbe Ziel sichern soll wie '
  + 'die alte, sonst überschreibt sie deren Sicherungen. Danach wieder einschalten.';
/** Marker: since this day the media package has been skipped for lack of space (null = last one written) */
const MEDIA_SKIPPED = 'backup_media_skipped';
/** Notice for the overview while the media package is skipped. @param {Record<string, any>} s settings @returns {string[]} */
const mediaHint = (s) => (s[MEDIA_SKIPPED] ? [`Fotos und Clips sind seit ${String(s[MEDIA_SKIPPED]).split('-').reverse().join('.')} nicht `
  + 'gesichert: Speicher fast voll. Platz schaffen oder die Komplettsicherung einschalten.'] : []);
/** from this estimated size on, the complete backup warns (duration, space on the NAS) */
const COMPLETE_WARN_BYTES = 20 * 1024 ** 3;
// after a failure, retry after an hour at the earliest (not only at the next slot)
const RETRY_AFTER_MS = HOUR_MS;
const TICK_MS = 5 * MINUTE_MS;
const MODES = ['daily', 'weekly', 'monthly'];
const WEEKDAYS = 7, MAX_MONTH_DAY = 28; // 28: valid in every month
const PRIORITY_ERROR = 4;       // urgency of the error message (ntfy scale 1-5)
const COMPLETE_STALE_DAYS = 40; // last complete backup older than this: the status page warns
/** Photos and clips without a complete backup: a media package this often (days) */
const MEDIA_EVERY_DAYS = 7;
/** if the complete backup fails for longer than this many days, photos/clips go back into the media package */
const COMPLETE_BROKEN_DAYS = 14;
/** Temporary files in the backup folder older than this come from an aborted run (crash, power failure) */
const LEFTOVER_MS = DAY_MS;
// Names of the temporary files: database copies (.night-..., .complete-..., .migration-...), partial files (....db.tmp, ....tar.tmp),
// restore and fetch from the NAS (.restore-..., .nas-...) and the matching SQLite journals (...-journal, including that of a
// pre-update snapshot, which otherwise stayed forever after the .db was removed - audit run 9, BT9b-04). Real backups never start with
// a dot and never end in .tmp or -journal. Leftovers of an older version carry its names (legacy table, kind temp-prefix).
/** Name of a temporary file and the names an older version used for it, as a regex group. @param {...string} names current names @returns {string} */
const tempNames = (...names) => names.flatMap((n) => [n, ...legacyNamesOf('temp-prefix', n)]).join('|');
const LEFTOVER_RE = new RegExp([String.raw`^\.(${tempNames('night', 'complete', 'migration')})-\d+\.db(-journal)?$`, String.raw`\.(db|tar)\.tmp(-journal)?$`,
  String.raw`^\.(${tempNames('restore')}|nas)-`, String.raw`^${BEFORE_ANY}.*\.db-journal$`].join('|'));

/**
 * Delete leftover temporary files in the backup folder (older than one day - so a running backup or
 * a running restore is left untouched). Modeled on cleanStaleFiles in lib/backup/network-target.js.
 * @param {string} backupDir backup folder
 * @param {number} [now] time (ms)
 * @param {number} [age] minimum age; 0 at startup - nothing is running yet, so all leftovers may go (BT9b-04: otherwise
 *   they took up space for a day after a crash, and the nightly backup was skipped)
 * @returns {number} deleted entries
 */
export function cleanBackupLeftovers(backupDir, now = Date.now(), age = LEFTOVER_MS) {
  let names = [];
  try { names = fs.readdirSync(backupDir).filter((n) => LEFTOVER_RE.test(n)); } catch { return 0; } // folder does not exist yet
  /**
   * Is the temporary file old enough to delete?
   * @param {string} full
   * @returns {boolean} old enough to delete
   */
  const stale = (full) => { try { return now - fs.statSync(full).mtimeMs >= age; } catch { return false; } }; // already gone
  // Age 0 (startup): ignore the time - the clock of a network drive may run ahead, which would make fresh leftovers look too young
  const old = names.map((n) => path.join(backupDir, n)).filter((full) => age <= 0 || stale(full));
  // recursive: a restore also creates a folder (.restore-...-files)
  for (const full of old) fs.rmSync(full, { recursive: true, force: true });
  beforeOldClean(backupDir, UPDATE_RE); // pre-update snapshots after 90 days (lib/db/names-before.js)
  return old.length;
}
/** Setting: time (and kind) of the last package with ALL receipts (media or complete package) - reference point for the nightly packages */
export const RECEIPTS_FULL = 'backup_receipts_full';
/** Setting: nightly packages include only new or changed receipts (default on, owner 07.12.); false = always all */
export const RECEIPTS_ONLY_NEW = 'backup_receipts_new_only';
/** Safety margin to the reference point: clocks, second rounding, files that were just being written */
const RECEIPTS_GAP_MS = 10 * MINUTE_MS;
/**
 * Remove from the nightly package file list all purchase receipts that have not changed since the reference point (new, renamed
 * or modified counts: the larger of the modification/status-change times). Other files stay untouched.
 * @param {import('../core/package-info.js').PackageFile[]} files
 * @param {number} sinceMs reference point (ms)
 * @returns {Promise<{ files: import('../core/package-info.js').PackageFile[], skipped: number }>}
 */
export async function receiptsToChange(files, sinceMs) {
  /** @type {import('../core/package-info.js').PackageFile[]} */
  const out = [];
  let skipped = 0;
  for (const file of files) {
    if (!file[0].startsWith('purchase-receipts/')) { out.push(file); continue; }
    const st = await fs.promises.stat(file[1]).catch(/** @returns {null} */ () => null); // unreadable: file stays in the package (safe)
    if (!st || Math.max(st.mtimeMs, st.ctimeMs) >= sinceMs - RECEIPTS_GAP_MS) out.push(file); else skipped++;
  }
  return { files: out, skipped };
}
/** @type {CompletePlan} */
const COMPLETE_DEFAULT = { enabled: false, mode: 'weekly', time: '02:00', day: 0, mday: 1 };

/**
 * @typedef {object} CompletePlan
 * @property {boolean} enabled
 * @property {'daily'|'weekly'|'monthly'} mode
 * @property {string} time HH:MM
 * @property {number} day weekday, 0 = Sunday (weekly)
 * @property {number} mday day of month 1-28 (monthly)
 */

/**
 * Last planned slot up to now. The plan time (HH:MM) is wall-clock time in the display zone (TZ_DISPLAY), like every other time the
 * app shows, not the zone of the process (a container on UTC would run the plan "02:00" at 03:00 Berlin time).
 * @param {CompletePlan} plan
 * @param {Date} [now]
 * @param {string} [timeZone] display zone (default TZ_DISPLAY)
 * @returns {Date}
 */
export function completeLastSlot(plan, now = new Date(), timeZone = TZ) {
  const [hour, minute] = plan.time.split(':').map(Number);
  /** The slot on a day of the display zone (day and month may overflow). @param {number} year @param {number} month @param {number} day @returns {Date} */
  const at = (year, month, day) => zoneInstant(timeZone, year, month, day, hour, minute);
  const p = zoneParts(timeZone, now);
  if (plan.mode === 'monthly') {
    const slot = at(p.year, p.month, plan.mday);
    return slot <= now ? slot : at(p.year, p.month - 1, plan.mday);
  }
  const weekly = plan.mode === 'weekly';
  const back = weekly ? (p.weekday - plan.day + WEEKDAYS) % WEEKDAYS : 0;
  const slot = at(p.year, p.month, p.day - back);
  return slot <= now ? slot : at(p.year, p.month, p.day - back - (weekly ? WEEKDAYS : 1));
}

/**
 * Is a complete backup due? No success since the last slot - and after a failure only an hour later.
 * @param {CompletePlan} plan
 * @param {{ ok_at?: string, failed_at?: string }} status
 * @param {Date} [now]
 * @param {string} [timeZone] display zone (default TZ_DISPLAY)
 * @returns {boolean}
 */
export function completeDue(plan, status, now = new Date(), timeZone = TZ) {
  if (!plan.enabled) return false;
  const slot = completeLastSlot(plan, now, timeZone).getTime();
  if (storedTime(status.ok_at, now.getTime()) >= slot) return false;
  return !(now.getTime() - storedTime(status.failed_at, now.getTime()) < RETRY_AFTER_MS);
}

/**
 * Validate a schedule from a form.
 * @param {Record<string, any>} b
 * @param {CompletePlan} cur
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {CompletePlan}
 */
export function checkCompletePlan(b, cur, HttpError) {
  const mode = String(wordNew('modes', b.mode ?? cur.mode)), time = String(b.time ?? cur.time);
  const day = Number(b.day ?? cur.day), mday = Number(b.mday ?? cur.mday);
  if (!MODES.includes(mode)) throw new HttpError(400, 'Intervall: täglich, wöchentlich oder monatlich');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, 'Uhrzeit wie 02:30');
  if (!Number.isInteger(day) || day < 0 || day >= WEEKDAYS) throw new HttpError(400, 'Wochentag ungültig');
  if (!Number.isInteger(mday) || mday < 1 || mday > MAX_MONTH_DAY) throw new HttpError(400, `Tag im Monat: 1 bis ${MAX_MONTH_DAY}`);
  return { enabled: !!(b.enabled ?? cur.enabled), mode: /** @type {CompletePlan['mode']} */ (mode), time, day, mday };
}

/**
 * YYYY-MM-DD-HHMM in the display zone for a file name (the same zone as the day in the name of the nightly package).
 * @param {Date} d
 * @param {string} [timeZone] display zone (default TZ_DISPLAY)
 * @returns {string}
 */
export const stamp = (d, timeZone = TZ) => {
  const p = zoneParts(timeZone, d), pad2 = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}-${pad2(p.hour)}${pad2(p.minute)}`;
};
/** First free name for a package: with -2, -3 … when one of the same minute lies there. @param {string} stem @param {{ name: string }[]} list @returns {string} */
function freeName(stem, list) {
  const taken = new Set(list.map((e) => e.name));
  let name = `${stem}.tar`;
  for (let n = 2; taken.has(name); n++) name = `${stem}-${n}.tar`;
  return name;
}
/** Sum of the file sizes of a package. @param {import('../core/package-info.js').PackageFile[]} files @returns {number} */
const sumSize = (files) => files.reduce((s, f) => s + f[2], 0);

/**
 * Build the nightly backup package and media package, prune local backups by tiers.
 * @param {Pick<BackupDeps, 'DATA_DIR' | 'BACKUP_DIR' | 'getSettings' | 'notify' | 'storage' | 'vacuumInto' | 'version' | 'today'> & NightHelpers} deps
 * @returns functions buildNightly, pruneLocal, completeBroken and mediaInfo
 */
function createNightBackup({ DATA_DIR, BACKUP_DIR, getSettings, notify, storage, vacuumInto, version, today, setKey, settingObject, plan, completeStatus, dbSize,
  writeKey: key }) {
  /**
   * Write a package as a file - first .tmp, then rename, so a partial file never carries the final name.
   * @param {string} file
   * @param {string|null} dbFile database copy (null = package without database, e.g. media package)
   * @param {import('../core/package-info.js').PackageFile[]} files
   * @param {Record<string, any>} info
   */
  async function writeTarFile(file, dbFile, files, info) {
    const encryptionKey = key(); // before the first file: if the key is unusable, this aborts without creating anything
    const tmp = `${file}.tmp`;
    const fileStream = fs.createWriteStream(tmp);
    /** @type {Error|null} */ let failed = null;
    fileStream.once('error', (e) => { failed = e; });
    const finished = new Promise((resolve, reject) => { fileStream.once('finish', () => resolve(null)); fileStream.once('error', reject); });
    finished.catch(() => {}); // the error is kept in `failed`
    try {
      // encrypted if a password is set (lib/auth/backup-key.js); then verify immediately: all blocks readable and unchanged
      const encryptionInfo = await packageOutput(fileStream, encryptionKey, (sink) => writePackage(sink, { dbFile, files,
        info: { version: version(), device: getSettings()[DEVICE_KEY] ?? null, ...info } }));
      fileStream.end(); await finished;
      if (encryptionInfo) await checkWithKey(tmp, encryptionInfo.fileKey, encryptionInfo.headLength);
      fs.renameSync(tmp, file);
    // the error of the file names the cause, that of the writer only "target closed"
    } catch (e) { await closeStream(fileStream); fs.rmSync(tmp, { force: true }); throw failed ?? e; }
  }

  /**
   * Is the complete backup considered failed? Enabled, but only failures for more than COMPLETE_BROKEN_DAYS days
   * - then photos and clips exist nowhere off-site, and the media package takes over again.
   * @param {number} [now] time (ms)
   * @returns {boolean}
   */
  function completeBroken(now = Date.now()) {
    const status = completeStatus();
    if (status.ok !== false) return false;
    const since = Date.parse(status.fail_since || status.failed_at || '');
    return Number.isFinite(since) && now - since > COMPLETE_BROKEN_DAYS * DAY_MS;
  }
  /**
   * Is a media package (photos, clips) due today? Only without a (working) complete backup and if the last one
   * is at least a week old or missing (counted from the last successful one - a failed night only postpones).
   * If the marker still points to a nightly package (photos used to be in the nightly package), build a separate media package
   * right away - otherwise the tiers eventually remove the old package containing the photos.
   * @returns {boolean}
   */
  function mediaDue() {
    if (plan().enabled && !completeBroken()) return false;
    if (receiptsOnlyNew() && !settingObject(RECEIPTS_FULL).at) return true; // no package with all receipts yet as reference point for the nightly packages
    const last = settingObject('backup_media');
    if (!last.date || !MEDIA_RE.test(String(last.file || '')) || !fs.existsSync(path.join(BACKUP_DIR, last.file))) return true;
    return (Date.parse(today()) - Date.parse(last.date)) / DAY_MS >= MEDIA_EVERY_DAYS;
  }

  /** Nightly packages with only new/changed receipts? @returns {boolean} */
  const receiptsOnlyNew = () => getSettings()[RECEIPTS_ONLY_NEW] !== false;
  /**
   * Files of the nightly package: without receipts already contained in the last package with all receipts. Without a reference point (no media/complete package
   * with receipts yet) and when the switch is off, all receipts are included.
   * @returns {Promise<{ files: import('../core/package-info.js').PackageFile[], receipts: Record<string, any> }>}
   */
  async function nightFiles() {
    const all = await collectFiles(DATA_DIR, NIGHT_FOLDER, packageFilesFor(key())), since = String(settingObject(RECEIPTS_FULL).at || '');
    if (!receiptsOnlyNew() || !Number.isFinite(Date.parse(since))) return { files: all, receipts: { mode: 'all' } };
    const r = await receiptsToChange(all, Date.parse(since));
    return { files: r.files, receipts: { mode: 'new', since, skipped: r.skipped } };
  }

  /**
   * Build the nightly package (database, purchase receipts, custom graphics), then - if due - the media package.
   * Check space first (database copy + package briefly exist at the same time).
   * @param {string} file target file (layerholm-YYYY-MM-DD.tar)
   * @returns {Promise<string|null>} file, null = skipped (storage almost full)
   */
  async function buildNightly(file) {
    const { files, receipts } = await nightFiles();
    const demand = 2 * dbSize() + sumSize(files);
    // first remove the packages beyond the tiers, then give up - otherwise the backup would stay off every day when space is tight,
    // because pruning only runs after a successful backup (audit run 9, BT9-01)
    if (!storage.canWrite(demand, true)) pruneLocal();
    if (!storage.canWrite(demand, true)) { console.log('Sicherung übersprungen: Speicher fast voll'); return null; }
    const tmpDb = path.join(BACKUP_DIR, `.night-${Date.now()}.db`);
    try {
      await vacuumInto(tmpDb);
      await writeTarFile(file, tmpDb, files, { kind: 'night', receipts });
    } finally { fs.rmSync(tmpDb, { force: true }); }
    // a media package failure must not make the nightly package count as failed - retry next night
    if (mediaDue()) await buildMedia().catch((e) => { console.error('Medienpaket:', errorText(e)); mediaSkipped(`${writeCause(e)}.`); });
    return file;
  }
  /**
   * Build the media package layerholm-media-YYYY-MM-DD.tar: all photos and clips, without database.
   * @returns {Promise<string|null>} file, null = skipped (storage almost full)
   */
  async function buildMedia() {
    const file = path.join(BACKUP_DIR, `layerholm-media-${today()}.tar`);
    const from = new Date().toISOString(); // receipts created after this go into the next nightly package
    const files = await collectFiles(DATA_DIR, NIGHT_MEDIA_FOLDER);
    if (!storage.canWrite(sumSize(files), true)) return mediaSkipped('Speicher fast voll.');
    await writeTarFile(file, null, files, { kind: MEDIA_KIND });
    setKey(RECEIPTS_FULL, { at: from, kind: 'media', file: path.basename(file) });
    /** Files of one folder in the package. @param {string} folder @returns {number} */
    const count = (folder) => files.filter(([name]) => name.startsWith(`${folder}/`)).length;
    setKey('backup_media', { date: today(), file: path.basename(file), photos: count('photos'), clips: count('clips') });
    setKey(MEDIA_SKIPPED, null);
    return file;
  }

  /**
   * Media package skipped (storage almost full): record and report - without a complete backup it is the only backup of the
   * photos and clips; so far this was only in the log (audit run 9, BT9b-07).
   * @param {string} cause why, as a German sentence
   * @returns {null}
   */
  function mediaSkipped(cause) {
    const reason = cause.charAt(0).toUpperCase() + cause.slice(1); // the message starts with it
    console.log('Medienpaket nicht geschrieben:', reason);
    if (!getSettings()[MEDIA_SKIPPED]) setKey(MEDIA_SKIPPED, today()); // since when
    notify('backup', `media:${today()}`, { title: '💾 Fotos und Clips nicht gesichert', hash: '#settings?g=backup&f=backup-list', priority: PRIORITY_ERROR,
      text: `${reason} Layerholm hat das Medienpaket mit allen Fotos und Clips nicht geschrieben. Ursache beheben oder die Komplettsicherung einschalten.`,
    }).catch(() => { /* notification channel failed - recorded in the log */ });
    return null;
  }
  /** Prune local backups: nightly ones by tiers, media packages except the newest (own names only) @returns {string[]} deleted */
  function pruneLocal() {
    const all = fs.readdirSync(BACKUP_DIR);
    const names = all.filter((f) => NIGHT_RE.test(f));
    const { remove } = pickKeep(names.map((name) => ({ name, date: dateOfName(name) || '' })), levelsFor(getSettings(), 'local'));
    // the most recently built package with photos always stays (before the media package this was a nightly package)
    const mediaFile = settingObject('backup_media').file;
    const gone = [...remove.filter((name) => name !== mediaFile), ...surplusMedia(all, mediaFile, mediaLokalKeep(getSettings(), mediaFile))]
      .filter((name) => !IN_USE.has(name)); // not what is currently being restored (BT9e-02)
    for (const n of gone) fs.rmSync(path.join(BACKUP_DIR, n), { force: true });
    return gone;
  }
  /**
   * Latest media package for the overview (null = none yet or no longer there).
   * @returns {{ file: string, date: string, size: number, due: boolean, photos?: number, clips?: number } | null} due: a new one comes with the next nightly
   *   backup; photos and clips: files in it (not stored by older versions)
   */
  function mediaInfo() {
    const last = settingObject('backup_media');
    if (!MEDIA_RE.test(String(last.file || ''))) return null;
    const { file, date, photos, clips } = last;
    try { return { file, date, size: fs.statSync(path.join(BACKUP_DIR, file)).size, due: mediaDue(), photos, clips }; } catch { return null; } // deleted
  }
  return { buildNightly, pruneLocal, completeBroken, mediaInfo, receiptsOnlyNew };
}

/**
 * Row in More › Status when encryption is on but its key is unusable (no backups are created then).
 * @param {(group: string, name: string, state: string, text: string, hash?: string) => void} add add a row
 * @param {string} state state of the package encryption (active, off, open, broken)
 * @returns {void}
 */
function keyStatusRow(add, state) {
  if (state !== 'broken') return;
  add('Sicherung', 'Verschlüsselung der Pakete', 'error',
    'Schlüssel unbrauchbar, Layerholm schreibt keine Sicherungen. Neu einrichten oder bewusst ausschalten: Einstellungen › Datensicherung & Export.',
    '#settings?g=backup&f=backup-crypto');
}
/**
 * Notices of the backup overview: what is not backed up anywhere off-site, what is stored unencrypted.
 * @param {{ settings: Record<string, any>, nas: boolean, full: boolean, encrypted: string, status: Record<string, any>, broken: boolean }} a
 *   encrypted = state of the package encryption (active/off/open); broken = complete backup has been failing for a long time
 * @returns {string[]} notices
 */
function backupWarnings({ settings, nas, full, encrypted, status, broken }) {
  const out = [...(settings[NAS_TO_MIGRATION] ? [MIGRATION_HINT] : []), ...mediaHint(settings)];
  if (encrypted === 'broken') {
    out.unshift('Sicherungen werden NICHT mehr geschrieben: Der Schlüssel der Verschlüsselung ist unbrauchbar. '
      + 'Wie es weitergeht, steht unten unter „Sicherungspakete verschlüsseln“.');
  }
  if (encrypted === 'open') out.push(HINT_UNENCRYPTED);
  if (!nas && !full) out.push('Alles liegt nur hier auf dem Rechner. Fällt der Rechner aus, ist alles weg. NAS-Kopie oder Komplettsicherung einschalten.');
  if (!full) {
    const libraryNote = process.env.LIBRARY_DIR ? ' (die Bibliothek liegt in einem eigenen Ordner)' : '';
    out.push(`Bibliothek, Druckarchiv, Warteschlange und Zeitraffer sind nur lokal gespeichert${libraryNote}. Dafür die Komplettsicherung einschalten.`);
  }
  if (full && !nas) out.push('Die nächtliche Sicherung (Datenbank, Belege) bleibt auf diesem Rechner; außerhalb gibt es nur die Komplettsicherung.');
  if (full && status.ok === false) out.push(`Letzte Komplettsicherung fehlgeschlagen: ${status.error || 'Fehler'}`);
  if (broken) out.push(`Die Komplettsicherung scheitert seit über ${COMPLETE_BROKEN_DAYS} Tagen. Fotos und Clips kommen deshalb wieder wöchentlich ins Medienpaket.`);
  return out;
}
/** Level kinds: the name in the stored setting backup_levels, in the retention code and in the API. */
const LEVEL_KINDS = /** @type {const} */ (['local', 'nas', 'complete']);
/**
 * Used space on the target for the API (stored as { night, media, complete } by lib/backup/offsite.js).
 * @param {Record<string, any>|null} used stored value
 * @returns {Record<string, any>|null} null when nothing was measured yet
 */
function spaceOut(used) {
  if (!used || !used.at) return null;
  return { bytes: used.bytes, night: used.night, media: used.media, complete: used.complete, at: used.at };
}
/**
 * Marker of the last package with all receipts for the API (stored with the field `kind`, a package kind: media or complete).
 * @param {Record<string, any>} stored setting backup_receipts_full
 * @returns {{ at: string, kind: string, file: string } | null}
 */
function receiptsFullOut(stored) {
  return stored.at ? { at: stored.at, kind: stored.kind, file: stored.file } : null;
}
const HINT_UNENCRYPTED = 'Die Sicherungspakete liegen unverschlüsselt (Datenbank mit Konten, Zugangsdaten und Belegen). '
  + 'Unter „Sicherungspakete verschlüsseln“ ein Passwort festlegen.';

/**
 * Days (YYYY-MM-DD) of the complete backups on the NAS; null without a target or without their folder.
 * @param {Pick<BackupDeps, 'offsite' | 'DATA_DIR' | 'HttpError'> & { net: ReturnType<typeof createNetworkTarget> }} deps
 * @returns {() => Promise<string[] | null>}
 */
function completeDaysOf({ offsite, net, DATA_DIR, HttpError }) {
  return async () => {
    const access = offsite.access();
    const all = access.target ? await net.list(rejectOwnFolder(access, DATA_DIR, HttpError), [COMPLETE_SUBFOLDER]) : null;
    return all && all.filter((e) => !e.dir && COMPLETE_RE.test(e.name)).map((e) => String(dateOfName(e.name)).slice(0, 10));
  };
}

/** Data backup: build packages, complete backup, retention, overview. @param {BackupDeps} deps @returns {BackupApi} */
export function createBackup({ db, DATA_DIR, BACKUP_DIR, getSettings, notify, HttpError, storage, offsite, anyPrinting, vacuumInto, version, today, listBackups, checkResult,
  encryption = { active: () => null, writeKey: () => null, status: () => ({ state: 'off' }) } }) {
  const net = createNetworkTarget({ DATA_DIR });
  /**
   * Store a setting as JSON.
   * @param {string} k key
   * @param {any} v value
   * @returns {any} result of run()
   */
  const setKey = (k, v) => settingSet(db, k, v);
  /**
   * Returns the stored setting as an object (missing: empty)
   * @param {string} k
   * @returns {Record<string, any>} stored setting as an object (missing: empty)
   */
  const settingObject = (k) => { const v = getSettings()[k]; return v && typeof v === 'object' ? v : {}; };
  /** Schedule of the complete backup including defaults. @returns {CompletePlan} */
  const plan = () => /** @type {CompletePlan} */ ({ ...COMPLETE_DEFAULT, ...settingObject('complete_plan') });
  /** Result of the last complete backup. @returns {Record<string, any>} */
  const completeStatus = () => settingObject('complete_status');
  /** Size of the database file; if it is missing (test), 0. @returns {number} bytes */
  const dbSize = () => { try { return fs.statSync(databasePath(DATA_DIR)).size; } catch { return 0; } };
  let progress = /** @type {{ phase: string, done: number, total: number, file: string, started: string } | null} */ (null);
  let running = /** @type {Promise<any> | null} */ (null);
  let estimateCache = /** @type {{ bytes: number, files: number, at: string } | null} */ (null);

  const { buildNightly, pruneLocal, completeBroken, mediaInfo, receiptsOnlyNew } = createNightBackup({ DATA_DIR, BACKUP_DIR, getSettings, notify,
    storage, vacuumInto, version,
    today, setKey, settingObject, plan, completeStatus, dbSize, writeKey: () => encryption.writeKey() });

  // ---------- Complete backup ----------
  /** Estimate the size (all files + database) @returns {Promise<{ bytes: number, files: number, warn: boolean, at: string }>} */
  async function estimate() {
    const files = await collectFiles(DATA_DIR, COMPLETE_FOLDER, packageFilesFor(encryption.active()));
    estimateCache = { bytes: dbSize() + sumSize(files), files: files.length, at: new Date().toISOString() };
    return { ...estimateCache, warn: estimateCache.bytes > COMPLETE_WARN_BYTES };
  }
  /** Access to the NAS (target of the NAS copy) */
  function target() {
    const access = offsite.access();
    if (!access.target) throw new HttpError(400, 'Erst unter „Kopie auf Netzlaufwerk / NAS“ ein Ziel eintragen. Die Komplettsicherung landet dort im Unterordner Komplett');
    return rejectOwnFolder(access, DATA_DIR, HttpError);
  }

  /**
   * Write the complete backup: database copy in the worker, then everything as a stream to the target.
   * @returns {Promise<{ file: string, size: number, removed: number }>}
   */
  async function writeComplete() {
    const access = target(), sub = [COMPLETE_SUBFOLDER], key = encryption.writeKey(); // unusable key: abort before anything is created on the NAS
    if (!storage.canWrite(dbSize())) throw new HttpError(507, 'Speicher im Container fast voll, keine Datenbank-Kopie möglich');
    const tmpDb = path.join(BACKUP_DIR, `.complete-${Date.now()}.db`), current = /** @type {NonNullable<typeof progress>} */ (progress);
    try {
      await vacuumInto(tmpDb);
      const from = new Date().toISOString(); // reference point for the nightly packages (receipts)
      const files = await collectFiles(DATA_DIR, COMPLETE_FOLDER, packageFilesFor(key));
      await net.ensureDir(access, sub);
      const name = freeName(`layerholm-complete-${stamp(new Date())}`, (await net.list(access, sub)) || []);
      Object.assign(current, { phase: 'writing', total: fs.statSync(tmpDb).size + sumSize(files), file: name });
      await net.putStream(access, sub, name, (out) => packageOutput(out, key, (sink) => writePackage(sink, {
        dbFile: tmpDb, files, info: { version: version(), kind: 'complete', device: getSettings()[DEVICE_KEY] ?? null }, onBytes: (n) => { current.done += n; },
      })).then(/** @returns {void} */ () => {}));
      setKey(RECEIPTS_FULL, { at: from, kind: 'complete', file: name });
    } finally { fs.rmSync(tmpDb, { force: true }); }
    current.phase = 'cleanup';
    return { file: current.file, size: current.done, removed: await pruneNas(access, sub) };
  }
  /** Prune complete backups on the NAS by tiers (own names only, plus own leftover temporary files) */
  async function pruneNas(/** @type {import('../core/types.js').NetworkAccess} */ access, /** @type {string[]} */ sub) {
    const all = ((await net.list(access, sub)) || []).filter((e) => !e.dir).map((e) => e.name), names = all.filter((n) => COMPLETE_RE.test(n));
    const { remove } = pickKeep(names.map((name) => ({ name, date: dateOfName(name) || '' })), levelsFor(getSettings(), 'complete'));
    for (const n of [...remove, ...oldPartFiles(all)]) await net.remove(access, sub, n); // plus partial part files from aborted runs (BT9-02)
    return remove.length;
  }

  /** One run with status and a notification on errors. @param {boolean} manual @returns {Promise<Record<string, any>>} */
  async function runComplete(manual) {
    progress = { phase: 'preparing', done: 0, total: 0, file: '', started: new Date().toISOString() };
    const prev = completeStatus();
    try {
      const result = await writeComplete();
      const now = new Date().toISOString();
      setKey('complete_status', { ok: true, at: now, ok_at: now, file: result.file, size: result.size, removed: result.removed, manual });
      await refreshSpace();
      console.log(`Komplettsicherung: ${result.file} (${Math.round(result.size / MB)} MB) abgelegt`);
    } catch (e) {
      const now = new Date().toISOString();
      // fail_since: since when it has been failing without interruption (for completeBroken - a single failure does not count yet)
      const failSince = prev.ok === false ? prev.fail_since || prev.failed_at || now : now;
      setKey('complete_status', { ...prev, ok: false, at: now, failed_at: now, fail_since: failSince, error: writeCause(e), manual, postponed_at: undefined });
      console.error('Komplettsicherung:', errorText(e));
      notify('backup', `complete:${today()}`, {
        title: '💾 Komplettsicherung fehlgeschlagen', hash: '#settings?g=backup&f=backup-settings', priority: PRIORITY_ERROR,
        text: `${writeCause(e)}\nDie nächtliche Sicherung ist davon nicht betroffen. Einstellungen › Datensicherung & Export › Komplettsicherung prüfen.`,
      }).catch(() => { /* notification channel failed - recorded in the log */ });
    } finally { progress = null; running = null; }
    return completeStatus();
  }
  /** "Back up now": start in the background (already running -> nothing new) */
  function runNow() {
    target();
    if (!running) running = runComplete(true);
    return publicConfig();
  }
  /** Timer: due? If someone is printing, postpone (next check in 5 minutes). */
  function tick(now = new Date()) {
    if (running || !completeDue(plan(), completeStatus(), now)) return;
    if (anyPrinting()) {
      if (!completeStatus().postponed_at) {
        setKey('complete_status', { ...completeStatus(), postponed_at: now.toISOString() });
        console.log('Komplettsicherung verschoben: es läuft ein Druck');
      }
      return;
    }
    if (!offsite.access().target) return;
    running = runComplete(false);
  }

  // ---------- space used on the NAS ----------
  /**
   * Re-query and store the space used on the NAS (only with a target configured).
   * @returns {Promise<any>} space figures or null
   */
  async function refreshSpace() {
    const used = offsite.access().target ? await offsite.usedSpace() : null;
    if (used) setKey('backup_nas_space', used);
    return spaceOut(used);
  }

  // ---------- Settings ----------
  /**
   * Schedule, state and retention tiers of the complete backup for the UI.
   * @returns {Record<string, any>} settings and status
   */
  function publicConfig() {
    const s = getSettings();
    return {
      complete: plan(), status: completeStatus(), progress, running: !!running,
      estimate: estimateCache ? { ...estimateCache, warn: estimateCache.bytes > COMPLETE_WARN_BYTES } : null,
      levels: { local: levelsFor(s, 'local'), nas: levelsFor(s, 'nas'), complete: levelsFor(s, 'complete') },
      target_set: !!offsite.access().target, warn_bytes: COMPLETE_WARN_BYTES,
      receipts_only_new: receiptsOnlyNew(), receipts_full: receiptsFullOut(settingObject(RECEIPTS_FULL)),
    };
  }
  /**
   * Returns the overview.
   * @param {import("../core/types.js").JsonBody} body { complete?, levels?: { local?, nas?, complete? }, receipts_only_new? }
   * @returns {Record<string, any>} overview
   */
  const save = inOneStep(db, function save(body) {
    if (body.complete) {
      const newPlan = checkCompletePlan(body.complete, plan(), HttpError);
      if (newPlan.enabled && !offsite.access().target) throw new HttpError(400, 'Erst unter „Kopie auf Netzlaufwerk / NAS“ ein Ziel eintragen');
      setKey('complete_plan', newPlan); if (newPlan.enabled) migrationConfirmed(db); // re-enabled: the "off after migration" notice goes away (BT9b-01)
    }
    if (typeof body.receipts_only_new === 'boolean') setKey(RECEIPTS_ONLY_NEW, body.receipts_only_new);
    if (body.levels && typeof body.levels === 'object') {
      const s = getSettings(), out = {};
      for (const kind of LEVEL_KINDS) {
        out[kind] = body.levels[kind] ? checkLevels(body.levels[kind], levelsFor(s, kind), HttpError) : levelsFor(s, kind);
      }
      setKey('backup_levels', out);
    }
    return overview(); // like GET backup-plan - the UI redraws with it
  });

  // ---------- Overview of what is backed up where ----------
  /** Notices about what is not backed up anywhere off-site. @returns {string[]} */
  function warnings() {
    const full = plan().enabled;
    return backupWarnings({ settings: getSettings(), nas: offsite.enabled(), full, encrypted: encryption.status().state,
      status: completeStatus(), broken: full && completeBroken() });
  }
  const { photoNote, photoNoteChecked, photoOverview } = photoViews({ plan, status: completeStatus, broken: completeBroken, media: mediaInfo, today,
    completeDays: completeDaysOf({ offsite, net, DATA_DIR, HttpError }) });
  /**
   * Overview of what is backed up where (local, NAS copy, complete backup, verification, warnings).
   * @returns {Record<string, any>} overview
   */
  function overview() {
    const local = listBackups()[0] || null;
    return { local: local ? { ...local, is_package: local.name.endsWith('.tar') } : null, local_count: listBackups().length, ...photoOverview(),
      nas: { enabled: offsite.enabled(), status: settingObject('offsite_status') }, complete: publicConfig(), check: checkResult(),
      space: spaceOut(settingObject('backup_nas_space')), warnings: warnings(), encryption: encryption.status() };
  }

  /**
   * Rows for More › Status.
   * @param {(group: string, name: string, state: string, text: string, hash?: string) => void} add
   * @param {(iso: string) => string} ago
   */
  function statusRows(add, ago) {
    const currentPlan = plan(), status = completeStatus();
    const percent = progress && progress.total ? Math.round((100 * progress.done) / progress.total) : 0;
    if (!currentPlan.enabled) add('Sicherung', 'Komplettsicherung', 'off', 'aus: Bibliothek und Archiv nur lokal', '#settings?g=backup&f=backup-settings');
    else if (running && progress) add('Sicherung', 'Komplettsicherung', 'ok', `läuft … ${percent} %`, '#settings?g=backup&f=backup-settings');
    else if (status.ok === false) {
      add('Sicherung', 'Komplettsicherung', 'error', `fehlgeschlagen${status.at ? ` (${ago(status.at)})` : ''}: ${status.error || ''}`,
        '#settings?g=backup&f=backup-settings');
    } else if (status.ok_at) {
      const fresh = Date.now() - Date.parse(status.ok_at) < COMPLETE_STALE_DAYS * DAY_MS && !clockAhead(status.ok_at);
      const postponedNote = status.postponed_at ? ' · gerade verschoben (Druck läuft)' : '';
      add('Sicherung', 'Komplettsicherung', fresh ? 'ok' : 'warn', `zuletzt ${ago(status.ok_at)}${postponedNote}`, '#settings?g=backup&f=backup-settings');
    }
    else add('Sicherung', 'Komplettsicherung', 'warn', status.postponed_at ? 'verschoben, es läuft ein Druck' : 'noch keine', '#settings?g=backup&f=backup-settings');
    keyStatusRow(add, encryption.status().state);
    const warning = warnings().find((x) => x.startsWith('Alles liegt nur'));
    if (warning) add('Sicherung', 'Außerhalb gesichert', 'warn', warning, '#settings?g=backup&f=backup-settings');
  }
  /** after startup: check every 5 minutes */
  function start() { setInterval(() => { try { tick(); } catch (e) { console.error('Komplettsicherung:', errorText(e)); } }, TICK_MS).unref(); }
  return { buildNightly, pruneLocal, estimate, runNow, tick, publicConfig, save, overview, photoNote, photoNoteChecked, statusRows, refreshSpace, start,
    idle: () => running || Promise.resolve(), completeBroken };
}

/**
 * @typedef {object} BackupDeps
 * @property {import('../core/types.js').Db} db
 * @property {string} DATA_DIR
 * @property {string} BACKUP_DIR
 * @property {import('../core/types.js').GetSettingsFn} getSettings
 * @property {(kind: string, key: string, message: object) => Promise<any>} notify
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {{ canWrite: (bytes?: number, fresh?: boolean) => boolean }} storage
 * @property {{ access: () => import('../core/types.js').NetworkAccess, enabled: () => boolean, usedSpace: () => Promise<any> }} offsite
 * @property {() => boolean} anyPrinting is any printer printing right now?
 * @property {(file: string) => Promise<string>} vacuumInto database copy in the worker
 * @property {() => string} version program version (determined later)
 * @property {() => string} today
 * @property {() => { name: string, size: number, mtime: string }[]} listBackups nightly backups, newest first
 * @property {() => any} checkResult latest result of the backup verification
 * @property {{ active: () => import('../auth/encryption.js').KeyMaterial|null, writeKey: () => import('../auth/encryption.js').KeyMaterial|null,
 *   status: () => Record<string, any> }} [encryption]
 *   key of the backup packages (lib/auth/backup-key.js)
 */
/**
 * @typedef {object} BackupApi
 * @property {(file: string) => Promise<string|null>} buildNightly
 * @property {() => string[]} pruneLocal
 * @property {() => Promise<{ bytes: number, files: number, warn: boolean, at: string }>} estimate
 * @property {() => Record<string, any>} runNow
 * @property {(now?: Date) => void} tick
 * @property {() => Record<string, any>} publicConfig
 * @property {(body: import('../core/types.js').JsonBody) => Record<string, any>} save
 * @property {() => Record<string, any>} overview
 * @property {() => string} photoNote sentence that says where photos and clips are (lib/backup/photo-source.js)
 * @property {() => Promise<string>} photoNoteChecked the same after looking into the NAS target
 * @property {(add: (group: string, name: string, state: string, text: string, hash?: string) => void, ago: (iso: string) => string) => void} statusRows
 * @property {() => Promise<any>} refreshSpace
 * @property {() => void} start
 * @property {() => Promise<any>} idle waits for a running run (tests)
 * @property {(now?: number) => boolean} completeBroken complete backup is on but has been failing for over 14 days
 */
/**
 * Helpers that createBackup passes on to createNightBackup.
 * @typedef {object} NightHelpers
 * @property {(k: string, v: any) => any} setKey store a setting as JSON
 * @property {(k: string) => Record<string, any>} settingObject stored setting as an object (missing: empty)
 * @property {() => CompletePlan} plan schedule of the complete backup including defaults
 * @property {() => Record<string, any>} completeStatus result of the last complete backup
 * @property {() => number} dbSize size of the database file in bytes
 * @property {() => import('../auth/encryption.js').KeyMaterial|null} writeKey key for encrypting (null = unencrypted)
 */
