// Backup copy outside the container: the nightly backup (package with database and receipts - lib/backup/backup.js) and the
// newest media package (photos, clips; only the two newest are kept there) are additionally
// copied to a Windows/NAS share (SMB, via smbclient) or into a folder (e.g. mounted through Proxmox).
// Settings (Settings › Backup): on/off, target, user, password. How many copies are kept there is governed by
// the retention tiers (lib/core/retention.js, the NAS kind); only own backups are deleted (name pattern).
// The password stays in the container and is never sent back to the browser.
// The module shares share/folder access with the receipt archive (lib/backup/network-target.js).
import { strictNumber } from '../core/input-values.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { parseUnc, usesSmb, targetKind, checkAccessInput, targetLabel, createNetworkTarget, sameDisk, isWithin } from './network-target.js';
import { oldPartFiles } from './network-target-smb.js';
import { NIGHT_RE, COMPLETE_RE, COMPLETE_SUBFOLDER, MEDIA_RE } from '../core/package-info.js';
import { pickKeep, dateOfName, levelsFor, surplusMedia, mediaLokalKeep } from '../core/retention.js';
import { settingSet, settingDelete } from '../core/setting-save.js';
import { migrationConfirmed } from '../db/trash.js';
import { HA_RESTORED } from './ha-backup.js';
import { plainError } from '../util/plain-error.js';

export { parseUnc }; // belongs to network-target.js; also offered here so callers of offsite.js can import it along

/**
 * Does the automatic NAS copy pause? Yes, if it is off - or if a restore from the HA backup happened today:
 * otherwise the nightly backup of the old state would overwrite the good package of today on the NAS (audit run 9, BT9c-02).
 * @param {{ enabled?: boolean }} config NAS copy
 * @param {Record<string, any>} s settings
 * @param {string} today date YYYY-MM-DD
 * @returns {boolean} true = do not copy automatically today
 */
function autoCopySkipped(config, s, today) {
  if (!config.enabled) return true;
  if (s[HA_RESTORED] !== today) return false;
  console.log('NAS-Kopie: heute aus der HA-Sicherung wiederhergestellt, setzt bis morgen aus');
  return true;
}

const NAME_RE = NIGHT_RE; // nightly backups: package (.tar) and plain database backups (.db) of older versions
const DEFAULT_KEEP = 30;  // copies kept in the target when nothing is configured
const MAX_KEEP = 365;
const FAILURE_PRIORITY = 4; // notification about a failed network drive backup: high priority
const OWN_FOLDER_TEXT = 'Das Ziel ist der eigene Sicherungsordner von Layerholm oder liegt darin. Eine Kopie dort schützt nicht. '
  + 'Nimm einen Ordner auf einem anderen Laufwerk oder eine Freigabe';

/**
 * Refuse the app's own backup folder as a second target (NAS copy, complete backup, receipt archive).
 * @template {{ target: string }} A
 * @param {A} access
 * @param {string} dataDir
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {A} the access that was passed in
 */
export function rejectOwnFolder(access, dataDir, HttpError) {
  const { target } = access;
  if (target && targetKind(target) === 'dir' && isWithin(target, path.join(dataDir, 'backups'))) throw new HttpError(400, OWN_FOLDER_TEXT);
  return access;
}

/**
 * After a successful media copy: record which media package is on the NAS and delete surplus local ones - if the
 * current one is there, only one stays locally (audit run 8 BT8-07, decision 02.12.: saves the double space).
 * @param {string} localDir backup folder
 * @param {string[]} names files in it
 * @param {string|undefined} current newest local media package (now on the NAS)
 * @param {{ setKey: (k: string, v: unknown) => any, getSettings: () => Record<string, any> }} deps
 * @returns {number} locally deleted media packages
 */
