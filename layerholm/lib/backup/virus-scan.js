// Virus scan for uploaded files (print requests from guests).
// Windows: Microsoft Defender (MpCmdRun.exe). Linux: ClamAV (clamdscan, otherwise clamscan).
// Signatures: on Linux with systemd, "freshclam" keeps them current (install.sh sets it up); in Docker and in the
// Home Assistant add-on, Layerholm downloads them itself into <DATA_DIR>/clamav – but only when they are needed.
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import { errorText, jsonBlock, windowsPowershell } from '../util/util.js';
import path from 'node:path';
import { spawn } from 'node:child_process';
import dns from 'node:dns';

const MS_PER_MINUTE = 60000;
const MS_PER_HOUR = 3600000;
const DEFENDER_UPDATE_TIMEOUT_MS = 10 * MS_PER_MINUTE;
const FRESHCLAM_TIMEOUT_MS = 15 * MS_PER_MINUTE;
// maximum duration of a program run (scan) if nothing else is given
const DEFAULT_RUN_TIMEOUT_MS = 10 * MS_PER_MINUTE;
// short queries: program in the search path?, service status
const QUICK_CHECK_TIMEOUT_MS = 3000;
// status query for Defender (PowerShell) or ClamAV version – takes a second or two on Windows
const STATUS_QUERY_TIMEOUT_MS = 15000;
// cache the signature state: 30 min, only 1 min while the scanner is not ready
const INFO_CACHE_READY_MS = 30 * MS_PER_MINUTE, INFO_CACHE_NOT_READY_MS = 1 * MS_PER_MINUTE;
// background update: first run shortly after start, then every 12 hours
const FIRST_UPDATE_DELAY_MS = MS_PER_MINUTE, UPDATE_INTERVAL_MS = 12 * MS_PER_HOUR;
// first look at the signature state shortly after start (in the background)
const FIRST_INFO_DELAY_MS = 5000;
// return values: MpCmdRun 2 = threat found OR scan error (vendor documentation of MpCmdRun -Scan); clamscan 1 = hit; freshclam 1 = already up to date
const DEFENDER_EXIT_FOUND = 2, CLAM_EXIT_FOUND = 1, FRESHCLAM_EXIT_UP_TO_DATE = 1;
// The output names a detection with "-DisableRemediation". Its exact form is not documented: without such a line we assume an error and keep the file.
const DEFENDER_THREAT_NAME = /Threat\s*:\s*(.+)/i, DEFENDER_THREAT_COUNT = /found [1-9]\d* threat/i;

/**
 * Verdict from a finished MpCmdRun scan. Exit code 2 alone says "threat or scanning error", so a file only counts as infected
 * (and gets deleted) when the output names a detection.
 * @param {number|null} code exit code
 * @param {string} out output of the program
 * @returns {{ state: 'clean'|'found'|'error', detail: string }}
 */
export function defenderVerdict(code, out) {
  if (code === 0) return { state: 'clean', detail: 'Microsoft Defender: nichts gefunden' };
  const name = DEFENDER_THREAT_NAME.exec(out)?.[1]?.trim();
  if (code === DEFENDER_EXIT_FOUND && (name || DEFENDER_THREAT_COUNT.test(out))) return { state: 'found', detail: `Microsoft Defender: ${name || 'Bedrohung gefunden'}` };
  return { state: 'error', detail: `Microsoft Defender: Prüfung fehlgeschlagen (${code})` };
}
// MpCmdRun -ScanType 3 = custom scan of a single file
const DEFENDER_SCAN_TYPE_FILE = '3';
// Debian/Raspberry Pi: signature folder and possible locations of the systemd unit of freshclam
const SYSTEM_CLAMAV_DIR = '/var/lib/clamav';
// Log of the system-wide freshclam; only its end is read. In the own folder, an empty file records
// the last successful check (modification time).
const FRESHCLAM_LOG = '/var/log/clamav/freshclam.log';
const FRESHCLAM_LOG_TAIL_BYTES = 8192;
const OWN_DB_MARKER = '.checked';
/**
 * Time of the marker that says freshclam checked this database folder (new or old marker name).
 * @param {string} dir database folder
 * @returns {string|null} ISO time, null without marker
 */
