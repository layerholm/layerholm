// Mail server settings that have their own rules: password (never sent to the client) and pinned certificate (smtp_pin).
//   Also viewing the certificate after a certificate error (for the answer to "Test-Mail").
import { settingDelete } from '../core/setting-save.js';
import { errorText } from '../util/util.js';
import { certificateExplore } from './mail.js';
import { isCertificateError } from './mail-errors.js';
import { fingerprintNormal, fingerprintShort } from './mail-certificate.js';

/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {{ host?: string, port?: number|null, pin?: string }} MailState mail server, port and pinned certificate */

/**
 * Mail server settings with their own rules: password, pinned certificate, viewing the certificate after an error.
 * @param {{ HttpError: new (status: number, text: string) => Error, db: import('../core/types.js').Db, setSettingValue: (k: string, v: any) => unknown,
 *   logEvent: (level: string, area: string, text: string, user?: string|null) => void, mailConfig: Function }} core parts of the core
 * @returns {{ savePassword: (pass: string) => void, readPin: (value: unknown) => string|undefined,
 *   applyPin: (before: MailState, pin: string|undefined, req: AppRequest) => void,
 *   attachCertificate: (e: any) => Promise<any> }}
 */
export function createMailSetting({ HttpError, db, setSettingValue, logEvent, mailConfig }) {
  /**
   * Save the pinned certificate or forget it (empty) and write it to the log (short form only, no secrets).
   * @param {string} pin fingerprint or '' (forget)
   * @param {AppRequest} req request
   * @param {MailState} [state] mail server and previous pin (default: what is stored now)
   * @returns {void}
   */
  function pinSet(pin, req, state = mailConfig()) {
    if (pin === (state.pin || '')) return;
    if (pin) setSettingValue('smtp_pin', pin); else settingDelete(db, 'smtp_pin');
    const text = pin ? `Zertifikat des Mailservers ${state.host} angeheftet (${fingerprintShort(pin)})`
      : `Angeheftetes Zertifikat des Mailservers ${state.host} vergessen (${fingerprintShort(state.pin || '')})`;
    logEvent('change', 'E-Mail', text, req.me?.name);
  }
  return {
    /** "-" deletes the password, empty keeps the old one. @param {string} pass @returns {void} */
    savePassword(pass) {
      if (pass === '-') settingDelete(db, 'smtp_pass');
      else if (pass) setSettingValue('smtp_pass', pass.slice(0, 500));
    },
    /**
     * Read the fingerprint from the request (error 400 if it is not a SHA-256 fingerprint).
     * @param {unknown} value fingerprint ("AB:CD:…", also without colons) or empty to forget it
     * @returns {string} fingerprint in normal form or '' (forget)
     */
    readPin(value) {
      if (value === '' || value == null) return '';
      const pin = fingerprintNormal(value);
      if (!pin) throw new HttpError(400, 'Zertifikat-Abdruck ungültig (SHA-256, 32 Byte als Hex, z. B. AB:CD:…)');
      return pin;
    },
    /**
     * After saving server and port: if the mail server or port differs from before, the pinned certificate is dropped;
     * a newly sent fingerprint then applies.
     * @param {MailState} before state before saving
     * @param {string|undefined} pin new fingerprint from the request ('' = forget, undefined = not given)
     * @param {AppRequest} req request
     * @returns {void}
     */
    applyPin(before, pin, req) {
      const now = mailConfig();
      if (String(now.host).toLowerCase() !== String(before.host).toLowerCase() || (now.port || null) !== (before.port || null)) {
        pinSet('', req, before);
      }
      if (pin !== undefined) pinSet(pin, req);
    },
    /**
     * After a certificate error, look at the certificate the mail server presents (without login, without mail) and attach it to the error.
     * @param {any} e error of the mail sending
     * @returns {Promise<any>} the same error, with `certificate` if one could be read
     */
    async attachCertificate(e) {
      if (!isCertificateError(String(e.code || ''), String(e.message))) return e;
      try { e.certificate = (await certificateExplore(mailConfig())) || undefined; } catch (err) {
        console.error('E-Mail: Zertifikat des Mailservers nicht lesbar:', errorText(err));
      }
      return e;
    },
  };
}
