// Core › Status of all services ('Mehr › Status') – see lib/core/core.js.
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { environment } from './environment.js';
import { isOn, uiWithFeature } from './features.js';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY, MS_PER_SECOND } from '../util/time-units.js';
import { createWindowsNetwork } from '../backup/windows-network.js';
import { sharedLoginAddress } from '../auth/login-addresses.js';
import { NO_DATA_TEXT } from '../printers/printer-status-text.js';
import { quietReport, counted, TZ, germanDecimal } from '../util/util.js';
import { ago, stateSince } from '../util/ago.js';
import { cameraGate } from '../camera/camera-gate.js';
import { updateStart, repoAddress } from './update-check.js';
import { createUpdatePrompt, linuxByHand } from './update-prompt.js';
import { createUpdateHelper, helperWay, helperHint, followSetup, SETUP_CHOICE, UPDATE_REQUEST } from './update-helper.js';
import { settingSet } from './setting-save.js';
import { statusOperatingHints } from './operating-hints.js';
import { statusNamesHints } from '../db/names-hints.js';
import { httpsStatusRow } from '../http/https-state.js';
import { legacyUseReport } from './legacy-use.js';
import { printShare } from './print-share.js';
import { plainError } from '../util/plain-error.js';

/**
 * What createStatus registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreStatus
 * @property {() => { kind: string; label: string; host?: string; }} platformInfo Environment the app runs in (for matching instructions).
 * @property {(k: string) => boolean} featOn Is the feature switched on? (saved choice, otherwise the default from lib/core/features.js)
 * @property {() => { at: string; platform: object; items: object[]; drives: object[]; updates: object; legacy_use: object;
 *   }} systemStatus Overview 'Mehr › Status': one line per area with state ok/warn/error/off/info, plus storage per drive.
 */
/**
 * What createStatusSecurity registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreStatusSafety
 * @property {(add: StatusAddFn) => void} statusSecurityAndStock Append the status lines for virus scanner, external data, access and workbench.
 * @property {(withSetup: boolean) => import('./update-check.js').UpdateState} updateState State of the update check ('Mehr › Status › Updates');
 *   withSetup = setup link (Windows only).
 * @property {ReturnType<typeof createUpdatePrompt>} updatePrompt Window „Update verfügbar“ (routes under `update`).
 * @property {ReturnType<typeof createUpdateHelper>} updateHelper Installing on a click through the root helper (routes under `update`).
 */
/** @typedef {import('./core.js').Core} Core */
/** @typedef {import('./core.js').StatusAddFn} StatusAddFn */

/** Status line of a part that cannot be read: it must not just be missing, the page would say that all is well. */
const NOT_LOADED = 'Der Stand konnte nicht geladen werden.';
/** @param {number} n */
const modelsText = (n) => counted(n, 'Modell', 'Modelle');
/** @param {number} age in days */
const ageDays = (age) => counted(Math.floor(age), 'Tag', 'Tage');
/** The other channels name themselves in their error texts, mail does not. @param {Record<string, any>} nc @returns {string} */
const mailPrefix = (nc) => (nc.channel === 'email' ? 'E-Mail: ' : '');
/** Calendar days since then: 0 is the same date, not "less than 24 hours ago". @param {Date} then @returns {number} */
const calendarDaysSince = (then) => {
  /** @param {Date} d @returns {number} */
  const day = (d) => Date.parse(d.toLocaleDateString('sv-SE', { timeZone: TZ }));
  return Math.round((day(new Date()) - day(then)) / MS_PER_DAY);
};
/**
 * State and text of a printer's connection on the status page.
 * @param {Record<string, any>} p printer from printersOverview
 * @returns {['ok'|'warn'|'error', string]}
 */
function printerLink(p) {
  if (p.silent) return ['warn', NO_DATA_TEXT];
  return p.connected ? ['ok', `verbunden${p.state ? ` · ${p.state}` : ''}`] : ['error', 'nicht verbunden. Drucker an? Adresse/Zugangscode richtig?'];
}

// free storage per drive: below 300 MB red, below 1 GB or 5 % yellow
const DRIVE_ERROR_FREE = 300 * 1048576, DRIVE_WARN_FREE = 1000 * 1048576, DRIVE_WARN_RATIO = 0.05;
/**
 * State of a drive by free storage; `level` = storage level of the data folder ('ok' for other drives), the same limits the uploads are refused by.
 * @param {{ free: number, total: number }} d
 * @param {string} level
 * @returns {'ok'|'warn'|'error'}
 */
