// Stand-in for a Bambu Lab printer on the LAN (no real printer), with TLS like the real one:
// MQTT 3.1.1 (OASIS; user bblp, password = access code; report/request topics as in github.com/Doridian/OpenBambuAPI mqtt.md),
// implicit FTPS (RFC 959/4217, reply codes RFC 959; data connection needs the TLS session of the control connection, seen on a real H2C)
// and the camera protocol of port 6000 (OpenBambuAPI video.md). The app dials the fixed ports 8883/990/6000: redirectPorts() sends
// these to the stand-in. Faults are switched on with the fields of the returned "fault" object.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { REAL } from './unit/tls-pairs.mjs';

const TICKETS = crypto.randomBytes(48); // control and data server share the ticket keys, so the session can be resumed

/** MQTT length field. @param {number} n @returns {Buffer} */
function varLen(n) {
  const out = [];
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n);
  return Buffer.from(out);
}
/** MQTT PUBLISH (QoS 0) with a JSON body. @param {string} topic @param {object} body @returns {Buffer} */
function publish(topic, body) {
  const t = Buffer.from(topic), payload = Buffer.from(JSON.stringify(body));
  const all = Buffer.concat([Buffer.from([t.length >> 8, t.length & 255]), t, payload]);
  return Buffer.concat([Buffer.from([0x30]), varLen(all.length), all]);
}

/**
 * Listen on a free port of 127.0.0.1 and remember the sockets so that stop() ends all of them.
 * @param {net.Server} server
 * @param {Set<net.Socket>} open
 * @returns {Promise<number>} port
 */
async function listen(server, open) {
  server.on('connection', (s) => { open.add(s); s.on('error', () => { /* end of the test */ }); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
  return /** @type {net.AddressInfo} */ (server.address()).port;
}

/** Split an MQTT byte stream into packets. @param {Buffer} buf @param {(type: number, body: Buffer) => void} on @returns {Buffer} unfinished rest */
export function mqttPackets(buf, on) {
  for (let size = packetSize(buf); size; size = packetSize(buf)) {
    on(buf[0] >> 4, buf.subarray(size.head, size.end));
    buf = buf.subarray(size.end);
  }
  return buf;
}
/** Header and total length of the first packet, null while it is incomplete. @param {Buffer} buf */
function packetSize(buf) {
  let len = 0, i = 1;
  for (let shift = 0; i < buf.length; shift += 7) { len += (buf[i] & 127) << shift; if (!(buf[i++] & 128)) break; }
  return buf.length < 2 || buf[i - 1] & 128 || i + len > buf.length ? null : { head: i, end: i + len };
}

/**
 * MQTT broker of the printer.
 * @param {Record<string, any>} printer shared state: serial, code, fault, requests, answer(request) → report or null
 * @param {Set<net.Socket>} open
 * @param {{ key: Buffer, cert: Buffer }} pair
 * @returns {Promise<{ port: number, server: net.Server, report: (print: object) => void }>}
 */
async function mqttServer(printer, open, pair) {
  const subscribers = new Set();
  const server = tls.createServer(pair, (s) => {
    let buf = Buffer.alloc(0);
    s.on('close', () => subscribers.delete(s));
    s.on('data', (d) => { buf = mqttPackets(Buffer.concat([buf, d]), (type, body) => mqttPacket(printer, subscribers, s, { type, body })); });
  });
  const port = await listen(server, open);
  /** Send a report to every subscriber; returns their number. @param {object} print */
  const report = (print) => { for (const s of subscribers) s.write(publish(`device/${printer.serial}/report`, { print })); return subscribers.size; };
  return { port, server, report };
}

/**
 * Answer one packet of a client.
 *
 * @param {Record<string, any>} printer
 * @param {Set<tls.TLSSocket>} subscribers
 * @param {tls.TLSSocket} s
 * @param {{ type: number, body: Buffer }} p
 */
function mqttPacket(printer, subscribers, s, { type, body }) {
  if (printer.fault.mqttSilent) return;
  if (type === 1) return connack(printer, s, body);
  if (type === 8) {
    if (!printer.fault.refuseSubscribe) subscribers.add(s);
    s.write(Buffer.from([0x90, 3, body[0], body[1], printer.fault.refuseSubscribe ? 0x80 : 0]));
    return;
  }
  if (type === 12) return void s.write(Buffer.from([0xd0, 0]));
  if (type !== 3) return;
  const request = JSON.parse(body.subarray(2 + body.readUInt16BE(0)).toString('utf8'));
  printer.requests.push(request);
  const answer = printer.answer(request);
  if (answer) s.write(publish(`device/${printer.serial}/report`, answer));
}

/**
 * CONNACK: 5 ("not authorized") for a wrong access code, a chosen code, or a dropped connection.
 *
 * @param {Record<string, any>} printer
 * @param {tls.TLSSocket} s
 * @param {Buffer} body
 */
function connack(printer, s, body) {
  if (printer.fault.closeOnConnect) return void s.destroy();
  const code = body.subarray(body.length - printer.code.length).toString() === printer.code ? 0 : 5;
  s.write(Buffer.from([0x20, 2, 0, printer.fault.connack ?? code]));
}

/** Folder line of LIST in Unix format. @param {{ name: string, data: Buffer, listedSize?: number, when?: string }} f @returns {string} */
const listLine = (f) => `${f.dir ? 'd' : '-'}rw-rw-rw-    1 root     root     ${String(f.listedSize ?? f.data.length).padStart(10)} ${f.when || 'Jan 02 03:04'} ${f.name}\r\n`;

/**
 * One FTP control connection.
 * @param {Record<string, any>} printer
 * @param {Set<net.Socket>} open
 * @param {{ key: Buffer, cert: Buffer }} pair
 * @param {tls.TLSSocket} ctrl
 */
function ftpControl(printer, open, pair, ctrl) {
  /** Reply on the control connection. @param {string} line */
  const say = (line) => { if (!ctrl.destroyed) ctrl.write(`${line}\r\n`); };
  const session = { say, data: /** @type {Promise<tls.TLSSocket>|null} */ (null), server: /** @type {net.Server|null} */ (null), ctrl };
  if (printer.fault.greeting !== '') say(printer.fault.greeting || '220 Stand-in ready');
  let buf = '';
  ctrl.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\r\n')) >= 0; buf = buf.slice(i + 2)) {
      const line = buf.slice(0, i), name = line.split(' ')[0], arg = line.slice(name.length + 1);
      printer.ftp.push(name === 'PASS' ? 'PASS' : line);
      if (printer.fault.silent !== name) ftpCommand(printer, { ...session, open, pair, session, printer }, name, arg);
    }
  });
}

