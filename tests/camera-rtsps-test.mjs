// Camera port 322 with REAL ffmpeg through the local TLS broker (audit run 7, A2-705), without a real printer:
// a fake printer (tests/fake-rtsps.mjs) listens on 127.0.0.2:322 (TLS with a test certificate, RTSP login Digest), the
// video data comes from a second ffmpeg (test image as MJPEG over RTP/UDP, passed on by the fake printer as "$" frames).
// snapshot() from lib/printers/bambu.js is checked as in the app:
//   1. learned certificate → real JPEG; the access code appears in no command line (/proc/*/cmdline during the run)
//   2. decoy with a foreign certificate on the same address → certificate mismatch message, no byte arrives at the decoy
//   3. printer with another access code → "wrong access code" instead of the ffmpeg line "Invalid data found"; printer that disconnects immediately → "no response"
// Needs Linux, ffmpeg and the right to open port 322 (root, e.g. in a test container); otherwise "skipped".
// Call: node tests/camera-rtsps-test.mjs   (or: node tests/all.mjs camera-rtsps)
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import dgram from 'node:dgram';
import { spawn, spawnSync } from 'node:child_process';
import { ok, skip, APP_URL, tempDir } from './helpers.mjs';
import { fakePrinterStart, PAIRS } from './fake-rtsps.mjs';

const { snapshot } = await import(`${APP_URL}/lib/printers/bambu.js`);
const { ffmpegProgram } = await import(`${APP_URL}/lib/core/programs.js`);
const { toCheck, certificateFolderSet, CERTIFICATE_ERROR } = await import(`${APP_URL}/lib/printers/printer-certificate.js`);
const IP = '127.0.0.2', PORT = 322, CODE = '27182818';
const TMP = tempDir('camera-rtsps-');

/**
 * Second ffmpeg as image source: test image as MJPEG over RTP to a UDP port; returns the SDP description.
 * @param {number} udpPort
 * @returns {Promise<{ sdp: string, childProc: import('node:child_process').ChildProcess }>}
 */
async function imageSource(udpPort) {
  const sdpFile = path.join(TMP, 'source.sdp');
  const proc = spawn(String(ffmpegProgram()), ['-loglevel', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=5', '-pix_fmt', 'yuvj420p',
    '-c:v', 'mjpeg', '-huffman', '0', '-force_duplicated_matrix', '1', '-q:v', '5', '-f', 'rtp', '-sdp_file', sdpFile, `rtp://127.0.0.1:${udpPort}`], { stdio: 'ignore' });
  for (let i = 0; i < 600 && !fs.existsSync(sdpFile); i++) await new Promise((r) => setTimeout(r, 50));
  const raw = fs.existsSync(sdpFile) ? fs.readFileSync(sdpFile, 'utf8') : '';
  // for RTSP: port 0, own control track, line ending CRLF
  const sdp = `${raw.split(/\r?\n/).filter((z) => z && !z.startsWith('a=tool')).map((z) => z.replace(/^m=video \d+/, 'm=video 0')).join('\r\n')}\r\na=control:trackID=0\r\n`;
  return { sdp, childProc: proc };
}

/**
 * Learn the certificate of the fake printer like on the first MQTT connect.
 * @returns {Promise<void>}
 */
function learn() {
  return new Promise((r, no) => {
    const s = tls.connect({ host: IP, port: PORT, rejectUnauthorized: false });
    toCheck(s, IP, PORT, () => { s.end(); r(undefined); }, true);
    s.on('error', no);
  });
}

/**
 * Is the code in the command line of any process now?
 * @returns {boolean}
 */
function codeInCommandLine() {
  return fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).some((pid) => {
    try { return fs.readFileSync(`/proc/${pid}/cmdline`).includes(CODE); } catch { return false; /* process already ended */ }
  });
}

/**
 * Search the process list for the code every 20 ms until stop() is called.
 * @returns {{ seenList: () => boolean, stop: () => void }}
 */
function processListObserve() {
  let seen = false;
  const t = setInterval(() => { seen ||= codeInCommandLine(); }, 20);
  return { seenList: () => seen, stop: () => clearInterval(t) };
}

/**
 * Start a fake printer on 127.0.0.2:322; RTP packets of the image source go out as frames.
 * @param {{ key: Buffer, cert: Buffer }} pair
 * @param {string} sdp
 * @param {import('node:dgram').Socket} udp
 * @returns {Promise<Awaited<ReturnType<typeof fakePrinterStart>>>}
 */
async function printer(pair, sdp, udp) {
  const d = await fakePrinterStart({ pair: pair, code: CODE, sdp, host: IP, port: PORT });
  udp.removeAllListeners('message');
  udp.on('message', (pkg) => d.sendFrame(pkg));
  return d;
}

/**
 * Flow: first with the real certificate, then with a foreign one.
 * @param {import('node:dgram').Socket} udp
 * @param {string} sdp
 * @returns {Promise<void>}
 */
