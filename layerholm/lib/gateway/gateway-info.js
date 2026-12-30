// Disclosure under Art. 15 GDPR, part of the guest gateway (M7): when the disclosure is made, the app fetches the gateway part of the guest
// (GET /sync/info/<account_id> over the signed port) and attaches it to the disclosure of the app. If the gateway cannot be reached,
// a note stands in the disclosure, the case is noted (table gateway_inquiry_open, only number and time, no name) and
// as soon as the gateway answers again, the app writes to the event log: download the disclosure again, now complete.
// Entry point: createGatewayInfo({ db, gateway, featOn, log }) → { retrieve, catchUp, open }. States: retrieved | unreachable | not_present | off.

import { foreignText } from './gateway-client.js';
import { backupSpan, BACKUP_MONTHS_DEFAULT } from '../guests/guest-data.js';
import { cutText } from '../../shared/cut-text.js';

const TEXT_MAX = 2000;
const LINES_MAX = 5000;
const PLAIN_DEPTH = 3;
const PLAIN_LINES = 50;
const PLAIN_KEY = 20;
const KEY_FORM = /^[a-z_]{1,40}$/;
/** Note of the app in the gateway part (the text of the gateway is not taken over) */
const GATEWAY_HINT = 'Dein Passwort selbst (der Gast-Zugang kennt nur einen Prüfwert davon), der Schlüssel der Zwei-Faktor-Anmeldung, die Ersatzcodes und die Sitzungsschlüssel '
  + 'werden nicht ausgegeben; Datei- und Foto-Bytes auch nicht. '
  + 'Fehlgeschlagene Anmeldungen stehen nur als Zahl da, ohne Adresse. Die App übernimmt nur die bekannten Felder des Gast-Zugangs, unbekannte Angaben werden verworfen.';
/** Fields of the top level that the app takes from the answer of the gateway */
const TOP_LEVEL_FIELDS = ['account', 'invitations', 'sessions', 'wishes', 'loose_files', 'loose_photos', 'login_log', 'failed_attempts_counted', 'open_events', 'notice'];
/** Fields with a time in Unix seconds: for the disclosure as date with time (ISO, UTC) */
const TIME_FIELDS = new Set(['account_created_at', 'last_login', 'expires_at', 'valid_until', 'account_expires_at', 'used_at', 'created_at', 'last_seen', 'generated_at',
  'picked_up_at', 'ready_for_pickup_at', 'changed_at', 'time']);
/** From this value a time counts as milliseconds (seconds stay below it until the year 5138) */
const MS_FROM = 1e11;
/** Milliseconds per second */
const MS_PER_SEC = 1000;
/** Fields of the lists of the gateway part (everything else is dropped) */
const ACCOUNT = ['name', 'status', 'account_created_at', 'last_login', 'expires_at', 'permanent', 'has_strong_password', 'two_factor', 'recovery_codes'];
const INVITATION = ['name', 'valid_until', 'account_expires_at', 'active', 'permanent', 'used_at'];
const SESSION = ['created_at', 'last_seen', 'valid_until', 'outside', 'mfa'];
const FILE = ['name', 'kind', 'size_bytes', 'scan_status', 'app_status', 'generated_at', 'picked_up_at'];
const IMAGE = ['mime_type', 'size_bytes', 'width_px', 'height_px', 'on', 'generated_at'];
const WISH = ['ref', 'title', 'link', 'material', 'note', 'purpose', 'wanted_by', 'state', 'quantity', 'parts_done', 'parts_total', 'pickup_hint', 'ready_for_pickup_at',
  'reject_reason', 'account_created_at', 'changed_at'];

/**
 * A simple value: text without control characters and shortened, finite number, boolean or null.
 * @param {unknown} v
 * @returns {string|number|boolean|null}
 */
function simple(v) {
  if (typeof v === 'string') return foreignText(v, TEXT_MAX, true);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return typeof v === 'boolean' ? v : null;
}

