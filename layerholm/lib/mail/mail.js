// Send email (feature "email"): a small SMTP client of our own – without a third-party library.
//   Connection: "ssl" (port 465, TLS from the start), "starttls" (port 587, unencrypted first, then STARTTLS – mandatory)
//   or "none" (only for a mail server on your own network). Certificates are always checked; a pinned certificate (pin,
//   lib/mail/mail-certificate.js) applies only if the normal check fails, and is compared over TLS before every SMTP command.
//   Login: AUTH PLAIN or LOGIN (whichever the server offers), only over an encrypted connection.
//   Message: MIME multipart/mixed with text and HTML parts and attachments (Base64), headers per RFC 2047 (UTF-8).
import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';
import crypto from 'node:crypto';
import { domainToASCII } from 'node:url';
import { mailErrorInfo, isCertificateError } from './mail-errors.js';
import { serverCertificateCheck, certificateInfo, fingerprintShort, fingerprintNormal } from './mail-certificate.js';
import { cutText } from '../../shared/cut-text.js';

/** @typedef {import('./mail-certificate.js').CertificateError} CertificateError */

export const EMAIL_RE = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[A-Za-z]{2,}$/;
const DEFAULT_PORTS = { ssl: 465, starttls: 587, none: 25 };
// 45 bytes of UTF-8 → 60 characters of Base64: this way every "encoded word" stays under 75 characters
const ENCODED_WORD_BYTES = 45;
/** Line length for Base64 in MIME (RFC 2045: at most 76 characters) */
const BASE64_LINE = 76;
/** at most this much of the mail server's reply goes into the error message */
const MAX_ERROR_TEXT = 160;
const MAX_REPLY_CHARS = 64 * 1024; // an SMTP reply is a few lines
/** at most this much of the mail server name goes into the log */
const MAX_HOST_LOG = 100;
/** Default timeout for a whole SMTP session (ms) */
const SMTP_TIMEOUT_MS = 30000;
/** Random part of the MIME boundary lines in bytes */
const BOUNDARY_RANDOM_BYTES = 8;
// Leave the socket open briefly after QUIT so the server can send its goodbye cleanly
const CLOSE_DELAY_MS = 500;
/** SMTP reply codes: greeting/success (2xx), "ready for TLS" */
const SMTP_OK = [200];
const SMTP_STARTTLS_READY = [220];
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/**
 * An address as the mail server takes it: the domain in its ASCII form (Punycode). Umlauts before the @ would need SMTPUTF8 and are refused.
 * @param {unknown} address
 * @param {string} what "Absender-Adresse", "Empfänger-Adresse" …, starts the message
 * @param {string} [invalid] message for an address that is none
 * @returns {string}
 */
function wireAddress(address, what, invalid = `${what} ungültig`) {
  const text = String(address || '');
  if (!EMAIL_RE.test(text)) throw new Error(invalid);
  const at = text.lastIndexOf('@'), name = text.slice(0, at), host = domainToASCII(text.slice(at + 1));
  if (!PRINTABLE_ASCII.test(name)) throw new Error(`${what}: Vor dem @ stehen Umlaute oder Sonderzeichen. Mailserver nehmen das nicht an.`);
  if (!host) throw new Error(invalid);
  return `${name}@${host}`;
}

/**
 * Open SMTP connection.
 * @typedef {object} SmtpConnection
 * @property {net.Socket|tls.TLSSocket} sock
 * @property {string} buf reply texts not yet collected
 * @property {Array<{ ok: Function, rej: Function }>} waiters
 * @property {Error|null} failErr
 * @property {boolean} locked TLS is up, the certificate is not yet judged: send nothing, accept nothing
 * @property {(line: string|null, want: number[], hide?: string) => Promise<{ code: number, text: string }>} cmd
 * @property {() => Promise<void>} upgradeToTls
 * @property {() => void} quit
 * @property {() => void} close
 */

/** Headers must not contain line breaks (otherwise headers could be injected). @param {unknown} s @returns {string} */
const noCrlf = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();

/**
 * Header text per RFC 2047: pure ASCII stays, otherwise UTF-8/Base64 in chunks of at most 75 characters per
 * "encoded word" (several chunks separated by line break + space; characters are never split).
 * @param {string} s
 * @returns {string}
 */
