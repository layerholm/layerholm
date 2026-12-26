// Instant scan through clamd (M4, concept 4.4 and 7.3): plain Node, no child process. The file goes via the INSTREAM method over the socket (Unix socket, named pipe or
// TCP to an IP address that the operator sets). Entry point: createClamd(target, opt) → { scan(filePath) }. The gateway connects nowhere else (SEC-12).
// Answer: { status: 'clean' | 'found' | 'error', signature?, reason? }. Every failure (not reachable, timeout, "size limit exceeded", unknown answer)
// is "error", never "clean". Operations note: clamd rejects streams above StreamMaxLength (default 25 MB) - set it to at least 50M in clamd.conf.
import fs from 'node:fs';
import net from 'node:net';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const CONNECT_MS = 5000;
/** Deadline for a whole scan; longer than reloading the signatures (clamd without ConcurrentDatabaseReload blocks for about 40 s, bk2-5),
 * after that "error" (strict: 503 "try again later") */
export const TOTAL_MS = 120000;
const BLOCK_BYTES = 65536;
const ANSWER_MAX = 1024;
const HEAD_BYTES = 4;
const SHORT_MS = 300;
const COMMAND = 'zINSTREAM\0';
/**
 * Pause, then an empty text (for "wait briefly for the answer").
 * @param {number} ms
 * @returns {Promise<string>}
 */
const pause = (ms) => new Promise((resolve) => { setTimeout(() => resolve(''), ms); });
/** Signature names consist of letters, digits and punctuation; everything else is dropped (the name goes into the log and to the app). */
const SIGNATURE_CHARS = /[^A-Za-z0-9._:+\-/]/g;
const SIGNATURE_MAX = 80;

/**
 * Evaluate the answer of clamd: "stream: OK", "stream: <name> FOUND" or "… ERROR".
 * @param {string} text
 * @returns {{ status: 'clean'|'found'|'error', signature?: string, reason?: string }}
 */
export function valueAnswerOut(text) {
  const t = text.replace(/\0/g, '').trim();
  if (/^stream: OK$/.test(t)) return { status: 'clean' };
  const fund = /^stream: (.+) FOUND$/.exec(t);
  if (fund) return { status: 'found', signature: fund[1].replace(SIGNATURE_CHARS, '').slice(0, SIGNATURE_MAX) || 'unknown' };
  if (/ERROR$/.test(t)) return { status: 'error', reason: /size limit/i.test(t) ? 'Datei größer als StreamMaxLength von clamd' : 'clamd meldet einen Fehler' };
  return { status: 'error', reason: 'unerwartete Antwort von clamd' };
}

/**
 * Open the connection to clamd.
 * @param {{ path: string }|{ host: string, port: number }} target
 * @returns {Promise<net.Socket>}
 */
function connect(target) {
  return new Promise((resolve, reject) => {
    const s = net.createConnection('path' in target ? { path: target.path } : { host: target.host, port: target.port });
    const deadline = setTimeout(() => { s.destroy(); reject(new Error('clamd nicht erreichbar (Zeitüberschreitung beim Verbinden)')); }, CONNECT_MS);
    s.once('connect', () => { clearTimeout(deadline); resolve(s); });
    s.once('error', (e) => { clearTimeout(deadline); reject(new Error(`clamd nicht erreichbar (${/** @type {any} */ (e).code || e.message})`)); });
  });
}

/**
 * Read bytes in memory in chunks (for images that the gateway does not write to a file first).
 * @param {Buffer} bytes
 * @returns {Readable}
 */
function blocksOf(bytes) {
  return Readable.from(blockParts(bytes));
}

/**
 * Split bytes into chunks.
 * @param {Buffer} bytes
 * @returns {Generator<Buffer>}
 */
function* blockParts(bytes) {
  for (let i = 0; i < bytes.length; i += BLOCK_BYTES) yield bytes.subarray(i, i + BLOCK_BYTES);
}

/**
 * Send a file (or bytes in memory) to clamd chunk by chunk: each chunk is preceded by a 4-byte length (big-endian), the end is a chunk of length 0.
 * The connection stays open for the answer.
 * @param {net.Socket} s
 * @param {string|Buffer} file Path or bytes
 * @returns {Promise<void>}
 */
async function sendFile(s, file) {
  const frame = new Transform({
    /** Pass on a chunk with its length header. */
    transform(block, _encoding, on) {
      const head = Buffer.alloc(HEAD_BYTES);
      head.writeUInt32BE(block.length, 0);
      on(null, Buffer.concat([head, block]));
    },
    /** Append the closing chunk of length 0. */
    flush(on) { on(null, Buffer.alloc(HEAD_BYTES)); },
  });
  s.write(COMMAND);
  await pipeline(typeof file === 'string' ? fs.createReadStream(file, { highWaterMark: BLOCK_BYTES }) : blocksOf(file), frame, s, { end: false });
}

