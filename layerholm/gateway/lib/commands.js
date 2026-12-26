// Commands from the app to the gateway (POST /sync/command), acknowledgement of events and fetching the account capsule (concept 4 and 7.2).
// Entry: createCommands({ db, nowSec }). Every command carries a command_id and takes effect only once (a retry by the app is harmless).
// Everything from the app is checked strictly (known fields, lengths, forms); unknown commands are answered with 400.
import fs from 'node:fs';
import { setting, inTransaction, accountChanged, setSetting, walClear } from './helpers.js';
import { bytesRemove, accountRemove } from './account-remove.js';
import { RequestError } from './sync.js';
import { CatalogError, catalogCheck } from './material-choice.js';
import { emergencyCommands } from './emergency.js';
import { offerCheck, refForm } from './wish-input.js';
import { setTimezone, timezoneValid } from './wish-states.js';
import { DAY_SEC } from './time.js';
import { legalTextsSet } from './legal-texts.js';
import { createResetCommands, resetLinksEnd } from './reset-links.js';
import { createWishes } from './wishes.js';
import { createWishForGuestCommands } from './wish-for-guest.js';
import { stateView } from './state-view.js';

const SEEN_DAYS = 60;
const ACKNOWLEDGED_DAYS = 30;
const NAME_MAX = 60;
const CONTACT_MAX = 200;
const DELETE_DAYS_MAX = 3650;
const BACKUP_MONTHS_MAX = 600;
const ACCOUNT_DAYS_MAX = 3650;
const ID_FORM = /^[A-Za-z0-9_-]{8,64}$/;
const HASH_FORM = /^[0-9a-f]{64}$/;
const INT_MAX = 4102444800;
const SAFEGUARD = ['two_factor', 'strong_password', 'none'];
/**
 * Take over protection and "from outside" (as far as sent); tightening also affects running outside sessions.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string, any>} b command
 * @returns {void}
 */
function accessSet(db, b) {
  if (b.protection !== undefined) setSetting(db, 'protection', b.protection);
  if (b.from_outside !== undefined) setSetting(db, 'from_outside', b.from_outside ? '1' : '0');
  if (b.protection !== undefined || b.from_outside !== undefined) outsideSessionsCheck(db);
}

/**
 * End outside sessions that are no longer allowed under the new settings: all if nothing is allowed from outside any more; otherwise for two_factor those without
 * a second factor, for strong_password those without a second factor from accounts without a strong password. Sessions on the home network stay.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {void}
 */
function outsideSessionsCheck(db) {
  if (setting(db, 'from_outside', '0') !== '1') { db.prepare('DELETE FROM sessions WHERE outside = 1').run(); return; }
  const level = setting(db, 'protection', 'two_factor');
  if (level === 'two_factor') db.prepare('DELETE FROM sessions WHERE outside = 1 AND mfa = 0').run();
  else if (level === 'strong_password') db.prepare('DELETE FROM sessions WHERE outside = 1 AND mfa = 0 AND account_id IN (SELECT id FROM accounts WHERE strong_password = 0)')
      .run();
}
/** SQL expression: the payload without the name field (only if there is one) */
const WITHOUT_NAME = "CASE WHEN json_valid(payload) AND json_type(payload, '$.name') IS NOT NULL THEN json_remove(payload, '$.name') ELSE payload END";
/** Set acknowledged events that still contain a name (for example from before a restart) to no name */
const NAMES_CATCH_UP = `UPDATE events SET payload = ${WITHOUT_NAME}
  WHERE acked = 1 AND json_valid(payload) AND json_type(payload, '$.name') IS NOT NULL`;

/**
 * Integer in range from a command field.
 * @param {unknown} v
 * @param {string} name
 * @param {boolean} [emptyAllowed] allow null
 * @returns {number|null}
 * @throws {RequestError} 400
 */
function number(v, name, emptyAllowed = false) {
  if (v === null && emptyAllowed) return null;
  if (!Number.isInteger(v) || /** @type {number} */ (v) < 0 || /** @type {number} */ (v) > INT_MAX) throw new RequestError(400, `Feld ${name} ungültig.`);
  return /** @type {number} */ (v);
}

/**
 * Display name: not empty, limited, without control characters.
 * @param {unknown} v
 * @returns {string}
 * @throws {RequestError} 400
 */
