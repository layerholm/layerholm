// Windows: sign-in to a share \\server\share with the stored credentials (audit run 8, BT8-04). On Windows,
// Node writes to shares directly like a folder – but the service runs as LocalService and signs in anonymously on the network;
// user and password from the UI were not used anywhere so far. Now the app signs in before the first access
// via the Windows function WNetAddConnection2 (without a drive letter).
// Windows keeps the connection per logon session, not per process: under LocalService all LocalService services share
// one session, and it survives a restart of the service (seen on the Windows test machine on 02.12.). An old connection with different
// credentials (password changed on the NAS, share re-created) therefore gave error 1219 until the Windows restart – now
// the script drops the old connection in that case and signs in once more.
// The password goes to PowerShell via standard input – never on the command line (process list) and never into a file.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { windowsPowershell } from '../util/util.js';
import { parseUnc } from './network-target-smb.js';

/** how long the sign-in may take (server unreachable: Windows otherwise waits very long) */
const LOGIN_TIMEOUT_MS = 30000;
/** Windows error codes of WNetAddConnection2 (as text) → understandable message
 * @type {Record<string, string>} */
const ERROR = {
  '5': 'Zugriff verweigert. Benutzer oder Passwort stimmt nicht', '86': 'Passwort stimmt nicht', '1326': 'Benutzer oder Passwort stimmt nicht',
  '53': 'Server nicht gefunden', '67': 'Freigabe nicht gefunden',
  '1219': 'Windows ist mit diesem Server schon unter einem anderen Benutzer verbunden (z. B. über eine andere Freigabe desselben Servers). '
    + 'Dieselben Zugangsdaten verwenden oder Windows neu starten',
};

// C# helper for WNetAddConnection2 (mpr.dll); the script reads { remote, user, pass } as JSON from standard input.
// 1219 = already connected with different credentials: drop the old connection to exactly this share, try once more.
const SCRIPT = `$ErrorActionPreference = 'Stop'
$e = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class LayerholmShare {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class Target { public int Scope = 0; public int Type = 1; public int DisplayType = 0; public int Usage = 0;
    public string LocalName = null; public string RemoteName; public string Comment = null; public string Provider = null; }
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetAddConnection2(Target target, string pw, string user, int flags);
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetCancelConnection2(string name, int flags, bool force);
  public static int Connect(string remote, string user, string pw) {
    int r = WNetAddConnection2(new Target { RemoteName = remote }, pw, user, 0);
    if (r != 1219) return r;
    WNetCancelConnection2(remote, 0, true);
    return WNetAddConnection2(new Target { RemoteName = remote }, pw, user, 0);
  }
}
'@
[LayerholmShare]::Connect($e.remote, $e.user, $e.pass)`;

/** @type {Set<string>} shares already signed in to, with credentials (checksum of the password) – new credentials = sign in again */
const loggedIn = new Set();

/**
 * Sign in before accessing \\server\share – on Windows only, only with a stored user, once per share.
 * Throws with an understandable message if Windows rejects the sign-in.
 * @param {import('../core/types.js').NetworkAccess} a target and credentials
 * @param {{ platform?: string, run?: (input: string) => string }} [test] for tests only: replace platform and call
 * @returns {void}
 */
export function shareLogin(a, test = {}) {
  const unc = parseUnc(a.target);
  if ((test.platform || process.platform) !== 'win32' || !unc || !String(a.user || '').trim()) return;
  const remote = `\\\\${unc.server}\\${unc.share}`, user = a.domain ? `${a.domain}\\${a.user}` : a.user;
  // password only as a checksum in the key: changed password → sign in again (instead of trusting the old connection)
  const key = `${remote.toLowerCase()}|${user.toLowerCase()}|${createHash('sha256').update(String(a.pass || '')).digest('hex')}`;
  if (loggedIn.has(key)) return;
  const code = String((test.run || powershellRun)(JSON.stringify({ remote, user, pass: String(a.pass || '') }))).trim();
  if (code !== '0') throw new Error(`Anmeldung an ${remote} als „${user}“ fehlgeschlagen: ${ERROR[code] || `Windows-Fehler ${code}`}`);
  loggedIn.add(key);
}

/**
 * Run the sign-in script with Windows PowerShell; credentials only via standard input.
 * @param {string} input JSON with remote, user, pass
 * @returns {string} output (error code of WNetAddConnection2)
 */
function powershellRun(input) {
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
  return execFileSync(windowsPowershell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { input: input, encoding: 'utf8', timeout: LOGIN_TIMEOUT_MS, windowsHide: true });
}

/** For tests only: forget remembered sign-ins. @returns {void} */
export function releasesForgotten() {
  loggedIn.clear();
}