const encWord = (s) => {
  if (PRINTABLE_ASCII.test(s)) return s;
  const parts = [];
  let current = '';
  for (const ch of s) {
    if (Buffer.byteLength(current + ch) > ENCODED_WORD_BYTES) { parts.push(current); current = ''; }
    current += ch;
  }
  if (current) parts.push(current);
  return parts.map((p) => `=?UTF-8?B?${Buffer.from(p, 'utf8').toString('base64')}?=`).join('\r\n ');
};
/**
 * Display name in quotes (otherwise "Muster, 3D-Druck" would be two addresses); non-ASCII as encoded word.
 * @param {string|undefined} name display name (may be missing)
 * @param {string} email address
 * @returns {string} value for From/To
 */
const addr = (name, email) => {
  const cleanName = noCrlf(name);
  if (!cleanName) return `<${email}>`;
  return `${PRINTABLE_ASCII.test(cleanName) ? `"${cleanName.replace(/[\\"]/g, '\\$&')}"` : encWord(cleanName)} <${email}>`;
};
/**
 * ASCII fallback of a file name (old programs; without quotes and backslash).
 * @param {string} fileName file name
 * @returns {string}
 */
const asciiFileName = (fileName) => fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

/**
 * File name of an attachment: ASCII fallback for old programs plus filename* per RFC 2231 (UTF-8, percent-encoded).
 * @param {string} fileName file name
 * @returns {string} parameter for Content-Disposition
 */
const fileParams = (fileName) => {
  const ascii = asciiFileName(fileName);
  if (PRINTABLE_ASCII.test(fileName)) return `filename="${ascii}"`;
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
};
/**
 * Content as Base64 for a MIME part.
 * @param {Buffer|string} buf data
 * @returns {string} Base64 in lines of 76 characters, each with CRLF
 */
const b64lines = (buf) => Buffer.from(buf).toString('base64').replace(new RegExp(`.{1,${BASE64_LINE}}`, 'g'), '$&\r\n');

/**
 * Assemble the MIME message (header, text/HTML, attachments), CRLF line endings.
 * @param {{ fromName?: string, from: string, to: string[], subject: string, text?: string, html?: string,
 *   attachments?: Array<{ filename: string, contentType?: string, content: Buffer }>, replyTo?: string, important?: boolean }} message
 * @returns {string}
 */
