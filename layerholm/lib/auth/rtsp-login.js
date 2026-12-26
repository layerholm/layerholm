// RTSP login in the local broker (audit run 7, A2-705): ffmpeg connects to rtsp://127.0.0.1:<port>/… without an access code,
// the broker (lib/http/tls-broker.js) forwards the requests to the printer over the verified TLS connection. If the
// printer demands a login (response 401 with WWW-Authenticate), the broker answers it itself (Digest or Basic) and
// sends the request again with "Authorization" - ffmpeg never sees the 401 and does not know the code (not in the process list,
// not in ffmpeg error messages). All later requests carry the login right away.
// The data stream is RTSP over TCP (ffmpeg -rtsp_transport tcp): text messages (head, blank line, body of Content-Length bytes)
// and video data in "$" frames (1 byte "$", 1 byte channel, 2 bytes length) - the frames pass through unchanged.
import crypto from 'node:crypto';
import { newTrace, traceRequest, traceAnswer } from '../camera/camera-reason.js';

/** first byte of a data frame ("$") */
const DOLLAR = 0x24;
/** head of a data frame: "$", channel, length (2 bytes) */
const FRAME_HEAD = 4;
/** largest allowed message head (bytes) - more counts as a broken data stream */
const HEAD_MAX = 16 * 1024;
/** largest allowed body of a text message (SDP, bytes) */
const BODY_MAX = 64 * 1024;
/** end of the message head */
const HEAD_END = '\r\n\r\n';
/** counter "nc" for Digest with qop: 8 hex digits */
const NC_PLACES = 8;
/** radix for "nc" (hexadecimal) */
const HEX = 16;
/** length of the own random value "cnonce" (bytes) */
const CNONCE_BYTES = 8;
/** status line "login required" */
const STATUS_401 = /^RTSP\/1\.0 401\b/;
/** hash methods for Digest (RFC 7616) */
const DIGEST_HASH = /** @type {Record<string, string>} */ ({ 'md5': 'md5', 'sha-256': 'sha256' });

/** Length of the body according to Content-Length (0 if none). @param {string} head @returns {number} */
const contentLength = (head) => Number(headValues(head, 'content-length')[0] || 0);

/**
 * All values of a head field (case-insensitive), without surrounding whitespace.
 * @param {string} head
 * @param {string} name lower case
 * @returns {string[]}
 */
function headValues(head, name) {
  const values = [];
  for (const line of head.split('\r\n').slice(1)) {
    const i = line.indexOf(':');
    if (i > 0 && line.slice(0, i).trim().toLowerCase() === name) values.push(line.slice(i + 1).trim());
  }
  return values;
}

/**
 * Next complete message at the start of the buffer.
 * @param {Buffer} buf
 * @returns {{ head: string|null, length: number }|null} head null = data frame; null = still incomplete; throws on oversize
 */
export function nextMessage(buf) {
  if (buf.length === 0) return null;
  if (buf[0] === DOLLAR) {
    if (buf.length < FRAME_HEAD) return null;
    const n = FRAME_HEAD + buf.readUInt16BE(2);
    return buf.length < n ? null : { head: null, length: n };
  }
  const end = buf.indexOf(HEAD_END);
  if (end < 0 || end > HEAD_MAX) { if (buf.length > HEAD_MAX) throw new Error('RTSP: Nachrichtenkopf zu lang'); return null; }
  const head = buf.subarray(0, end).toString('latin1'), body = contentLength(head);
  if (!Number.isInteger(body) || body < 0 || body > BODY_MAX) throw new Error('RTSP: ungültige Inhaltslänge');
  const n = end + HEAD_END.length + body;
  return buf.length < n ? null : { head, length: n };
}

/**
 * Split the data stream of a socket into messages; on a broken stream the socket is closed.
 * @param {import('node:net').Socket} sock
 * @param {(roh: Buffer, head: string|null) => void} atMessage head null = data frame
 * @returns {void}
 */
export function split(sock, atMessage) {
  let buf = Buffer.alloc(0);
  sock.on('data', (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    try {
      for (let m = nextMessage(buf); m; m = nextMessage(buf)) { const raw = buf.subarray(0, m.length); buf = buf.subarray(m.length); atMessage(raw, m.head); }
    } catch (e) { sock.destroy(/** @type {Error} */ (e)); }
  });
}

