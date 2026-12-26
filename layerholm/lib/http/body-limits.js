// Limits for receiving a request body: idle time and minimum rate. Entry point: bodyIdle(req).
// Called by handleRequest (lib/http/request-chain.js) for every request; this file only measures and holds no app state.
// Why two limits: the idle limit catches connections where nothing arrives any more, the minimum rate catches trickle uploads.
import { monoMs } from '../util/clock.js';

// Idle time while receiving a request body (external audit 29.11., EXT-2): if nothing arrives for that long, the connection is
// closed - but only while the body is still arriving. After that the limit no longer applies: AI analysis or backup may
// take longer to compute their answer. Requests without a body (GET, POST with length 0) get no limit.
const BODY_IDLE_MS = Number(process.env.BODY_IDLE_MS) || 120000; // environment variable for tests only

/**
 * Set the idle limit for receiving the request body (until "end"), plus the minimum rate.
 * @param {import('node:http').IncomingMessage} req request
 * @returns {void}
 */
export function bodyIdle(req) {
  const len = Number(req.headers['content-length'] || 0);
  if (!(len > 0) && !req.headers['transfer-encoding']) return;
  req.setTimeout(BODY_IDLE_MS, () => req.destroy(Object.assign(new Error('Leerlauf beim Empfang'), { code: 'ETIMEDOUT' })));
  req.once('end', () => req.setTimeout(0));
  bodyMinRate(req);
}

// Minimum rate for every request body: trickle uploads (1 byte every few seconds) got around the idle limit and held
// upload slots until the overall deadline (6 h, because of large migration packages). It is measured in a sliding window: in every period
// of BODY_STARTUP_MS at least BODY_MIN_RATE per second must arrive - so a stock sent in advance does not help
// over the following minutes. It is measured on the bytes the socket has read (no own "data" listener - that would disturb the stream of the
// readers). Once the body is complete (req.complete), measuring ends - even if the route does not read it and
// then computes for a long time (restoring a large backup).
const BODY_MIN_RATE = 1024; // bytes/s - even a weak mobile network manages a hundred times that
const BODY_STARTUP_MS = Number(process.env.BODY_STARTUP_MS) || 30000; // environment variable for tests only
const BODY_CHECK_MS = Math.min(5000, BODY_STARTUP_MS);
/**
 * Body too slow (below BODY_MIN_RATE during the last BODY_STARTUP_MS) -> abort the request.
 * @param {import('node:http').IncomingMessage} req
 * @returns {void}
 */
function bodyMinRate(req) {
  const sock = req.socket;
  /** @type {Array<[number, number]>} Measurement points [time, bytes read] of the current window */
  const points = [[monoMs(), sock.bytesRead]];
  const timer = setInterval(() => {
    if (req.complete) { clearInterval(timer); return; }
    const now = monoMs(), bytes = sock.bytesRead;
    points.push([now, bytes]);
    while (points.length > 1 && now - points[1][0] >= BODY_STARTUP_MS) points.shift();
    const [t0, b0] = points[0];
    if (now - t0 < BODY_STARTUP_MS || ((bytes - b0) * 1000) / (now - t0) >= BODY_MIN_RATE) return;
    clearInterval(timer);
    req.destroy(Object.assign(new Error('Anfrage kam zu langsam'), { code: 'ETIMEDOUT' }));
  }, BODY_CHECK_MS);
  timer.unref();
  const end = () => clearInterval(timer);
  req.once('end', end); req.once('close', end); req.once('error', end);
}