function driveState(d, level) {
  if (level === 'full' || d.free < DRIVE_ERROR_FREE) return 'error';
  return level === 'low' || d.free < DRIVE_WARN_FREE || d.free / d.total < DRIVE_WARN_RATIO ? 'warn' : 'ok';
}
/** Status line while the storage limits of the settings are reached (p14c low 3). @param {StatusAddFn} add @param {string} level @returns {void} */
function statusSpace(add, level) {
  if (level === 'ok') return;
  const text = level === 'full' ? 'Weniger frei als „Mindestens frei halten“. Uploads und Sicherungen lehnt Layerholm ab' : 'Weniger frei als „Warnen ab“';
  const full = level === 'full';
  add('Daten', 'Speicherplatz', full ? 'error' : 'warn', text, '#settings?g=storage');
}
/** A running Samba is not yet our share: it may belong to another program. @param {string} shareDir @returns {string} */
const sambaRunsText = (shareDir) => (printShare('Linux', shareDir) === 'samba'
  ? `\\\\${os.hostname()}\\druckdateien` : 'läuft, der Druckordner ist nicht freigegeben');
/**
 * Status of all services at a glance ('Mehr › Status'): program, backups, printers, services, drive; the lines
 * for virus scanner, data, access and workbench come from createStatusSecurity.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createStatus(core) {
  const {
    db, storage, offsite, settingsView, listBackups, backup: backup, notifications, notifyConfig, printersOverview, appVersion, ha, spoolmanApi,
      receiptArchive,
  } = core;
  const { statusSecurityAndStock } = core.late; // createStatusSecurity right after: looked up at call time

  // ---------- Status: all services at a glance ('Mehr › Status') ----------
  // States: ok (green), warn (yellow), error (red), off (grey = not set up/switched off)
  let dbCheck = null; // { at, v } – last result of PRAGMA quick_check (systemStatus)
  /** Environment the app runs in (for matching instructions). @returns {{ kind: string, label: string, host?: string }} */
  function platformInfo() {
    if (process.platform === 'win32') return { kind: 'windows', label: 'Windows' };
    if (process.env.SUPERVISOR_TOKEN || fs.existsSync('/data/options.json')) return { kind: 'ha', label: 'Home-Assistant-Add-on' };
    // /.dockerenv: Docker (also Synology/QNAP); /run/.containerenv: Podman (e.g. TrueNAS, some NAS)
    if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) return { kind: 'docker', label: 'Docker' };
    let ct = ''; try { ct = fs.readFileSync('/run/systemd/container', 'utf8').trim(); } catch { /* no container */ }
    // Detect a Raspberry Pi from the device tree (for matching hints, e.g. `mehr Speicher`)
    let model = ''; try { model = fs.readFileSync('/proc/device-tree/model', 'utf8').replace(/\0/g, '').trim(); } catch { /* no device tree */ }
    // host: more precise environment for instructions – lxc (Proxmox container), pi, linux
    if (ct === 'lxc') return { kind: 'linux', host: 'lxc', label: 'Linux-Container (LXC)' };
    if (/raspberry pi/i.test(model)) return { kind: 'linux', host: 'pi', label: model };
    return { kind: 'linux', host: 'linux', label: 'Linux' };
  }
  // State of a systemd service; cached for one minute. It is queried in the background (execFile instead of spawnSync –
  // the server stays reachable while systemctl runs); until then the status page shows the previous state.
  /** @type {Map<string, { at: number, v: string|null }>} */
  const svcCache = new Map();
  /** Services whose state is being queried right now */
  const svcAsking = new Set();
  /** State: still being queried (first call after the start) */
  const SERVICE_PENDING = 'wird geprüft';
  const SYSTEMCTL_TIMEOUT_MS = 3000;
  /**
   * Ask systemctl in the background and remember the result.
   * @param {string} name service
   * @returns {void}
   */
  function askService(name) {
    if (svcAsking.has(name)) return;
    svcAsking.add(name);
    execFile('systemctl', ['is-active', name], { encoding: 'utf8', timeout: SYSTEMCTL_TIMEOUT_MS }, (err, stdout) => {
      svcAsking.delete(name);
      // is-active ends with code 3 for `inactive`, the output still counts; without output: systemctl cannot be started
      const text = String(stdout || '').trim();
      svcCache.set(name, { at: monoMs(), v: text || (err && /** @type {any} */ (err).code === 'ENOENT' ? null : 'unbekannt') });
    });
  }
  /**
   * State of a service according to systemctl (null if there is no systemd).
   * @param {string} name service
   * @returns {string|null} e.g. active, failed, SERVICE_PENDING; null = no systemd (Windows, container): cannot be checked
   */
  function serviceState(name) {
    if (process.platform !== 'linux' || !fs.existsSync('/run/systemd/system')) return null;
    const c = svcCache.get(name);
    if (!c || monoMs() - c.at >= MS_PER_MINUTE) askService(name);
    return c ? c.v : SERVICE_PENDING;
  }
  // ask right at the start so that the status page already has values when first opened
  for (const name of ['smbd', 'caddy']) serviceState(name);
  const windowsNetwork = createWindowsNetwork();
  // settingsView instead of getSettings: read only, without a copy – this check is asked very often
  /**
   * Is the feature switched on? (saved choice, otherwise the default from lib/core/features.js)
   * @param {string} k key of the feature
   * @returns {boolean}
   */
  const featOn = (k) => isOn(settingsView(), k);
  /** Version older than this many days → yellow (`bitte aktualisieren`) */
  const VERSION_WARN_DAYS = 120;
  // quick_check reads the whole database (almost half a second at 100 MB, during which the server does nothing else) –
  // remember the result for one hour; the nightly backup checks additionally anyway
  const DB_CHECK_CACHE_MS = MS_PER_HOUR;
  /** last nightly backup older than this many hours → yellow */
  const BACKUP_WARN_HOURS = 36;
  /**
   * Status: version, uptime and database check.
   * @param {StatusAddFn} add
   * @param {{ label: string }} platform from platformInfo
   * @returns {void}
   */
  function statusProgram(add, platform) {
    const upMin = Math.round((process.uptime() * MS_PER_SECOND) / MS_PER_MINUTE), versionText = appVersion || 'unbekannt';
    // Age of the installed version (date in the package)
    const versionDate = /^(\d{4}-\d{2}-\d{2})/.exec(appVersion || '');
    const versionDays = versionDate ? Math.floor((Date.now() - new Date(`${versionDate[1]}T12:00:00`).getTime()) / MS_PER_DAY) : null;
    const ageText = versionDays != null ? ` (${versionDays <= 0 ? 'von heute' : versionDays === 1 ? 'von gestern' : `${versionDays} Tage alt`})` : '';
    add('Programm', 'Layerholm', versionDays != null && versionDays > VERSION_WARN_DAYS ? 'warn' : 'ok',
      `Version ${versionText}${ageText} · Node.js ${process.versions.node} · ${platform.label} · läuft seit ${upMin < 120 ? `${upMin} min` : `${Math.round(upMin / 60)} h`}`);
    try {
      if (!dbCheck || monoMs() - dbCheck.at > DB_CHECK_CACHE_MS) {
        const result = db.prepare('PRAGMA quick_check').get();
        dbCheck = { at: monoMs(), v: result ? Object.values(result)[0] : 'ok' };
      }
      const verdict = dbCheck.v;
      add('Programm', 'Datenbank', verdict === 'ok' ? 'ok' : 'error', verdict === 'ok' ? 'in Ordnung' : `Prüfung meldet: ${verdict}`);
    } catch (e) { add('Programm', 'Datenbank', 'error', plainError(e.message)); }
  }
  /** Status: nightly backup and copy to the NAS. @param {StatusAddFn} add @returns {void} */
  function statusBackups(add) {
    try {
      const latest = listBackups()[0];
      if (!latest) add('Sicherung', 'Nächtliche Sicherung', 'warn', 'noch keine, „Jetzt sichern“ in den Einstellungen', '#settings?g=backup&f=backup-now');
      else {
        const hours = (Date.now() - new Date(latest.mtime).getTime()) / MS_PER_HOUR;
        add('Sicherung', 'Nächtliche Sicherung', stateSince(latest.mtime, hours < BACKUP_WARN_HOURS), `zuletzt ${ago(latest.mtime)}`, '#settings?g=backup&f=backup-list');
      }
    } catch (e) { add('Sicherung', 'Nächtliche Sicherung', 'error', plainError(e.message)); }
    const off = offsite.publicConfig();
    if (!off.enabled) add('Sicherung', 'Kopie auf NAS', 'off', 'nicht eingerichtet', '#settings?g=backup&f=offsite-settings');
    else if (off.status && off.status.ok === false) add('Sicherung', 'Kopie auf NAS', 'error', `fehlgeschlagen${off.status.at ? ` (${ago(off.status.at)})` :
      ''}: ${off.status.error || ''}`, '#settings?g=backup&f=offsite-settings');
    else add('Sicherung', 'Kopie auf NAS', stateSince(off.status?.at), off.status?.at ? `zuletzt ${ago(off.status.at)} → ${off.target}` : 'noch keine Kopie',
      '#settings?g=backup&f=offsite-settings');
    backup.statusRows(add, ago);
    statusReceiptArchive(add);
  }
  /** Status: receipt archive (only if the feature is on). @param {StatusAddFn} add @returns {void} */
  function statusReceiptArchive(add) {
    const b = receiptArchive.summary();
    if (!b.on) return;
    if (!b.target) { add('Sicherung', 'Belegarchiv', 'warn', 'kein Ziel eingetragen', '#settings?g=backup&f=receipt-archive-settings'); return; }
    const d = b.receipts, k = b.customers;
    const customers = k.at ? ` · Kundendaten ${k.ok === false ? 'fehlgeschlagen' : `zuletzt ${ago(k.at)}`}` : '';
    if (d.ok === false || k.ok === false) add('Sicherung', 'Belegarchiv', 'error', `fehlgeschlagen: ${d.ok === false ? d.error : k.error}`,
      '#settings?g=backup&f=receipt-archive-settings');
    else if (d.conflict_count) add('Sicherung', 'Belegarchiv', 'warn', `${d.conflict_count} Datei(en) mit anderem Inhalt nicht überschrieben${customers}`,
      '#settings?g=backup&f=receipt-archive-settings');
    else add('Sicherung', 'Belegarchiv', stateSince(d.at, !k.at || stateSince(k.at) === 'ok'),
      d.at ? `Belege zuletzt ${ago(d.at)} (${counted(d.total, 'Datei', 'Dateien')})${customers}` : 'noch nichts abgelegt', '#settings?g=backup&f=receipt-archive-settings');
  }
  /** Status: per printer connected or not. @param {StatusAddFn} add @returns {void} */
  function statusPrinters(add) {
    const printers = printersOverview().filter((p) => !p.empty && !p.sample);
    if (!printers.length) add('Drucker', 'Drucker', 'off', 'noch keiner eingerichtet', '#settings?g=printer&f=prn-add');
    for (const p of printers) {
      if (!p.configured || p.ready === false) add('Drucker', p.name, 'off', p.configured ? 'nicht eingerichtet' : 'nicht eingerichtet: keine Adresse eingetragen', '#printer');
      else add('Drucker', p.name, ...printerLink(p), '#printer');
    }
  }
  // systemd service: active = running, inactive/unknown = not set up, otherwise (failed …) = error; null = no systemd
  /**
   * Returns the number of lines after it.
   * @param {StatusAddFn} add
   * @param {string} label
   * @param {string|null} state from serviceState
   * @param {string} okText
   * @param {string} offText
   * @returns {number} number of lines after it
   */
  function addServiceState(add, label, state, okText, offText) {
    if (state === 'active') return add('Dienste', label, 'ok', okText);
    if (state === null) return add('Dienste', label, 'off', offText);
    if (state === SERVICE_PENDING) return add('Dienste', label, 'off', 'wird geprüft …');
    if (state === 'inactive' || state === 'unknown') return add('Dienste', label, 'off', 'nicht aktiv');
    return add('Dienste', label, 'error', `Dienst meldet: ${state}`);
  }
  const NOTIFY_CHANNEL_NAMES = { telegram: 'Telegram', ntfy: 'ntfy', email: 'E-Mail' };
  /**
   * Status: Samba, Caddy, notifications, Home Assistant, Spoolman.
   * @param {StatusAddFn} add
   * @param {{ kind: string }} platform from platformInfo
   * @returns {void}
   */
  function statusServices(add, platform) {
    const sambaMissing = { windows: 'unter Windows nicht dabei', docker: 'im Docker-Container nicht dabei', ha: 'über das Samba-Add-on von Home Assistant',
      linux: 'nicht installiert' }[platform.kind];
    addServiceState(add, 'Netzwerkfreigabe (Samba)', serviceState('smbd'), sambaRunsText(core.SHARE_DIR), sambaMissing);
    // Caddy is optional (install.sh WITH_PROXY=1) – without it this is no error, only a hint
    addServiceState(add, 'Proxy (Caddy, optional)', serviceState('caddy'), 'Aufruf ohne Portnummer', platform.kind === 'linux' ?
      'nicht eingerichtet (Aufruf mit :3000 oder eigener Reverse-Proxy)' : 'nicht nötig');
    if (platform.kind === 'windows') statusWindowsNetwork(add); statusHttps(add);
    const nc = notifyConfig();
    if (nc.channel === 'off') add('Dienste', 'Benachrichtigungen', 'off', 'aus', '#settings?g=notify&f=nf-form');
    else if (notifications.lastError()) add('Dienste', 'Benachrichtigungen', 'error', mailPrefix(nc) + notifications.lastError(), '#settings?g=notify&f=nf-form');
    else add('Dienste', 'Benachrichtigungen', 'ok', `${NOTIFY_CHANNEL_NAMES[nc.channel] || nc.channel} eingerichtet`, '#settings?g=notify&f=nf-form');
    if (!featOn('homeassistant')) add('Dienste', 'Home Assistant (MQTT)', 'off', 'Funktion aus');
    else {
      const s = ha.publicConfig().status || {};
      add('Dienste', 'Home Assistant (MQTT)', s.ok === true ? 'ok' : s.ok === false ? 'error' : 'warn', s.ok === true ? `${s.sensors || 0} Sensoren` : s.error ||
        'noch nicht verbunden', '#settings?g=homeassistant');
    }
    if (!featOn('spoolman')) add('Dienste', 'Spoolman-Schnittstelle', 'off', 'Funktion aus');
    else {
      const sm = spoolmanApi.publicConfig();
      add('Dienste', 'Spoolman-Schnittstelle', sm.enabled ? 'ok' : 'off', sm.enabled ? '/api/v1 bereit' : 'nicht freigegeben', '#settings?g=spoolman');
    }
  }
  /**
   * Windows: access from the phone – warns if a network is set to public (the firewall rule applies only to private).
   * @param {StatusAddFn} add
   * @returns {void}
   */
  function statusWindowsNetwork(add) {
    const z = windowsNetwork.state();
    if (!z.asked) add('Dienste', 'Zugriff vom Handy (Windows-Netzwerk)', 'off', 'wird geprüft');
    else if (z.publicNetworks === null) add('Dienste', 'Zugriff vom Handy (Windows-Netzwerk)', 'off', 'Netzwerkprofil nicht lesbar');
    else if (z.publicNetworks > 0) {
      add('Dienste', 'Zugriff vom Handy (Windows-Netzwerk)', 'warn', 'Windows führt dein Netzwerk als „Öffentlich“. Das Handy kommt nicht herein. Im eigenen Heimnetz: '
        + 'Windows-Einstellungen › Netzwerk und Internet › Ethernet bzw. WLAN › Netzwerkprofiltyp „Privates Netzwerk“.');
    } else add('Dienste', 'Zugriff vom Handy (Windows-Netzwerk)', 'ok', 'Netzwerk ist „Privat“, die Firewall lässt Geräte aus dem Heimnetz herein');
  }
  /**
   * Overview 'Mehr › Status': one line per area with state ok/warn/error/off, plus storage per drive.
   * @returns {{ at: string, platform: object, items: object[], drives: object[], updates: object, legacy_use: object }}
   */
  function systemStatus() {
    const items = [];
    /**
     * Create one line of the status overview.
     * @param {string} group
     * @param {string} name
     * @param {string} state ok, warn, error, off or info (work in progress, does not count for the overall state)
     * @param {string} [text]
     * @param {string} [hash] jump target in the app
     * @param
     *   {string} [action] button (e.g. virus_scan)
     * @returns {number}
     */
    const add = (group, name, state, text = '', hash = '', action = '') => items.push({ group, name, state, text, hash, action });
    const platform = platformInfo();
    statusProgram(add, platform);
    statusBackups(add);
    statusPrinters(add); for (const k of cameraGate.statusLines()) add('Drucker', k.name, 'warn', k.text, k.hash, k.id ? `camera:${k.id}` : ''); // freshe Kamerafehler
    statusServices(add, platform);
    statusSecurityAndStock(add);
    const level = storage.level?.() ?? 'ok';
    statusSpace(add, level);
    const drives = storage.drives().map((d) => ({ ...d, state: driveState(d, d.path === core.DATA_DIR ? level : 'ok') }));
    return { at: new Date().toISOString(), platform, items, drives, updates: core.late.updateState(platform.kind === 'windows'), legacy_use: legacyUseReport(core.DATA_DIR) };
  }

  Object.assign(core, /** @satisfies {CoreStatus} */ ({ platformInfo, featOn, systemStatus }));
}