async function check(udp, sdp) {
  certificateFolderSet(TMP);
  const real = await printer(PAIRS.real, sdp, udp);
  await learn();
  const observer = processListObserve();
  const image = await snapshot({ iface: 'bambu', ip: IP, code: CODE }).catch((/** @type {Error} */ e) => e);
  observer.stop();
  ok(Buffer.isBuffer(image) && image[0] === 0xff && image[1] === 0xd8,
    `echtes JPEG über ffmpeg und Vermittler (${Buffer.isBuffer(image) ? `${image.length} Bytes` : image.message})`);
  ok(!observer.seenList(), 'access code in no command line (/proc/*/cmdline)');
  ok(real.requestLog.some((a) => a.httpMethod === 'PLAY' && a.auth.startsWith('Digest ')), 'Vermittler hat sich selbst angemeldet (Digest)');
  await real.shut();
  await slowCamera(udp, sdp);
  const decoy = await printer(PAIRS.foreignPair, sdp, udp);
  const error = await snapshot({ iface: 'bambu', ip: IP, code: CODE }).then(() => null, (/** @type {Error} */ e) => e);
  ok(error?.message === CERTIFICATE_ERROR, `Decoy: certificate message (${error?.message})`);
  ok(Buffer.concat(decoy.receivedBuffers).length === 0, 'no byte arrived at the decoy (no code, no request)');
  await decoy.shut();
  await reasonMessages(sdp);
}

/**
 * A camera whose first usable image data comes after 24 s (a real H2C on 26.12.2026: 28 s): the app keeps waiting while data arrives.
 * @param {import('node:dgram').Socket} udp
 * @param {string} sdp
 * @returns {Promise<void>}
 */
async function slowCamera(udp, sdp) {
  const slow = await fakePrinterStart({ pair: PAIRS.real, code: CODE, sdp, host: IP, port: PORT });
  udp.removeAllListeners('message');
  let playingSince = 0;
  const trickle = setInterval(() => { if (slow.playing.size) { playingSince ||= Date.now(); slow.sendFrame(Buffer.alloc(4)); } }, 1000);
  udp.on('message', (pkg) => { if (playingSince && Date.now() - playingSince > 24000) slow.sendFrame(pkg); });
  const start = Date.now(), image = await snapshot({ iface: 'bambu', ip: IP, code: CODE }).catch((/** @type {Error} */ e) => e);
  clearInterval(trickle);
  ok(Buffer.isBuffer(image) && image[0] === 0xff && Date.now() - start > 24000,
    `langsame Kamera: Bild nach ${Math.round((Date.now() - start) / 1000)} s (${Buffer.isBuffer(image) ? `${image.length} Bytes` : image.message})`);
  await slow.shut();
}

/**
 * Real ffmpeg, fake printer with misbehavior: the message names the reason, not "Invalid data found" (lib/camera/camera-reason.js).
 * @param {string} sdp
 * @returns {Promise<void>}
 */
async function reasonMessages(sdp) {
  const wrong = await fakePrinterStart({ pair: PAIRS.real, code: '00000000', sdp, host: IP, port: PORT });
  const code = await snapshot({ iface: 'bambu', ip: IP, code: CODE }).then(() => null, (/** @type {Error} */ e) => e);
  ok(code?.message === 'Zugangscode falsch: Vergleiche den Code am Druckerdisplay.', `falscher Zugangscode: ${code?.message}`);
  ok(!String(code?.message).includes(CODE), 'Meldung ohne Zugangscode');
  await wrong.shut();
  const separates = tls.createServer(PAIRS.real, (sock) => { sock.on('error', () => {}); sock.on('data', () => sock.destroy()); });
  await new Promise((r) => separates.listen(PORT, IP, () => r(undefined)));
  const still = await snapshot({ iface: 'bambu', ip: IP, code: CODE }).then(() => null, (/** @type {Error} */ e) => e);
  ok(/beendet die Verbindung ohne Antwort/.test(String(still?.message)) && !/Invalid data/.test(String(still?.message)), `Drucker trennt: ${still?.message}`);
  await new Promise((r) => separates.close(() => r(undefined)));
}

const program = ffmpegProgram();
if (process.platform !== 'linux' || !program || spawnSync(program, ['-version'], { timeout: 300000 }).status !== 0) {
  skip('Kamera 322 mit echtem ffmpeg – braucht Linux und ffmpeg (z. B. ein Testcontainer)');
} else if (typeof process.getuid === 'function' && process.getuid() !== 0) {
  skip('Kamera 322 mit echtem ffmpeg – Port 322 braucht root');
} else {
  const udp = dgram.createSocket('udp4');
  await new Promise((r) => udp.bind(0, '127.0.0.1', () => r(undefined)));
  const source = await imageSource(udp.address().port);
  ok(source.sdp.includes('m=video 0 RTP/AVP 26'), 'Bildquelle (ffmpeg → RTP/MJPEG) läuft');
  try { await check(udp, source.sdp); } finally { source.childProc.kill('SIGKILL'); udp.close(); fs.rmSync(TMP, { recursive: true, force: true }); }
}