function nameField(v) {
  if (typeof v !== 'string' || !v.trim() || v.length > NAME_MAX || /\p{Cc}/u.test(v)) throw new RequestError(400, 'Feld name ungültig.');
  return v.trim();
}

/**
 * Optional text (not given = unchanged): limited and without control characters; empty is allowed (clears the text).
 * @param {unknown} v
 * @param {string} name
 * @param {number} max
 * @returns {string|null} null if the field is missing
 * @throws {RequestError} 400
 */
function textField(v, name, max) {
  if (v === undefined) return null;
  if (typeof v !== 'string' || v.length > max || /\p{Cc}/u.test(v)) throw new RequestError(400, `Feld ${name} ungültig.`);
  return v.trim();
}

/**
 * Remember the account duration of the invitation (f11-1, D13): the account runs that many days from redemption; without a value or if permanent the fixed deadline applies.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} b command with token_hash, permanent, account_days
 * @returns {void}
 * @throws {RequestError} 400
 */
function rememberAccountDuration(db, b) {
  const days = b.permanent ? null : b.account_days ?? null;
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > ACCOUNT_DAYS_MAX)) throw new RequestError(400, 'Feld account_days ungültig.');
  if (days === null) db.prepare('DELETE FROM invitation_duration WHERE token_hash = ?').run(b.token_hash);
  else db.prepare('INSERT OR REPLACE INTO invitation_duration (token_hash, days) VALUES (?, ?)').run(b.token_hash, days);
}

/**
 * New link for a guest who has not redeemed yet (command field replace): every unused link of this guest stops working, the new one takes over. A guest who has
 * an account already gets none (the old link may have been redeemed a moment ago); that is a 409 and nothing changes.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} b command with token_hash and ext_id
 * @returns {void}
 * @throws {RequestError} 409
 */
function invitationsReplace(db, b) {
  if (b.replace !== undefined && typeof b.replace !== 'boolean') throw new RequestError(400, 'Feld replace ungültig (true oder false).');
  if (!b.replace) return;
  const extId = number(b.ext_id, 'ext_id');
  if (db.prepare('SELECT 1 FROM accounts WHERE ext_id = ?').get(extId)) throw new RequestError(409, 'Dieser Gast hat schon ein Konto.');
  db.prepare('UPDATE invitations SET active = 0 WHERE ext_id = ? AND used_at IS NULL AND token_hash <> ?').run(extId, b.token_hash);
}

/**
 * Account commands by the account number in the app; returns the number of affected accounts.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} b command with ext_id
 * @param {string} sql Change, the last parameter is the ext_id
 * @param {any[]} [extra] parameters before the ext_id
 * @returns {number}
 */
function accountChange(db, b, sql, extra = []) {
  return Number(db.prepare(sql).run(...extra, number(b.ext_id, 'ext_id')).changes);
}

/**
 * Like accountChange, but for changes to status, deadline and "permanent": one account_changed event per affected account so that the app updates its capsule
 * (f2-1; otherwise the capsule stays outdated and a rebuild would restore lock and deadlines wrongly).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} now seconds
 * @param {any} b
 * @param {string} sql
 * @param {any[]} [extra]
 * @returns {number}
 */
function accountChangeReport(db, now, b, sql, extra = []) {
  const n = accountChange(db, b, sql, extra);
  if (n && sql.includes("'blocked'")) resetLinksEnd(db, Number(number(b.ext_id, 'ext_id'))); // a blocked guest has no open reset link; unblocking does not bring it back
  if (n) for (const k of db.prepare('SELECT id, ext_id FROM accounts WHERE ext_id = ?').all(number(b.ext_id, 'ext_id'))) {
    accountChanged(db, k, now);
  }
  return n;
}

/**
 * Check the duration of the backups in months from the command.
 * @param {unknown} value Field backup_months, missing in older apps
 * @returns {number|null} Months or null if the field is missing
 */
function backupMonthsOut(value) {
  if (value === undefined) return null;
  const months = /** @type {number} */ (number(value, 'backup_months'));
  if (months < 1 || months > BACKUP_MONTHS_MAX) throw new RequestError(400, 'Feld sicherung_monate ungültig.');
  return months;
}

/**
 * Report the app's features (M8): pickup, catalog, wishes, guest_images (guest photos), dates (wish date), multicolor (several colors) on or off;
 * "pickup" off clears note, appointment and photos (rev stays).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} b
 * @returns {{ pickup: boolean, catalog: boolean, photos?: number }}
 */