/** Status: stored numbers that are unreadable, only when there are some. @param {Core} core @param {StatusAddFn} add @returns {void} */
function statusStoredNumbers(core, add) {
  const note = core.settingsNote?.();
  if (note) add('Daten', 'Gespeicherte Werte', 'warn', note, '#settings');
}

/** Status: the own HTTPS, only when it is set up. @param {StatusAddFn} add @returns {void} */
function statusHttps(add) {
  const row = httpsStatusRow();
  if (row) add('Dienste', 'HTTPS (eigenes Zertifikat)', ...row);
}

/** Status: smoke detectors (only with the feature on); a detector that is out watches nothing. @param {Core} core @param {StatusAddFn} add @returns {void} */
function statusSmokeDetectors(core, add) {
  if (!core.featOn('smoke_alarm')) return;
  const smoke = /** @type {{ entities: string[], outages: { name: string, long: boolean }[] }} */ (/** @type {any} */ (core.security.status()).smoke);
  const { entities, outages } = smoke, hash = '#settings?g=power&f=smoke-form';
  if (!entities.length) add('Dienste', 'Rauchmelder', 'off', 'keine Melder eingetragen', hash);
  else if (!outages.length) add('Dienste', 'Rauchmelder', 'ok', `${counted(entities.length, 'Melder wird', 'Melder werden')} abgefragt`, hash);
  else add('Dienste', 'Rauchmelder', outages.some((o) => o.long) ? 'error' : 'warn', `ausgefallen: ${outages.map((o) => o.name).join(', ')}`, hash);
}

