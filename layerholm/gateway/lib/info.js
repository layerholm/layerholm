// Data access under Art. 15 GDPR about the gateway part of a guest (M7, from protocol 6): GET /sync/info/<account_id>, signed by the app only, over the internal port.
// The reply contains everything the gateway stores for this account, in readable form – but never check values or secrets: no password hash, no second-factor secret,
// no backup codes, no session or invitation keys. The bytes of files and photos do not come along (only name, size, state).
// Entry: createInfo({ db }) → { forAccount(id from the url path) }.
import { jsonOr } from './wish-data.js';
import { RequestError } from './sync.js';

const ID_FORM = /^[0-9a-f]{16}$/;
/** Alternative to the account ID: "ext-<number>" = the number of the guest account in the app (the app knows the account ID only once it has a capsule) */
const EXT_FORM = /^ext-([0-9]{1,15})$/;
/** Fields of a wish that go unchanged into the data access */
const TEXT_FIELDS = [['ref', 'ref'], ['title', 'title'], ['link', 'link'], ['material', 'material'], ['note', 'note'], ['purpose', 'purpose'],
  ['wanted_by', 'wish_until'], ['state', 'state']];
/** Invitations of a guest (rows of the data access); "active" says whether the link still works now: not withdrawn, not used, not expired */
const INVITATION_SQL = 'SELECT name, valid_until, account_expires_at, (active = 1 AND used_at IS NULL AND valid_until > ?) AS active, permanent, used_at '
  + 'FROM invitations WHERE ext_id = ?';
/** Milliseconds per second */
const MS_PER_SEC = 1000;
/** Maximum number of rows per list in the data access (protects against a huge reply; the log with addresses is limited to 20,000 rows anyway) */
const LINES_MAX = 5000;
/** Images a guest attached (photos of the wish or of a message): type, size, pixels, where they belong, when; never the bytes */
const IMAGE_LINES = `SELECT type AS mime_type, size AS size_bytes, width AS width_px, height AS height_px, CASE WHEN message_id IS NULL THEN 'Wunsch' ELSE 'Nachricht' END AS "on",
  created_at AS generated_at FROM guest_images`;
/** Photos not sent yet belong to nothing: no field "on" */
const LOOSE_IMAGE_LINES = 'SELECT type AS mime_type, size AS size_bytes, width AS width_px, height AS height_px, created_at AS generated_at FROM guest_images';

/**
 * Guest who is invited but has no account yet: the gateway holds only the invitation (with the name the workshop entered).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} extId number in the app
 * @param {number} now seconds
 * @returns {Record<string, any>}
 * @throws {RequestError} 404 if there is no invitation either
 */
function openInvitation(db, extId, now) {
  const invitations = db.prepare(INVITATION_SQL).all(now, extId);
  if (!invitations.length) throw new RequestError(404, 'Konto unbekannt.');
  return { account: null, invitations, sessions: [], wishes: [], loose_files: [], loose_photos: [], login_log: [],
    failed_attempts_counted: 0, open_events: 0,
    notice: 'Es gibt noch kein Konto, nur die Einladung. Der Einladungs-Schlüssel wird nicht ausgegeben.' };
}

/**
 * Parts list of a wish for the report, with names a guest can read.
 * @param {string} text stored list (JSON)
 * @returns {Array<Record<string, any>>}
 */
function partsLines(text) {
  return (jsonOr(text, []) || []).map((/** @type {any} */ r) => ({ quantity: r.qty, material: r.material, color_name: r.color, color_code: r.color_hex, printed: r.done_qty }));
}

/**
 * Data access of the gateway.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec?: () => number }} ctx
 * @returns {{ forAccount: (accountId: string) => Record<string, any> }}
 */
