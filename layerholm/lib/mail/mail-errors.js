// Mail sending errors: readable text without secrets and a hint on what the user can do (pure functions).
//   The raw text stays visible (to copy and pass on); the hint appears above it.

import { cutText } from '../../shared/cut-text.js';
/** Longest error text that is shown and logged (characters) */
const MAX_DISPLAY = 400;
/** From this many characters, a Base64-like block counts as a possible leftover of credentials */
const BASE64_BLOCK_MIN = 24;
/** Shortest password length that is also removed from the text in plain form (shorter ones would hit harmless spots) */
const PASSWORD_PLAINTEXT_MIN = 4;

/** Advice that Node appends to certificate errors (applies to Node programs, not to this app) */
const NODE_ADVICE = /;? ?if the root CA is installed locally, try running Node\.js with --use-system-ca/;

const HINT_CERTIFICATE = 'Der Mailserver zeigt ein Zertifikat, dem die App nicht traut (z. B. das Standardzertifikat eines NAS). '
  + 'Trag den Namen ein, auf den sein Zertifikat ausgestellt ist, oder gib dem Mailserver ein gültiges Zertifikat '
  + '(z. B. Let\'s Encrypt). '
  + 'Im Heimnetz kannst du das Zertifikat auch anheften: Die App zeigt es dir zum Vergleichen an, und du entscheidest, ob du ihm vertraust. '
  + 'Im eigenen Netz geht auch die Verbindung „unverschlüsselt“, dann aber ohne Benutzer und Passwort.';
const HINT_PIN = 'Der Mailserver zeigt ein anderes Zertifikat als das angeheftete. Prüfe, ob du es selbst getauscht hast, '
  + 'dann vergessen und neu vertrauen.';
const HINT_EXPIRED = 'Das Zertifikat des Mailservers ist abgelaufen oder noch nicht gültig. Erneuere es auf dem Mailserver '
  + '(oder prüfe dort Datum und Uhrzeit).';
const HINT_LOGIN = 'Der Mailserver hat die Anmeldung abgelehnt. Prüfe Benutzer und Passwort (bei Gmail und manchen Anbietern ist ein '
  + 'App-Passwort nötig). Das Feld Passwort leer zu lassen behält das gespeicherte.';
const HINT_NOT_REACHABLE = 'Der Mailserver ist nicht erreichbar oder antwortet nicht. Prüfe Name oder Adresse, Port und ob eine Firewall '
  + 'die Verbindung sperrt. Antwortet er nie, passen Port und Verbindung („SSL/TLS“ oder „STARTTLS“) oft nicht zusammen.';
const HINT_NAME = 'Der Name des Mailservers lässt sich nicht auflösen. Prüfe die Schreibweise oder trag die IP-Adresse ein.';
const HINT_MODE = 'Port und Verbindung passen nicht zusammen. Üblich sind „SSL/TLS“ mit Port 465 und „STARTTLS“ mit Port 587; '
  + 'der Mailserver spricht auf diesem Port die andere Art.';

/** Node codes and messages for which the app does not trust the certificate (order: more specific before more general) */
const CERTIFICATE_CODES = ['SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_GET_ISSUER_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID', 'HOSTNAME_MISMATCH', 'CERT_UNTRUSTED'];
const CERTIFICATE_TEXT = new RegExp('self[- ]signed certificate|unable to verify the first certificate|unable to get (local )?issuer certificate'
  + '|does not match certificate|altnames|certificate verify failed|Zertifikat des Mailservers nicht vertrauensw', 'i');

/**
 * Is it a certificate error where the certificate can be viewed and pinned (not a mismatching pin, not a network error)?
 * @param {string} code error code or ''
 * @param {string} text error text
 * @returns {boolean}
 */
export const isCertificateError = (code, text) => code !== 'PIN_ABWEICHUNG'
  && (CERTIFICATE_CODES.includes(code) || CERTIFICATE_TEXT.test(text) || code === 'CERT_HAS_EXPIRED' || code === 'CERT_NOT_YET_VALID'
  || /certificate (has expired|is not yet valid)/i.test(text));

/**
 * Matching hint line for an error (empty if not a known kind).
 * @param {string} code error code (e.g. 'ECONNREFUSED') or ''
 * @param {string} text error text
 * @returns {string} hint or ''
 */
export function mailHint(code, text) {
  if (code === 'PIN_ABWEICHUNG') return HINT_PIN;
  if (CERTIFICATE_CODES.includes(code) || CERTIFICATE_TEXT.test(text)) return HINT_CERTIFICATE;
  if (code === 'CERT_HAS_EXPIRED' || code === 'CERT_NOT_YET_VALID' || /certificate (has expired|is not yet valid)/i.test(text)) return HINT_EXPIRED;
  if (code === 'ERR_SSL_WRONG_VERSION_NUMBER' || /wrong version number|packet length too long|unknown protocol/i.test(text)) return HINT_MODE;
  if (/^Mailserver: Anmeldung/.test(text)) return HINT_LOGIN;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return HINT_NAME;
  if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET', 'EPIPE'].includes(code)
    || /Mailserver antwortet nicht|Mailserver hat die Verbindung beendet/.test(text)) return HINT_NOT_REACHABLE;
  return '';
}

/**
 * Remove secrets from a text: the stored password (also as Base64 in AUTH lines) and long Base64 blocks.
 * @param {string} text
 * @param {{ user?: string, pass?: string }} [access] credentials whose values must never appear in the text
 * @returns {string}
 */
export function secretsRemove(text, access = {}) {
  const user = String(access.user || '');
  const pass = String(access.pass || '');
  let out = text;
  if (pass) {
    /** @param {string} s @returns {string} */
    const b64 = (s) => Buffer.from(s).toString('base64');
    for (const g of [b64(pass), b64(`\0${user}\0${pass}`), b64(`${user}\0${pass}`)]) out = out.split(g).join('***');
    if (pass.length >= PASSWORD_PLAINTEXT_MIN) out = out.split(pass).join('***');
  }
  return out.replace(new RegExp(`[A-Za-z0-9+/]{${BASE64_BLOCK_MIN},}={0,2}`, 'g'), '***');
}

/**
 * Prepare a mail sending error for display and log.
 * @param {unknown} e error (Error with optional code) or text
 * @param {{ user?: string, pass?: string }} [access] credentials (removed from the text)
 * @returns {{ text: string, code: string, hint: string }} text: raw message (with code, without secrets, truncated); hint: what to do, or ''
 */
export function mailErrorInfo(e, access = {}) {
  const rawText = e instanceof Error ? e.message : String(e);
  const code = e && typeof e === 'object' && 'code' in e ? String(e.code || '') : '';
  const hint = mailHint(code, rawText);
  // eslint-disable-next-line no-control-regex
  let text = rawText.replace(NODE_ADVICE, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() || 'Unbekannter Fehler';
  if (code && !text.includes(code)) text += ` (${code})`;
  text = cutText(secretsRemove(text, access), MAX_DISPLAY);
  return { text, code, hint };
}