function markerTime(dir) {
  for (const marker of [OWN_DB_MARKER, OLD_DB_MARKER]) { try { return fs.statSync(path.join(dir, marker)).mtime.toISOString(); } catch { /* try the old marker */ } }
  return null;
}
/** The marker before the English names (data: lib/backup/legacy/words.json); a database checked by an earlier version still counts */
const OLD_DB_MARKER = JSON.parse(fs.readFileSync(new URL('./legacy/words.json', import.meta.url), 'utf8')).dbMarker;
// The newest published signature number is – as freshclam queries it itself – in the DNS TXT record of
// "current.cvd.clamav.net": "ClamAV-version:main:daily:time:…". Layerholm usually may not read the log of the system service
// (group clamav only); the DNS comparison needs no privileges.
const CLAM_DNS_NAME = 'current.cvd.clamav.net';
const CLAM_DNS_TIMEOUT_MS = 5000;
// install.sh leaves the service off until the guest gateway is on: print wishes without a gateway need this command once
const SYSTEM_SIGNATURES_OFF = 'Virensignaturen fehlen. Schalte den Download auf dem Server ein: sudo systemctl enable --now clamav-freshclam';

/**
 * Daily number from the TXT record of current.cvd.clamav.net.
 * @param {string} txt e.g. "1.4.7:63:28194:1795892400:1:90:49192:339"
 * @returns {number|null}
 */
export function clamDailyOutTxt(txt) {
  const daily = Number(String(txt).split(':')[2]);
  return Number.isInteger(daily) && daily > 0 ? daily : null;
}

/**
 * Does the DNS number confirm the local state? Only on equality. If the published number is smaller than the local one,
 * the DNS answer is stale or forged – the state then counts as unknown (audit run 4, B4).
 * @param {number|null} lokal daily number according to clamscan --version
 * @param {number|null} published daily number according to DNS
 * @returns {boolean}
 */
export function clamDnsConfirmed(lokal, published) {
  return Boolean(lokal && published && lokal === published);
}

/** Newest published daily number via DNS (null if it cannot be queried). @returns {Promise<number|null>} */
async function clamDailyPublished() {
  const query = dns.promises.resolveTxt(CLAM_DNS_NAME).then((rec) => clamDailyOutTxt(rec.flat().join('')), () => null);
  const time = new Promise((resolve) => { setTimeout(() => resolve(null), CLAM_DNS_TIMEOUT_MS).unref(); });
  return Promise.race([query, time]);
}
const FRESHCLAM_UNITS = [
  '/lib/systemd/system/clamav-freshclam.service',
  '/usr/lib/systemd/system/clamav-freshclam.service',
  '/etc/systemd/system/clamav-freshclam.service',
];
// PowerShell command: Defender on/off and date of the signatures (ISO)
const DEFENDER_STATUS_COMMAND = 'Get-MpComputerStatus | Select-Object AntivirusEnabled, '
  + '@{n="sig";e={$_.AntivirusSignatureLastUpdated.ToString("o")}} | ConvertTo-Json -Compress';

/**
 * Start a program and collect its output; it is terminated after timeout. Never fails (error → code -1).
 * @param {string} cmd
 * @param {string[]} args
 * @param {number} [timeout] in ms
 * @returns {Promise<{ code: number|null, out: string }>}
 */
const run = (cmd, args, timeout = DEFAULT_RUN_TIMEOUT_MS) => new Promise((resolve) => {
  let out = '';
  let child;
  try { child = spawn(cmd, args, { windowsHide: true }); } catch (e) { resolve({ code: -1, out: e.message }); return; }
  const killTimer = setTimeout(() => { try { child.kill(); } catch { /* process already ended */ } }, timeout);
  child.stdout.on('data', (chunk) => { out += chunk; }); child.stderr.on('data', (chunk) => { out += chunk; });
  child.on('error', (e) => { clearTimeout(killTimer); resolve({ code: -1, out: e.message }); });
  child.on('close', (code) => { clearTimeout(killTimer); resolve({ code, out }); });
});

