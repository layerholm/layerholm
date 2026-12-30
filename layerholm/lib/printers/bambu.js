// Listen in on Bambu printers on the home network (read only, no control):
// MQTT over TLS (port 8883), user "bblp", password = access code from the printer display.
// Subscribes to device/<serial number>/report and asks once for the complete state when connecting ("pushall").
// Small own MQTT 3.1.1 client so the app gets by without additional packages. Plus the camera image (snapshot).
// Limiting, merging and summarizing the messages: lib/printers/printer-state.js (applies to all connections).
import { monoMs, NO_STAMP } from '../util/clock.js';
import tls from 'node:tls';
import crypto from 'node:crypto';
import net from 'node:net';
import { rawReport, keyPrinter } from './printer-listener.js';
import { cameraImageCheck } from '../util/image-signature.js';
import { toCheck, CERTIFICATE_ERROR, CERTIFICATE_BROKEN, CERTIFICATE_UNKNOWN } from './printer-certificate.js';
import { tlsBrokerStart, BROKER_ADDRESS } from '../http/tls-broker.js';
import { rtspWithLogin } from '../auth/rtsp-login.js';
import { newTrace, reasonDetermine, reasonSlow, flowText } from '../camera/camera-reason.js';
import { ffmpegProgram, ffmpegStart, FFMPEG_MISSING } from '../core/programs.js';
import { mqttString, packet, publishPacket, subscribePacket, readRemainingLength } from './mqtt-packets.js';
import { mergeBambu, messageLimit, RAW_MAX, summarize } from './printer-state.js'; // state model (Bambu format = exchange format)
import { missingFields, PRINTER_UNREACHABLE_HINT } from './printer-types.js';
import { cutText } from '../../shared/cut-text.js';

const PORT = 8883;
const KEEPALIVE = 60;

// ---------- MQTT packets (string, frame, PUBLISH, SUBSCRIBE: lib/printers/mqtt-packets.js) ----------
/** CONNECT packet (MQTT 3.1.1, user + password, clean session). @param {string} clientId @param {string} user @param {string} pass @returns {Buffer} */
function connectPacket(clientId, user, pass) {
  const variableHeader = Buffer.concat([mqttString('MQTT'), Buffer.from([4, 0xc2, 0, KEEPALIVE])]);
  return packet(0x10, Buffer.concat([variableHeader, mqttString(clientId), mqttString(user), mqttString(pass)]));
}

/**
 * Cut incoming packets out of the byte stream (the rest stays in state.buf).
 * @param {{ buf: Buffer }} state
 * @returns {Generator<{ type: number, flags: number, body: Buffer }>}
 */
function* readPackets(state) {
  for (;;) {
    const b = state.buf;
    if (b.length < 2) return;
    const field = readRemainingLength(b);
    if (!field || b.length < field.start + field.len) return;
    const end = field.start + field.len;
    yield { type: b[0] >> 4, flags: b[0] & 15, body: b.subarray(field.start, end) };
    state.buf = b.subarray(end);
  }
}

// ---------- Camera: a single image (JPEG) via the LAN camera port 6000 ----------
// Login: 80 bytes (0x40, 0x3000, 0, 0, user 32 bytes, access code 32 bytes), then images with a 16-byte header
// (length LE) and JPEG data. We take the first complete image and disconnect.
// H2/X1 series: camera as RTSPS stream on port 322 (only with "LAN liveview" on the printer).
// A single image is fetched by ffmpeg (in the container: apt install -y ffmpeg) via the local TLS broker (lib/http/tls-broker.js).
/** Camera as RTSPS stream (H2/X1 series) */
const CAMERA_RTSP_PORT = 322;
/** Camera with its own image protocol over TLS (other models) */
const CAMERA_TCP_PORT = 6000;
/** How long the "port open?" check waits (ms) */
const PORT_PROBE_MS = 3000;
/**
 * Time limit for ffmpeg on the RTSPS stream (ms). A real H2C needed 28 s to the first complete image (26.12.2026); 20 s cut every image off.
 * A silent printer does not use this up: the broker ends after 15 s without data (lib/http/tls-broker.js). Below the 60 s of common web proxies.
 */