export function buildMessage({ fromName, from, to, subject, text, html, attachments = [], replyTo, important = false }) {
  const boundary = (kind) => `=_lh_${kind}_${crypto.randomBytes(BOUNDARY_RANDOM_BYTES).toString('hex')}`;
  const mixed = boundary('m'), old = boundary('a');
  const host = String(from).split('@')[1] || 'layerholm.local';
  const head = [
    `From: ${addr(fromName, from)}`, `To: ${to.map((t) => `<${t}>`).join(', ')}`, `Subject: ${encWord(noCrlf(subject))}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${host}>`, 'MIME-Version: 1.0',
    ...(replyTo ? [`Reply-To: <${replyTo}>`] : []), ...(important ? ['X-Priority: 1', 'Importance: high'] : []), 'X-Mailer: Layerholm',
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ];
  const part = (type, body) => `Content-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64lines(Buffer.from(body, 'utf8'))}`;
  const lines = [...head, '', `--${mixed}`, `Content-Type: multipart/alternative; boundary="${old}"`, '',
    `--${old}`, part('text/plain', text || ''), ...(html ? [`--${old}`, part('text/html', html)] : []), `--${old}--`];
  for (const attachment of attachments) {
    const fileName = noCrlf(attachment.filename);
    lines.push(`--${mixed}`, `Content-Type: ${attachment.contentType || 'application/octet-stream'}; name="${asciiFileName(fileName)}"`,
      'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; ${fileParams(fileName)}`, '', b64lines(attachment.content));
  }
  lines.push(`--${mixed}--`, '');
  return lines.join('\r\n');
}

/**
 * Derive connection data from the settings.
 * @param {{ host?: string, port?: number, secure?: string, pin?: string }} cfg
 * @returns {{ host: string, mode: 'ssl'|'starttls'|'none', port: number, sni: { servername?: string }, pin: string }}
 */
function prepareConnection(cfg) {
  const host = String(cfg.host || '').trim();
  if (!host) throw new Error('Mailserver fehlt');
  const mode = /** @type {'ssl'|'starttls'|'none'} */ (['ssl', 'starttls', 'none'].includes(String(cfg.secure)) ? cfg.secure : 'starttls');
  const port = Number(cfg.port) || DEFAULT_PORTS[mode];
  const sni = net.isIP(host) ? {} : { servername: host }; // server name only for names, not for IP addresses
  return { host, mode, port, sni, pin: fingerprintNormal(cfg.pin) };
}

/**
 * Validate input and derive connection data.
 * @param {{ host?: string, port?: number, secure?: string, from?: string, pin?: string }} cfg
 * @param {{ to: string|string[], replyTo?: string }} msg
 * @returns {{ host: string, to: string[], wire: { from: string, to: string[], replyTo?: string },
 *   mode: 'ssl'|'starttls'|'none', port: number, sni: { servername?: string }, pin: string }}
 */
function prepareSend(cfg, msg) {
  const connection = prepareConnection(cfg);
  const from = wireAddress(cfg.from, 'Absender-Adresse', 'Absender-Adresse fehlt oder ist ungültig');
  const to = [...new Set((Array.isArray(msg.to) ? msg.to : [msg.to]).map((x) => String(x || '').trim()).filter(Boolean))];
  if (!to.length) throw new Error('Empfänger-Adresse ungültig');
  const wire = { from, to: to.map((x) => wireAddress(x, 'Empfänger-Adresse')), replyTo: msg.replyTo ? wireAddress(msg.replyTo, 'Antwort-Adresse') : undefined };
  return { ...connection, to, wire };
}

/**
 * Hand complete replies from the buffer to the waiting callers (one per caller).
 * A reply is complete with the last line "123 …" or just "123" (not "123-…", those are continuation lines).
 * @param {SmtpConnection} conn
 * @returns {void}
 */
function deliverReplies(conn) {
  for (;;) {
    const m = conn.buf.match(/(^|\r\n)(\d{3})(?: [^\r\n]*)?\r\n/);
    if (!m || !conn.waiters.length) return;
    const end = m.index + m[0].length;
    const text = conn.buf.slice(0, end);
    conn.buf = conn.buf.slice(end);
    conn.waiters.shift().ok({ code: Number(m[2]), text });
  }
}

/**
 * Data handler of the connection: collects the reply lines. An endless reply ends the connection instead of filling the memory.
 * @param {SmtpConnection} conn
 * @param {(e: Error) => void} fail
 * @returns {(data: Buffer) => void}
 */
const replyCollector = (conn, fail) => (data) => {
  if (conn.locked) return;
  conn.buf += data.toString('latin1');
  deliverReplies(conn);
  if (conn.buf.length > MAX_REPLY_CHARS) { fail(new Error('Mailserver schickt eine viel zu lange Antwort')); conn.sock.destroy(); }
};

/**
 * Send a command (line = null: just wait for a reply) and check the reply code.
 * @param {SmtpConnection} conn
 * @param {() => Promise<{ code: number, text: string }>} reply
 * @param {string|null} line
 * @param {number[]} want allowed codes or hundreds (200 = 2xx)
 * @param {string} [hide] name instead of the command in the error message (credentials never in messages)
 * @returns {Promise<{ code: number, text: string }>}
 */
async function smtpCommand(conn, reply, line, want, hide) {
  if (line !== null && conn.locked) throw new Error('Zertifikat des Mailservers nicht geprüft, nichts gesendet');
  if (line !== null) conn.sock.write(`${line}\r\n`);
  const r = await reply();
  if (want.includes(Math.floor(r.code / 100) * 100) || want.includes(r.code)) return r;
  throw new Error(`Mailserver: ${hide ? hide : (line || 'Begrüßung').split(' ')[0]} → ${cutText(r.text.trim().split('\r\n').pop(), MAX_ERROR_TEXT)}`);
}

/**
 * Switch an existing plaintext connection to TLS (after "220" to STARTTLS).
 * @param {SmtpConnection} conn
 * @param {{ host: string, sni: object, tlsOptions: tls.ConnectionOptions, judge: (s: tls.TLSSocket) => CertificateError|null,
 *   onData: (data: Buffer) => void, onClose: () => void, wire: (s: net.Socket) => void }} handlers
 * @returns {Promise<void>}
 */
async function upgradeToTls(conn, { host, sni, tlsOptions, judge, onData, onClose, wire }) {
  // Whatever is still unencrypted in the buffer now can only have been injected (reply injection,
  // CVE-2011-0411 pattern) – otherwise it would later count as the reply to EHLO/AUTH over TLS
  if (conn.buf.length) throw new Error('Mailserver: unerwartete Daten nach STARTTLS, Verbindung abgebrochen');
  conn.buf = '';
  const plain = conn.sock;
  plain.removeListener('data', onData); plain.removeListener('close', onClose);
  conn.locked = true;
  conn.sock = tls.connect({ socket: plain, host, ...sni, ...tlsOptions });
  wire(conn.sock);
  await new Promise((ok, rej) => { conn.sock.once('secureConnect', ok); conn.sock.once('error', rej); });
  // Judge the certificate over TLS before the first command (on error: close the connection, nothing sent)
  const error = judge(/** @type {tls.TLSSocket} */ (conn.sock));
  if (error) throw certificateRejected(conn.sock, host, error);
  conn.locked = false;
}

/**
 * Close the connection because of the certificate and prepare the error for the log.
 * @param {net.Socket} sock
 * @param {string} host
 * @param {CertificateError} error
 * @returns {Error}
 */
function certificateRejected(sock, host, error) {
  sock.destroy();
  if (error.code === 'PIN_ABWEICHUNG') {
    console.error(`E-Mail: Mailserver ${host.slice(0, MAX_HOST_LOG)} zeigt ein anderes Zertifikat als das angeheftete (${fingerprintShort(error.seen || '')}), `
      + 'getrennt, nichts gesendet');
  }
  return error;
}

/**
 * After the TLS handshake: if the certificate is verified, release; otherwise close the connection and report the error.
 * @param {SmtpConnection} conn
 * @param {string} host
 * @param {CertificateError|null} error result of the judgement (null = fine)
 * @param {(e: Error) => void} onErr
 * @returns {void}
 */
function sslRelease(conn, host, error, onErr) {
  if (error) onErr(certificateRejected(conn.sock, host, error));
  else conn.locked = false;
}

/**
 * How the mail server's certificate is checked. With a pin or for detection, the app judges it itself after the handshake
 * (which then always succeeds); otherwise Node aborts on every certificate error.
 * @param {string|undefined} pin pinned fingerprint
 * @param {boolean|undefined} detection only view the certificate
 * @returns {{ tlsOptions: tls.ConnectionOptions, judge: (s: tls.TLSSocket) => CertificateError|null }}
 */
function certificateRules(pin, detection) {
  return { tlsOptions: { rejectUnauthorized: !(pin || detection) }, judge: (s) => (detection ? null : serverCertificateCheck(s, pin)) };
}

/**
 * SMTP connection: reads replies (also multi-line) and sends commands; can switch to TLS (STARTTLS).
 * @param {{ host: string, port: number, mode: string, sni: object, timeoutMs: number, pin?: string, detection?: boolean }} options
 *   pin: pinned fingerprint; detection: only view the certificate (do not judge it)
 * @returns {SmtpConnection}
 */
function connectSmtp({ host, port, mode, sni, timeoutMs, pin, detection }) {
  const { tlsOptions, judge } = certificateRules(pin, detection);
  // Commands (cmd, upgradeToTls, quit, close) are added below
  const conn = /** @type {SmtpConnection} */ ({ sock: mode === 'ssl' ? tls.connect({ host, port, ...sni, ...tlsOptions }) : net.connect({ host, port }),
    buf: '', waiters: [], failErr: null, locked: mode === 'ssl' });
  // latin1: every byte one character – a UTF-8 character that arrives split across two packets does not break this way
  // (the replies are only searched for codes and ASCII words)
  const onData = replyCollector(conn, (e) => onErr(e));
  const onErr = (e) => { conn.failErr = conn.failErr || e; conn.waiters.splice(0).forEach((w) => w.rej(conn.failErr)); };
  const onClose = () => onErr(new Error('Mailserver hat die Verbindung beendet'));
  const wire = (s) => { s.on('data', onData); s.on('error', onErr); s.on('close', onClose); };
  wire(conn.sock);
  // Judge before the server's greeting; the first command (EHLO) goes out only after it
  if (mode === 'ssl') conn.sock.once('secureConnect', () => sslRelease(conn, host, judge(/** @type {tls.TLSSocket} */ (conn.sock)), onErr));
  const timer = setTimeout(() => onErr(new Error('Mailserver antwortet nicht')), timeoutMs);
  const reply = () => new Promise((ok, rej) => { if (conn.failErr) { rej(conn.failErr); return; } conn.waiters.push({ ok, rej }); deliverReplies(conn); });
  conn.cmd = (line, want, hide) => smtpCommand(conn, reply, line, want, hide);
  conn.upgradeToTls = () => upgradeToTls(conn, { host, sni, tlsOptions, judge, onData, onClose, wire });
  conn.quit = () => { conn.sock.removeListener('close', onClose); conn.sock.write('QUIT\r\n'); };
  conn.close = () => { clearTimeout(timer); conn.sock.removeListener('close', onClose); setTimeout(() => conn.sock.destroy(), CLOSE_DELAY_MS).unref(); };
  return conn;
}

/**
 * STARTTLS is mandatory for "starttls" (no silently continuing without encryption); then EHLO again.
 * @param {SmtpConnection} conn
 * @param {{ text: string }} ehlo reply to the first EHLO
 * @param {string} me own host name
 * @returns {Promise<{ code: number, text: string }>} reply to the EHLO over TLS
 */
async function startTls(conn, ehlo, me) {
  if (!/STARTTLS/i.test(ehlo.text)) throw new Error('Mailserver bietet kein STARTTLS an. Verbindung „SSL/TLS“ (Port 465) wählen');
  await conn.cmd('STARTTLS', [220]);
  await conn.upgradeToTls();
  return conn.cmd(`EHLO ${me}`, [200]);
}
/**
 * AUTH PLAIN if offered (or if LOGIN is not offered), otherwise AUTH LOGIN.
 * @param {SmtpConnection} conn
 * @param {string} ehloText
 * @param {{ user: string, pass?: string }} cfg
 * @returns {Promise<void>}
 */
async function authenticate(conn, ehloText, cfg) {
  const offered = (ehloText.match(/AUTH[ =]([^\r\n]*)/i) || [])[1] || '';
  if (/PLAIN/i.test(offered) || !/LOGIN/i.test(offered)) {
    await conn.cmd(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass || ''}`).toString('base64')}`, [235], 'Anmeldung');
    return;
  }
  await conn.cmd('AUTH LOGIN', [334], 'Anmeldung');
  await conn.cmd(Buffer.from(cfg.user).toString('base64'), [334], 'Anmeldung (Benutzer)');
  await conn.cmd(Buffer.from(cfg.pass || '').toString('base64'), [235], 'Anmeldung (Passwort)');
}

