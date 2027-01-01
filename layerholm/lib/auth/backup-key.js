// Setting for encrypting backup packages (item M): state, switching on, changing/checking the password, switching off.
// The cryptography lives in lib/auth/encryption.js; here only the setting `backup_encryption` and the rules:
//   { enabled: true, key: { kid, pub, wrapped }, since }   active (plus the echo an/schluessel/seit for earlier versions, lib/auth/backup-setting.js)
//   { enabled: false }                                     off on purpose
//   enabled: true, but key missing/damaged                 broken: every write path aborts loudly (writeKey), never plaintext; fix: set up again or switch off on purpose
//   (missing)                                              open: recommended, but no password yet - packages stay unencrypted, the overview warns
// The password is never stored. The setting lives only in the server and in the admin routes (lib/core/settings.js ADMIN_PARTS).
import { settingSet } from '../core/setting-save.js';
import { ENCRYPTION_SETTING, encryptionRead, encryptionStored, encryptionMode } from './backup-setting.js';
import { keyCreate, passwordCheck, passwordChange, passwordProblem, EncryptionError, PASSWORD_MIN,
  codeCreate, passwordWithCodeSet, codeRenew, MESSAGE_KEY_UNUSABLE, MESSAGE_KEY_UNUSABLE_SHORT } from './encryption.js';

export const ENCRYPTION_KEY = ENCRYPTION_SETTING;
/** Notice the owner confirms before switching on */
export const WARNING_PASSWORD_WAY = 'Passwort und Wiederherstellungscode weg = Sicherung weg: Ohne das Passwort oder den Wiederherstellungscode kann niemand '
  + 'die verschlüsselten Sicherungen öffnen. Beides bewahrst du getrennt von Layerholm auf '
  + '(Passwortmanager, Code ausgedruckt im Tresor).';

/** Log entry and message to the owner when the encryption is switched off on purpose (button and command --encryption-off) */
export const SWITCHED_OFF_TEXT = 'Die Verschlüsselung der Sicherungen wurde ausgeschaltet. Neue Sicherungen liegen im Klartext.';
/**
 * State and rules of the package encryption (switch on, change password, check, switch off) on top of the setting in the database.
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any>, HttpError: import('../core/types.js').HttpErrorClass,
 *   notice?: (text: string) => void }} deps notice records changes to the protection in the log and reports them to the owner (a1b-4)
 * @returns {{ active: () => import('./encryption.js').KeyMaterial|null, writeKey: () => import('./encryption.js').KeyMaterial|null, status: () => Record<string, any>,
 *   setup: (b: Record<string, any>) => Promise<Record<string, any>>,
 *   codeSet: (b: Record<string, any>) => Promise<Record<string, any>>, codeNew: (b: Record<string, any>) => Promise<Record<string, any>>,
 *   applyChange: (b: Record<string, any>) => Promise<Record<string, any>>, check: (b: Record<string, any>) => Promise<Record<string, any>>,
 *   switchOff: (b: Record<string, any>) => Promise<Record<string, any>> }}
 */
