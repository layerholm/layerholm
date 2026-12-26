// Mail sending: pin the mail server's certificate (trust on first use, explicitly confirmed by the user).
//   The normal check comes first. If it fails, the connection is accepted only if the fingerprint (SHA-256) of the server certificate
//   exactly matches the pinned one. The check runs right after the TLS handshake, before any SMTP command is sent.
//   The functions here are pure (except reading the certificate from the socket).

import { cutText } from '../../shared/cut-text.js';
/**
 * Certificate rejected (code: Node error code or PIN_ABWEICHUNG; seen: fingerprint of the presented certificate).
 * @typedef {Error & { code: string, seen?: string }} CertificateError
 */

/** A SHA-256 fingerprint is 32 bytes */
const FINGERPRINT_BYTES = 32;
/** This many bytes of the fingerprint make up the short form (UI, log) */
const SHORT_BYTES = 6;

/**
 * Bring a fingerprint into the form "AB:CD:…" (uppercase, colons); input with or without colons.
 * @param {unknown} value
 * @returns {string} fingerprint or '' (not a valid SHA-256 fingerprint)
 */
export function fingerprintNormal(value) {
  const hex = String(value ?? '').trim().replace(/:/g, '').toUpperCase();
  if (!new RegExp(`^[0-9A-F]{${FINGERPRINT_BYTES * 2}}$`).test(hex)) return '';
  return /** @type {string[]} */ (hex.match(/../g)).join(':');
}

/**
 * Short form of a fingerprint for display and log.
 * @param {string} fingerprint
 * @returns {string} e.g. "AB:CD:EF:01:23:45…" (empty for an empty fingerprint)
 */
export const fingerprintShort = (fingerprint) => (fingerprint ? `${fingerprint.split(':').slice(0, SHORT_BYTES).join(':')}…` : '');

/**
 * Details of the certificate the mail server presents (for the UI, so the user can compare).
 * @param {import('node:tls').TLSSocket} sock after the handshake
 * @returns {{ fingerprint256: string, name: string, issuer: string, valid_from: string, valid_until: string, error: string }|null}
 */
export function certificateInfo(sock) {
  const cert = sock.getPeerCertificate();
  const fingerprint256 = fingerprintNormal(cert && cert.fingerprint256);
  if (!fingerprint256) return null;
  /** @param {string} s date from the certificate @returns {string} ISO date or '' */
  const date = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? '' : d.toISOString(); };
  /** @param {Record<string, any>|undefined} x subject or issuer @returns {string} */
  const who = (x) => cutText(String((x && (x.CN || x.O)) || ''), 200);
  return { fingerprint256, name: who(cert.subject), issuer: who(cert.issuer), valid_from: date(cert.valid_from),
    valid_until: date(cert.valid_to), error: String(sock.authorizationError || '') };
}

/**
 * Judge the certificate after the handshake. If it counts as verified, everything is as usual; otherwise only with an exactly matching pin.
 * @param {import('node:tls').TLSSocket} sock after the handshake (set up with rejectUnauthorized: false)
 * @param {string|null|undefined} pin pinned fingerprint or empty
 * @returns {CertificateError|null} null = continue; otherwise the error (abort the connection, send nothing)
 */
export function serverCertificateCheck(sock, pin) {
  if (sock.authorized) return null;
  const seen = fingerprintNormal(sock.getPeerCertificate()?.fingerprint256);
  const wanted = fingerprintNormal(pin);
  if (wanted && seen && seen === wanted) return null;
  if (wanted) return Object.assign(new Error('Das Zertifikat des Mailservers weicht vom angehefteten ab'), { code: 'PIN_ABWEICHUNG', seen });
  const code = String(sock.authorizationError || 'CERT_UNTRUSTED');
  return Object.assign(new Error('Zertifikat des Mailservers nicht vertrauenswürdig'), { code, seen });
}