/**
 * Send mail via SMTP (one session, raw errors).
 * @param {{ host: string, port?: number, secure?: 'ssl'|'starttls'|'none', user?: string, pass?: string, from: string, from_name?: string, pin?: string }} cfg
 *   mail server and sender (pin: pinned certificate fingerprint)
 * @param {{ to: string|string[], subject: string, text?: string, html?: string, attachments?: Array<object>, replyTo?: string, important?: boolean }} msg message
 * @param {{ timeoutMs?: number }} [options] timeoutMs: timeout for the whole session
 * @returns {Promise<{ ok: true, to: string[] }>}
 */
async function sendSession(cfg, msg, { timeoutMs = SMTP_TIMEOUT_MS } = {}) {
  const { host, to, wire, mode, port, sni, pin } = prepareSend(cfg, msg);
  const conn = connectSmtp({ host, port, mode, sni, timeoutMs, pin });
  try {
    await conn.cmd(null, [200]);
    const me = os.hostname().replace(/[^\w.-]/g, '') || 'layerholm';
    let ehlo = await conn.cmd(`EHLO ${me}`, [200]);
    if (mode === 'starttls') ehlo = await startTls(conn, ehlo, me);
    if (cfg.user && mode === 'none') throw new Error('Anmeldung nur über eine verschlüsselte Verbindung (SSL/TLS oder STARTTLS)');
    if (cfg.user) await authenticate(conn, ehlo.text, /** @type {{ user: string, pass?: string }} */ (cfg)); // user was just validated
    await conn.cmd(`MAIL FROM:<${wire.from}>`, [250]);
    for (const recipient of wire.to) await conn.cmd(`RCPT TO:<${recipient}>`, [250, 251]);
    await conn.cmd('DATA', [354]);
    const data = buildMessage({
      fromName: cfg.from_name, from: wire.from, to: wire.to, subject: msg.subject, text: msg.text, html: msg.html, attachments: msg.attachments,
      replyTo: wire.replyTo, important: msg.important,
    }).replace(/\r\n\./g, '\r\n..'); // double a dot at the start of a line
    conn.sock.write(`${data}\r\n.\r\n`);
    // the answer to the message itself: 552 and 554 refuse this one mail, the server works for others
    await conn.cmd(null, [250], 'Nachricht').catch((e) => { throw Object.assign(e, { refused: MESSAGE_REFUSED.test(e.message) }); });
    conn.quit();
    return { ok: true, to };
  } finally { conn.close(); }
}