export function createBackupKey({ db, getSettings, HttpError, notice: message = () => {} }) {
  /** @returns {import('./backup-setting.js').EncryptionState|null} stored setting (null = missing) */
  const read = () => encryptionRead(getSettings()[ENCRYPTION_KEY]);
  /** State of the setting including a usable key. @returns {ReturnType<typeof encryptionMode>} */
  const mode = () => encryptionMode(getSettings()[ENCRYPTION_KEY]);
  /** Key used for writing now - null = unencrypted. */
  const active = () => mode().key;
  /**
   * Key for WRITING packages: null = off on purpose or open. If the encryption is on but the key is unusable,
   * every write path aborts loudly here (409) before a file is created. No key material goes into the log.
   * @returns {import('./encryption.js').KeyMaterial|null}
   */
  const writeKey = () => {
    const m = mode();
    if (m.mode !== 'broken') return m.key;
    console.error('Sicherung abgebrochen: Verschlüsselung ist eingeschaltet, der Schlüssel ist unbrauchbar (keine Datei geschrieben).');
    throw new HttpError(409, MESSAGE_KEY_UNUSABLE_SHORT); // short: the UI shows it as a notice; the full text appears only on the backup page
  };
  /** State for the UI (without key material). */
  const status = () => {
    const c = read(), s = active(), broken = mode().mode === 'broken';
    const state = s ? 'active' : broken ? 'broken' : c && c.enabled === false ? 'off' : 'open';
    const problem = broken ? { problem: MESSAGE_KEY_UNUSABLE } : {};
    return { state, ...problem, kid: s ? s.kid : null, since: s && c ? c.since || null : null, min_length: PASSWORD_MIN,
      has_code: !!(s && s.wrappedCode), warning: WARNING_PASSWORD_WAY };
  };
  /** Cryptography error as HttpError 400. @param {unknown} e @returns {never} */
  const report = (e) => { throw e instanceof EncryptionError ? new HttpError(400, e.message) : e; };
  /** @param {Record<string, any>} b @returns {void} */
  const confirmed = (b) => { if (b.confirmed !== true) throw new HttpError(400, `Bestätigung nötig: ${WARNING_PASSWORD_WAY}`); };

  return {
    active, writeKey, status,
    /** Switch on with a new password. @param {Record<string, any>} b { password, confirmed } */
    async setup(b) {
      if (active()) throw new HttpError(409, 'Die Verschlüsselung ist schon eingeschaltet. Zum Ändern „Passwort ändern“ benutzen.');
      const problem = passwordProblem(b.password);
      if (problem) throw new HttpError(400, problem);
      confirmed(b);
      const code = codeCreate();
      settingSet(db, ENCRYPTION_KEY, encryptionStored({ enabled: true, key: await keyCreate(b.password, code), since: new Date().toISOString() }));
      message('Die Verschlüsselung der Sicherungen wurde eingeschaltet (neues Passwort, neuer Wiederherstellungscode).');
      return { ...status(), code }; // the code is shown only this once and never stored
    },
    /**
     * Change password: new packages use the new password, packages already written need the old one.
     * @param {Record<string, any>} b { old_password, new_password, confirmed }
     */
    async applyChange(b) {
      const c = read(), s = active();
      if (!c || !s) throw new HttpError(409, 'Die Verschlüsselung ist nicht eingeschaltet.');
      const problem = passwordProblem(b.new_password);
      if (problem) throw new HttpError(400, problem);
      confirmed(b);
      try { settingSet(db, ENCRYPTION_KEY, encryptionStored({ ...c, key: await passwordChange(s, String(b.old_password || ''), b.new_password) })); } catch (e) { report(e); }
      return status();
    },
    /**
     * Forgotten password: set a new password with the recovery code. A new code is created (show it once);
     * the old one then applies only to packages already written.
     * @param {Record<string, any>} b { code, new_password, confirmed }
     */
    async codeSet(b) {
      const c = read(), s = active();
      if (!c || !s) throw new HttpError(409, 'Die Verschlüsselung ist nicht eingeschaltet.');
      const problem = passwordProblem(b.new_password);
      if (problem) throw new HttpError(400, problem);
      confirmed(b);
      const r = await passwordWithCodeSet(s, String(b.code || ''), b.new_password).catch(report);
      settingSet(db, ENCRYPTION_KEY, encryptionStored({ ...c, key: r.keyRecord }));
      return { ...status(), code: r.code };
    },
    /**
     * Create a new recovery code (code lost, password known). The old one then applies only to packages already written.
     * @param {Record<string, any>} b { password }
     */
    async codeNew(b) {
      const c = read(), s = active();
      if (!c || !s) throw new HttpError(409, 'Die Verschlüsselung ist nicht eingeschaltet.');
      const r = await codeRenew(s, String(b.password || '')).catch(report);
      settingSet(db, ENCRYPTION_KEY, encryptionStored({ ...c, key: r.keyRecord }));
      return { ...status(), code: r.code };
    },
    /** Is the password correct? (Check that the owner still knows it.) @param {Record<string, any>} b { password } (the recovery code is accepted too) */
    async check(b) {
      const s = active();
      if (!s) throw new HttpError(409, 'Die Verschlüsselung ist nicht eingeschaltet.');
      try { await passwordCheck(s, String(b.password || '')); } catch (e) { report(e); }
      return { ok: true };
    },
    /**
     * Switch off: new packages are unencrypted, existing ones stay readable with their password. While encryption is active, only with
     * the current password or the recovery code (a1b-4: an admin session alone must not switch the protection off).
     * @param {Record<string, any>} b { password, confirmed }
     */
    async switchOff(b) {
      if (b.confirmed !== true) {
        throw new HttpError(400, 'Bestätigung nötig: Neue Sicherungen sind dann unverschlüsselt; vorhandene verschlüsselte brauchen weiter ihr Passwort.');
      }
      const s = active(), broken = mode().mode === 'broken';
      if (s) {
        if (!b.password) throw new HttpError(400, 'Zum Ausschalten das aktuelle Passwort der Sicherung (oder den Wiederherstellungscode) angeben.');
        try { await passwordCheck(s, String(b.password)); } catch (e) { report(e); }
      }
      settingSet(db, ENCRYPTION_KEY, encryptionStored({ enabled: false }));
      if (s || broken) message(SWITCHED_OFF_TEXT);
      return status();
    },
  };
}