/**
 * Parameters of a login challenge ("Digest realm="x", nonce="y"").
 * @param {string} value value of WWW-Authenticate
 * @returns {{ kind: string, p: Record<string, string> }}
 */
export function requestRead(value) {
  const i = value.indexOf(' '), kind = (i < 0 ? value : value.slice(0, i)).toLowerCase(), p = /** @type {Record<string, string>} */ ({});
  for (const { groups: g = {} } of value.slice(i + 1).matchAll(/(?<name>[\w-]+)\s*=\s*(?:"(?<q>[^"]*)"|(?<w>[^,\s]*))/g)) {
    p[g.name.toLowerCase()] = (g.q ?? g.w ?? '').replace(/[\r\n"]/g, '');
  }
  return { kind, p };
}

/**
 * Hash as hex text.
 * @param {string} method md5 or sha256
 * @param {string} text
 * @returns {string}
 */
const hash = (method, text) => crypto.createHash(method).update(text).digest('hex');

/**
 * Value for "Authorization" for a request.
 * @param {{ kind: string, p: Record<string, string> }} on parsed challenge
 * @param {{ user: string, password: string }} access
 * @param {string} method e.g. DESCRIBE
 * @param {string} uri request URI as sent
 * @param {number} nc how many requests so far with this challenge (Digest with qop)
 * @returns {string|null} null = method unknown
 */
export function loginValue(on, access, method, uri, nc) {
  if (on.kind === 'basic') return `Basic ${Buffer.from(`${access.user}:${access.password}`).toString('base64')}`;
  const digestHash = DIGEST_HASH[(on.p.algorithm || 'md5').toLowerCase()];
  if (on.kind !== 'digest' || !digestHash) return null;
  const { realm = '', nonce = '', opaque, algorithm } = on.p, qop = (on.p.qop || '').split(',').map((q) => q.trim()).includes('auth');
  const ha1 = hash(digestHash, `${access.user}:${realm}:${access.password}`), ha2 = hash(digestHash, `${method}:${uri}`);
  const ncText = nc.toString(HEX).padStart(NC_PLACES, '0'), cnonce = crypto.randomBytes(CNONCE_BYTES).toString('hex');
  const answer = hash(digestHash, qop ? `${ha1}:${nonce}:${ncText}:${cnonce}:auth:${ha2}` : `${ha1}:${nonce}:${ha2}`);
  return [`Digest username="${access.user}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`, `response="${answer}"`,
    ...(algorithm ? [`algorithm=${algorithm}`] : []), ...(opaque ? [`opaque="${opaque}"`] : []),
    ...(qop ? ['qop=auth', `nc=${ncText}`, `cnonce="${cnonce}"`] : [])].join(', ');
}

/** Best challenge from a 401 response (Digest before Basic). @param {string} head @returns {{ kind: string, p: Record<string, string> }|null} */
function bestRequest(head) {
  const all = headValues(head, 'www-authenticate').map(requestRead);
  return all.find((a) => a.kind === 'digest' && DIGEST_HASH[(a.p.algorithm || 'md5').toLowerCase()]) || all.find((a) => a.kind === 'basic') || null;
}

/**
 * Reassemble a text message.
 * @param {string} head without the trailing blank line
 * @param {Buffer} body
 * @returns {Buffer}
 */
const message = (head, body) => Buffer.concat([Buffer.from(head + HEAD_END, 'latin1'), body]);

/**
 * @typedef {{ user: string, password: string, target: string }} RtspAccess target e.g. "rtsps://192.168.1.5:322"
 * @typedef {{ access: RtspAccess, pending: Map<string, { head: string, body: Buffer, retried: boolean }>,
 *   challenge: { kind: string, p: Record<string, string> }|null, nc: number, local?: string, trace: import('../camera/camera-reason.js').Trace }} RtspSession
 *   pending: CSeq → request sent; local: address of the broker as ffmpeg uses it (rtsp://127.0.0.1:<port>);
 *   trace: observation for error diagnosis (lib/camera/camera-reason.js, only method, status and names of the head fields)
 */

/**
 * Write the request with login to the printer and note it in the trace.
 * @param {RtspSession} st
 * @param {import('node:net').Socket} printer
 * @param {{ head: string, body: Buffer }} request
 * @returns {void}
 */
function send(st, printer, request) {
  const head = loggedIn(request.head, st);
  traceRequest(st.trace, head);
  printer.write(message(head, request.body));
}

/** Head of a request with login, once the printer has demanded one (otherwise unchanged). @param {string} head @param {RtspSession} st @returns {string} */
function loggedIn(head, st) {
  if (!st.challenge) return head;
  const [method = '', uri = ''] = head.split('\r\n')[0].split(' ');
  const value = loginValue(st.challenge, st.access, method, uri, ++st.nc);
  return value ? `${head.split('\r\n').filter((z) => !/^authorization\s*:/i.test(z)).join('\r\n')}\r\nAuthorization: ${value}` : head;
}

/**
 * Message from ffmpeg to the printer: replace the local address in the request URI with the printer's, remember the request, log in.
 * @param {RtspSession} st
 * @param {import('node:net').Socket} printer
 * @param {Buffer} raw
 * @param {string|null} head null = data frame
 * @returns {void}
 */
function requestOn(st, printer, raw, head) {
  if (head === null) { printer.write(raw); return; }
  const local = /^\S+ (rtsp:\/\/127\.0\.0\.1(?::\d+)?)/.exec(head);
  if (local) st.local = local[1];
  const fresh = head.replace(/^(\S+ )rtsp:\/\/127\.0\.0\.1(?::\d+)?/, `$1${st.access.target}`), body = raw.subarray(head.length + HEAD_END.length);
  const request = { head: fresh, body, retried: false };
  st.pending.set(headValues(head, 'cseq')[0] || '', request);
  send(st, printer, request);
}

/**
 * Message from the printer to ffmpeg - except the first 401 per request: the broker answers that itself (sends the request with login
 * again); a second 401 (wrong code) goes to ffmpeg and appears as its error message.
 * @param {RtspSession} st
 * @param {import('node:net').Socket} client
 * @param {import('node:net').Socket} printer
 * @param {Buffer} raw
 * @param {string|null} head null = data frame
 * @returns {void}
 */
function answerOn(st, client, printer, raw, head) {
  const cseq = head === null ? '' : headValues(head, 'cseq')[0] || '', request = st.pending.get(cseq);
  const on = head !== null && STATUS_401.test(head) && request && !request.retried ? bestRequest(head) : null;
  if (head !== null) {
    const body = raw.subarray(head.length + HEAD_END.length).toString('latin1');
    traceAnswer(st.trace, { head, body, method: (request?.head.split(' ')[0]) || '?', delivered: !(on && request), withLogin: !!request?.retried });
  } else st.trace.frames++;
  if (!on || !request) { if (head !== null) st.pending.delete(cseq); client.write(head === null ? raw : backWrite(st, raw, head)); return; }
  st.challenge = on; st.nc = 0; request.retried = true;
  send(st, printer, request);
}

/**
 * Response for ffmpeg: write the printer's addresses (Content-Base, Content-Location, RTP-Info, a=control in the SDP) back to the local address
 * of the broker - otherwise ffmpeg would leave the broker with its next request; adjust Content-Length.
 * @param {RtspSession} st
 * @param {Buffer} raw whole message
 * @param {string} head head of the message
 * @returns {Buffer}
 */
function backWrite(st, raw, head) {
  if (!st.local) return raw;
  /** Replace the printer's address with the broker's. @type {(text: string) => string} */
  const replace = (text) => text.split(st.access.target).join(/** @type {string} */ (st.local));
  const body = Buffer.from(replace(raw.subarray(head.length + HEAD_END.length).toString('latin1')), 'latin1');
  const newHead = replace(head).replace(/^(content-length\s*:\s*)\d+/im, `$1${body.length}`);
  return message(newHead, body);
}

/**
 * Relay for the TLS broker (lib/http/tls-broker.js): RTSP in both directions, login done by the broker.
 * @param {RtspAccess} access user, access code and address of the printer
 * @param {import('../camera/camera-reason.js').Trace} [trace] store for the observation (error diagnosis); a private one when omitted
 * @returns {(client: import('node:net').Socket, printer: import('node:net').Socket) => void}
 */
export function rtspWithLogin(access, trace = newTrace()) {
  return (client, printer) => {
    /** @type {RtspSession} */
    const st = { access, pending: new Map(), challenge: null, nc: 0, trace };
    printer.on('data', (d) => { trace.bytes += d.length; });
    split(client, (raw, head) => requestOn(st, printer, raw, head));
    split(printer, (raw, head) => answerOn(st, client, printer, raw, head));
  };
}