/**
 * Reduce a free entry (answers, suggestion) to simple values in limited depth and quantity.
 * @param {unknown} v
 * @param {number} [depth]
 * @returns {unknown}
 */
function plain(v, depth = 0) {
  if (Array.isArray(v)) return depth < PLAIN_DEPTH ? v.slice(0, PLAIN_LINES).map((x) => plain(x, depth + 1)) : null;
  if (v && typeof v === 'object') {
    if (depth >= PLAIN_DEPTH) return null;
    return Object.fromEntries(Object.entries(v).filter(([k]) => KEY_FORM.test(k)).slice(0, PLAIN_KEY).map(([k, x]) => [k, plain(x, depth + 1)]));
  }
  return simple(v);
}

/**
 * Time as ISO text if the value is a Unix time (seconds, milliseconds for very large values); otherwise unchanged.
 * @param {string} name Feldname
 * @param {string|number|boolean|null} value
 * @returns {string|number|boolean|null}
 */
function timeReadable(name, value) {
  if (!TIME_FIELDS.has(name) || typeof value !== 'number' || !(value > 0)) return value;
  const ms = value >= MS_FROM ? value : value * MS_PER_SEC;
  return Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : value;
}

/**
 * Only the named fields, each as a simple value.
 * @param {unknown} o
 * @param {string[]} fields
 * @returns {Record<string, string|number|boolean|null>}
 */
const fieldsFrom = (o, fields) => Object.fromEntries(fields.map((f) => [f, timeReadable(f, simple(o && typeof o === 'object' ? /** @type {any} */ (o)[f] : null))]));

/**
 * Rows of a list with fixed fields; no list gives an empty one.
 * @param {unknown} list
 * @param {string[]} fields
 * @returns {Array<Record<string, string|number|boolean|null>>}
 */
const linesFrom = (list, fields) => (Array.isArray(list) ? list.slice(0, LINES_MAX).map((z) => fieldsFrom(z, fields)) : []);

/**
 * Invitation rows. "active" means the link still works: a used or expired one does not, also with a gateway that still says yes.
 * @param {unknown} list
 * @returns {Array<Record<string, string|number|boolean|null>>}
 */
function invitationsFrom(list) {
  return linesFrom(list, INVITATION).map((z) => {
    const over = z.used_at !== null || (typeof z.valid_until === 'string' && Date.parse(z.valid_until) <= Date.now());
    return over && z.active !== null ? { ...z, active: false } : z;
  });
}

/**
 * Wish from the gateway part with its sub lists.
 * @param {any} w
 * @returns {Record<string, unknown>}
 */
function wishFrom(w) {
  const t = w && typeof w === 'object' && w.appointment && typeof w.appointment === 'object' ? fieldsFrom(w.appointment, ['day', 'time', 'sender', 'state']) : null;
  return { ...fieldsFrom(w, WISH), colors: linesFrom(w?.colors, ['name', 'hex']), catalog_answers: plain(w?.catalog_answers), suggestion: plain(w?.suggestion), appointment: t,
    messages: linesFrom(w?.messages, ['sender', 'text', 'created_at']), files: linesFrom(w?.files, FILE), photos: linesFrom(w?.photos, IMAGE),
    ...(Array.isArray(w?.parts_list) ? { parts_list: linesFrom(w.parts_list, ['quantity', 'material', 'color_name', 'color_code', 'printed']) } : {}),
    finished_print_photo: w?.finished_print_photo ? fieldsFrom(w.finished_print_photo, ['mime_type', 'size_bytes', 'generated_at']) : null };
}

/**
 * Sentence for the note when the gateway sent entries the app does not know (a11b-4).
 * @param {Record<string, unknown>} a answer of the gateway
 * @returns {string} empty or a sentence with a leading space
 */
