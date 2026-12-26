// Small FTPS client (implicit TLS, port 990) for the SD card of the Bambu printer: read and
// (only for "send file to Bambu") upload.
// User "bblp", password = LAN access code. The printer demands TLS on the data connection as well
// and the same TLS session as on the control connection (hence TLS 1.2 + session reuse).
import tls from 'node:tls';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { closeStream } from '../core/write-failure.js';
import { certificateCheck, certificateErrorText, CERTIFICATE_ERROR } from './printer-certificate.js';

/**
 * Does the data connection belong to the same (verified) printer as the control connection?
 * - Resumed TLS session (the normal case, the printer demands it): only a peer that knows the
 *   session keys of the already verified control connection can do it, which is the proof. Node delivers NO certificate
 *   in this case (getPeerCertificate() is empty); the earlier comparison of the fingerprints therefore reported
 *   "certificate does not match" every time (found on a real H2C, 01.12.: "print file could not be fetched").
 * - New session: then the fingerprint must equal that of the control connection.
 * @param {{ isSessionReused: () => boolean, getPeerCertificate: () => { fingerprint256?: string }|undefined }} data
 * @param {{ getPeerCertificate: () => { fingerprint256?: string }|undefined }} tax
 * @returns {boolean}
 */
export function dataChannelSafe(data, tax) {
  if (data.isSessionReused()) return true;
  const fp = data.getPeerCertificate()?.fingerprint256;
  return !!fp && fp === tax.getPeerCertificate()?.fingerprint256;
}

/** @type {import('node:tls').ConnectionOptions} */
const TLS_OPTS = { rejectUnauthorized: false, maxVersion: 'TLSv1.2', minVersion: 'TLSv1.2' };
const DEFAULT_MAX_DOWNLOAD_BYTES = 400 * 1024 * 1024;
/** A folder listing is far smaller; so is every answer on the control channel */
const MAX_LIST_BYTES = 4 * 1024 * 1024;
const MAX_REPLY_CHARS = 64 * 1024;
const FTPS_PORT = 990;             // implicit TLS
const DEFAULT_TIMEOUT_MS = 20000;  // control and data connection: this long silence, then abort
const FUTURE_TOLERANCE_MS = 2 * 86400000; // LIST without a year: if the date lies this far in the future, it is from the previous year
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LIST_LINE = /^([-dl])\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}:\d{2}|\d{4})\s+(.+)$/;

/**
 * Response of the FTP server.
 * @typedef {{ code: number, text: string }} FtpReply
 */
/**
 * Entry of a folder listing (date rough, from LIST, without seconds).
 * @typedef {{ name: string, size: number, dir: boolean, date: Date|null }} FtpEntry
 */
/**
 * Control connection: wait for the next response or send a command.
 * @typedef {{ reply: () => Promise<FtpReply>, cmd: (command: string, expect?: number[]) => Promise<FtpReply> }} ControlChannel
 */
/**
 * Logged-in FTPS session: read folders, download, upload, quit.
 * @typedef {{ list: (dir: string) => Promise<FtpEntry[]>, download: (remote: string, local: string, maxBytes?: number) => Promise<number>,
 *   upload: (local: string, remote: string) => Promise<number>, close: () => Promise<void> }} FtpsSession
 */

/** Hundreds group of the response code (1 = running, 2 = done, 3 = continue, 5 = error). @param {FtpReply} r @returns {number} */
const replyClass = (r) => Math.floor(r.code / 100);
const REPLY_DONE = 2;
const LOGIN_REFUSED = 530;
const REPLY_NO_DATA_CHANNEL = 425;

/**
 * Error with the response code of the server (e.code) so that callers can recognize e.g. 550.
 * @param {string} message
 * @param {number} code
 * @returns {Error & { code: number }}
 */
function ftpError(message, code) {
  return Object.assign(new Error(message), { code });
}

/** What the reply codes of RFC 959 mean for the user */
/** @type {Record<number, string>} */
const CODE_REASONS = {
  [REPLY_NO_DATA_CHANNEL]: 'Die Datenverbindung zum Drucker kam nicht zustande', 426: 'Die Übertragung wurde abgebrochen',
  451: 'Der Drucker konnte die Datei nicht lesen oder schreiben', 452: 'Die SD-Karte im Drucker ist voll', 530: 'Zugangscode falsch',
  550: 'Datei oder SD-Karte nicht verfügbar', 552: 'Die SD-Karte im Drucker ist voll', 553: 'Der Drucker lehnt Dateiname oder Speicherort ab (SD-Karte eingesteckt?)',
};
/** Error for a reply: German reason first, the server text after it. @param {string} label command without password @param {FtpReply} r */
const replyError = (label, r) => ftpError(`Drucker-FTP: ${CODE_REASONS[r.code] || `${label} abgelehnt`} (${r.text.replace(/\s+/g, ' ').trim()})`, r.code);

