// Remember the certificate of the Bambu printers (Trust On First Use, owner decision 30.11.). The printers have their own certificate that
// cannot be verified publicly, so checking against a certificate authority is not possible. With no check at all, another device in the
// home network (ARP spoofing) could pose as the printer and receive the access code. Therefore: on the first connect,
// remember the SHA-256 fingerprint per printer address, learned only on the MQTT connect (which happens first during setup); FTPS and
// camera must show the same fingerprint (Bambu uses one device certificate for all services). A device that only later
// (before the first print job or camera image) inserts itself cannot teach its own certificate this way. If the fingerprint
// does not match, the connection is dropped BEFORE the access code is sent.
// Learned anew when the IP, serial number or access code of the printer change in the settings (printer swapped or
// reset, which gives a new code anyway), lib/printers/printer-connections.js.
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';

const FILE = 'printer-certificates.json';
/** Old names of this file and of its key, from layerholm/legacy/aliases-p6.tsv (kinds file and wire-key) */
const ALIASES = legacyAliases(fileURLToPath(new URL('../../legacy/', import.meta.url)));
/**
 * Old name that the table gives to a new one (the new name itself when the table has no line for it).
 * @param {string} kind kind of the line in the table
 * @param {string} name new name
 * @param {string} [scope] prefix of the old name in the table (the part before the colon)
 * @returns {string}
 */
function oldNameOf(kind, name, scope = '') {
  const line = ALIASES.find((a) => a.kind === kind && a.name === name && (!scope || a.old.startsWith(`${scope}:`)));
  return line ? line.old.slice(scope ? scope.length + 1 : 0) : name;
}
/** Name before 16.12.2026 (E2-Rest); data-names.js renames the file at start, this is the fallback when only the old one exists */
const OLD_FILE = oldNameOf('file', FILE);
/** Name of the copy next to the old file */
const OLD_FILE_BEFORE = oldNameOf('file', `${FILE}.before`);
/** Key of the port of the first connect in the entries of an old file */
const OLD_PORT_KEY = oldNameOf('wire-key', 'learn_port', 'printer-certificates');
/** MQTT port of the Bambu printers (preferred for old files) */
const MQTT_PORT = 8883;
/** at most this many remembered addresses (protection against unbounded growth) */
const ENTRIES_MAX = 256;
export const CERTIFICATE_ERROR = 'Das Zertifikat des Druckers stimmt nicht mit dem gemerkten überein. Aus Sicherheitsgründen getrennt, '
  + 'der Zugangscode wurde nicht gesendet. Nichts am Drucker geändert? Dann NICHT neu einrichten: Möglicherweise gibt sich ein anderes '
  + 'Gerät im Netz als Drucker aus. Nur wenn der Drucker getauscht oder zurückgesetzt wurde: in den Einstellungen beim Drucker den neuen '
  + 'Zugangscode eintragen.';
export const CERTIFICATE_BROKEN = 'Die Liste der gemerkten Drucker-Zertifikate ist beschädigt. Aus Sicherheitsgründen verbindet die App nicht. '
  + 'Speichere die Druckereinstellungen einmal, dann werden die Zertifikate neu gelernt.';

export const CERTIFICATE_UNKNOWN = 'Das Zertifikat des Druckers ist noch nicht bekannt. Die App lernt es beim Verbinden mit dem Drucker. '
  + 'Warte, bis der Drucker als verbunden angezeigt wird, und versuche es dann erneut.';

/** @type {string|null} data folder (server.js); without it (unit tests) in memory only */
let folder = null;
/** @typedef {{ fp: string, at: string, learn_port: number }} RememberedCertificate */
/** @type {Map<string, RememberedCertificate>|null} address (lowercase) -> fingerprint */
let storage = null;
/** file exists, but neither it nor the previous version is readable: learn nothing, do not connect (locked when in doubt) */
let broken = false;
/** @type {((text: string) => void)|null} report a security event (server.js: log and notification) */
let reporter = null;
/** last reported per address (one report per hour, otherwise every connection attempt would produce one) */
const reported = new Map();
const REPORT_GAP_MS = 60 * 60 * 1000;

/** Where deviations are reported to (event log, notification). @param {(text: string) => void} fn @returns {void} */
export function certificateReporterSet(fn) { reporter = fn; reported.clear(); }

/**
 * Report a security event, at most once per hour per address and kind.
 * @param {string} host address and kind ("192.168.1.5|mismatch")
 * @param {string} text
 * @returns {void}
 */
function report(host, text) {
  console.error(text);
  const now = monoMs();
  if (now - (reported.get(host) ?? -Infinity) < REPORT_GAP_MS) return;
  reported.set(host, now);
  try { reporter?.(text); } catch (e) { console.error('Zertifikat melden:', /** @type {Error} */ (e).message); }
}

