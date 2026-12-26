// Network label printer (TCP 9100) that fails: off, breaking off and unknown name. The stand-in behaves like a RAW port: it reads the job
// and closes without ever answering.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { sendRaw } from '../../layerholm/lib/labels/label-printer.js';

/** Stand-in on 127.0.0.1; onSocket says what the printer does with a connection. */
async function printer(onSocket, run) {
  const open = new Set();
  const server = net.createServer((s) => { open.add(s); s.on('error', () => {}); onSocket(s); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try { return await run(server.address().port); } finally {
    for (const s of open) s.destroy();
    server.close();
  }
}
const JOB = Buffer.alloc(8 * 1024 * 1024, 1);

test('a printer that reads and closes: all bytes arrive', async () => {
  let got = 0;
  const result = await printer((s) => s.on('data', (d) => { got += d.length; }), (port) => sendRaw('127.0.0.1', port, JOB));
  assert.deepEqual(result, { ok: true, bytes: JOB.length });
  assert.equal(got, JOB.length);
});

test('a printer that breaks off in the middle of the job is not reported as printed', async () => {
  await assert.rejects(printer((s) => s.once('data', () => s.resetAndDestroy()), (port) => sendRaw('127.0.0.1', port, JOB)),
    /hat die Verbindung abgebrochen\. Prüfe am Drucker/);
  // small job: the reset arrives after the last byte has left the app
  await assert.rejects(printer((s) => s.once('data', () => s.resetAndDestroy()), (port) => sendRaw('127.0.0.1', port, Buffer.from('^XA^XZ'))),
    /hat die Verbindung abgebrochen/);
});

test('off and unknown name: each with its own German reason', async () => {
  const free = await printer(() => {}, async (port) => port);
  await assert.rejects(sendRaw('127.0.0.1', free, JOB), /lehnt ab \(Drucker aus oder anderer Port\?\)/);
  await assert.rejects(sendRaw('printer.invalid', 9100, JOB), /Den Namen printer\.invalid kennt das Netz nicht/);
});