const RTSP_TIMEOUT_MS = 55000;
/** Code of the error "time limit reached, no image yet" */
const TIME_UP = 'IMAGE_TIME_UP';
/** Time limit for a single image via port 6000 (ms) */
const SNAPSHOT_TIMEOUT_MS = 12000;
/** Anything smaller than this is no real camera image (bytes) */
const MIN_JPEG_BYTES = 1000;
/** the two bytes a finished JPEG ends with */
const JPEG_END = 0xffd9;
/** Header before each image on port 6000 (bytes) */
const CAMERA_FRAME_HEADER = 16;
/** Largest expected single image – more counts as a broken data stream (bytes) */
const MAX_CAMERA_FRAME = 8 * 1024 * 1024;
/**
 * Check whether a port accepts connections.
 * @param {string} ip
 * @param {number} port
 * @param {number} [ms]
 * @returns {Promise<boolean>} true if the port accepts connections within ms
 */
function portOpen(ip, port, ms = PORT_PROBE_MS) {
  return new Promise((ok) => {
    const s = net.connect({ host: ip, port });
    const end = (v) => { clearTimeout(timeout); s.destroy(); ok(v); };
    const timeout = setTimeout(() => end(false), ms);
    s.on('connect', () => end(true)); s.on('error', () => end(false));
  });
}
/** Error text if ffmpeg does not start. @param {NodeJS.ErrnoException} e @returns {string} */
const ffmpegErrorText = (e) => (e.code === 'ENOENT' ? FFMPEG_MISSING : `ffmpeg lässt sich nicht starten (${e.code || e.message})`);
/**
 * Fetch a single image with ffmpeg from an RTSP stream (ffmpeg only knows the broker's local address, no code).
 * @param {string} url rtsp://127.0.0.1:<Port>/…
 * @param {number} timeoutMs
 * @returns {Promise<Buffer>} JPEG
 */
