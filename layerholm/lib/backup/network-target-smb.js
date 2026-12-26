// Calling smbclient (Windows/NAS shares) – part of lib/backup/network-target.js.
// Credentials never go on the command line (every process could see it), but via a short-lived file per call.
// Paths are checked strictly because smbclient separates commands with ";" (a path must never yield a second command).
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';

export const SMB_TIMEOUT_MS = 120000;
export const SMB_SHORT_TIMEOUT_MS = 30000;
// fetching a large backup from the NAS may take a while (20 GB over a slow network)
export const SMB_LONG_TIMEOUT_MS = 12 * 3600000;
// full backup via standard input: if no byte advances for this long, the transfer counts as hung
const STDIN_STALL_MS = 5 * 60000;
const STALL_CHECK_MS = 30000;
// smbclient "ls": "  name   A   1234  Sun Nov 22 10:00:00 2026" (attribute may be missing, D = folder)
// Per line only the fixed part at the end (attribute, size, date); it only anchors directly after a character (lookbehind), the
// earliest match yields the shortest name. Linear – the earlier overall pattern with "^\s+(.+?)…\s+" ran cubic.
const LS_END = /(?<=\S)[ \t]+(?:([A-Z]+)[ \t]+)?(\d+)[ \t]+\w{3} \w{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4}[ \t]*$/;
/** longest line evaluated (smbclient writes name, attribute, size and date on one line) */
const LS_LINE_MAX = 1024;
// folder or file does not exist (yet) – not an error when listing, but "empty"
export const NOT_FOUND = ['NT_STATUS_OBJECT_PATH_NOT_FOUND', 'NT_STATUS_OBJECT_NAME_NOT_FOUND', 'NT_STATUS_NO_SUCH_FILE'];
// Characters that must never occur in a path for smbclient: ";" separates commands in -c (from "\\nas\x;del *" would become
// a second command), the double quote ends the quoting, newline and control characters likewise
export const UNSAFE_PATH_RE = /[;"\u0000-\u001f\u007f]/;
// length of the random part (bytes) in temporary names and credential files
const PART_ID_BYTES = 4;
const AUTH_ID_BYTES = 6;

/** Plain-language texts for the most common smbclient messages */
const SMB_TEXT = {
  NT_STATUS_LOGON_FAILURE: 'Anmeldung abgelehnt: Benutzer/Passwort prüfen',
  NT_STATUS_ACCESS_DENIED: 'Kein Schreibrecht auf der Freigabe',
  NT_STATUS_BAD_NETWORK_NAME: 'Freigabe nicht gefunden: Name prüfen',
  NT_STATUS_HOST_UNREACHABLE: 'Server nicht erreichbar',
  NT_STATUS_IO_TIMEOUT: 'Server antwortet nicht',
  NT_STATUS_CONNECTION_REFUSED: 'Server lehnt die Verbindung ab',
  NT_STATUS_OBJECT_PATH_NOT_FOUND: 'Ordner auf der Freigabe nicht gefunden',
  NT_STATUS_DISK_FULL: 'Freigabe ist voll',
  NT_STATUS_QUOTA_EXCEEDED: 'Speicherkontingent auf der Freigabe ist voll',
  NT_STATUS_ACCOUNT_LOCKED_OUT: 'Anmeldung abgelehnt: Das Konto ist gesperrt',
  NT_STATUS_ACCOUNT_DISABLED: 'Anmeldung abgelehnt: Das Konto ist deaktiviert',
  NT_STATUS_ACCOUNT_EXPIRED: 'Anmeldung abgelehnt: Das Konto ist abgelaufen',
  NT_STATUS_PASSWORD_EXPIRED: 'Anmeldung abgelehnt: Das Passwort ist abgelaufen',
  NT_STATUS_PASSWORD_MUST_CHANGE: 'Anmeldung abgelehnt: Das Passwort muss erst geändert werden',
  NT_STATUS_UNSUCCESSFUL: 'Server nicht erreichbar: Name oder Adresse prüfen',
  NT_STATUS_NETWORK_UNREACHABLE: 'Netzwerk nicht erreichbar',
  NT_STATUS_NETWORK_NAME_DELETED: 'Die Freigabe ist verschwunden (auf dem Server entfernt oder getrennt)',
  NT_STATUS_CONNECTION_DISCONNECTED: 'Die Verbindung zum Server ist abgebrochen',
  NT_STATUS_CONNECTION_RESET: 'Die Verbindung zum Server ist abgebrochen',
  NT_STATUS_MEDIA_WRITE_PROTECTED: 'Die Freigabe ist schreibgeschützt',
  NT_STATUS_SHARING_VIOLATION: 'Die Datei ist auf der Freigabe gerade in Benutzung',
  NT_STATUS_OBJECT_NAME_INVALID: 'Der Server lehnt den Datei- oder Ordnernamen ab',
};

/**
 * @typedef {object} UncPath
 * @property {string} server
 * @property {string} share  name of the share
 * @property {string[]} dir  subfolders, one by one
 */

/**
 * Split "\\server\share\folder" or "//server/share/folder" into its parts.
 * @param {string} t
 * @returns {UncPath | null} null if it is not a UNC path
 */
export function parseUnc(t) {
  const m = /^(?:\\\\|\/\/)([^\\/]+)[\\/]+([^\\/]+)((?:[\\/]+[^\\/]+)*)[\\/]*$/.exec(String(t || '').trim());
  if (!m) return null;
  const dir = m[3].split(/[\\/]+/).filter(Boolean);
  return { server: m[1], share: m[2], dir };
}

/**
 * Returns the temporary name on the target (upload first, then rename)
 * @param {string} name
 * @returns {string} temporary name on the target (upload first, then rename)
 */
export const partName = (name) => `.${name}.${crypto.randomBytes(PART_ID_BYTES).toString('hex')}.part`;
/** Mark in front of the random part: the old file set aside while a new one takes its place (hex digits, so every version sees a part file) */
const ASIDE_MARK = '01d';
/**
 * Returns the name under which the old file waits while it is replaced
 * @param {string} name
 * @returns {string} name on the target
 */
export const asideName = (name) => `.${name}.${ASIDE_MARK}${crypto.randomBytes(PART_ID_BYTES).toString('hex')}.part`;
/**
 * Is this the old content of a file whose replacement was cut off?
 * @param {string} entry name on the target
 * @param {string} name final name of the file
 * @returns {boolean}
 */
export const isAside = (entry, name) => entry.startsWith(`.${name}.${ASIDE_MARK}`)
  && entry.length === `.${name}.${ASIDE_MARK}.part`.length + PART_ID_BYTES * 2;
/**
 * Error "already exists" – nothing on the target is ever overwritten.
 * @param {string} name
 * @returns {Error & { code: string }} "already exists" – never overwrite
 */
export const existsError = (name) => Object.assign(new Error(`${name} gibt es schon, nicht überschrieben`), { code: 'EEXIST' });

/**
 * Quote for smbclient. Strict check in addition to the input validation: an older stored target
 * containing ";" would otherwise be run as a further command.
 * @param {string} s
 * @returns {string}
 * @throws {Error} on ; " or control characters
 */
export const quote = (s) => {
  if (UNSAFE_PATH_RE.test(String(s))) throw new Error('Pfad enthält nicht erlaubte Zeichen (; " oder Zeilenumbruch). Ziel neu eintragen');
  return `"${String(s)}"`;
};
/**
 * Entries from the output of smbclient ls (without "." and "..").
 * @param {string} out output of smbclient
 * @returns {import('./network-target.js').NetworkEntry[]} without "." and ".."
 */
export const parseLs = (out) => String(out).split('\n').map(lsLine)
  .filter((e) => e !== null && e.name !== '.' && e.name !== '..').map((e) => /** @type {import('./network-target.js').NetworkEntry} */ (e));
/** One line of smbclient ls: indented, name, optional attribute, size, date. @param {string} line @returns {import('./network-target.js').NetworkEntry|null} */
function lsLine(line) {
  const z = line.endsWith('\r') ? line.slice(0, -1) : line;
  if (z.length > LS_LINE_MAX || !/^[ \t]/.test(z)) return null;
  const m = LS_END.exec(z);
  const name = m ? z.slice(0, m.index).replace(/^[ \t]+/, '') : '';
  return m && name ? { name, dir: (m[1] || '').includes('D'), size: Number(m[2]) } : null;
}

/**
 * Errors from the smbclient output (null = fine)
 * @param {any} err error from execFile
 * @param {string} out stdout + stderr
 * @param {string} stderr
 * @returns {(Error & { code?: string }) | null}
 */
function smbError(err, out, stderr) {
  if (err && err.code === 'ENOENT') return new Error('smbclient fehlt im Container: Update mit install.sh einspielen (installiert es mit)');
  const nt = /NT_STATUS_[A-Z_]+/.exec(out);
  // NT_STATUS_OBJECT_NAME_COLLISION = folder already exists (on mkdir) → not an error
  if (nt && nt[0] !== 'NT_STATUS_OBJECT_NAME_COLLISION') return Object.assign(new Error(SMB_TEXT[nt[0]] || `smbclient meldet ${nt[0]}`), { code: nt[0] });
  return err ? plainError(err, stderr) : null;
}

/**
 * Error without an NT status: stopped by the time limit, or smbclient's own last line behind a German sentence.
 * The message of execFile is never passed on: it is the whole command line.
 * @param {any} err
 * @param {string} stderr
 * @returns {Error}
 */
function plainError(err, stderr) {
  if (err.name === 'AbortError') return err;
  if (err.killed) return new Error('Server antwortet nicht rechtzeitig, die Übertragung wurde abgebrochen');
  const own = stderr.trim().split('\n').pop();
  return new Error(`smbclient ist fehlgeschlagen (${own || (typeof err.code === 'number' ? `Code ${err.code}` : err.code || 'ohne Meldung')})`);
}

/**
 * Watchdog: if no byte goes to smbclient for 5 minutes (network gone, NAS hangs) or it does not exit after the end
 * of the data, the transfer counts as hung. Otherwise producer and caller would wait forever – and the
 * full backup (lib/backup/backup.js) would stay stuck permanently as "running".
 * @param {import('node:child_process').ChildProcess} child
 * @returns {{ failed: Promise<never>, stop: () => void }} failed is rejected with an error on stall
 */
function watchStall(child) {
  let lastBytes = -1, lastMove = monoMs(), timer;
  const failed = /** @type {Promise<never>} */ (new Promise((_, reject) => {
    timer = setInterval(() => {
      const bytes = /** @type {any} */ (child.stdin)?.bytesWritten ?? 0; // net.Socket: bytes handed to the process so far
      if (bytes !== lastBytes) { lastBytes = bytes; lastMove = monoMs(); return; }
      if (monoMs() - lastMove >= STDIN_STALL_MS) reject(new Error(`Übertragung hängt: seit ${Math.round(STDIN_STALL_MS / 60000)} Minuten kein Fortschritt, abgebrochen`));
    }, STALL_CHECK_MS);
    timer.unref();
  }));
  failed.catch(() => { /* evaluated by the caller; here only to avoid "unhandled" */ });
  return { failed, stop: () => clearInterval(timer) };
}

/** Delete the credentials file (it contains the password in plaintext). @param {string} auth @returns {void} */
function removeAuth(auth) {
  try { fs.unlinkSync(auth); } catch { /* already gone */ }
}

/**
 * Wait for a started smbclient to end, delete the credentials file, evaluate errors.
 * @param {import('node:child_process').ChildProcess} child
 * @param {string} auth credentials file
 * @returns {Promise<string>}
 */
function childResult(child, auth) {
  let stdout = '', stderr = '';
  child.stdout?.setEncoding('utf8').on('data', (d) => { stdout += d; }); // decoded as a stream: an umlaut split between two chunks stays whole
  child.stderr?.setEncoding('utf8').on('data', (d) => { stderr += d; });
  return new Promise((resolve, reject) => {
    child.once('error', (err) => { removeAuth(auth); reject(smbError(err, '', '') || err); });
    child.once('close', (code) => {
      removeAuth(auth);
      const e = smbError(code ? Object.assign(new Error(`smbclient beendet mit Code ${code}`), { code }) : null, `${stdout}\n${stderr}`, stderr);
      if (e) reject(e); else resolve(stdout);
    });
  });
}

/**
 * smbclient calls for a data folder (the short-lived credentials files live there).
 * @param {{ DATA_DIR: string }} deps
 * @returns {{ smb: (a: import('../core/types.js').NetworkAccess, cmds: string, timeout?: number) => Promise<string>,
 *   smbFromStdin: (a: import('../core/types.js').NetworkAccess, cmds: string, produce: (out: import('node:stream').Writable) => Promise<void>) => Promise<string> }}
 */
export function createSmbClient({ DATA_DIR }) {
  const SMB = process.env.SMBCLIENT || 'smbclient';
  const SMB_PRE = process.env.SMBCLIENT_SCRIPT ? [process.env.SMBCLIENT_SCRIPT] : []; // only for tests (stand-in via node)

  /**
   * Credentials file for this one call only – own file per call so the NAS copy and the receipt archive do not interfere
   * @param {import('../core/types.js').NetworkAccess} a
   * @returns {string} path
   */
  function writeAuth(a) {
    // a line break in user/password/domain would yield further lines in the credentials file
    if (/[\r\n]/.test(`${a.user || ''}${a.pass || ''}${a.domain || ''}`)) throw new Error('Zugangsdaten enthalten einen Zeilenumbruch');
    const file = path.join(DATA_DIR, `.smb-auth-${crypto.randomBytes(AUTH_ID_BYTES).toString('hex')}`);
    fs.writeFileSync(file, `username = ${a.user || 'guest'}\npassword = ${a.pass || ''}\n${a.domain ? `domain = ${a.domain}\n` : ''}`, { mode: 0o600 });
    return file;
  }
  /**
   * Command line for smbclient: share, credentials file, SMB3, commands.
   * @param {UncPath} u share
   * @param {string} auth credentials file
   * @param {string} cmds
   * @returns {string[]}
   */
  const smbArgs = (u, auth, cmds) => [...SMB_PRE, `//${u.server}/${u.share}`, '-A', auth, '-m', 'SMB3', '-c', cmds];
  /**
   * Run commands on the share.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string} cmds smbclient commands, separated by ";"
   * @param {number} [timeout]
   * @param {AbortSignal} [signal] aborts smbclient (e.g. fetch larger than announced)
   * @returns {Promise<string>} output
   */
  function smb(a, cmds, timeout = SMB_TIMEOUT_MS, signal = undefined) {
    const u = /** @type {UncPath} */ (parseUnc(a.target));
    const auth = writeAuth(a);
    const args = smbArgs(u, auth, cmds);
    return new Promise((resolve, reject) => {
      execFile(SMB, args, { timeout, signal, env: { ...process.env, HOME: DATA_DIR } }, (err, stdout, stderr) => {
        removeAuth(auth);
        const out = `${stdout || ''}\n${stderr || ''}`;
        const e = smbError(err, out, stderr || '');
        if (e) reject(e); else resolve(out);
      });
    });
  }
  /**
   * Start smbclient and let produce write into its standard input; errors as in smb().
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string} cmds
   * @param {(out: import('node:stream').Writable) => Promise<void>} produce
   * @returns {Promise<string>} output
   */
  async function smbFromStdin(a, cmds, produce) {
    const u = /** @type {UncPath} */ (parseUnc(a.target));
    const auth = writeAuth(a);
    const child = spawn(SMB, smbArgs(u, auth, cmds), { env: { ...process.env, HOME: DATA_DIR } });
    const result = childResult(child, auth);
    child.stdin.on('error', () => { /* smbclient aborted – the reason comes via result */ });
    const watch = watchStall(child);
    // A hung or prematurely ended smbclient accepts nothing anymore – then produce would wait forever for "drain".
    // Therefore race against the watchdog and against an error from smbclient.
    const failedEarly = result.then(() => new Promise(() => { /* success only counts after produce */ }));
    try {
      await Promise.race([produce(child.stdin), watch.failed, failedEarly]);
      child.stdin.end();
      return await Promise.race([result, watch.failed]);
    } catch (e) { child.kill('SIGKILL'); await result.catch(() => {}); throw e; } finally { watch.stop(); } // only wait for the end – e is what gets reported
  }
  return { smb, smbFromStdin };
}
/** Temporary files of own backups (see partName), as left behind by an abort in the middle of an upload */
const OWN_PART_RE = new RegExp(`^\\.layerholm-[^/\\\\]*\\.[0-9a-f]{${PART_ID_BYTES * 2}}\\.part$`);
/**
 * Leftover temporary files of own backups on the target: if a NAS copy or full backup aborts
 * (restart, update, crash), the half file otherwise stays forever and counts in no disk usage display (BT9-02).
 * Only call when the own run is finished – no running copies exist in the same folder then.
 * @param {string[]} names file names in the target folder
 * @returns {string[]}
 */
export const oldPartFiles = (names) => names.filter((n) => OWN_PART_RE.test(n));