/**
 * Update check (feature `update_check`) with the window „Update verfügbar“.
 * @param {Core} core
 */
function statusUpdates(core) {
  const { db, notify, featOn, platformInfo } = core;
  const version = core.appVersion || '';
  const updates = updateStart({ db, notify, featOn, version });
  const appDir = fileURLToPath(new URL('../../', import.meta.url));
  let packageText = '';
  try { packageText = fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'); } catch { /* without package.json no project page */ }
  /** Is any printer printing right now? @returns {boolean} */
  const printing = () => [...core.late.runtimes().values()].some((rt) => !rt.sample && core.late.isBusy(rt.conn.live()));
  const repo = repoAddress(environment('REPO'), packageText);
  const updateHelper = createUpdateHelper({ dataDir: core.DATA_DIR, appDir, on: () => featOn('self_update'), printing,
    platform: platformInfo, backup: () => core.backupBefore(), logEvent: core.logEvent, load: () => settingRead(db, UPDATE_REQUEST),
    save: (value) => settingSet(db, UPDATE_REQUEST, value) });
  followSetupChoice(core, updateHelper);
  const updatePrompt = createUpdatePrompt({ db, check: updates, version, appDir, platform: platformInfo, printing, repo,
    helper: helperWay(updateHelper, repo), runs: updateHelper.run });
  return { updates, updatePrompt, updateHelper, repo, byHand: () => linuxByHand(platformInfo(), appDir) };
}

/** Chosen in the Windows setup: switch the feature on and say so in the log. @param {Core} core @param {ReturnType<typeof createUpdateHelper>} helper */
function followSetupChoice({ db, logEvent }, helper) {
  /** The feature as if switched on in the settings. @returns {void} */
  const switchOn = () => { settingSet(db, 'ui', uiWithFeature(settingRead(db, 'ui'), 'self_update')); };
  /** Remember the mark. @param {string} mark @returns {void} */
  const take = (mark) => { settingSet(db, SETUP_CHOICE, mark); };
  const switched = followSetup(helper, { taken: () => String(settingRead(db, SETUP_CHOICE) || ''), take, switchOn });
  if (switched) logEvent('info', 'Update', '„Updates auf Klick einspielen“ ist eingeschaltet: Im Setup war „Update-Helfer einrichten“ angekreuzt');
}

/** A stored JSON setting. @param {Core['db']} db @param {string} key @returns {Record<string, any>|null} */
function settingRead(db, key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  try { return row ? JSON.parse(String(row.value)) : null; } catch { return null; /* damaged entry: as if never written */ }
}

/**
 * Status lines for virus scanner, external data, access and workbench; plus the timers for outdated
 * virus signatures and for refreshing the filament database. Reads featOn from createStatus.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createStatusSecurity(core) {
  const { db, notify, library, filamentDb, virusScan, stockWorkshop, featOn } = core;
  // virus signatures: yellow from 3 days, red from 14 days
  const VIRUS_SIG_WARN_DAYS = 3, VIRUS_SIG_ERROR_DAYS = 14;
  // Virus scanner (for guest uploads): age of the signatures
  /**
   * Status line of the virus scanner from state and age of the signatures.
   * @param {import('../backup/virus-scan.js').ScanInfo} av
   * @param {number|null} ageDays age of the signatures
   * @param {boolean} needed print wishes on (guest uploads)
   * @returns {'ok'|'warn'|'error'|'off'}
   */
  function virusScannerState(av, ageDays, needed) {
    if (!av.engine || !av.ready) return needed ? 'warn' : 'off';
    if (ageDays == null) return 'warn';
    if (ageDays > VIRUS_SIG_ERROR_DAYS) return 'error';
    return ageDays > VIRUS_SIG_WARN_DAYS ? 'warn' : 'ok';
  }
  /** Text of the virus scanner status line. @param {import('../backup/virus-scan.js').ScanInfo} av @param {boolean} needed @returns {string} */
  function virusScannerText(av, needed) {
    if (!av.engine) return `${av.note}${needed ? ' (Gast-Uploads bleiben ungeprüft in der Quarantäne)' : ''}`;
    return `${av.engine}${virusSigText(av)}${av.note ? ` · ${av.note}` : ''}`;
  }
  /**
   * Part `Signaturen …` of the status line; if freshclam has confirmed that there are no newer ones, that is noted there.
   * @param {import('../backup/virus-scan.js').ScanInfo} av
   * @returns {string}
   */
  function virusSigText(av) {
    if (!av.signatures) return '';
    const days = calendarDaysSince(new Date(av.signatures));
    const date = new Date(av.signatures).toLocaleDateString('de-DE', { timeZone: TZ });
    if (days < 1) return ` · Signaturen von heute (${date})`;
    if (!av.checked) return ` · Signaturen ${days} Tag${days === 1 ? '' : 'e'} alt (${date})`;
    const checkedText = new Date(av.checked).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return ` · Signaturen vom ${date}, bei der letzten Prüfung (${checkedText}) neuester Stand`;
  }
  /**
   * Age of the signatures in days, measured from the last confirmation by freshclam if that is younger than the
   * signature date (ClamAV does not publish new ones every day).
   * @param {import('../backup/virus-scan.js').ScanInfo} av
   * @returns {number|null}
   */
  function virusSigAge(av) {
    /** Days since a point in time (ISO), null without a point in time. @type {(iso: string|null|undefined) => number|null} */
    const days = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / MS_PER_DAY : null);
    const sig = days(av.signatures), checked = days(av.checked);
    return checked == null ? sig : Math.min(sig ?? checked, checked);
  }
  /** Status: virus scanner and age of the signatures. @param {StatusAddFn} add @returns {void} */
  function statusVirusScanner(add) {
    try {
      const av = virusScan.info();
      const ageDays = virusSigAge(av);
      const needed = featOn('wishes');
      add('Sicherheit', 'Virenscanner', virusScannerState(av, ageDays, needed), virusScannerText(av, needed), '', av.engine ? 'virus_scan' : '');
    } catch { add('Sicherheit', 'Virenscanner', 'warn', NOT_LOADED); /* the rest of the overview counts */ }
  }
  // External data: filament database, model library
  /** Status lines for data and storage. @param {StatusAddFn} add @returns {void} */
  function statusData(add) {
    const fi = filamentDb.info();
    const filamentText = fi.count ? `${counted(fi.count,
        'Sorte', 'Sorten')}${fi.at ? `, Stand ${ago(fi.at)}` : ''}${fi.error ? `, letzte Aktualisierung fehlgeschlagen: ${fi.error}` : ''}` :
      (fi.error || 'noch nicht geladen. Sie kommt, sobald du Rollen anlegst oder darin suchst');
    add('Daten', 'Filament-Datenbank', fi.count && !fi.error ? stateSince(fi.at) : fi.error ? 'warn' : 'off', filamentText); // never loaded is no fault
    if (!featOn('library')) return;
    let writable = true;
    try { fs.mkdirSync(library.DIR, { recursive: true }); fs.accessSync(library.DIR, fs.constants.W_OK); } catch { writable = false; } // this is exactly what the check should show
    const models = db.prepare('SELECT COUNT(*) AS n FROM models').get().n;
    add('Daten', 'Modell-Bibliothek', writable ? 'ok' : 'error', writable ? `${modelsText(models)} · ${library.DIR}` : `Ordner nicht beschreibbar: ${library.DIR}`, '#library');
  }
  // Security: external access, two-factor
  /** Status lines for access (external, HTTPS, accounts). @param {StatusAddFn} add @returns {void} */
  function statusAccess(add) {
    try {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'external_access'").get();
      const external = row ? !!JSON.parse(row.value).enabled : false;
      const without2fa = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND totp_secret IS NULL").get().n;
      add('Sicherheit', 'Zugriff von außen', external ? 'warn' : 'off', external ? 'erlaubt, nur über HTTPS und mit Zwei-Faktor-Anmeldung' :
        'gesperrt (nur Heimnetz und VPN)', '#settings?g=account&f=acc-ext');
      add('Sicherheit', 'Zwei-Faktor-Anmeldung (Admins)', without2fa ? (external ? 'error' : 'off') : 'ok',
        without2fa ? `${without2fa} Admin-Konto/-Konten ohne Zwei-Faktor${external ? ' (kommen von außen nicht hinein)' : ''}` : 'alle Admins geschützt',
          '#settings?g=account&f=acc-2fa');
    } catch { add('Sicherheit', 'Zugriff von außen', 'warn', NOT_LOADED); }
  }
  /**
   * Hint if different accounts have all signed in via the same address since the start (Docker port proxy,
   * NAS, proxy not entered): then the app cannot see the devices individually (decision 01.12., audit run 8 A8a-03).
   * @param {StatusAddFn} add
   * @returns {void}
   */
  function statusSharedAddress(add) {
    const address = sharedLoginAddress();
    if (!address) return;
    add('Sicherheit', 'Geräte über dieselbe Adresse', 'warn', `alle Anmeldungen seit dem Start kommen von ${address}, vermutlich ein Docker-`
      + 'Portproxy oder NAS. Dann zählt die Anmeldebremse für unbekannte Namen alle Geräte gemeinsam; besser Host-Netzwerk nutzen oder den Proxy '
      + 'eintragen.', '#settings?g=account&f=acc-ext');
  }
  /**
   * Status: humidity, small parts, print wishes (depending on the feature). Small parts and print wishes are work in progress:
   * state `info`, does not count for health.
   * @param {StatusAddFn} add
   * @returns {void}
   */
  function statusWorkbench(add) {
    try {
      const wb = stockWorkshop.status();
      if (featOn('humidity')) for (const h of wb.humidity) add('Lager', `Luftfeuchte ${h.loc}`, h.error ? 'error' : 'ok', h.error || `${germanDecimal(h.rh)} %${h.temp != null ?
        ` · ${germanDecimal(h.temp)} °C` : ''}`, '#humidity');
      if (featOn('small_parts') && wb.parts_low) add('Lager', 'Kleinteile', 'info', `${wb.parts_low} unter Mindestmenge`, '#small-parts');
      if (featOn('wishes') && wb.wishes) add('Lager', 'Druckwünsche', 'info', `${wb.wishes} neu`, '#wishes');
    } catch { add('Lager', 'Lager und Wünsche', 'warn', NOT_LOADED); }
  }
  /** Status lines of this part in a fixed order: virus scanner, data, access, workbench. @param {StatusAddFn} add @returns {void} */
  function statusSecurityAndStock(add) {
    statusStoredNumbers(core, add); statusSmokeDetectors(core, add); statusVirusScanner(add);
    statusData(add);
    statusAccess(add);
    statusSharedAddress(add);
    statusOperatingHints(add, core.DATA_DIR);
    statusNamesHints(add, db);
    statusWorkbench(add);
  }

  // Virus signatures older than 3 days → notification (only if print wishes are on; at most every 3 days)
  /** Check the age of the virus signatures and report if needed. @returns {void} */
  function checkVirusAge() {
    if (!featOn('wishes')) return;
    const av = virusScan.info();
    if (!av.engine) return;
    const age = virusSigAge(av);
    if (!av.ready || age == null || age <= VIRUS_SIG_WARN_DAYS) return;
    // only a hint – if the notification fails, it comes again on the next run
    quietReport(notify, 'virus', `virus:${Math.floor(Date.now() / (3 * MS_PER_DAY))}`, { title: '🛡 Virensignaturen veraltet', hash: '#status',
      text: `${av.engine}: Signaturen ${ageDays(age)} alt. Gast-Uploads prüft der Scan mit altem Stand. Unter Mehr › Status & Updates „Signaturen aktualisieren“.` });
  }
  setTimeout(checkVirusAge, 10 * MS_PER_MINUTE).unref();
  setInterval(checkVirusAge, 6 * MS_PER_HOUR).unref();
  if (!process.env.NO_BOT) { // refreshes a list that was fetched once; the first fetch happens on use
    setTimeout(() => filamentDb.maybeRefresh(), 90000).unref();
    setInterval(() => filamentDb.maybeRefresh(), 6 * MS_PER_HOUR).unref();
  }

  const { updates, updatePrompt, updateHelper, repo, byHand } = statusUpdates(core);
  /** State for the status page, with the hint about installing on a click. @param {boolean} [withSetup] */
  const updateState = (withSetup) => ({ ...updates.state(withSetup),
    self: byHand() ? null : helperHint(updateHelper, repo, updates.release(), core.platformInfo().host, core.featOn('self_update')) });
  Object.assign(core, /** @satisfies {CoreStatusSafety} */ ({ statusSecurityAndStock, updateState, updatePrompt, updateHelper }));
}