export function ffmpegSingleFrame(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let ffmpeg;
    try {
      ffmpeg = ffmpegStart(['-hide_banner', '-loglevel', 'error', '-rtsp_transport', 'tcp', '-i', url,
        '-frames:v', '1', '-q:v', '3', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { return reject(e); }
    const out = [], err = [];
    const timeout = setTimeout(() => { ffmpeg.kill('SIGKILL'); reject(Object.assign(new Error('Kamera (Port 322) antwortet nicht'), { code: TIME_UP })); }, timeoutMs);
    ffmpeg.stdout.on('data', (d) => out.push(d));
    ffmpeg.stderr.on('data', (d) => err.push(d));
    ffmpeg.on('error', (/** @type {NodeJS.ErrnoException} */ e) => { clearTimeout(timeout); reject(new Error(ffmpegErrorText(e))); });
    ffmpeg.on('close', (rc) => {
      clearTimeout(timeout);
      const img = Buffer.concat(out);
      const started = img.length > MIN_JPEG_BYTES && img[0] === 0xff && img[1] === 0xd8;
      if (started && img.readUInt16BE(img.length - 2) === JPEG_END) return resolve(img);
      const own = Buffer.concat(err).toString().trim().split('\n').pop() || `Ende ${rc}`;
      reject(new Error(started ? `Kamera (Port 322): ffmpeg hat ein unvollständiges Bild geliefert (${own})` : `Kamera (Port 322): ffmpeg hat kein Bild geliefert (${own})`));
    });
  });
}
/**
 * Single image from the RTSPS stream (port 322) via ffmpeg – via the local TLS broker (test run 7, A2-705): ffmpeg connects only
 * to 127.0.0.1, the broker checks the printer's certificate on exactly the connection the login runs over, and
 * logs in itself (lib/auth/rtsp-login.js). The access code is neither on the command line nor does it go to ffmpeg.
 * @param {{ ip: string, code: string }} cfg
 * @param {number} [timeoutMs]
 * @returns {Promise<Buffer>} JPEG
 */
async function snapshotRtsp({ ip, code }, timeoutMs = RTSP_TIMEOUT_MS) {
  if (!ffmpegProgram()) throw new Error(FFMPEG_MISSING); // before the broker: build nothing without ffmpeg
  const trace = newTrace();
  const forward = rtspWithLogin({ user: 'bblp', password: String(code), target: `rtsps://${ip}:${CAMERA_RTSP_PORT}` }, trace);
  const broker = await tlsBrokerStart({ host: ip, port: CAMERA_RTSP_PORT, forward, lifetimeMs: timeoutMs + PORT_PROBE_MS });
  try {
    return await ffmpegSingleFrame(`rtsp://${BROKER_ADDRESS}:${broker.port}/streaming/live/1`, timeoutMs);
  } catch (e) { throw rtspError(e, broker, trace); } finally {
    await broker.close();
    // Diagnosis (environment variable LAYERHOLM_CAMERA_DIAGNOSIS=1, off by default): sequence without header field values into the server log
    if (process.env.LAYERHOLM_CAMERA_DIAGNOSIS === '1') console.log(`Kamera: ${flowText(broker.state(), trace)}`);
  }
}
/**
 * Error of a failed RTSP fetch: certificate and real reason (lib/camera/camera-reason.js) instead of the line from ffmpeg.
 * ffmpeg only sees that the connection ends ("Invalid data found"); the line is attached as 'zusatz' to the error (for the server log).
 * @param {Error} e error from ffmpeg
 * @param {import('../http/tls-broker.js').TlsBroker} broker
 * @param {import('../camera/camera-reason.js').Trace} trace
 * @returns {Error}
 */
export function rtspError(e, broker, trace) {
  const zert = broker.error(); // certificate wrong/unknown: this message instead of the general one from ffmpeg one
  if (zert && [CERTIFICATE_ERROR, CERTIFICATE_UNKNOWN, CERTIFICATE_BROKEN].includes(zert.message)) return zert;
  if (e.message === FFMPEG_MISSING || !broker.state().connected && !broker.error()) return e; // ffmpeg itself failed
  const g = reasonDetermine(broker.state(), trace) || (/** @type {NodeJS.ErrnoException} */ (e).code === TIME_UP && trace.answers ? reasonSlow(trace) : null);
  return g ? Object.assign(new Error(g.text), { reason: g.kind, detail: e.message }) : e;
}
/**
 * A camera image of the printer – only if it really is an image at the file header and at most 10 MB (lib/util/image-signature.js).
 * Otherwise a neutral error: a manipulated camera address must not hand out internal pages as an "image".
 * @param {{ iface?: string, ip?: string, code?: string, camera_url?: string, model?: string }} cfg
 * @param {number} [timeoutMs]
 * @returns {Promise<Buffer>} JPEG/PNG/WebP/GIF
 */
export async function snapshot(cfg, timeoutMs = SNAPSHOT_TIMEOUT_MS) {
  return cameraImageCheck(await snapshotRaw(cfg, timeoutMs)).image;
}
/**
 * Fetch a camera image unchecked (extra camera; Bambu: port 322 or 6000; other manufacturers via their connection).
 * @param {{ iface?: string, ip?: string, code?: string, camera_url?: string, model?: string }} cfg
 * @param {number} timeoutMs
 * @returns {Promise<Buffer>}
 */
async function snapshotRaw(cfg, timeoutMs) {
  // Extra camera next to the printer (feature "extra_camera", only set if on): replaces the printer's camera
  if (cfg && cfg.camera_url) return (await import('../camera/extra-camera.js')).extraCameraImage(cfg.camera_url);
  // other manufacturers (Moonraker, OctoPrint, PrusaLink): camera via their connection
  if (cfg && cfg.iface && cfg.iface !== 'bambu') return (await import('./adapters/index.js')).snapshotFor(cfg);
  if (!cfg.ip || !cfg.code) throw new Error('Drucker-IP oder Zugangscode fehlt');
  const conn = /** @type {{ ip: string, code: string }} */ (cfg); // IP and code have just been checked
  if (await portOpen(conn.ip, CAMERA_RTSP_PORT)) {
    return snapshotRtsp(conn);
  }
  try { return await snapshotTcp(conn, timeoutMs); } catch (e) {
    throw new Error(cameraUnreachableText(cfg.model, e.message));
  }
}
/** Models whose camera delivers single images on port 6000; all others stream on port 322 */
const CAMERA_PORT_6000_MODELS = ['A1M', 'A1', 'P1P', 'P1S'];
/**
 * One message per kind of camera, after port 322 was closed and port 6000 failed.
 * @param {string|undefined} model printer model, if known
 * @param {string} reason error text of port 6000
 * @returns {string}
 */
function cameraUnreachableText(model, reason) {
  if (model && CAMERA_PORT_6000_MODELS.includes(model)) return reason;
  if (!reason.startsWith(CAMERA_REFUSED)) return reason;
  return `${model ? 'Kamera-Port 322 geschlossen' : 'Kamera nicht erreichbar'}. Schalte am Drucker unter Einstellungen › Netzwerk „LAN-Liveview“ ein`;
}
/**
 * Login packet for camera port 6000.
 * @param {string} code access code
 * @returns {Buffer} 80 Byte
 */
function cameraAuthPacket(code) {
  const auth = Buffer.alloc(80);
  auth.writeUInt32LE(0x40, 0); auth.writeUInt32LE(0x3000, 4);
  auth.write('bblp', 16, 'ascii'); auth.write(String(code), 48, 'ascii');
  return auth;
}
const CAMERA_REFUSED = 'Kamera-Port 6000 geschlossen';
/** Error text for a socket error on camera port 6000. @param {NodeJS.ErrnoException} e @returns {string} */
const cameraErrorText = (e) => {
  if (e.code === 'ECONNREFUSED') return `${CAMERA_REFUSED}. Schalte am Drucker „LAN-Liveview“ ein`;
  if (e.code === 'ECONNRESET' || e.code === 'EPIPE') return 'Kamera hat die Verbindung beendet (Zugangscode? LAN-Liveview aus?)';
  return `Kamera (Port 6000): Verbindung fehlgeschlagen (${e.message})`; // the message names the address; view-only accounts never see it
};
/** First complete JPEG from camera port 6000 (TLS). @param {{ ip: string, code: string }} cfg @param {number} [timeoutMs] @returns {Promise<Buffer>} */
function snapshotTcp({ ip, code }, timeoutMs = SNAPSHOT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (!ip || !code) return reject(new Error('Drucker-IP oder Zugangscode fehlt'));
    let buf = Buffer.alloc(0), done = false;
    /** Finish once: timer gone, connection closed, report result or error. @type {(err: Error | null, img?: Buffer) => void} */
    const finish = (err, img) => {
      if (done) return; done = true; clearTimeout(timeout); try { s.destroy(); } catch { /* already closed – ignore */ } err ? reject(err) : resolve(img); };
    const s = tls.connect({ host: ip, port: CAMERA_TCP_PORT, rejectUnauthorized: false });
    const timeout = setTimeout(() => finish(new Error('Kamera antwortet nicht (Port 6000). Ist am Drucker „LAN-Liveview“ eingeschaltet?')), timeoutMs);
    toCheck(s, ip, CAMERA_TCP_PORT, () => s.write(cameraAuthPacket(code))); // code only after the certificate check (TOFU)
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= CAMERA_FRAME_HEADER) {
        const len = buf.readUInt32LE(0);
        if (!len || len > MAX_CAMERA_FRAME) return finish(new Error('Kamera: unerwartete Daten'));
        if (buf.length < CAMERA_FRAME_HEADER + len) return;
        const img = buf.subarray(CAMERA_FRAME_HEADER, CAMERA_FRAME_HEADER + len);
        if (img[0] === 0xff && img[1] === 0xd8) return finish(null, Buffer.from(img));
        buf = buf.subarray(CAMERA_FRAME_HEADER + len);
      }
    });
    s.on('error', (e) => finish(new Error(cameraErrorText(e))));
    s.on('close', () => finish(new Error('Kamera hat die Verbindung beendet (Zugangscode? LAN-Liveview aus?)')));
  });
}