/** Open the data listener for PASV. @param {Record<string, any>} c context of the control connection */
async function ftpPassive(c) {
  const server = tls.createServer({ ...c.pair, maxVersion: 'TLSv1.2', ticketKeys: TICKETS });
  c.session.data = new Promise((ok) => server.once('secureConnection', (s) => { s.on('error', () => { /* client aborted */ }); server.close(); ok(s); }));
  const port = await listen(server, c.open);
  c.printer.dataServers.push(server); // a command that is refused never uses its listener: stop() closes it
  c.say(`227 Entering Passive Mode (127,0,0,1,${port >> 8},${port & 255}).`);
}

/** Commands of the control connection. @param {Record<string, any>} printer @param {Record<string, any>} c @param {string} name @param {string} arg */
function ftpCommand(printer, c, name, arg) {
  const simple = { USER: '331 Please specify the password.', PBSZ: '200 PBSZ set to 0.', PROT: '200 PROT now Private.', TYPE: '200 Switching to Binary mode.' };
  if (simple[name]) return c.say(simple[name]);
  if (name === 'PASS') return c.say(arg === printer.code ? '230 Login successful.' : '530 Login incorrect.');
  if (name === 'QUIT') { c.say('221 Goodbye.'); return c.ctrl.end(); }
  if (name === 'PASV') return void (printer.fault.pasv ? c.say(printer.fault.pasv) : ftpPassive(c));
  if (printer.fault.refuse?.[name]) return c.say(printer.fault.refuse[name]);
  if (name === 'LIST' && !printer.folders[arg]) return c.say('550 Failed to change directory.');
  if (name === 'LIST' || name === 'RETR' || name === 'STOR') return void ftpTransfer(printer, c, name, arg);
  c.say('502 Command not implemented.');
}

/** File in a folder. @param {Record<string, any>} printer @param {string} remote @returns {{ name: string, data: Buffer }|undefined} */
function fileAt(printer, remote) {
  const i = remote.lastIndexOf('/');
  return (printer.folders[remote.slice(0, i) || '/'] || []).find((f) => f.name === remote.slice(i + 1));
}

