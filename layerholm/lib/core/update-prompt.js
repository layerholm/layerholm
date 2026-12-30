// The window „Update verfügbar“ for admins: what is new, how to install it on this kind of installation, and what every account
// has answered („Später“ = not before the next day, „Diese Version überspringen“ = not for this release). Routes: GET update,
// POST update/check · update/later · update/skip (lib/http/routes-table.js; admin only, lib/auth/auth.js).
// Nothing is installed by the app. The command shown for Linux is built from the project page, a checked release tag and a
// checked sha256 only: no text of the release ever reaches a command. The way that installs on a click plugs in as `helper`
// (dependency of createUpdatePrompt, lib/core/update-helper.js): it returns the install descriptor with its own `mode`, and the
// window looks up that mode in UPD_INSTALL_MODES (public/update-prompt.js). Without it the mode is 'manual'. `runs` is the
// last run of that helper, shown once per account.
import fs from 'node:fs';
import path from 'node:path';
import { versionsDate } from './update-release.js';
import { settingSet } from './setting-save.js';
import { today } from '../util/util.js';

/** Key in settings: { "<account id>": { later_day, skip } } */
export const UPDATE_MARKS = 'update_marks';
/** Folder install.sh installs into */
const LINUX_APP_DIR = '/opt/layerholm';
/** Service wrapper that the Windows setup puts next to the program folder */
export const WINDOWS_SERVICE = 'layerholm-service.exe';

/**
 * Command that loads the release and installs it (Linux, Proxmox container, Raspberry Pi).
 * @param {{ repo: string, release: Record<string, any>, host?: string, withHelper?: boolean }} v host: lxc (root console) | pi | linux;
 *   withHelper: also set up the update helper
 * @returns {string} '' when the release carries no package
 */
export function linuxCommand({ repo, release, host, withHelper = false }) {
  if (!release.package) return '';
  const folder = `~/layerholm-${release.tag}`;
  const check = release.sha256 ? `echo "${release.sha256}  layerholm.tar.gz" | sha256sum -c - && ` : '';
  return `mkdir -p ${folder} && cd ${folder} && wget -O layerholm.tar.gz ${repo}/releases/download/${release.tag}/layerholm.tar.gz && ${check}`
    + `tar -xzf layerholm.tar.gz && ${host === 'lxc' ? '' : 'sudo '}${withHelper ? 'WITH_UPDATE_HELPER=1 ' : ''}bash layerholm/install.sh`;
}

/**
 * Started by hand on Linux (not set up by install.sh)? Then neither the command nor the update helper fits.
 * @param {{ kind: string }} platform
 * @param {string} appDir folder the app runs from
 * @returns {boolean}
 */
export function linuxByHand(platform, appDir) {
  return platform.kind === 'linux' && path.posix.normalize(appDir.replaceAll('\\', '/')).replace(/\/$/, '') !== LINUX_APP_DIR;
}

/**
 * Which kind of installation runs, and what the window needs for it.
 * @param {{ platform: { kind: string, host?: string }, appDir: string, repo: string, release: Record<string, any>, exists?: (p: string) => boolean }} v
 * @returns {{ kind: string, mode: string, command: string, checksum: boolean, setup_url: string, host: string }}
 */
export function installInfo({ platform, appDir, repo, release, exists = fs.existsSync }) {
  let kind = platform.kind;
  if (kind === 'windows' && !exists(path.join(appDir, '..', WINDOWS_SERVICE))) kind = 'windows-folder';
  if (linuxByHand(platform, appDir)) kind = 'linux-manual';
  const command = kind === 'linux' ? linuxCommand({ repo, release, host: platform.host }) : '';
  return { kind, mode: 'manual', command, checksum: !!(command && release.sha256), setup_url: kind === 'windows' ? release.setup : '', host: platform.host || '' };
}

/**
 * Should the window come up by itself for an account with these marks?
 * @param {{ later_day?: string, skip?: string }|undefined} mark
 * @param {string} tag newer release
 * @param {string} day today (YYYY-MM-DD)
 * @returns {boolean}
 */
export function promptDue(mark, tag, day) {
  if (!mark) return true;
  if (mark.skip === tag) return false;
  return !mark.later_day || day > mark.later_day;
}

/**
 * Stored answers of all accounts.
 * @param {import('./types.js').Db} db
 * @returns {Record<string, { later_day?: string, skip?: string, seen?: string }>}
 */
function marksRead(db) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(UPDATE_MARKS);
  try {
    const marks = row ? JSON.parse(String(row.value)) : {};
    return marks && typeof marks === 'object' ? marks : {};
  } catch { return {}; /* damaged entry: ask again */ }
}

/**
 * Create the window data and the answers per account.
 * @param {{ db: import('./types.js').Db, check: ReturnType<typeof import('./update-check.js').createUpdateCheck>, version: string,
 *   repo: string|null, appDir: string, platform: () => { kind: string, host?: string }, printing: () => boolean, day?: () => string,
 *   helper?: (info: ReturnType<typeof installInfo>, release: Record<string, any>) => ReturnType<typeof installInfo>|null,
 *   runs?: () => (import('./update-helper.js').RunInfo|null) }} deps
 *   helper: another way to install for this installation, or null to keep the manual one; runs: the last run of the helper
 */
export function createUpdatePrompt({ db, check, version, repo, appDir, platform, printing, day = today, helper, runs }) {
  /** The way to install this release. @param {Record<string, any>} release @returns {ReturnType<typeof installInfo>} */
  const install = (release) => {
    const info = installInfo({ platform: platform(), appDir, repo: repo || '', release });
    return helper?.(info, release) || info;
  };
  /**
   * Everything the window shows. `show`: it should come up by itself for this account.
   * @param {number} account
   * @returns {Record<string, any>}
   */
  function view(account) {
    const release = check.release();
    const marks = marksRead(db)[account];
    // a finished run is shown once per account, a running one every time
    const run = runs?.() || null;
    const shown = run ? { run, run_show: !run.finished || String(marks?.seen) !== String(run.finished) } : {};
    if (!release || !repo) return { available: false, show: false, ...shown };
    return { available: true, show: promptDue(marks, release.tag, day()), tag: release.tag, current: version,
      date: release.published || versionsDate(release.tag), notes: Array.isArray(release.notes) ? release.notes : [], url: release.url,
      printing: printing(), install: install(release), ...shown };
  }
  /** Change the marks of one account. @param {number} account @param {Record<string, string>} change @returns {void} */
  const mark = (account, change) => {
    const marks = marksRead(db);
    settingSet(db, UPDATE_MARKS, { ...marks, [account]: { ...marks[account], ...change } });
  };
  /** „Später“: not before tomorrow. @param {number} account @returns {Record<string, any>} */
  const later = (account) => { mark(account, { later_day: day() }); return view(account); };
  /**
   * „Diese Version überspringen“: only the release that is offered right now.
   * @param {number} account
   * @param {unknown} tag
   * @returns {Record<string, any>}
   */
  const skip = (account, tag) => {
    const release = check.release();
    if (release && release.tag === tag) mark(account, { skip: release.tag });
    return view(account);
  };
  /** The result of a run has been read. @param {number} account @returns {Record<string, any>} */
  const seen = (account) => {
    const run = runs?.();
    if (run?.finished) mark(account, { seen: String(run.finished) });
    return view(account);
  };
  /** „Jetzt prüfen“. @param {number} account @returns {Promise<Record<string, any>>} */
  const checkNow = async (account) => {
    const checked = await check.check(true);
    return { ...view(account), checked };
  };
  return { view, later, skip, seen, checkNow, release: check.release };
}
