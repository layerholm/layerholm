// Fake clamd for the gateway tests (M4): a small server that imitates the INSTREAM procedure of clamd
// (command "zINSTREAM", blocks with a 4-byte length, end with length 0). It recognizes a fake test pattern (see EICAR below)
// in the received bytes and answers like clamd does for EICAR. It is NOT the real clamd: what is green here
// proves the procedure on the wire, not the detection of malware.
// Use: const a = await startClamdStub({ fileMode, target }); a.target (value for GATEWAY_CLAMD),
// a.protocol() (what arrived), await a.stop().
// Modes: 'real' (OK or FOUND depending on the content), 'clean' (always OK), 'hangs' (accepts, never answers), 'too-large' (from 1 MB: size limit exceeded),
// 'nonsense' (answers with something unusable), 'error' (answers with ERROR).
import net from 'node:net';

/**
 * Fake test pattern that the stub reports as "infected" (with the answer clamd gives for EICAR).
 * Deliberately NOT the real EICAR test string: Defender on the development machine would delete it
 * in temp files and the tests would fail at random.
 */
export const EICAR = 'LAYERHOLM-SCHEIN-VIRUS-TESTMUSTER-KEIN-ECHTER-EICAR';
const LIMIT_BYTES = 1048576;

/**
 * Send the answer and end the connection (only once per connection).
 * @param {any} k state of the connection
 * @param {string} text answer without the closing null
 */
function answer(k, text) {
  if (k.finished) return;
  k.finished = true;
  k.protocol.push(k.logEntry);
  k.s.end(`${text}\0`);
}

/**
 * Stream complete: answer depending on the mode.
 * @param {any} k state of the connection
 */
function end(k) {
  if (k.buffer.length !== 4) k.logEntry.frameOk = false; // nothing may follow the end block
  if (k.fileMode === 'hangs') { k.finished = true; k.protocol.push(k.logEntry); return; }
  if (k.fileMode === 'nonsense') return answer(k, 'hallo welt');
  if (k.fileMode === 'error') return answer(k, 'stream: Zugriff verweigert ERROR');
  if (k.fileMode === 'real' && k.logEntry.eicar) return answer(k, 'stream: Eicar-Test-Signature FOUND');
  answer(k, 'stream: OK');
}

/**
 * Read the command line (up to the null) from the buffer and check it.
 * @param {any} k state of the connection
 * @returns {boolean} true when the command is there and correct and the blocks can follow
 */
function commandRead(k) {
  const i = k.buffer.indexOf(0);
  if (i < 0) return false;
  k.logEntry.runCommand = k.buffer.subarray(0, i).toString('latin1');
  k.buffer = k.buffer.subarray(i + 1);
  if (k.logEntry.runCommand === 'zINSTREAM') return true;
  k.logEntry.frameOk = false;
  answer(k, 'UNKNOWN COMMAND');
  return false;
}

/**
 * Take one complete block into the content.
 * @param {any} k state of the connection
 * @param {number} len length of the block
 */
function blockAdopt(k, len) {
  k.contentBuffer = Buffer.concat([k.contentBuffer, k.buffer.subarray(4, 4 + len)]);
  k.buffer = k.buffer.subarray(4 + len);
  k.logEntry.blocks += 1;
  k.logEntry.bytes += len;
}

/**
 * Process all complete blocks in the buffer, answer at the end block.
 * @param {any} k state of the connection
 */
function blocksRead(k) {
  while (k.buffer.length >= 4) {
    const len = k.buffer.readUInt32BE(0);
    if (len === 0) { k.logEntry.eicar = k.contentBuffer.includes(EICAR); end(k); return; }
    if (k.buffer.length < 4 + len) return;
    blockAdopt(k, len);
    if (k.fileMode === 'too-large' && k.logEntry.bytes > LIMIT_BYTES) {
      answer(k, 'INSTREAM size limit exceeded. ERROR');
      setTimeout(() => k.s.destroy(), 30); // like clamd: answer, then close
      return;
    }
  }
}

/**
 * Process newly arrived bytes of a connection.
 * @param {any} k state of the connection
 * @param {Buffer} d new bytes
 */
function data(k, d) {
  if (k.finished) return;
  k.buffer = Buffer.concat([k.buffer, d]);
  if (!k.logEntry.runCommand && !commandRead(k)) return;
  blocksRead(k);
}

/**
 * Accept a new connection and build its state.
 * @param {net.Socket} s the connection
 * @param {string} mode behavior of the stub
 * @param {any[]} log shared log
 * @param {Set<net.Socket>} open set of the open connections
 */
function connectionAccept(s, mode, log, open) {
  open.add(s);
  s.on('close', () => open.delete(s));
  s.on('error', () => undefined); // the other side aborts: does not matter
  const entry = { runCommand: '', blocks: 0, bytes: 0, frameOk: true, eicar: false };
  const k = { s, fileMode: mode, protocol: log, logEntry: entry, buffer: Buffer.alloc(0), contentBuffer: Buffer.alloc(0), finished: false };
  s.on('data', (d) => data(k, d));
}

/**
 * Start the fake clamd.
 * @param {{ fileMode?: string, target?: string }} [opt] target: path (named pipe/Unix socket); without it: TCP on 127.0.0.1 with a free port
 * @returns {Promise<{ target: string, port: number, stop: () => Promise<void>,
 *   protocol: () => Array<{ runCommand: string, blocks: number, bytes: number, frameOk: boolean, eicar: boolean }> }>}
 */
export async function startClamdStub(opt = {}) {
  const mode = opt.fileMode || 'real';
  const log = [];
  const openSockets = new Set();
  const server = net.createServer((s) => connectionAccept(s, mode, log, openSockets));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    if (opt.target) server.listen(opt.target, () => resolve(undefined)); else server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  const port = opt.target ? 0 : /** @type {net.AddressInfo} */ (server.address()).port;
  return {
    target: opt.target || `tcp:127.0.0.1:${port}`, port, protocol: () => log,
    /** Close the server and the open connections. */
    stop: () => new Promise((resolve) => { for (const s of openSockets) s.destroy(); server.close(() => resolve()); }),
  };
}