/**
 * Read the answer until clamd closes the connection or sends the end character.
 * @param {net.Socket} s
 * @returns {Promise<string>}
 */
function readAnswer(s) {
  return new Promise((resolve, reject) => {
    let text = '';
    s.on('data', (d) => { text += d.toString('utf8'); if (text.length > ANSWER_MAX) s.destroy(); if (/[\0\n]$/.test(text)) resolve(text); });
    s.once('end', () => resolve(text));
    s.once('close', () => resolve(text));
    s.once('error', reject);
  });
}

/**
 * Result when the scan failed: if clamd rejects the stream early (e.g. too large), sending stops and the answer before it names the reason.
 * @param {unknown} e Error of the scan
 * @param {Promise<string>|null} answer Reading the answer (null: not connected yet)
 * @returns {Promise<{ status: 'clean'|'found'|'error', signature?: string, reason?: string }>}
 */
async function resultToError(e, answer) {
  const reason = answer ? await Promise.race([answer.then((t) => t, () => ''), pause(SHORT_MS)]) : '';
  if (reason) return valueAnswerOut(/** @type {string} */ (reason));
  const code = /** @type {any} */ (e)?.code;
  if (code === 'ECONNRESET' || code === 'EPIPE') {
    return { status: 'error', reason: 'clamd hat die Verbindung abgebrochen (Datei größer als StreamMaxLength von clamd?)' };
  }
  return { status: 'error', reason: e instanceof Error ? e.message : 'clamd-Fehler' };
}

/**
 * Overall deadline as a promise that fails after ms; stop ends the timer.
 * @param {number} ms
 * @returns {{ time: Promise<never>, stop: () => void }}
 */
function totalDeadline(ms) {
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let t;
  const time = new Promise((_, reject) => { t = setTimeout(() => reject(new Error('Zeitüberschreitung beim Scan')), ms); });
  time.catch(() => { /* expected via race; arriving too late it should not count as unhandled */ });
  return { time: /** @type {Promise<never>} */ (time), stop: () => clearTimeout(t) };
}

/**
 * State of a scan, so the cleanup step knows what is still open.
 * @typedef {{ s: net.Socket|null, answer: Promise<string>|null, connecting: Promise<net.Socket>|null }} ScanState
 */

/**
 * Connect, send the file, read the answer; all under the overall deadline.
 * @param {typeof connect} buildOn
 * @param {{ path: string }|{ host: string, port: number }} target
 * @param {string|Buffer} file
 * @param {Promise<never>} time
 * @param {ScanState} z
 * @returns {Promise<{ status: 'clean'|'found'|'error', signature?: string, reason?: string }>}
 */
async function scanAn(buildOn, target, file, time, z) {
  z.connecting = buildOn(target);
  const connected = await Promise.race([z.connecting, time]);
  z.s = connected;
  z.answer = readAnswer(connected);
  z.answer.catch(() => { /* expected below; an early error should not count as unhandled */ });
  await Promise.race([sendFile(connected, file), time]);
  return valueAnswerOut(await Promise.race([z.answer, time]));
}

/**
 * Scanner for a clamd target.
 * @param {{ path: string }|{ host: string, port: number }} target
 * @param {{ totalMs?: number, connectFn?: typeof connect }} [opt] totalMs: deadline for connecting, sending and answer; connectFn: connection setup (both for tests)
 * @returns {{ scan: (file: string|Buffer) => Promise<{ status: 'clean'|'found'|'error', signature?: string, reason?: string }> }}
 */
export function createClamd(target, opt = {}) {
  return {
    /** Scan a file; without an exception: every failure is an "error" result. */
    async scan(file) {
      /** @type {ScanState} */
      const z = { s: null, answer: null, connecting: null };
      const deadline = totalDeadline(opt.totalMs || TOTAL_MS);
      try {
        return await scanAn(opt.connectFn || connect, target, file, deadline.time, z);
      } catch (e) {
        return await resultToError(e, z.answer);
      } finally {
        deadline.stop();
        if (z.s) z.s.destroy();
        // if the connection setup lost against the deadline, the socket connected later is closed right away
        else if (z.connecting) z.connecting.then((late) => late.destroy(), () => { /* never connected: nothing to close */ });
      }
    },
  };
}