function featuresSet(db, b) {
  if (typeof b.pickup !== 'boolean' || typeof b.catalog !== 'boolean') throw new RequestError(400, 'abholung und katalog müssen true oder false sein.');
  if (b.wishes !== undefined && typeof b.wishes !== 'boolean') throw new RequestError(400, 'wuensche muss true oder false sein.');
  if (b.guest_images !== undefined && typeof b.guest_images !== 'boolean') throw new RequestError(400, 'bilder muss true oder false sein.');
  if (b.dates !== undefined && typeof b.dates !== 'boolean') throw new RequestError(400, 'dates muss true oder false sein.');
  if (b.multicolor !== undefined && typeof b.multicolor !== 'boolean') throw new RequestError(400, 'multicolor muss true oder false sein.');
  if (typeof b.wishes === 'boolean') setSetting(db, 'feature_wishes', b.wishes ? '1' : '0');
  if (typeof b.guest_images === 'boolean') setSetting(db, 'feature_images', b.guest_images ? '1' : '0');
  if (typeof b.dates === 'boolean') setSetting(db, 'feature_dates', b.dates ? '1' : '0');
  if (typeof b.multicolor === 'boolean') setSetting(db, 'feature_multicolor', b.multicolor ? '1' : '0');
  setSetting(db, 'feature_catalog', b.catalog ? '1' : '0');
  setSetting(db, 'feature_pickup', b.pickup ? '1' : '0');
  if (b.pickup) return { pickup: true, catalog: b.catalog };
  db.prepare('UPDATE wishes SET pickup_note = NULL, ready_at = NULL, appointment_day = NULL, appointment_time = NULL, appointment_by = NULL, appointment_state = NULL').run();
  const photos = Number(db.prepare('DELETE FROM wish_photos').run().changes);
  return { pickup: false, catalog: b.catalog, photos };
}

/**
 * Commands from the app.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, filesFolder?: string|null,
 *   log?: (kind: string, fields?: Record<string, unknown>) => void, wishes?: ReturnType<typeof createWishes> }} ctx
 *   filesFolder: where the file bytes live (deleted with the wish); log: line in the gateway log (reset links, without token);
 *   wishes: the wish service the command wish_for_guest uses to create a wish (with the gateway's photos; if omitted a service without photos)
 * @returns {{ runCommand: (body: any) => object, receipt: (body: any) => object, capsule: (url: URL) => object }}
 */