// ---------- Connection ----------
const CONNECT_TIMEOUT_MS = 15000;
const RETRY_START_MS = 10000;
const RETRY_MAX_MS = 5 * 60 * 1000;
const REJECTED_RETRY_MS = 3600 * 1000; // wrong code: do not keep trying, only again after an hour
const MQTT_CONNACK = 2;
const MQTT_PUBLISH = 3;
const MQTT_PINGREQ = Buffer.from([0xc0, 0]); // keeps the connection open, the printer answers with PINGRESP
const PUSHALL_REQUEST = JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall', version: 1, push_target: 1 } });
/** Milliseconds per second */
const MS_PER_S = 1000;
/** Send a ping this many seconds before KEEPALIVE expires */
const PING_MARGIN_S = 10;
/** If nothing at all arrives this many seconds longer than KEEPALIVE, the connection counts as dead */
const DEAD_MARGIN_S = 30;
/** sequence_id of the commands: a counter, started at the millisecond time shortened to 9 digits (another program on the printer counts from 0) */
const SEQUENCE_MODULO = 1e9;
let sequence = Date.now() % SEQUENCE_MODULO;
/** The next sequence_id, unique within this process. @returns {string} */
const nextSequence = () => String(sequence = (sequence + 1) % SEQUENCE_MODULO);
/** Nothing at all from the printer this long after connecting: ask for the full state again (community documentation: not more often on a P1P) */
const ASK_AGAIN_MS = 60 * 1000;
/** Still nothing: the app says so (typical cause: a wrong serial number, the printer then accepts the subscription and never sends) */
const SILENT_MS = 3 * 60 * 1000;
/** How long a command waits for the printer's answer on the report topic (no answer: the command counts as sent) */
const COMMAND_ANSWER_MS = 2000;
const MQTT_SUBACK = 9;
const SUBACK_FAILURE = 0x80;
/** CONNACK return code "server unavailable": temporary, so the normal retry applies (MQTT 3.1.1, table 3.1) */
const CONNACK_UNAVAILABLE = 3;