/**
 * View the certificate the mail server presents: connect up to the TLS handshake, read the certificate, disconnect at once. No
 * login and no mail goes out (for "starttls" only EHLO and STARTTLS, which precede the handshake). For detection after
 * a certificate error, so the user can compare and pin the certificate.
 * @param {{ host: string, port?: number, secure?: 'ssl'|'starttls'|'none' }} cfg Mailserver
 * @param {{ timeoutMs?: number }} [options] timeoutMs: waiting time
 * @returns {Promise<ReturnType<typeof certificateInfo>>} null if no certificate could be read (unencrypted, error)
 */
export async function certificateExplore(cfg, { timeoutMs = SMTP_TIMEOUT_MS } = {}) {
  const { host, mode, port, sni } = prepareConnection(cfg);
  if (mode === 'none') return null;
  const conn = connectSmtp({ host, port, mode, sni, timeoutMs, detection: true });
  try {
    await conn.cmd(null, SMTP_OK);
    if (mode === 'starttls' && !(await starttlsBuild(conn))) return null;
    return certificateInfo(/** @type {tls.TLSSocket} */ (conn.sock));
  } finally { conn.sock.destroy(); conn.close(); }
}

/**
 * For discovery: EHLO, STARTTLS and TLS handshake (without checking the certificate).
 * @param {SmtpConnection} conn connection after the greeting
 * @returns {Promise<boolean>} false if the server does not offer STARTTLS
 */