export function createCommands({ db, nowSec, filesFolder = null, log = () => {}, wishes = createWishes({ db, nowSec }) }) {
  /** Delete the bytes of files (the rows disappear with the wish or account through the foreign keys). */
  const bytesDelete = (/** @type {Array<Record<string, any>>} */ lines) => {
    if (filesFolder) for (const z of lines) fs.rmSync(`${filesFolder}/${z.id}.bin`, { force: true });
  };
  /** End all sessions of the accounts with this number; returns their count. */
  const sessionsEnd = (/** @type {any} */ b) => Number(db.prepare('DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE ext_id = ?)')
    .run(number(b.ext_id, 'ext_id')).changes);

  const kinds = {
    /** Create an invitation (only the hash of the link arrives; a second time with the same hash changes nothing). */
    account_create_invitation(/** @type {any} */ b) {
      if (typeof b.token_hash !== 'string' || !HASH_FORM.test(b.token_hash)) throw new RequestError(400, 'Feld token_hash ungültig.');
      invitationsReplace(db, b);
      // The same invitation again: assignment and deadline are renewed and the link is free again, one already used stays untouched.
      const r = db.prepare(`INSERT INTO invitations (token_hash, name, ext_id, valid_until, account_expires_at, permanent)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (token_hash) DO UPDATE SET name = excluded.name, ext_id = excluded.ext_id, valid_until = excluded.valid_until,
        account_expires_at = excluded.account_expires_at, permanent = excluded.permanent, active = 1
        WHERE invitations.used_at IS NULL`).run(b.token_hash, nameField(b.name), number(b.ext_id, 'ext_id'),
        number(b.valid_until, 'valid_until'), number(b.account_expires_at, 'account_expires_at', true), b.permanent ? 1 : 0);
      if (r.changes) rememberAccountDuration(db, b);
      return { created: Number(r.changes) };
    },
    /** Block an invitation (the link is no longer valid then). */
    invitation_block: (/** @type {any} */ b) => ({ blocked: Number(db.prepare('UPDATE invitations SET active = 0 WHERE token_hash = ?')
      .run(HASH_FORM.test(b.token_hash) ? b.token_hash : '').changes) }),
    /** Block an account: sessions end at once. */
    account_block(/** @type {any} */ b) {
      const n = accountChangeReport(db, nowSec(), b, "UPDATE accounts SET status = 'blocked' WHERE ext_id = ?");
      return { blocked: n, sessions: sessionsEnd(b) };
    },
    /** Release an account again. */
    account_release: (/** @type {any} */ b) => ({ released: accountChangeReport(db, nowSec(), b, "UPDATE accounts SET status = 'active' WHERE ext_id = ?") }),
    /** Set the deadline of the account (absolute time in seconds, Q15). */
    account_extend: (/** @type {any} */ b) => ({
      extended: accountChangeReport(db, nowSec(), b, 'UPDATE accounts SET expires_at = ? WHERE ext_id = ?', [number(b.expires_at, 'expires_at', true)]) }),
    /** Make an account permanent or take that back. */
    account_permanent: (/** @type {any} */ b) => ({ changed: accountChangeReport(db, nowSec(), b, 'UPDATE accounts SET permanent = ? WHERE ext_id = ?', [b.permanent ? 1 : 0]) }),
    /** End all sessions of an account. */
    sessions_end: (/** @type {any} */ b) => ({ sessions: sessionsEnd(b) }),
    /** Delete an account with its invitations; sessions, wishes and messages go through the foreign keys (the counts before are in the reply). */
    account_delete(/** @type {any} */ b) {
      const { counters: counter, fileIds } = accountRemove(db, Number(number(b.ext_id, 'ext_id')));
      bytesRemove(filesFolder, fileIds);
      return counter;
    },
    /** Delete a wish with its messages (the app cleans up its own side). */
    wish_delete(/** @type {any} */ b) {
      if (!refForm(b.ref)) throw new RequestError(400, 'Feld ref ungültig.');
      const files = db.prepare('SELECT id FROM files WHERE wish_ref = ?').all(b.ref);
      const deleted = Number(db.prepare('DELETE FROM wishes WHERE ref = ?').run(b.ref).changes);
      bytesDelete(files);
      return { deleted };
    },
    /** Set the workshop's offer: material names and colors that guests see in the wish form (checked strictly, replaces the previous one). */
    offer_set(/** @type {any} */ b) {
      const a = offerCheck(b);
      setSetting(db, 'offer', JSON.stringify(a));
      return { materials: a.materials.length, colors: a.colors.length };
    },
    /** Report the app's features (M8), see featuresSet. */
    features_set: (/** @type {any} */ b) => featuresSet(db, b),
    /** Set the workshop's question catalog (M8, E12): checked strictly with the same function as in the app, replaces the previous one; the version is in the wish. */
    catalog_set(/** @type {any} */ b) {
      let k;
      try { k = catalogCheck(b.catalog); } catch (e) {
        if (e instanceof CatalogError) throw new RequestError(400, `Katalog ungültig: ${e.message}`);
        throw e;
      }
      setSetting(db, 'catalog', JSON.stringify(k));
      return { version: k.version, questions: k.questions.length };
    },
    /** Take over the app's settings (allowed from outside, protection; plus optionally texts for the guests' privacy notice, duration of the backups,
     * switch "guests are customers too" with imprint and privacy statement). */
    settings_set(/** @type {any} */ b) {
      // protection and from_outside: optional; whoever only sets the deletion deadlines (M7) leaves the protection untouched
      if (b.protection !== undefined && !SAFEGUARD.includes(b.protection)) throw new RequestError(400, 'Feld absicherung ungültig.');
      if (b.from_outside !== undefined && typeof b.from_outside !== 'boolean') throw new RequestError(400, 'Feld von_aussen ungültig (true oder false).');
      const texts = { workshop: textField(b.workshop, 'workshop', NAME_MAX), contact: textField(b.contact, 'contact', CONTACT_MAX) };
      const days = b.delete_days === undefined ? null : number(b.delete_days, 'delete_days');
      if (days !== null && (days < 1 || days > DELETE_DAYS_MAX)) throw new RequestError(400, 'Feld loesch_tage ungültig (1 bis 3650 Tage).');
      accessSet(db, b);
      for (const [k, v] of Object.entries(texts)) if (v !== null) setSetting(db, k, v);
      if (days !== null) setSetting(db, 'delete_days', String(days));
      // c2d2-02/03/01: retention of the IP addresses in the log (days) and whether the app also anonymizes its data when a guest deletes themselves
      const ipDays = b.ip_days === undefined ? null : number(b.ip_days, 'ip_days');
      if (ipDays !== null && (ipDays < 1 || ipDays > DELETE_DAYS_MAX)) throw new RequestError(400, 'Feld ip_tage ungültig.');
      if (b.app_delete !== undefined && typeof b.app_delete !== 'boolean') throw new RequestError(400, 'Feld app_loeschen ungültig (true oder false).');
      if (b.timezone !== undefined && !timezoneValid(b.timezone)) throw new RequestError(400, 'Feld zeitzone ungültig (z. B. Europe/Berlin).');
      if (b.timezone !== undefined) setSetting(db, 'timezone', setTimezone(b.timezone));
      // Duration of the app's backups in months (for the privacy notice); older apps do not send it
      const backupMonths = backupMonthsOut(b.backup_months);
      legalTextsSet(db, b);
      if (backupMonths !== null) setSetting(db, 'backup_months', String(backupMonths));
      if (ipDays !== null) setSetting(db, 'ip_days', String(ipDays));
      if (b.app_delete !== undefined) setSetting(db, 'app_delete', b.app_delete ? '1' : '0');
      return { protection: setting(db, 'protection', ''), from_outside: setting(db, 'from_outside', '0') === '1' };
    },
    ...emergencyCommands(db), ...createResetCommands(db, nowSec, log), ...createWishForGuestCommands({ db, nowSec, wishes, log }),
  };

  return {
    /** Run a command; the same command_id takes effect only once. */
    runCommand(b) {
      if (!b || typeof b !== 'object' || typeof b.command_id !== 'string' || !ID_FORM.test(b.command_id)) throw new RequestError(400, 'Feld command_id ungültig.');
      const kind = Object.hasOwn(kinds, String(b.kind)) ? /** @type {keyof typeof kinds} */ (b.kind) : null;
      if (!kind) throw new RequestError(400, 'Unbekannter Befehl.');
      const result = inTransaction(db, () => {
        const now = nowSec();
        if (!Number(db.prepare('INSERT OR IGNORE INTO seen_commands (command_id, time) VALUES (?, ?)').run(b.command_id, now).changes)) return { ok: true, repeated: true };
        db.prepare('DELETE FROM seen_commands WHERE time < ?').run(now - SEEN_DAYS * DAY_SEC);
        return { ok: true, repeated: false, result: kinds[kind](b) };
      });
      // bk3-B: after a deletion the text would otherwise still be in the journal
      if (kind === 'account_delete' || kind === 'wish_delete') walClear(db);
      return result;
    },

    /** Mark events up to the number until_seq as received. */
    receipt(b) {
      const until = number(b && b.until_seq, 'until_seq');
      // k11-6, D9: as soon as the app has acknowledged the event, the real name is dropped; the 30 days stay, but without a name
      const n = Number(db.prepare(`UPDATE events SET acked = 1, payload = ${WITHOUT_NAME} WHERE acked = 0 AND seq <= ?`).run(until).changes);
      const caughtUp = Number(db.prepare(NAMES_CATCH_UP).run().changes);
      db.prepare('DELETE FROM events WHERE acked = 1 AND created_at < ?').run(nowSec() - ACKNOWLEDGED_DAYS * DAY_SEC);
      if (n + caughtUp > 0) walClear(db); // np-1: the old page with the name should not stay in gateway.db until the next run
      return { acknowledged: n };
    },

    /** Accounts with secrets for the app's encrypted capsule (only through the signed internal route); "view=state": the live state without secrets. */
    capsule(url) {
      if (url.searchParams.get('view') === 'state') return stateView(db, nowSec());
      const account = url.searchParams.get('account');
      const lines = db.prepare(`SELECT id AS account_id, ext_id, name, pass_hash, strong_password AS password_strong, totp_secret, totp_last, recovery_hashes, status,
        expires_at, permanent FROM accounts WHERE (? IS NULL OR id = ?) ORDER BY created_at`).all(account, account);
      return { accounts: lines };
    },
  };
}
