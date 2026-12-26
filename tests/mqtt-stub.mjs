// MQTT dummy of a Bambu printer for tests (no real printer): answers CONNECT/SUBSCRIBE/PING and sends the report the test supplies at a fixed
// interval. The app connects unencrypted through BAMBU_PLAIN=<port> (see docs/tests-and-checks.md §2).
//   const stub = await mqttStub(SERIES, () => ({ print: { … } }));   stub.port → BAMBU_PLAIN · await stub.stop()
//   await stub.reports(n)   n more reports have gone to the app: the sign for a check that a report changes nothing
import net from 'node:net';
import { waitUntil } from './helpers.mjs';

/**
 * MQTT length field.
 * @param {number} n length
 * @returns {Buffer}
 */
function varLen(n) {
  const out = [];
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n);
  return Buffer.from(out);
}
/**
 * Read and answer the packets of the client.
 * @param {Buffer} buf received so far
 * @param {net.Socket} s connection
 * @returns {Buffer} the rest that is still incomplete
 */
function packages(buf, s) {
  while (buf.length >= 2) {
    let mul = 1, len = 0, i = 1, b;
    do { b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while ((b & 128) && i < buf.length);
    if (buf.length < i + len) break;
    const type = buf[0] >> 4, body = buf.subarray(i, i + len);
    if (type === 1) s.write(Buffer.from([0x20, 2, 0, 0]));
    else if (type === 8) s.write(Buffer.from([0x90, 3, body[0], body[1], 0]));
    else if (type === 12) s.write(Buffer.from([0xd0, 0]));
    buf = buf.subarray(i + len);
  }
  return buf;
}

/**
 * Start the dummy.
 * @param {string} series serial number of the printer
 * @param {() => object} message returns the current report at every interval
 * @param {number} [interval] distance of the reports in ms
 * @returns {Promise<{ port: number, stop: () => Promise<void>, reports: (count?: number) => Promise<boolean> }>}
 */
export async function mqttStub(series, message, interval = 300) {
  const clients = new Set();
  const srv = net.createServer((s) => {
    let buf = Buffer.alloc(0);
    clients.add(s);
    s.on('data', (d) => { buf = packages(Buffer.concat([buf, d]), s); });
    s.on('close', () => clients.delete(s)); s.on('error', () => {});
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  let sent = 0;
  const timer = setInterval(() => {
    if (clients.size) sent += 1;
    const t = Buffer.from(`device/${series}/report`), p = Buffer.from(JSON.stringify(message()));
    const body = Buffer.concat([Buffer.from([t.length >> 8, t.length & 255]), t, p]);
    for (const s of clients) s.write(Buffer.concat([Buffer.from([0x30]), varLen(body.length), body]));
  }, interval);
  const addr = /** @type {net.AddressInfo} */ (srv.address());
  /** Stop the timer, connections and server. @returns {Promise<void>} */
  async function stop() {
    clearInterval(timer);
    for (const c of clients) c.destroy();
    srv.close();
  }
  return { port: addr.port, stop, reports: reportsWait(() => sent) };
}

/**
 * Wait until `count` more reports have gone to a connected app.
 * @param {() => number} sent reports sent so far
 * @returns {(count?: number) => Promise<boolean>}
 */
function reportsWait(sent) {
  return (count = 3) => { const seen = sent(); return waitUntil(() => sent() >= seen + count, 30000); };
}

/**
 * Create an admin account and a printer (Bambu through the dummy) and wait until the app has detected the AMS.
 * @param {(m: string, p: string, b?: any) => Promise<any>} api call as client() returns it
 * @param {string} series serial number of the dummy
 * @param {string} pw password of the admin account
 * @param {(c: () => Promise<boolean>, ms?: number) => Promise<boolean>} waitUntil wait helper from tests/helpers.mjs
 * @returns {Promise<number|null>} id of the detected AMS unit (null = not detected)
 */
export async function stubEnter(api, series, pw, waitUntil) {
  await api('POST', 'auth/setup', { name: 'chef', password: pw });
  const p = (await api('POST', 'printers', { name: 'Attrappe' })).body;
  await api('PUT', 'printer/config', { id: p.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: series, code: 'c0ffee12', model: 'X1C' });
  const detected = await waitUntil(async () => ((await api('GET', 'ams')).body || []).length === 1, 15000);
  return detected ? (await api('GET', 'ams')).body[0].id : null;
}

/**
 * Create a spool in the stock (PLA, red, 1000 g, unless stated otherwise).
 * @param {(m: string, p: string, b?: any) => Promise<any>} api call as client() returns it
 * @param {Record<string, any>} o fields of the spool
 * @returns {Promise<Record<string, any>>} the created spool
 */
export async function spoolCreate(api, o) {
  return (await api('POST', 'spools', { weight_g: 1000, material: 'PLA', color: 'Rot', color_hex: '#ff0000', ...o })).body;
}