async function starttlsBuild(conn) {
  const ehlo = await conn.cmd(`EHLO ${os.hostname().replace(/[^\w.-]/g, '') || 'layerholm'}`, SMTP_OK);
  if (!/STARTTLS/i.test(ehlo.text)) return false;
  await conn.cmd('STARTTLS', SMTP_STARTTLS_READY);
  await conn.upgradeToTls();
  return true;
}

/** Reply to the sent message that refuses its content or size (RFC 5321) */
const MESSAGE_REFUSED = /→ (552|554)\b/;

/**
 * Send mail via SMTP. If it fails, an error with readable text (without password, with error code) and `hint`
 * (what to do, or empty) is thrown; one line in the server log names mail server, port and connection (without credentials and recipients).
 * @param {{ host: string, port?: number, secure?: 'ssl'|'starttls'|'none', user?: string, pass?: string, from: string, from_name?: string }} cfg
 *   mail server and sender
 * @param {{ to: string|string[], subject: string, text?: string, html?: string, attachments?: Array<object>, replyTo?: string, important?: boolean }} msg message
 * @param {{ timeoutMs?: number }} [options] timeoutMs: timeout for the whole session
 * @returns {Promise<{ ok: true, to: string[] }>}
 * @throws {Error & { hint: string, code: string }} error with prepared text
 */
export async function sendMail(cfg, msg, options) {
  try {
    return await sendSession(cfg, msg, options);
  } catch (e) {
    const info = mailErrorInfo(e, cfg);
    const mode = ['ssl', 'starttls', 'none'].includes(String(cfg.secure)) ? String(cfg.secure) : 'starttls';
    const port = Number(cfg.port) || DEFAULT_PORTS[/** @type {'ssl'|'starttls'|'none'} */ (mode)];
    console.error(`E-Mail-Versand gescheitert (${String(cfg.host || '').slice(0, MAX_HOST_LOG)}:${port}, ${mode}): ${info.text}`);
    throw Object.assign(new Error(info.text), { hint: info.hint, code: info.code, refused: !!(/** @type {any} */ (e).refused) });
  }
}