/**
 * Is a program present in the search path? Asynchronous (formerly spawnSync – that blocked the whole server until "which"
 * or "where" had finished).
 * @param {string} cmd
 * @returns {Promise<boolean>} false also if the search itself fails
 */
const commandExists = async (cmd) => (await run(process.platform === 'win32' ? 'where' : 'which', [cmd], QUICK_CHECK_TIMEOUT_MS)).code === 0;

/** State of a systemd service ("active", "inactive" …). @param {string} name @returns {Promise<string|null>} */
async function serviceState(name) {
  const result = await run('systemctl', ['is-active', name], QUICK_CHECK_TIMEOUT_MS);
  return result.code === -1 ? null : result.out.trim() || null; // -1: systemctl cannot be started
}

/**
 * Why there are no signatures yet, and what helps.
 * @param {string|null} systemDb folder of the system-wide freshclam, null with own signatures
 * @param {() => boolean} needed print wishes on
 * @returns {Promise<string>}
 */
async function missingNote(systemDb, needed) {
  if (systemDb) return (await serviceState('clamav-freshclam')) === 'active' ? 'freshclam lädt die Signaturen noch …' : SYSTEM_SIGNATURES_OFF;
  return needed() ? 'Signaturen werden geladen …' : 'Layerholm lädt die Signaturen erst, wenn die Druckwünsche an sind';
}

/**
 * @typedef {object} ScanInfo State of the virus scanner
 * @property {string|null} engine
 * @property {boolean} ready
 * @property {string|null} signatures time of the signatures (ISO) or null
 * @property {string|null} note note for the status page
 * @property {string|null} [checked] time (ISO) at which freshclam last confirmed that there are no newer signatures
 *   – ClamAV does not publish new ones every day, so an older signature date can also be the newest state
 */

/**
 * Does the last run in the freshclam log confirm the newest state (daily current or freshly downloaded, without errors)?
 * @param {string} text end of the log
 * @returns {boolean}
 */
export function freshclamRunOk(text) {
  const block = text.split('ClamAV update process started').pop() || '';
  return /daily\.c[lv]d (database is up-to-date|updated)/.test(block) && !/ERROR/.test(block);
}