function unknownText(a) {
  const n = Object.keys(a).filter((k) => !TOP_LEVEL_FIELDS.includes(k)).length;
  return n ? ` Der Gast-Zugang hat ${n} Angabe${n === 1 ? '' : 'n'} mitgeschickt, die die App nicht kennt und nicht übernommen hat.` : '';
}

/**
 * Check the information of the gateway against a fixed schema (a11b-4): only known fields with simple values, texts without control characters,
 * limited quantities, the note is the one of the app.
 * A taken-over gateway so cannot write foreign data, fields or sentences into the disclosure that the owner passes on.
 * @param {unknown} raw answer of /sync/info
 * @returns {Record<string, unknown>}
 */
export function infoCheck(raw) {
  const a = /** @type {any} */ (raw && typeof raw === 'object' ? raw : {});
  return { account: a.account && typeof a.account === 'object' ? fieldsFrom(a.account, ACCOUNT) : null, invitations: invitationsFrom(a.invitations),
    sessions: linesFrom(a.sessions, SESSION), wishes: Array.isArray(a.wishes) ? a.wishes.slice(0, LINES_MAX).map(wishFrom) : [],
    loose_files: linesFrom(a.loose_files, FILE), loose_photos: linesFrom(a.loose_photos, IMAGE), login_log: linesFrom(a.login_log, ['time', 'kind', 'address']),
    failed_attempts_counted: Number.isSafeInteger(a.failed_attempts_counted) ? a.failed_attempts_counted : 0,
    open_events: Number.isSafeInteger(a.open_events) ? a.open_events : 0, notice: GATEWAY_HINT + unknownText(a) };
}

/** Note in the disclosure when the gateway does not answer */
const NOT_REACHABLE = 'Der Gast-Zugang war bei dieser Auskunft nicht erreichbar. Der Teil des Gast-Zugangs (Konto, Wünsche, Nachrichten, Dateien, Anmeldeprotokoll) '
  + 'fehlt noch und wird ergänzt, sobald er wieder antwortet: Auskunft dann erneut herunterladen.';

/**
 * Where does which kind of data lie? Key = kind of data in the disclosure, value = places.
 * @param {boolean} inGateway
 * @param {number} [backupMonths] months of the backup tiers
 * @returns {Record<string, string[]>}
 */
export function placesFrom(inGateway, backupMonths = BACKUP_MONTHS_DEFAULT) {
  const both = inGateway ? ['App', 'Gast-Zugang'] : ['App'];
  const span = backupSpan(backupMonths);
  return {
    account: both, invitation: both, wishes: both, messages: both, files: both, photos: both,
    sessions: inGateway ? ['Gast-Zugang'] : ['App'], login_log: inGateway ? ['Gast-Zugang'] : [],
    backups: [`App (Sicherungen, auch auf dem NAS: ${span.regular[0].toLowerCase()}${span.regular.slice(1)}; ${span.copies})`],
    logs: inGateway ? ['App (90 Tage)', 'Gast-Zugang (Journal des Rechners, gekürzte Adresse und Kontonummer)'] : ['App (90 Tage)'],
    deletion_list: ['App (nur Nummer und Prüfwert des Namens; ein Zurückspielen einer Sicherung holt gelöschte Gäste nicht zurück)'],
    ...(inGateway ? { intermediate_services: ['Bei Zugang von außen: Reverse-Proxy beim Betreiber (Internetadresse), DynDNS-Anbieter (öffentliche Adresse der Werkstatt), '
      + 'Zertifizierungsstelle (Name der Adresse)'] } : {}),
    events: inGateway ? ['Gast-Zugang (30 Tage, ohne Namen)', 'App (Kapsel mit Name, bis zur Löschung)'] : ['App'],
    passwords_and_keys: inGateway ? ['App (Prüfwert)', 'Gast-Zugang (Prüfwert)', 'Gast-Zugang (verschlüsselte Kapsel der App)'] : ['App (Prüfwert)'],
  };
}