/** LIST, RETR, STOR over the data connection. @param {Record<string, any>} printer @param {Record<string, any>} c @param {string} name @param {string} arg */
async function ftpTransfer(printer, c, name, arg) {
  if (name === 'RETR' && !fileAt(printer, arg)) return c.say('550 Failed to open file.');
  c.say('150 Opening data connection.');
  const sock = await c.session.data;
  if (!sock.isSessionReused()) { sock.destroy(); return c.say('522 SSL connection failed: session reuse required.'); }
  if (name === 'STOR') return ftpStore(printer, c, sock, arg);
  const content = name === 'LIST' ? Buffer.from((printer.folders[arg] || []).map(listLine).join('')) : fileAt(printer, arg).data;
  const cut = name === 'RETR' ? printer.fault.cutRetr : undefined;
  if (!cut) { sock.end(content); sock.once('finish', () => c.say('226 Transfer complete.')); return undefined; }
  sock.write(content.subarray(0, Math.floor(content.length / 2)), () => {
    if (cut.hard) sock._parent?.resetAndDestroy(); else sock.end(); // hard: the TCP connection is reset
    c.say(cut.reply);
  });
  return undefined;
}

/**
 * STOR: take the bytes; a full card (fault.storFull) answers 552 in the middle.
 *
 * @param {Record<string, any>} printer
 * @param {Record<string, any>} c
 * @param {tls.TLSSocket} sock
 * @param {string} remote
 */
function ftpStore(printer, c, sock, remote) {
  const parts = [];
  sock.on('data', (d) => {
    parts.push(d);
    if (!printer.fault.storFull) return;
    c.say('552 Requested file action aborted. Exceeded storage allocation.');
    sock.destroy();
  });
  sock.on('end', () => {
    printer.stored[remote] = Buffer.concat(parts);
    /** Confirm the transfer to the sender. */
    const done = () => c.say('226 Transfer complete.');
    // fault.storHold: the transfer is confirmed only once the test calls what it was handed
    if (printer.fault.storHold) printer.fault.storHold(done);
    else done();
  });
}

/**
 * Camera of port 6000: checks the 80-byte login, then sends frames with a 16-byte header.
 * @param {Record<string, any>} printer
 * @param {Set<net.Socket>} open
 * @param {{ key: Buffer, cert: Buffer }} pair
 * @returns {Promise<{ port: number, server: net.Server }>}
 */
async function cameraServer(printer, open, pair) {
  const server = tls.createServer(pair, (s) => {
    let buf = Buffer.alloc(0);
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length < 80 || printer.fault.cameraSilent) return;
      const code = buf.subarray(48, 80).toString().replace(/\0+$/, '');
      printer.cameraAuth = buf.subarray(0, 80);
      if (code !== printer.code) return void s.end(); // the documents do not say what a wrong code does; the stand-in closes
      const header = Buffer.alloc(16), image = printer.fault.cameraFrame || printer.image;
      header.writeUInt32LE(printer.fault.cameraLength ?? image.length, 0); header.writeUInt32LE(1, 8);
      s.write(Buffer.concat([header, image]));
    });
  });
  return { port: await listen(server, open), server };
}

/**
 * Start the stand-in.
 * @param {{ serial?: string, code?: string, folders?: Record<string, Array<Record<string, any>>>, image?: Buffer,
 *   pair?: { key: Buffer, cert: Buffer } }} [o]
 * @returns {Promise<Record<string, any>>} printer: ports, fault, requests, ftp (commands), stored (uploads), report(), stop()
 */
export async function fakeBambu(o = {}) {
  const open = new Set(), pair = o.pair || REAL;
  const printer = { serial: o.serial || '01S00A000000001', code: o.code || 'c0ffee12', folders: o.folders || { '/': [] }, image: o.image || Buffer.alloc(0),
    fault: {}, requests: [], ftp: [], stored: {}, dataServers: [], answer: () => null };
  const mqtt = await mqttServer(printer, open, pair);
  const ftp = tls.createServer({ ...pair, maxVersion: 'TLSv1.2', ticketKeys: TICKETS }, (s) => ftpControl(printer, open, pair, s));
  const camera = await cameraServer(printer, open, pair);
  const ftpPort = await listen(ftp, open);
  /** Close every connection and server. */
  const stop = async () => { for (const s of open) s.destroy(); for (const srv of [mqtt.server, ftp, camera.server, ...printer.dataServers]) srv.close(); };
  return Object.assign(printer, { ports: { 8883: mqtt.port, 990: ftpPort, 6000: camera.port }, report: mqtt.report, stop });
}

/**
 * The app dials fixed printer ports: send them to the stand-in (tls.connect of this process only).
 * @param {import('node:test').MockTracker} mock mock of node:test
 * @param {() => Record<number, number>} ports real port → port of the stand-in (0 = leads to a closed port)
 * @returns {void}
 */
export function redirectPorts(mock, ports) {
  const connect = tls.connect;
  mock.method(tls, 'connect', (/** @type {any} */ options, /** @type {any[]} */ ...rest) => {
    const to = ports()[options?.port];
    return connect.call(tls, to === undefined ? options : { ...options, port: to }, ...rest);
  });
}