/** The last bytes of a file as text. @param {string} file @param {number} bytes @returns {string} */
function fileEnd(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, len = Math.min(size, bytes), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

/**
 * Virus scanner (Defender or ClamAV) including signature updates.
 * @param {{ DATA_DIR: string, needed?: () => boolean }} deps needed: are scans needed right now (print requests on)?
 * @returns {{ scan: (file: string) => Promise<{ state: string, detail: string }>, info: () => ScanInfo,
 *   update: (force?: boolean) => Promise<{ ok: boolean, text: string }> }}
 */
export function createVirusScan({ DATA_DIR, needed = () => false }) {
  const OWN_DB = path.join(DATA_DIR, 'clamav');
  // system-wide signatures (Debian: freshclam service). The folder counts as soon as it exists – right after
  // installation freshclam is still downloading, the files only arrive later.
  // Only with a systemd service – the Docker/HA image (Alpine) also has /var/lib/clamav, but nobody updates it there.
  const systemFreshclam = process.platform !== 'win32' && fs.existsSync(SYSTEM_CLAMAV_DIR)
    && FRESHCLAM_UNITS.some((unit) => fs.existsSync(unit));
  const systemDb = systemFreshclam ? SYSTEM_CLAMAV_DIR : null;
  const defender = process.platform === 'win32'
    ? [process.env.ProgramFiles, process.env.ProgramW6432].filter(Boolean).map((dir) => path.join(dir, 'Windows Defender', 'MpCmdRun.exe')).find((exe) => fs.existsSync(exe))
    : null;
  // Which ClamAV programs exist? Checked once asynchronously at start (tools); until then "none" applies.
  let clamscan = false, clamdscan = false, freshclam = false;
  /** Find programs (on Windows there is only Defender). @returns {Promise<void>} */
  async function detectTools() {
    if (process.platform === 'win32') return;
    [clamscan, clamdscan, freshclam] = await Promise.all(['clamscan', 'clamdscan', 'freshclam'].map(commandExists));
  }
  const tools = detectTools();
  /** Folder with the signatures in use (system-wide, otherwise own). @returns {string} */
  const dbDir = () => (systemDb && fs.existsSync(systemDb) ? systemDb : OWN_DB);
  /** Are signature files (.cvd/.cld) present? @returns {boolean} */
  const dbReady = () => { try { return fs.readdirSync(dbDir()).some((f) => /\.(cvd|cld)$/.test(f)); } catch { return false; } };
  /** Last confirmation "newest state" by the system-wide freshclam (modification time of the log). @returns {string|null} */
  const systemChecked = () => {
    try { return freshclamRunOk(fileEnd(FRESHCLAM_LOG, FRESHCLAM_LOG_TAIL_BYTES)) ? fs.statSync(FRESHCLAM_LOG).mtime.toISOString() : null; } catch { return null; }
  };
  /** Last successful check of the own signatures. @returns {string|null} */
  const ownChecked = () => markerTime(OWN_DB);

  // State of the signatures (cached, the query takes a second or two on Windows)
  /** @type {{ at: number, value: ScanInfo|null }} */
  let infoCache = { at: -Infinity, value: null };

  /**
   * Returns the state of Microsoft Defender (queried via PowerShell, asynchronous)
   * @returns {Promise<ScanInfo>} state of Microsoft Defender (queried via PowerShell, asynchronous)
   */
  async function defenderInfo() {
    let signatures = null, enabled = null;
    try {
      const result = await run(windowsPowershell(), ['-NoProfile', '-Command', DEFENDER_STATUS_COMMAND], STATUS_QUERY_TIMEOUT_MS);
      const status = JSON.parse(jsonBlock(result.out)); signatures = status.sig || null; enabled = status.AntivirusEnabled;
    } catch { /* state unknown – Defender then counts as ready, signature date missing */ }
    return { engine: 'Microsoft Defender', ready: enabled !== false, signatures, note: enabled === false ? 'Defender ist ausgeschaltet' : null };
  }

  /**
   * Returns the version and signature date according to "clam(d)scan --version".
   * @returns {Promise<{ ver: string|null, sig: string|null, daily: number|null }>} version, signature date and daily number from "clam(d)scan --version"
   */
  async function clamVersion() {
    const args = ['--version', ...(clamdscan ? [] : [`--database=${dbDir()}`])];
    const result = await run(clamdscan ? 'clamdscan' : 'clamscan', args, STATUS_QUERY_TIMEOUT_MS);
    // Output e.g. "ClamAV 1.0.7/27500/Mon Jan  6 09:30:00 2026": version / signature number / signature date
    const match = result.out.match(/ClamAV\s+([\d.]+)\/(\d+)\/(.+)$/m);
    if (!match) return { ver: null, sig: null, daily: null }; // program cannot be started or other output – version and state unknown
    const date = new Date(match[3].trim());
    return { ver: match[1], sig: Number.isNaN(date.getTime()) ? null : date.toISOString(), daily: Number(match[2]) };
  }

  /**
   * Returns the state of ClamAV.
   * @returns {Promise<ScanInfo>} state of ClamAV
   */
  async function clamInfo() {
    const { ver, sig, daily } = await clamVersion();
    const newest = daily && needed() ? await clamDailyPublished() : null; // asks ClamAV only while scans are needed (not on a fresh installation)
    return { engine: `ClamAV${ver ? ` ${ver}` : ''}`, ready: dbReady(), signatures: sig, note: dbReady() ? null : await missingNote(systemDb, needed),
      checked: clamDnsConfirmed(daily, newest) ? new Date().toISOString() : (systemDb ? systemChecked() : ownChecked()) };
  }

  /** State without a virus scanner. @returns {ScanInfo} without a virus scanner */
  const missingInfo = () => ({
    engine: null, ready: false, signatures: null,
    note: process.platform === 'win32' ? 'Microsoft Defender nicht gefunden' : 'ClamAV ist nicht installiert (apt install clamav)',
  });

  /**
   * State of the virus scanner while the first state is still being queried.
   * @returns {ScanInfo} while the first state is still being queried
   */
  const pendingInfo = () => ({ engine: defender ? 'Microsoft Defender' : null, ready: false, signatures: null, note: 'Stand wird ermittelt …' });
  /** @type {Promise<void>|null} running query of the state – never two at once */
  let refreshing = null;
  /** Re-query the state in the background and remember it. @returns {Promise<void>} */
  function refreshInfo() {
    if (!refreshing) {
      refreshing = (async () => {
        await tools;
        const value = defender ? await defenderInfo() : (clamscan || clamdscan) ? await clamInfo() : missingInfo();
        infoCache = { at: monoMs(), value };
      })().catch((e) => console.log('Virenscan: Stand nicht abfragbar –', errorText(e))).finally(() => { refreshing = null; });
    }
    return refreshing;
  }
  /**
   * State of the scanner – immediately from the cache (30 min, only 1 min while not ready). If it is stale,
   * it is re-queried in the background; the status page shows the previous state until then. Formerly the
   * query ran synchronously (PowerShell or clamscan, up to 15 s), and the server stood still for that long.
   * @returns {ScanInfo}
   */
  function info() {
    const value = infoCache.value;
    if (!value || monoMs() - infoCache.at >= (value.ready ? INFO_CACHE_READY_MS : INFO_CACHE_NOT_READY_MS)) refreshInfo();
    return value || pendingInfo();
  }
  /** State for the button: wait for the first query right after start, otherwise the page would only say "state being determined". @returns {Promise<ScanInfo>} */
  const firstInfo = async () => { if (!infoCache.value) await refreshInfo(); return info(); };
  // query once right after start so that More › Status already has a state on first opening
  setTimeout(() => { refreshInfo(); }, FIRST_INFO_DELAY_MS).unref();

  // Update signatures. Automatically only without system-wide freshclam and only when needed;
  // force = button on the status page → { ok, text }
  let updating = false;
  /** Last check of the system-wide freshclam (modification time of its log). @returns {string|null} ISO time */
  const lastSystemCheck = () => { try { return fs.statSync('/var/log/clamav/freshclam.log').mtime.toISOString(); } catch { return null; } };
  /** Load Defender signatures immediately (MpCmdRun -SignatureUpdate). @returns {Promise<{ ok: boolean, text: string }>} */
  async function updateDefender() {
    const result = await run(defender, ['-SignatureUpdate'], DEFENDER_UPDATE_TIMEOUT_MS);
    infoCache.at = -Infinity;
    return result.code === 0 ? { ok: true, text: 'Microsoft Defender: Signaturen aktualisiert' }
      : { ok: false, text: `Microsoft Defender: Aktualisierung fehlgeschlagen (${result.code}). Internetverbindung? Sonst Windows Update ausführen.` };
  }
  /**
   * Debian/Raspberry Pi: the service clamav-freshclam belongs to the system, Layerholm does not run as root – only report the state.
   * @returns {Promise<{ ok: boolean, text: string }>}
   */
  async function systemDbStatus() {
    const state = await serviceState('clamav-freshclam'), at = lastSystemCheck();
    return state === 'active'
      ? { ok: true, text: `Der Dienst clamav-freshclam hält die Signaturen aktuell (prüft stündlich)${at ? `, zuletzt ${new Date(at).toLocaleString('de-DE')}` : ''}.`
        + ' Sofort laden: sudo systemctl restart clamav-freshclam' }
      : { ok: false, text: `Der Dienst clamav-freshclam läuft nicht (${state ? state : 'Zustand unbekannt'}). Auf dem Server: sudo systemctl enable --now clamav-freshclam` };
  }
  /** Load own signatures into <DATA_DIR>/clamav with freshclam (Docker, Home Assistant add-on). @returns {Promise<{ ok: boolean, text: string }>} */
  async function updateOwnDb() {
    fs.mkdirSync(OWN_DB, { recursive: true });
    const result = await run('freshclam', [`--datadir=${OWN_DB}`, '--stdout', '--no-warnings', '--foreground'], FRESHCLAM_TIMEOUT_MS);
    infoCache.at = -Infinity;
    const last = result.out.trim().split('\n').pop();
    // freshclam: 0 = updated, 1 = already current, anything else = error
    if (result.code !== 0 && result.code !== FRESHCLAM_EXIT_UP_TO_DATE) {
      console.log('Virenscan: Signaturen-Update fehlgeschlagen –', last);
      return { ok: false, text: `ClamAV: Aktualisierung fehlgeschlagen: ${last}` };
    }
    fs.writeFileSync(path.join(OWN_DB, OWN_DB_MARKER), new Date().toISOString());
    const upToDate = /up.to.date|up-to-date/i.test(result.out) && !/updated/i.test(result.out.replace(/up.to.date/gi, ''));
    return { ok: true, text: upToDate ? 'ClamAV: Signaturen sind aktuell' : 'ClamAV: Signaturen aktualisiert' };
  }
  /**
   * Exactly one update runs at a time.
   * @param {() => Promise<{ ok: boolean, text: string }>} job
   * @returns {Promise<{ ok: boolean, text: string }>}
   */
  async function exclusive(job) {
    updating = true;
    try { return await job(); } finally { updating = false; }
  }
  /**
   * Update signatures – by itself, via the system service or not at all, depending on the scanner.
   * @param {boolean} [force] button on the status page (otherwise automatic run, only when needed)
   * @returns {Promise<{ ok: boolean, text: string }>} text empty if there was nothing to do automatically
   */
  async function update(force = false) {
    await tools; // first find out which programs exist
    if (updating) return { ok: false, text: 'Aktualisierung läuft …' };
    if (defender) {
      if (!force) return { ok: true, text: 'Windows aktualisiert Defender selbst' };
      return exclusive(updateDefender);
    }
    if (systemDb) {
      infoCache.at = -Infinity;
      return force ? systemDbStatus() : { ok: true, text: '' };
    }
    if (!freshclam) return { ok: false, text: (await firstInfo()).note || 'Kein Virenscanner vorhanden' };
    if (!force && !needed()) return { ok: true, text: '' };
    return exclusive(updateOwnDb);
  }
  // background update: errors are already in the result or log, the next run tries again
  setTimeout(() => update().catch((e) => console.log('Virenscan: Signaturen-Update fehlgeschlagen –', errorText(e))), FIRST_UPDATE_DELAY_MS).unref();
  setInterval(() => update().catch((e) => console.log('Virenscan: Signaturen-Update fehlgeschlagen –', errorText(e))), UPDATE_INTERVAL_MS).unref();

  /**
   * Check the file.
   * @param {string} file path of the file
   * @returns {Promise<{ state: string, detail: string }>} state: 'clean' | 'found' | 'error' | 'unchecked'
   */
  async function scan(file) {
    await tools;
    if (defender) {
      const result = await run(defender, ['-Scan', '-ScanType', DEFENDER_SCAN_TYPE_FILE, '-File', file, '-DisableRemediation']);
      return defenderVerdict(result.code, result.out);
    }
    if (clamdscan || clamscan) {
      if (!clamdscan && !dbReady()) {
        // load signatures in the background; an error there does not change the answer "unchecked"
        update().catch((e) => console.log('Virenscan: Signaturen-Update fehlgeschlagen –', errorText(e)));
        const why = systemDb ? await missingNote(systemDb, needed) : 'Signaturen noch nicht geladen';
        return { state: 'unchecked', detail: `ClamAV: ${why.replace(/ …$/, '')}. Prüfung später wiederholen` };
      }
      const result = clamdscan ? await run('clamdscan', ['--no-summary', '--fdpass', file])
        : await run('clamscan', ['--no-summary', `--database=${dbDir()}`, file]);
      if (result.code === 0) return { state: 'clean', detail: 'ClamAV: nichts gefunden' };
      if (result.code === CLAM_EXIT_FOUND) return { state: 'found', detail: `ClamAV: ${(result.out.match(/: (.+) FOUND/) || [])[1] || 'Bedrohung gefunden'}` };
      return { state: 'error', detail: `ClamAV: ${result.out.trim().split('\n').pop() || 'Prüfung fehlgeschlagen'}` };
    }
    return { state: 'unchecked', detail: info().note || 'kein Virenscanner vorhanden' };
  }
  return { scan, info, update };
}