/**
 * Error text for a socket error of the MQTT connection.
 * @param {NodeJS.ErrnoException} e
 * @param {string} ip
 * @returns {string} message for the UI
 */
function socketErrorText(e, ip) {
  if (e.code === 'ECONNREFUSED') return `${ip} lehnt die Verbindung ab (Drucker aus oder LAN-Zugriff deaktiviert)`;
  if (['EHOSTUNREACH', 'ETIMEDOUT', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN'].includes(e.code || '')) return `Drucker unter ${ip} nicht erreichbar. ${PRINTER_UNREACHABLE_HINT}`;
  if (e.code === 'ECONNRESET' || e.code === 'EPIPE') return 'Der Drucker hat die Verbindung beendet';
  return `Verbindung zu ${ip} gestört (${e.message})`;
}
/**
 * Error text for a rejection in the CONNACK.
 * @param {number} rc return code in the CONNACK
 * @returns {string} message for the UI
 */
const connackRejectText = (rc) => (rc === 4 || rc === 5
  ? 'Drucker lehnt ab (Zugangscode falsch oder fremder Zugriff in der Firmware gesperrt; dann LAN-Modus und Entwicklermodus einschalten)'
  : `Drucker lehnt ab (Code ${rc})`);

/**
 * Error text if the printer answers a command with "fail"/"failed" (seen on current firmware without developer mode:
 * reason "mqtt message verify failed").
 * @param {unknown} reason text of the printer
 * @returns {string}
 */
const commandRejectText = (reason) => (/verify failed/i.test(String(reason || ''))
  ? 'Der Drucker hat den Befehl abgelehnt. Schalte am Drucker LAN-Modus und Entwicklermodus ein'
  : `Der Drucker hat den Befehl abgelehnt${reason ? ` (${cutText(String(reason), 120)})` : ''}`);

/** Commands waiting for the printer's answer (same sequence_id, field "result"). */
function commandAnswers() {
  /** sequence_id -> handler of that answer. @type {Map<string, (part: { result: unknown, reason?: unknown }) => void>} */
  const waiting = new Map();
  return {
    /** Hand a message of the printer to whoever waits for it. @param {Record<string, any>} message */
    adopt(message) {
      for (const part of Object.values(message)) if (part?.result !== undefined) waiting.get(String(part.sequence_id))?.(part);
    },
    /**
     * Waits for the answer; none within COMMAND_ANSWER_MS counts as sent.
     * @param {string} id sequence_id of the command
     * @returns {Promise<void>} rejects with the German reason when the printer refuses
     */
    wait(id) {
      return new Promise((ok, fail) => {
        const timeout = setTimeout(() => { waiting.delete(id); ok(); }, COMMAND_ANSWER_MS);
        waiting.set(id, (part) => {
          clearTimeout(timeout); waiting.delete(id);
          if (/^fail/i.test(String(part.result))) fail(new Error(commandRejectText(String(part.reason ?? '')))); else ok();
        });
      });
    },
  };
}

/** Copy of a command with a sequence_id in every section that has none. @param {object} payload @returns {Record<string, any>} */
function numbered(payload) {
  const p = JSON.parse(JSON.stringify(payload));
  for (const k of Object.keys(p)) if (p[k] && typeof p[k] === 'object' && p[k].sequence_id === undefined) p[k].sequence_id = nextSequence();
  return p;
}

/** Why a command is not sent while the printer sends nothing */
const NO_DATA_COMMAND = 'Der Drucker sendet keine Daten, der Befehl käme nicht an. Prüf die Seriennummer';

/** Publish on the request topic. @param {{ status: string, silent: boolean }} live @param {any} socket @param {string} serial @param {object} p */
function publishRequest(live, socket, serial, p) {
  if (live.status !== 'connected' || !socket) throw new Error('Drucker ist nicht verbunden');
  if (live.silent) throw new Error(NO_DATA_COMMAND);
  socket.write(publishPacket(`device/${serial}/request`, JSON.stringify(p)));
}

/** The printer refuses the report topic (MQTT 3.1.1, SUBACK 0x80): no state would ever arrive. @param {Function} set @param {import('node:net').Socket} s */
function refusedSubscription(set, s) {
  set('error', 'Der Drucker gibt seine Meldungen nicht frei. Prüfe die Seriennummer');
  s.destroy();
}

/**
 * The command part of a connection (live control).
 * @param {(p: object) => void} publish throws without a connection
 * @param {ReturnType<typeof commandAnswers>} answers
 */
function commandMethods(publish, answers) {
  return {
    /**
     * Sends a command to the printer, only with an existing connection; a missing sequence_id is added per section.
     * @param {object} payload command, e.g. { print: { command: 'pause' } }
     * @returns {boolean} true if sent
     * @throws {Error} if the printer is not connected
     */
    command(payload) {
      publish(numbered(payload));
      return true;
    },
    /**
     * Like command(), then waits for the printer's answer. No answer within COMMAND_ANSWER_MS counts as sent.
     * @param {object} payload command
     * @returns {Promise<void>}
     * @throws {Error} not connected, or the printer rejects the command (German reason)
     */
    async commandAnswered(payload) {
      const p = numbered(payload);
      publish(p);
      await answers.wait(String(Object.values(p)[0].sequence_id));
    },
  };
}

/**
 * Asks a new connection for the full state and watches for its first message: one more request, then the notice "connected, but no data".
 * @param {{ silent: boolean }} live state of the connection, gets the notice
 * @returns {{ begin: (s: import('node:net').Socket, serial?: string) => void, end: () => void }} end: a message came, or the watch is over
 */
function silenceWatch(live) {
  /** @type {NodeJS.Timeout[]} */
  let timers = [];
  /** Stop watching and take the notice back. */
  const end = () => { timers.forEach(clearTimeout); timers = []; live.silent = false; };
  /** Ask for the complete state now and, if nothing comes, once more. */
  const begin = (s, serial) => {
    end();
    const ask = s.write.bind(s, publishPacket(`device/${serial}/request`, PUSHALL_REQUEST));
    ask();
    timers = [setTimeout(ask, ASK_AGAIN_MS), setTimeout(() => { live.silent = true; }, SILENT_MS)];
  };
  return { begin, end };
}

/** Serial number the collected state of a connection belongs to. @type {WeakMap<object, string>} */
const stateOf = new WeakMap();
/**
 * Another printer than before (serial number changed): the state of the old one must not mix with the new one.
 * @template {{ serial?: string }} C
 * @param {{ raw: object, last_msg_at: any, msg_mono: any }} live
 * @param {C} cfg
 * @returns {C} the setting, unchanged
 */
function forgetOther(live, cfg) {
  const before = stateOf.get(live);
  if (before && cfg.serial && before !== cfg.serial) Object.assign(live, { raw: {}, last_msg_at: null, msg_mono: NO_STAMP });
  if (cfg.serial) stateOf.set(live, cfg.serial);
  return cfg;
}

/**
 * Holds the MQTT connection to a Bambu printer (with reconnecting) and collects its messages.
 * @param {{ getConfig: () => { id?: number|null, enabled?: boolean, ip?: string, serial?: string, code?: string, model?: string, own_model?: string },
 *   onReport?: ((raw: object) => void)|null, log?: Console }} deps
 * @returns {{ start: () => void, stop: () => void, restart: () => void, raw: () => object,
 *   command: (payload: object) => boolean, commandAnswered: (payload: object) => Promise<void>, live: () => object, _merge: typeof mergeBambu }}
 */
export function createBambu({ getConfig, onReport = null, log = console }) {
  /** @type {any} */ let socket = null, timer = null, ping = null, retryMs = RETRY_START_MS;
  const live = { status: 'off', error: null, since: null, last_msg_at: null, since_mono: NO_STAMP, msg_mono: NO_STAMP, raw: {}, silent: false };
  const set = (status, /** @type {string|null} */ error = null) => { live.status = status; live.error = error; live.since = new Date().toISOString(); live.since_mono = monoMs(); };
  const answers = commandAnswers();
  const watch = silenceWatch(live);
  /** Publish a command on the request topic. @param {object} p @returns {void} */
  const publish = (p) => publishRequest(live, socket, getConfig().serial, p);

  /** Disconnect and stop all timers. */
  function stop() {
    clearTimeout(timer); clearInterval(ping); timer = ping = null; watch.end();
    if (socket) { try { socket.destroy(); } catch { /* already closed – ignore */ } socket = null; }
  }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(start, ms); }

  /**
   * Open the connection to the printer (TLS). Only for tests (BAMBU_PLAIN=<port>): unencrypted to a fake printer.
   * @param {{ ip?: string }} cfg setting of the printer
   * @param {number} plainPort port without TLS (0 = TLS on port 8883)
   * @returns {import('node:net').Socket}
   */
  function openSocket(cfg, plainPort) {
    if (plainPort) return net.connect({ host: cfg.ip, port: plainPort, timeout: CONNECT_TIMEOUT_MS });
    return tls.connect({ host: cfg.ip, port: PORT, rejectUnauthorized: false, timeout: CONNECT_TIMEOUT_MS });
  }

  /** Answer to CONNECT: on rejection disconnect (false), otherwise subscribe, request full state, start ping (true). */
  function onConnack(s, cfg, conn, rc) {
    if (rc === CONNACK_UNAVAILABLE) {
      set('error', 'Der Drucker ist gerade nicht bereit für eine Verbindung');
      s.destroy();
      return false;
    }
    if (rc !== 0) {
      set('rejected', connackRejectText(rc));
      stop();
      schedule(REJECTED_RETRY_MS);
      return false;
    }
    conn.connected = true;
    retryMs = RETRY_START_MS;
    set('connected');
    // dead connection: nothing for keepalive + 30 s (not even a ping answer) means disconnected, else "connected" would keep an old state
    s.setTimeout((KEEPALIVE + DEAD_MARGIN_S) * MS_PER_S);
    s.write(subscribePacket(1, `device/${cfg.serial}/report`));
    watch.begin(s, cfg.serial);
    ping = setInterval(() => { try { s.write(MQTT_PINGREQ); } catch { /* socket is closing right now – close handler cleans up */ } }, (KEEPALIVE - PING_MARGIN_S) * MS_PER_S);
    return true;
  }

  // Upper estimate of the size of live.raw (last measurement + size of all messages since). Measuring (JSON) happens only from
  // 2 × RAW_MAX, so at the earliest after RAW_MAX new characters – many small messages do not trigger constant recalculation.
  let rawEstimate = 0;
  /**
   * Adopt a limited message into live.raw; if the state is larger than RAW_MAX (endless new keys), it starts anew
   * with this message – the printer regularly sends its whole state anyway.
   * @param {Record<string, any>} message
   * @param {number} size approximate character count of the message
   * @returns {void}
   */
  function stateAdopt(message, size) {
    mergeBambu(live.raw, message);
    rawEstimate += size;
    if (rawEstimate < 2 * RAW_MAX) return;
    rawEstimate = JSON.stringify(live.raw).length;
    if (rawEstimate <= RAW_MAX) return;
    log.warn?.('Bambu: Druckerstand zu groß, neu aufgebaut');
    live.raw = mergeBambu({}, message); rawEstimate = size;
  }

  /** Adopt a message from the printer (PUBLISH) into the state and pass it on. @param {{ flags: number, body: Buffer }} mqttPacket */
  function onPublish(mqttPacket) {
    const qos = (mqttPacket.flags >> 1) & 3;
    if (mqttPacket.body.length < 2) return; // broken packet – otherwise readUInt16BE throws in the event and stops the server
    const topicLength = mqttPacket.body.readUInt16BE(0);
    const payload = mqttPacket.body.subarray(2 + topicLength + (qos ? 2 : 0));
    try {
      const limited = messageLimit(JSON.parse(payload.toString('utf8')));
      if (!limited) return; // no object or over MESSAGE_LIMITS (printer-state.js) – discard
      // Diagnosis (lib/printers/printer-listener.js) listens along before merge adopts the message into the state – read only
      rawReport(keyPrinter(getConfig().id), mqttPacket.body.subarray(2, 2 + topicLength).toString('utf8'), limited.notice);
      answers.adopt(limited.notice);
      stateAdopt(limited.notice, limited.size);
      live.last_msg_at = new Date().toISOString(); live.msg_mono = monoMs(); watch.end();
    } catch { return; /* not JSON – skip message */ }
    if (!onReport) return;
    try { onReport(live.raw); } catch (e) { log.error('Drucker-Meldung:', e); }
  }

  /**
   * Answer complete packets in the buffer (throws on an invalid or too large packet).
   * @param {import('node:net').Socket} s connection
   * @param {{ serial?: string }} cfg setting of the printer
   * @param {{ buf: Buffer, connected: boolean }} conn state of the connection
   * @returns {void}
   */
  function handlePackets(s, cfg, conn) {
    for (const mqttPacket of readPackets(conn)) {
      if (mqttPacket.type === MQTT_PUBLISH) onPublish(mqttPacket);
      else if (mqttPacket.type === MQTT_SUBACK && mqttPacket.body[2] === SUBACK_FAILURE) return refusedSubscription(set, s);
      else if (mqttPacket.type === MQTT_CONNACK && !onConnack(s, cfg, conn, mqttPacket.body[1])) return;
    }
  }

  /**
   * Split incoming data into packets and answer them.
   * @param {import('node:net').Socket} s connection
   * @param {{ serial?: string }} cfg setting of the printer
   * @param {{ buf: Buffer, connected: boolean }} conn state of the connection
   * @param {Buffer} chunk new data
   */
  function onData(s, cfg, conn, chunk) {
    conn.buf = conn.buf.length ? Buffer.concat([conn.buf, chunk]) : chunk;
    try {
      handlePackets(s, cfg, conn);
    } catch (e) {
      // invalid or too large packet: disconnect (it is rebuilt later like after any disruption)
      log.warn(`Bambu: Verbindung getrennt – ${/** @type {Error} */ (e).message}`);
      conn.buf = Buffer.alloc(0);
      s.destroy();
    }
  }

  /**
   * Connection closed: reconnect with growing pause (unless deliberately ended or access rejected).
   * @param {import('node:net').Socket} s closed connection
   */
  function onClose(s) {
    clearInterval(ping); ping = null;
    if (socket !== s) return; // ended / restarted on purpose
    socket = null;
    if (live.status === 'rejected') return;
    if (live.status === 'connected') set('error', 'Verbindung getrennt');
    else if (live.status === 'connecting') set('error', 'Der Drucker hat die Verbindung vor der Anmeldung beendet');
    schedule(retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  }

  /** (Re)connect with the current setting. @returns {void} */
  function start() {
    stop();
    const cfg = forgetOther(live, getConfig());
    if (!cfg.enabled) return set('off');
    if (!cfg.ip || !cfg.serial || !cfg.code) return set('off', missingFields('bambu', cfg));
    set('connecting');
    const conn = { buf: Buffer.alloc(0), connected: false };
    const plainPort = Number(process.env.BAMBU_PLAIN) || 0;
    const s = openSocket(cfg, plainPort);
    socket = s;
    s.setTimeout(CONNECT_TIMEOUT_MS);
    /** Log in (MQTT CONNECT with the access code) – with TLS only once the certificate matches the remembered one (TOFU). @returns {void} */
    const login = () => { s.write(connectPacket(`layerholm-${crypto.randomBytes(4).toString('hex')}`, 'bblp', cfg.code)); };
    if (plainPort) s.on('connect', login);
    else toCheck(/** @type {import('node:tls').TLSSocket} */ (s), cfg.ip, PORT, login, true); // a certificate is only learned here
    s.on('data', (chunk) => onData(s, cfg, conn, chunk));
    s.on('timeout', () => { set('error', conn.connected ? 'Verbindung eingeschlafen' : `Drucker unter ${cfg.ip} antwortet nicht`); s.destroy(); });
    s.on('error', (e) => { if (live.status !== 'rejected') set('error', socketErrorText(e, cfg.ip)); });
    s.on('close', () => onClose(s));
  }

  return {
    start, stop,
    restart() { retryMs = RETRY_START_MS; start(); },
    // Raw data of the printer (for checking new models, e.g. how an AMS is reported)
    raw() { return live.raw; },
    ...commandMethods((p) => publish(p), answers),
    /**
     * State for the UI: set up/active, connection status including error, and the summarized last message.
     * @returns {Record<string, any>} live state with the fields from summarize()
     */
    live() {
      const cfg = getConfig();
      return { configured: !!(cfg.ip && cfg.serial && cfg.code), enabled: !!cfg.enabled, status: live.status, error: live.error, ...summarize(live.raw, cfg.model, cfg.own_model),
        since: live.since, last_msg_at: live.last_msg_at, since_mono: live.since_mono, msg_mono: live.msg_mono, silent: live.silent && live.status === 'connected' };
    },
    _merge: mergeBambu,
  };
}