function mediaToCopy(localDir, names, current, { setKey, getSettings }) {
  if (!current) return 0;
  setKey('offsite_media', { file: current, at: new Date().toISOString() });
  const way = surplusMedia(names, current, mediaLokalKeep(getSettings(), current));
  for (const n of way) fs.rmSync(path.join(localDir, n), { force: true });
  return way.length;
}

/**
 * Copy the backup and media to the NAS and detect surplus copies.
 * Returns: copy.
 * @param {{ cfg: () => any, HttpError: import('../core/types.js').HttpErrorClass, net: ReturnType<typeof createNetworkTarget>,
 *   surplus: (names: string[]) => string[], backupsThere: (c: any) => Promise<string[]>, setKey: (k: string, v: any) => void,
 *   getSettings: () => Record<string, any>, usedSpace: (c: any) => Promise<any>, DATA_DIR: string }} deps what is needed from the main part
 */
function createOffsiteCopy(deps) {
  const { cfg, HttpError, net, surplus, backupsThere, setKey, getSettings, usedSpace, DATA_DIR } = deps;
  /**
   * Copy the backup to the target and delete surplus old ones there. net.put first writes under a temporary name and
   * then renames (a partial copy never carries the final name) and copies asynchronously - the server stays reachable.
   * @param {string} file backup in the container
   * @returns {Promise<{ file: string, removed: number, used: object|null }>}
   */
  async function copy(file) {
    const config = cfg();
    if (!config.target) throw new HttpError(400, 'Kein Ziel eingetragen');
    rejectOwnFolder(config, DATA_DIR, HttpError);
    if (!file || !fs.existsSync(file)) throw new HttpError(400, 'Keine Sicherung zum Kopieren gefunden');
    const name = path.basename(file);
    if (usesSmb(config.target)) await net.ensureDir(config);
    await net.put(config, [], file, name);
    const old = surplus(await backupsThere(config));
    for (const n of [...old, ...oldPartFiles(((await net.list(config)) || []).map((e) => e.name))]) await net.remove(config, [], n);
    const mediaRemoved = await copyMedia(config, path.dirname(file));
    return { file: name, removed: old.length + mediaRemoved, used: await usedSpace(config) };
  }
  /**
   * Put the newest media package (photos, clips) on the target as well if it is still missing there (so about once a week),
   * and delete older ones there except the newest MEDIA_KEEP. The newest thus always stays on the NAS too -
   * the tiers of the nightly packages do not apply to media packages (the name pattern NIGHT_RE does not match them).
   * @param {import('../core/types.js').NetworkAccess} config access
   * @param {string} localDir backup folder in the container
   * @returns {Promise<number>} deleted old media packages (NAS and local)
   */
  async function copyMedia(config, localDir) {
    const lokal = fs.readdirSync(localDir), local = lokal.filter((n) => MEDIA_RE.test(n)).sort().pop();
    const there = ((await net.list(config)) || []).map((e) => e.name);
    if (local && !there.includes(local)) { await net.put(config, [], path.join(localDir, local), local); there.push(local); }
    const old = surplusMedia(there, local);
    for (const oldName of old) await net.remove(config, [], oldName);
    return old.length + mediaToCopy(localDir, lokal, local, { setKey, getSettings });
  }

  return { copy };
}

/**
 * Copy of the nightly backup to an SMB share or into a folder.
 * @param {{ db: import('../core/types.js').Db, DATA_DIR: string, getSettings: () => Record<string, any>,
 *   notify: (kind: string, key: string, message: object) => Promise<any>,
 *   HttpError: import('../core/types.js').HttpErrorClass, today: () => string }} deps
 * @returns {{ publicConfig: Function, save: Function, run: Function, test: Function, enabled: () => boolean, access: () => import('../core/types.js').NetworkAccess,
 *   usedSpace: () => Promise<{ bytes: number, night: number, media: number, complete: number, at: string } | null> }}
 */