/**
 * Fetch the disclosure for the part of the guest gateway; the cases reserve and catchUp.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ({ connection: { accounts: () => Array<{ account_id: string, ext_id: number }>, client: { info: (id: string) => Promise<any> } } }|null)} deps.gateway
 * @param {(k: string) => boolean} deps.featOn
 * @param {(m: string) => void} [deps.log]
 * @param {() => string} [deps.now] ISO time
 * @param {() => number} [deps.months] months the backups reach back (default 13)
 */
export function createGatewayInfo({ db, gateway, featOn, log = () => {}, now = () => new Date().toISOString(), months = () => BACKUP_MONTHS_DEFAULT }) {
  db.exec('CREATE TABLE IF NOT EXISTS gateway_inquiry_open (ext_id INTEGER PRIMARY KEY, since TEXT NOT NULL, reason TEXT)');
  /** Does the account belong to the gateway (entry in the guest list or capsule present)? @param {number} userId */
  const isGatewayGuest = (userId) => {
    if (db.prepare('SELECT 1 FROM gateway_guests WHERE user_id = ?').get(userId)) return true;
    const p = gateway();
    return !!p && p.connection.accounts().some((k) => k.ext_id === userId);
  };
  /**
   * Fetch the gateway part.
   * @param {number} userId account number in the app
   * @returns {Promise<{ state: 'retrieved'|'unreachable'|'not_present'|'off', data?: Record<string, any>, notice?: string, places: Record<string, string[]> }>}
   */
  async function fetchInfo(userId) {
    if (!featOn('guest_gateway') || !isGatewayGuest(userId)) return { state: 'off', places: placesFrom(false, months()) };
    const p = gateway();
    if (!p) {
      reserve(userId, 'Gast-Zugang nicht gestartet');
      return { state: 'unreachable', places: placesFrom(true, months()), notice: NOT_REACHABLE };
    }
    try {
      const data = await p.connection.client.info(`ext-${userId}`);
      db.prepare('DELETE FROM gateway_inquiry_open WHERE ext_id = ?').run(userId);
      return { state: 'retrieved', data: infoCheck(data), places: placesFrom(true, months()) };
    } catch (e) {
      const status = /** @type {any} */ (e)?.status;
      if (status === 404) return { state: 'not_present', places: placesFrom(false, months()), notice: 'Der Gast-Zugang hat zu diesem Konto keine Daten (mehr).' };
      reserve(userId, cutText(String(/** @type {any} */ (e)?.message || e), 200));
      return { state: 'unreachable', places: placesFrom(true, months()), notice: NOT_REACHABLE };
    }
  }
  /** @param {number} userId @param {string} reason */
  function reserve(userId, reason) {
    db.prepare('INSERT INTO gateway_inquiry_open (ext_id, since, reason) VALUES (?, ?, ?) ON CONFLICT(ext_id) DO UPDATE SET reason = excluded.reason').run(userId, now(), reason);
  }
  /** Open cases. @returns {Array<{ account_no: number, since: string }>} */
  function isOpen() {
    const rows = db.prepare('SELECT ext_id AS account_no, since FROM gateway_inquiry_open ORDER BY since').all();
    return rows.map((z) => ({ account_no: Number(z.account_no), since: String(z.since) }));
  }
  /** After a pass: if the gateway answers again, every open case can be completed (message, entry removed). @returns {Promise<number>} number of reported cases */
  async function catchUp() {
    const o = isOpen();
    if (!o.length) return 0;
    let n = 0;
    for (const f of o) {
      const r = await fetchInfo(f.account_no);
      if (r.state === 'unreachable') break;
      db.prepare('DELETE FROM gateway_inquiry_open WHERE ext_id = ?').run(f.account_no);
      log(`Auskunft für Gast-Konto ${f.account_no}: Der Gast-Zugang ist wieder erreichbar, die Auskunft lässt sich jetzt vollständig herunterladen.`);
      n += 1;
    }
    return n;
  }
  return { retrieve: fetchInfo, catchUp, open: isOpen };
}