/** German reason for a failed connection (refused, unreachable, no TLS = wrong device). @param {any} e @param {string} where host:port @returns {Error} */
function connectError(e, where) {
  if (/Drucker-FTP/.test(e.message)) return e; // already worded (timeout)
  if (e.code === 'ECONNREFUSED') return new Error(`Drucker-FTP: ${where} lehnt die Verbindung ab (Drucker aus oder LAN-Zugriff aus?)`);
  if (['EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(e.code)) return new Error(`Drucker-FTP: ${where} nicht erreichbar`);
  if (e.code === 'ECONNRESET' || e.code === 'EPIPE') return new Error(`Drucker-FTP: ${where} hat die Verbindung beendet`);
  return new Error(`Drucker-FTP: keine verschlüsselte Verbindung mit ${where}. Ist das der Drucker? (${e.code || e.message})`);
}

/** Port of the data connection from the PASV response "(h1,h2,h3,h4,p1,p2)". @param {string} text @returns {number} */
function pasvPort(text) {
  const m = text.match(/(?<!\d)(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/);
  if (!m) throw new Error(`Drucker-FTP: unlesbare Antwort auf PASV (${text})`);
  return Number(m[5]) * 256 + Number(m[6]); // p1 is the high byte
}

/**
 * Date of a LIST line: "Mon DD HH:MM" (this or last year) or "Mon DD YYYY".
 * @param {number} month 0–11
 * @param {number} day
 * @param {string} timeOrYear
 * @param {Date} now
 * @returns {Date}
 */
function listDate(month, day, timeOrYear, now) {
  if (!timeOrYear.includes(':')) return new Date(Date.UTC(Number(timeOrYear), month, day));
  const [h, mi] = timeOrYear.split(':').map(Number);
  const date = new Date(Date.UTC(now.getUTCFullYear(), month, day, h, mi));
  if (date.getTime() - now.getTime() > FUTURE_TOLERANCE_MS) date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date;
}

/** Read one line of the LIST output (Unix format). @param {string} line @param {Date} now @returns {FtpEntry|null} */
function parseListLine(line, now) {
  const m = line.match(LIST_LINE);
  if (!m) return null;
  const month = MONTHS.indexOf(m[3].toLowerCase());
  const date = month >= 0 ? listDate(month, Number(m[4]), m[5], now) : null;
  return { name: m[6], size: Number(m[2]), dir: m[1] === 'd', date };
}

/**
 * Send a command and check the response (expect: allowed hundreds groups; empty = all).
 * The password never appears in the error message.
 * @param {tls.TLSSocket} ctrl
 * @param {() => Promise<FtpReply>} reply
 * @param {string} command
 * @param {number[]} [expect]
 * @returns {Promise<FtpReply>}
 */
async function sendCommand(ctrl, reply, command, expect) {
  const pending = reply();
  ctrl.write(`${command}\r\n`);
  const r = await pending;
  if (expect && !expect.includes(replyClass(r))) throw replyError(command.split(' ')[0] === 'PASS' ? 'PASS ***' : command, r);
  return r;
}

/**
 * Control connection: collect response lines and hand them to the waiting callers in order.
 * Responses nobody is waiting for yet (e.g. "226" before the end of the data connection) are kept.
 * @param {tls.TLSSocket} ctrl
 * @param {{ host: string, port: number, timeoutMs: number }} options
 * @returns {ControlChannel}
 */
function createControlChannel(ctrl, { host, port, timeoutMs }) {
  ctrl.setEncoding('utf8');
  let buf = '', dead = null;
  const waiters = [], queued = [], lines = [];
  const deliver = (r) => { const w = waiters.shift(); if (w) w.ok(r); else queued.push(r); };
  ctrl.on('data', (d) => {
    buf += d;
    if (buf.length + lines.join('').length > MAX_REPLY_CHARS) { ctrl.destroy(new Error('Drucker-FTP: Antwort zu groß')); return; }
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      lines.push(line);
      // a response is complete at "123 text" (not "123-text")
      if (/^\d{3} /.test(line)) deliver({ code: Number(line.slice(0, 3)), text: lines.splice(0).join('\n') });
    }
  });
  const failAll = (e) => { dead = e; while (waiters.length) waiters.shift().err(e); };
  ctrl.on('error', failAll);
  ctrl.on('close', () => failAll(new Error('Drucker-FTP: Verbindung geschlossen')));
  ctrl.setTimeout(timeoutMs, () => ctrl.destroy(new Error(`Drucker-FTP antwortet nicht (${host}:${port})`)));
  const reply = () => new Promise((ok, err) => { if (queued.length) ok(queued.shift()); else if (dead) err(dead); else waiters.push({ ok, err }); });
  return { reply, cmd: (command, expect) => sendCommand(ctrl, reply, command, expect) };
}

/**
 * Wait for the greeting, log in and switch to encrypted binary transfer.
 * @param {ControlChannel} control
 * @param {string} user
 * @param {string} pass
 * @returns {Promise<void>}
 */
async function login(control, user, pass) {
  const hello = await control.reply();
  if (hello.code !== 220) throw new Error(`Drucker-FTP: unerwartete Begrüßung. Ist das der Drucker? (${hello.text})`);
  await control.cmd(`USER ${user}`, [2, 3]);
  const answer = await control.cmd(`PASS ${pass}`);
  if (answer.code !== 230) throw answer.code === LOGIN_REFUSED ? ftpError('Drucker-FTP: Zugangscode falsch', LOGIN_REFUSED) : replyError('Anmeldung', answer);
  await control.cmd('PBSZ 0', [2]);
  await control.cmd('PROT P', [2]);
  await control.cmd('TYPE I', [2]);
}

/**
 * Open an FTPS session to the printer and log in.
 * @param {{ host: string, user?: string, pass: string, port?: number, timeoutMs?: number }} options
 * @returns {Promise<FtpsSession>}
 */
export async function ftpsSession({ host, user = 'bblp', pass, port = FTPS_PORT, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const ctrl = tls.connect({ host, port, ...TLS_OPTS });
  const control = createControlChannel(ctrl, { host, port, timeoutMs });
  await new Promise((ok, err) => { ctrl.once('secureConnect', ok); ctrl.once('error', (e) => { ctrl.destroy(); err(connectError(e, `${host}:${port}`)); }); });
  // certificate as remembered (TOFU, lib/printers/printer-certificate.js)? Otherwise disconnect before the password (access code) is sent
  if (!certificateCheck(ctrl, host, port)) { ctrl.destroy(); throw new Error(certificateErrorText(host)); }
  try { await login(control, user, pass); } catch (e) { ctrl.destroy(); throw e; } // the printer has few FTP connections: none stays open
  return createSessionApi(ctrl, control, { host, timeoutMs });
}

/**
 * Commands of a logged-in session: read folders, download, upload, quit.
 * @param {tls.TLSSocket} ctrl
 * @param {ControlChannel} control
 * @param {{ host: string, timeoutMs: number }} options
 * @returns {FtpsSession}
 */
function createSessionApi(ctrl, control, { host, timeoutMs }) {
  /**
   * Data connection via PASV, with the same TLS session. Do not wait for the TLS handshake; some servers
   * only start it after the command.
   * @param {string} hangMessage Error text if the data connection hangs
   * @returns {Promise<tls.TLSSocket>}
   */
  async function openDataSocket(hangMessage) {
    const pasv = await control.cmd('PASV', [2]);
    const sock = tls.connect({ host, port: pasvPort(pasv.text), session: ctrl.getSession(), ...TLS_OPTS });
    sock.once('secureConnect', () => { if (!dataChannelSafe(sock, ctrl)) sock.destroy(new Error(CERTIFICATE_ERROR)); });
    sock.setTimeout(timeoutMs, () => sock.destroy(new Error(hangMessage)));
    return sock;
  }
  /**
   * Send a transfer command: 1xx (running) or 2xx (already done), otherwise close the data connection.
   * @param {tls.TLSSocket} sock
   * @param {string} command
   * @param {string} label for error messages
   * @returns {Promise<FtpReply>}
   */
  async function startTransfer(sock, command, label) {
    const start = await control.cmd(command);
    if (replyClass(start) !== 1 && replyClass(start) !== 2) { sock.destroy(); throw replyError(label, start); }
    return start;
  }
  /**
   * During the transfer the control connection is silent; do not trigger a timeout there.
   * @template T
   * @param {() => Promise<T>} work
   * @returns {Promise<T>}
   */
  async function whileControlQuiet(work) {
    ctrl.setTimeout(0);
    try { return await work(); } finally { ctrl.setTimeout(timeoutMs); }
  }
  /** After 1xx the completion message (226) comes at the end. @param {FtpReply} start @param {string} label @returns {Promise<void>} */
  async function awaitTransferEnd(start, label) {
    if (replyClass(start) !== 1) return;
    const finish = await control.reply();
    if (replyClass(finish) !== 2) throw replyError(label, finish);
  }
  /**
   * A broken data connection: the printer usually says why on the control connection (426, 552); otherwise name the break.
   * @param {Error} cause error of the data connection
   * @param {string} label command name
   * @returns {Promise<never>}
   */
  async function transferBroken(cause, label) {
    const finish = await control.reply().catch(() => null); // no reply: the reason of the cause below is all there is
    if (finish && replyClass(finish) !== REPLY_DONE) throw replyError(label, finish);
    throw /Drucker-FTP|Datei zu groß/.test(cause.message) ? cause : new Error(`Drucker-FTP: Die Übertragung wurde abgebrochen (${cause.message})`);
  }
  /**
   * Command with a data connection (LIST, RETR): received chunks go to sink.
   * @param {string} command
   * @param {(chunk: Buffer) => void} sink throws → abort the transfer
   * @returns {Promise<void>}
   */
  async function data(command, sink) {
    const sock = await openDataSocket('Drucker-FTP: Datenübertragung hängt');
    const done = new Promise((ok, err) => { sock.on('error', err); sock.on('end', ok); sock.on('close', ok); });
    done.catch(() => {}); // the error arrives at the await below; do not count it as unhandled before
    sock.on('data', (d) => { try { sink(d); } catch (e) { sock.destroy(e); } });
    const start = await startTransfer(sock, command, command);
    try { await whileControlQuiet(() => done); } catch (e) {
      if (replyClass(start) !== 1 || /Datei zu groß/.test(e.message)) throw e;
      await transferBroken(e, command);
    }
    await awaitTransferEnd(start, command);
  }

  return {
    /**
     * Lists the files of a folder (LIST); if the folder is missing (550), the list is empty.
     * @param {string} dir Folder on the printer
     * @returns {Promise<FtpEntry[]>} [{ name, size, dir, date }]
     */
    async list(dir) {
      const chunks = /** @type {Buffer[]} */ ([]);
      let size = 0;
      /** Keep a piece of the listing, within the limit. @param {Buffer} d @returns {void} */
      const keep = (d) => { size += d.length; if (size > MAX_LIST_BYTES) throw new Error('Drucker-FTP: Datei zu groß (Dateiliste)'); chunks.push(d); };
      try { await data(`LIST ${dir}`, keep); } catch (e) { if (e.code === 550) return []; throw e; }
      const now = new Date();
      return Buffer.concat(chunks).toString('utf8').split(/\r?\n/).map((l) => parseListLine(l, now)).filter(Boolean);
    },
    /**
     * Downloads a file, first to .part, then rename; above maxBytes it aborts and the partial file is deleted.
     * @param {string} remote Path on the printer
     * @param {string} local Target path
     * @param {number} [maxBytes] at most this many bytes
     * @returns {Promise<number>} Size in bytes
     */
    async download(remote, local, maxBytes = DEFAULT_MAX_DOWNLOAD_BYTES) {
      const tmp = `${local}.part`;
      const fileStream = fs.createWriteStream(tmp);
      let size = 0;
      /** @type {Error|null} */ let writeError = null;
      fileStream.on('error', (e) => { writeError = e; }); // disk full or folder gone: without a listener the app would stop
      try {
        await data(`RETR ${remote}`, (d) => {
          size += d.length;
          if (size > maxBytes) throw new Error('Datei zu groß');
          if (writeError) throw new Error(`Druckdatei lässt sich nicht speichern (${writeError.message})`);
          fileStream.write(d);
        });
        await /** @type {Promise<void>} */ (new Promise((ok, err) => fileStream.end((/** @type {Error|null|undefined} */ e) => {
          const failed = e || writeError;
          if (failed) err(new Error(`Druckdatei lässt sich nicht speichern (${failed.message})`)); else ok();
        })));
        fs.renameSync(tmp, local);
        return size;
      } catch (e) {
        await closeStream(fileStream);
        try { fs.unlinkSync(tmp); } catch { /* never created */ }
        throw e;
      }
    },
    /**
     * Uploads a file (feature "bambu_send"): STOR over a TLS data connection with the same session.
     * @param {string} local Path of the file here
     * @param {string} remote Target path on the printer
     * @returns {Promise<number>} bytes sent
     */
    async upload(local, remote) {
      const sock = await openDataSocket('Drucker-FTP: Hochladen hängt');
      sock.on('error', () => { /* arrives via pipeline */ });
      const start = await startTransfer(sock, `STOR ${remote}`, 'STOR');
      let size = 0;
      await whileControlQuiet(async () => {
        const fileStream = fs.createReadStream(local);
        fileStream.on('data', (d) => { size += d.length; });
        // pipeline aborts cleanly on errors on both sides (pipe + 'end' would wait forever)
        await pipeline(fileStream, sock);
      }).catch((e) => (replyClass(start) === 1 ? transferBroken(e, 'STOR') : Promise.reject(e)));
      await awaitTransferEnd(start, 'STOR');
      return size;
    },
    async close() { try { await control.cmd('QUIT'); } catch { /* connection already disconnected, it is closed anyway */ } ctrl.destroy(); },
  };
}