export function createOffsite({ db, DATA_DIR, getSettings, notify, HttpError, today }) {
  const net = createNetworkTarget({ DATA_DIR });
  /** Store a setting as JSON. @param {string} k @param {unknown} v @returns {any} */
  const setKey = (k, v) => settingSet(db, k, v);
  /**
   * Stored settings with defaults (password separately under offsite_pass).
   * @returns {{ enabled: boolean, target: string, user: string, domain: string, keep: number, pass: string }}
   */
  const cfg = () => {
    const settings = getSettings();
    const stored = settings.offsite && typeof settings.offsite === 'object' ? settings.offsite : {};
    return {
      enabled: !!stored.enabled, target: stored.target || '', user: stored.user || '', domain: stored.domain || '',
      keep: Number(stored.keep) > 0 ? Number(stored.keep) : DEFAULT_KEEP,
      pass: typeof settings.offsite_pass === 'string' ? settings.offsite_pass : '',
    };
  };
  const status = () => { const s = getSettings().offsite_status; return s && typeof s === 'object' ? s : {}; };

  /** Settings for the browser - without the password, only whether one is set. @returns {object} */
  function publicConfig() {
    const config = cfg();
    return {
      enabled: config.enabled, target: config.target, user: config.user, domain: config.domain, keep: config.keep,
      pass_set: !!config.pass, kind: targetKind(config.target), status: status(),
    };
  }

  /**
   * Validate and store settings from the form.
   * @param {Record<string, any>} body
   * @returns {object} new public settings
   */
  function save(body) {
    const access = checkAccessInput(body, cfg(), HttpError), enabled = 'enabled' in body ? !!body.enabled : cfg().enabled;
    if (enabled && !access.target) throw new HttpError(400, 'Ziel eintragen');
    rejectOwnFolder(access, DATA_DIR, HttpError);
    const keep = strictNumber(body.keep ?? cfg().keep, 'Aufbewahren (Kopien)', { whole: true }) ?? DEFAULT_KEEP;
    if (keep < 1 || keep > MAX_KEEP) throw new HttpError(400, 'Aufbewahren: 1 bis 365 Kopien');
    setKey('offsite', { enabled, ...access, keep }); if (body.enabled) migrationConfirmed(db); // re-enabled: the post-migration "off" notice goes away (BT9b-01)
    // change the password only if one was entered ("-" = delete)
    if (typeof body.pass === 'string' && body.pass) {
      if (body.pass === '-') settingDelete(db, 'offsite_pass');
      else setKey('offsite_pass', body.pass);
    }
    return publicConfig();
  }

  /**
   * Returns the backups in the target.
   * @param {import('../core/types.js').NetworkAccess} c
   * @returns {Promise<string[]>} backups in the target
   */
  const backupsThere = async (c) => ((await net.list(c)) || []).map((e) => e.name).filter((n) => NAME_RE.test(n));
  /**
   * Returns backups that are surplus according to the retention tiers.
   * @param {string[]} names
   * @returns {string[]} backups surplus according to the retention tiers
   */
  const surplus = (names) => pickKeep(names.map((name) => ({ name, date: dateOfName(name) || '' })), levelsFor(getSettings(), 'nas')).remove;

  const { copy } = createOffsiteCopy({ cfg, HttpError, net, surplus, backupsThere, setKey, getSettings, usedSpace, DATA_DIR });

  /** Report a failure of the nightly copy (the backup in the container is not affected). @param {Error} e @returns {void} */
  function notifyFailure(e) {
    notify('backup', `offsite:${today()}`, {
      title: '💾 Sicherung auf dem Netzlaufwerk fehlgeschlagen', hash: '#settings?g=backup&f=offsite-settings',
      text: `${e.message}\nDie Sicherung im Container selbst ist in Ordnung. Einstellungen › Datensicherung & Export › Kopie auf Netzlaufwerk prüfen.`,
      priority: FAILURE_PRIORITY,
    }).catch(() => {}); // error is already logged and is rethrown
  }

  /**
   * Create the copy, store the result (for display) and report on errors.
   * @param {string} file backup in the container
   * @param {{ manual?: boolean }} [options] manual: copy now - even when off, without a notification
   * @returns {Promise<object|null>} null = switched off
   */
  async function runNow(file, { manual = false } = {}) {
    const config = cfg();
    if (!manual && autoCopySkipped(config, getSettings(), today())) return null;
    try {
      const result = await copy(file);
      setKey('offsite_status', { ok: true, at: new Date().toISOString(), file: result.file, removed: result.removed, used: result.used });
      console.log(`Sicherung: Kopie auf ${config.target} (${result.file})`);
      return { ok: true, ...result };
    } catch (e) {
      setKey('offsite_status', { ok: false, at: new Date().toISOString(), error: plainError(e.message) });
      console.error('Sicherung auf Netzlaufwerk:', errorText(e));
      if (!manual) notifyFailure(e);
      throw e;
    }
  }

  /** @type {Promise<unknown>} the copy under way */
  let busy = Promise.resolve();
  /** One copy after the other: at its end each removes the partial files of the target. @type {typeof runNow} */
  function run(file, options) {
    const mine = busy.then(() => runNow(file, options));
    busy = mine.catch(() => { /* its own caller gets the error */ });
    return mine;
  }

  /** Test the connection: create the target folder, write a small test file and delete it again. @returns {Promise<{ ok: true, message: string }>} */
  async function test() {
    const config = cfg();
    if (!config.target) throw new HttpError(400, 'Kein Ziel eingetragen');
    rejectOwnFolder(config, DATA_DIR, HttpError);
    try {
      await net.probe(config);
      const count = (await backupsThere(config)).length;
      if (parseUnc(config.target) && usesSmb(config.target)) {
        return { ok: true, message: `Verbunden mit ${targetLabel(config.target)}: Schreiben klappt, ${count} Sicherung(en) dort.` };
      }
      const warning = sameDisk(config.target, DATA_DIR)
        ? ' ⚠ Der Ordner liegt auf derselben Platte wie die Layerholm-Daten: Fällt die Platte aus, ist auch die Kopie weg.' : '';
      return { ok: true, message: `Ordner ${config.target} beschreibbar, ${count} Sicherung(en) dort.${warning}` };
    } catch (e) {
      throw new HttpError(400, e.message);
    }
  }

  /**
   * Space used by the own backups in the target (sum of the listed sizes - nightly at the top, complete backups in the
   * subfolder); null = cannot be determined.
   * @param {import('../core/types.js').NetworkAccess} c
   * @returns {Promise<{ bytes: number, night: number, media: number, complete: number, at: string } | null>}
   */
  async function usedSpace(c) {
    try {
      const top = (await net.list(c)) || [];
      const night = top.filter((e) => NAME_RE.test(e.name)).reduce((s, e) => s + e.size, 0);
      const media = top.filter((e) => MEDIA_RE.test(e.name)).reduce((s, e) => s + e.size, 0);
      const full = top.some((e) => e.dir && e.name === COMPLETE_SUBFOLDER) ? (await net.list(c, [COMPLETE_SUBFOLDER])) || [] : [];
      const complete = full.filter((e) => COMPLETE_RE.test(e.name)).reduce((s, e) => s + e.size, 0);
      return { bytes: night + media + complete, night, media, complete, at: new Date().toISOString() };
    } catch (e) { console.log('Platz auf dem NAS nicht ermittelbar:', errorText(e)); return null; }
  }

  // Credentials for the receipt archive (the option to reuse the NAS copy target) - includes the password, so use on the server only
  const access = () => { const config = cfg(); return { target: config.target, user: config.user, pass: config.pass, domain: config.domain }; };
  return { publicConfig, save, run, test, enabled: () => cfg().enabled, access, usedSpace: () => usedSpace(access()) };
}