/** Set the data folder for the remembered fingerprints (at startup). @param {string|null} dir @returns {void} */
export function certificateFolderSet(dir) { folder = dir; storage = null; broken = false; stamp = null; }

/** Is the list damaged (then the next save of the printer settings starts it afresh)? @returns {boolean} */
export function certificateListBroken() { remembered(); return broken; }

/**
 * Take over one entry of the file. Older files had one entry per "address:port"; this becomes one per address,
 * the one with the MQTT port (8883) takes precedence.
 * @param {Map<string, RememberedCertificate>} m
 * @param {string} k
 * @param {any} v
 * @returns {void}
 */
function entryRead(m, k, v) {
  if (!v || typeof v.fp !== 'string') return;
  const learned = typeof v.learn_port === 'number' ? v.learn_port : v[OLD_PORT_KEY]; // an old file carries the old key
  if (typeof learned === 'number') { m.set(k, { fp: v.fp, at: String(v.at || ''), learn_port: learned }); return; }
  const i = k.lastIndexOf(':'), port = Number(k.slice(i + 1)), host = k.slice(0, i);
  if (i <= 0 || !Number.isInteger(port)) return;
  const old = m.get(host);
  if (!old || (port === MQTT_PORT && old.learn_port !== MQTT_PORT)) m.set(host, { fp: v.fp, at: String(v.at || ''), learn_port: port });
}

/**
 * Read one version of the file.
 * @param {string} file
 * @returns {Record<string, any>|null} null = missing; throws if present but unreadable
 */
function fileRead(file) {
  if (!fs.existsSync(file)) return null;
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('kein Objekt');
  return j;
}

// Re-read on change (concept 01.12.): if the file is changed from outside (size, modification time, file number), it is re-read on the
// next access, before that only at startup (the full test certificate-relearn needed server restarts for this).
// Security (TOFU stays): only someone with write access to the server's data folder can write the file, and that person has the
// database, access codes and sessions anyway, so this is no new path. A device on the network cannot write it: the app itself
// writes only when learning (MQTT, address still unknown) and when forgetting (printer settings saved); re-reading changes
// nothing about that. It never learns, it only takes over what is in the file, like a restart. Stricter than a restart:
// if the changed file is unreadable (e.g. half written) or gone, the previous list stays, including the "broken" state,
// so there is never an empty list that could learn a foreign certificate; "broken" only ends with a readable file.
/** @type {string|null} size, modification time and file number at the last read/write */
let stamp = null;

/** Marker of the file; null = missing or unreadable (then everything stays as it is). @param {string} file @returns {string|null} */
function fileStamp(file) {
  try { const st = fs.statSync(file); return `${st.size}|${st.mtimeMs}|${st.ino}`; } catch { return null; }
}

/**
 * File changed from outside? Then re-read; only a readable version replaces the list in memory (otherwise it stays).
 * @returns {void}
 */
function changeAdopt() {
  if (!folder || !storage) return;
  const file = path.join(folder, FILE), fresh = fileStamp(file);
  if (!fresh || fresh === stamp) return;
  stamp = fresh;
  let j = null;
  try { j = fileRead(file); } catch { console.error('Drucker-Zertifikate: geänderte Liste unlesbar, bisherige Liste bleibt'); return; }
  const m = new Map();
  for (const [k, v] of Object.entries(j || {})) entryRead(m, k, v);
  storage = m;
  broken = false;
  console.log('Drucker-Zertifikate: geänderte Liste neu eingelesen');
}

/**
 * Remembered fingerprints (read on first access, afterwards again when the file changes, see above). If the file is missing: learn
 * anew. If it is unreadable: take the previous version; if that is unreadable too: "broken", then nothing is learned or connected
 * until the printer settings are saved.
 * @returns {Map<string, RememberedCertificate>}
 */
function remembered() {
  changeAdopt();
  if (storage) return storage;
  storage = new Map();
  if (!folder) return storage;
  const file = path.join(folder, FILE);
  stamp = fileStamp(file);
  let j = null;
  try { j = fileRead(file) ?? fileRead(path.join(folder, OLD_FILE)); } catch {
    try { j = fileRead(`${file}.before`) ?? fileRead(path.join(folder, OLD_FILE_BEFORE)); } catch { j = null; }
    if (!j) { broken = true; console.error('Drucker-Zertifikate: Liste beschädigt. Es wird nicht verbunden'); }
  }
  for (const [k, v] of Object.entries(j || {})) entryRead(storage, k, v);
  return storage;
}