export function createInfo({ db, nowSec = () => Math.floor(Date.now() / MS_PER_SEC) }) {
  /** Fetch rows, without an exception on an older database without the table. */
  const all = (/** @type {string} */ sql, /** @type {any[]} */ ...p) => db.prepare(sql).all(...p);
  /** Account without check values and secrets; shows only whether they exist. */
  const accountLine = (/** @type {Record<string, any>} */ k) => ({ name: k.name, status: k.status, account_created_at: k.created_at, last_login: k.last_login,
    expires_at: k.expires_at, permanent: !!k.permanent, has_strong_password: !!k.strong_password, two_factor: !!k.totp_secret,
    recovery_codes: (jsonOr(k.recovery_hashes, [])?.length) || 0 });
  /** Wish with history, files and photo details. */
  const wishLine = (/** @type {Record<string, any>} */ w) => ({ ...Object.fromEntries(TEXT_FIELDS.map(([key, column]) => [key, w[column]])), colors: jsonOr(w.colors, []),
    quantity: Number(w.quantity), catalog_answers: jsonOr(w.catalog_answers, null), suggestion: jsonOr(w.proposal, null),
    parts_done: Number(w.parts_done), parts_total: Number(w.parts_total), pickup_hint: w.pickup_note, ready_for_pickup_at: w.ready_at,
    reject_reason: w.reject_reason ?? null, ...(w.parts ? { parts_list: partsLines(w.parts) } : {}),
    appointment: w.appointment_day ? { day: w.appointment_day, time: w.appointment_time, sender: w.appointment_by, state: w.appointment_state } : null,
    account_created_at: w.created_at, changed_at: w.updated_at,
    messages: all('SELECT sender, text, created_at FROM messages WHERE wish_ref = ? ORDER BY created_at, id LIMIT ?', w.ref, LINES_MAX),
    files: all('SELECT original_name AS name, kind, size AS size_bytes, scan_status, app_status, created_at AS generated_at, collected_at AS picked_up_at '
      + 'FROM files WHERE wish_ref = ? ORDER BY created_at', w.ref),
    finished_print_photo: all('SELECT type AS mime_type, size AS size_bytes, created_at AS generated_at FROM wish_photos WHERE wish_ref = ?', w.ref)[0] || null,
    photos: all(`${IMAGE_LINES} WHERE wish_ref = ? ORDER BY created_at, id`, w.ref) });
  return {
    /**
     * Everything about one gateway account.
     * @param {string} accountId
     * @returns {Record<string, any>}
     * @throws {RequestError} 400 for a wrong form, 404 if the account does not exist
     */
    forAccount(accountId) {
      const ext = EXT_FORM.exec(accountId);
      if (!ext && !ID_FORM.test(accountId)) throw new RequestError(400, 'Konto-Nummer ungültig.');
      const k = ext ? db.prepare('SELECT * FROM accounts WHERE ext_id = ?').get(Number(ext[1])) : db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
      if (!k && ext) return openInvitation(db, Number(ext[1]), nowSec());
      if (!k) throw new RequestError(404, 'Konto unbekannt.');
      accountId = String(k.id);
      return { account: accountLine(k),
        invitations: all(INVITATION_SQL, nowSec(), k.ext_id),
        sessions: all('SELECT created_at, last_seen, valid_until, outside, mfa FROM sessions WHERE account_id = ? ORDER BY created_at', accountId),
        wishes: all('SELECT * FROM wishes WHERE account_id = ? ORDER BY created_at LIMIT ?', accountId, LINES_MAX).map(wishLine),
        loose_files: all('SELECT original_name AS name, kind, size AS size_bytes, scan_status, created_at AS generated_at '
          + 'FROM files WHERE account_id = ? AND wish_ref IS NULL', accountId),
        loose_photos: all(`${LOOSE_IMAGE_LINES} WHERE account_id = ? AND wish_ref IS NULL ORDER BY created_at, id`, accountId),
        login_log: k.ext_id === null ? [] : all(`SELECT time, kind, address FROM ip_log
          WHERE ext_id = ? AND kind IN ('login_ok', 'account_created') ORDER BY id DESC LIMIT ?`, k.ext_id, LINES_MAX),
        failed_attempts_counted: k.ext_id === null ? 0 : Number(db.prepare(
          `SELECT COUNT(*) AS n FROM ip_log WHERE ext_id = ? AND kind NOT IN ('login_ok', 'account_created')`).get(k.ext_id)?.n),
        open_events: Number(db.prepare('SELECT COUNT(*) AS n FROM events WHERE account_id = ? AND acked = 0').get(accountId)?.n),
        notice: 'Dein Passwort selbst (der Gast-Zugang kennt nur einen Prüfwert davon), der Schlüssel der Zwei-Faktor-Anmeldung, die Ersatzcodes '
          + 'und die Sitzungsschlüssel werden nicht ausgegeben; die Datei- und Foto-Bytes auch nicht '
          + '(Fotos zu Wünschen und Nachrichten stehen mit Art, Größe und Zeit da). '
          + 'Fehlgeschlagene Anmeldungen (oft von Dritten) stehen nur als Zahl da, ohne Adresse.' };
    },
  };
}