/** Write the remembered fingerprints (atomically, the previous version stays as ".before"). @returns {void} */
function write() {
  if (!folder) return;
  const file = path.join(folder, FILE), tmp = `${file}.tmp`, old = path.join(folder, OLD_FILE);
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(remembered()))); // before the move below: remembered() must not re-read the old file
  if (!fs.existsSync(file) && fs.existsSync(old)) fs.renameSync(old, file); // only the old name exists: it moves, no second list stays behind
  if (fs.existsSync(file) && !broken) fs.copyFileSync(file, `${file}.before`);
  fs.renameSync(tmp, file);
  stamp = fileStamp(file); // own version: do not re-read it as a change from outside
  broken = false;
}

/**
 * Fingerprint remembered for an address (lib/printers/printer-relocate.js compares it with the device at a new address).
 * @param {string} host
 * @returns {string|null} null = none learned or the list is damaged
 */
export function certificatePinned(host) {
  const known = remembered().get(String(host).toLowerCase());
  return broken ? null : known?.fp ?? null;
}

/**
 * The same printer has a new address (proven by its certificate): the remembered fingerprint moves along, nothing is learned anew.
 * @param {string} from old address
 * @param {string} to new address
 * @returns {void}
 */
export function certificateMoved(from, to) {
  const m = remembered(), known = m.get(String(from).toLowerCase());
  if (!known || broken) return;
  m.delete(String(from).toLowerCase());
  m.set(String(to).toLowerCase(), known);
  try { write(); } catch (e) { console.error('Drucker-Zertifikat mitnehmen:', /** @type {Error} */ (e).message); }
}

/**
 * Check the certificate of a freshly built TLS connection: compare it with the remembered fingerprint of the address; if none is
 * remembered yet, remember it only when learning (MQTT); FTPS and camera never learn on their own.
 * @param {import('node:tls').TLSSocket} sock after "secureConnect"
 * @param {string} host address of the printer
 * @param {number} port
 * @param {boolean} [learn] true only for the MQTT connection
 * @returns {boolean} false = certificate differs from the remembered one or none learned yet (do not use the connection)
 */
export function certificateCheck(sock, host, port, learn = false) {
  const fp = sock.getPeerCertificate()?.fingerprint256;
  if (!fp) return false;
  const k = String(host).toLowerCase(), m = remembered(), old = m.get(k);
  if (broken) { report(`${k}|broken`, `Drucker ${k}:${port}: Liste der Drucker-Zertifikate beschädigt, nicht verbunden`); return false; }
  if (old && old.fp !== fp) {
    report(`${k}|mismatch`, `Drucker ${k}:${port}: Zertifikat weicht vom gemerkten ab, getrennt. Zugangscode nicht gesendet (möglicherweise ein fremdes Gerät im Netz)`);
    return false;
  }
  if (old) return true;
  if (!learn) { console.error(`Drucker ${k}:${port}: noch kein Zertifikat gemerkt. Erst muss die Druckerverbindung (MQTT) stehen`); return false; }
  if (m.size >= ENTRIES_MAX) m.delete(m.keys().next().value);
  m.set(k, { fp, at: new Date().toISOString(), learn_port: port });
  try { write(); } catch (e) { console.error('Drucker-Zertifikat merken:', /** @type {Error} */ (e).message); }
  console.log(`Drucker-Zertifikat ${k} gemerkt`);
  return true;
}

/**
 * Check after "secureConnect" and only then continue; on a mismatch end the connection with an error.
 * @param {import('node:tls').TLSSocket} sock
 * @param {string} host address and kind ("192.168.1.5|mismatch")
 * @param {number} port
 * @param {() => void} on e.g. send the login
 * @param {boolean} [learn] true only for the MQTT connection (see certificateCheck)
 * @returns {void}
 */
export function toCheck(sock, host, port, on, learn = false) {
  sock.once('secureConnect', () => {
    if (certificateCheck(sock, host, port, learn)) return on();
    sock.destroy(new Error(certificateErrorText(host)));
  });
}

/**
 * Error text if the check failed: a different certificate or no remembered certificate at all.
 * @param {string} host address and kind ("192.168.1.5|mismatch")
 * @returns {string}
 */
export const certificateErrorText = (host) => (certificateListBroken() ? CERTIFICATE_BROKEN
  : remembered().has(String(host).toLowerCase()) ? CERTIFICATE_ERROR : CERTIFICATE_UNKNOWN);

/**
 * Forget the remembered certificates of an address (printer swapped/reset: IP, serial number or code changed).
 * @param {string|null|undefined} host
 * @returns {void}
 */
export function certificateForgotten(host) {
  if (!host) return;
  // damaged list: create afresh when the printer settings are saved (the printers learn anew on connecting)
  if (!remembered().delete(String(host).toLowerCase()) && !broken) return;
  try { write(); } catch (e) { console.error('Drucker-Zertifikat vergessen:', /** @type {Error} */ (e).message); }
}

