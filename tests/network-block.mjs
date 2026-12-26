// Network block for test runs: allows only connections to this machine (127.0.0.0/8, ::1, own network addresses).
// Everything else - internet, home-network devices, multicast discovery (SSDP/mDNS) - is refused before a packet
// leaves the machine; DNS queries for foreign names do not go out either (answer ENOTFOUND).
// Loaded through NODE_OPTIONS=--import=… (set by tests/all.mjs) - so it also applies to the servers the tests start.
// Every attempt is written to stderr and, when LAYERHOLM_NETWORK_BLOCK_LOG is set, to that file
// (the runner shows the list per test). Tests with their own DNS dummy replace dns.lookup themselves afterwards.
import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';

const LOG = process.env.LAYERHOLM_NETWORK_BLOCK_LOG || '';
process.env.LAYERHOLM_UPDATE_URL ||= 'http://127.0.0.1:9/update-off'; // the update check (on by default) never asks GitHub in a test run
const own = new Set(Object.values(os.networkInterfaces()).flat().filter(Boolean).map((a) => a.address));

/**
 * Target allowed? Only this machine.
 * @param {string} addr IP address
 * @returns {boolean}
 */
function allowed(addr) {
  const a = String(addr || '').replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '').toLowerCase();
  return a.startsWith('127.') || a === '::1' || a === '0.0.0.0' || a === '::' || own.has(a);
}

/**
 * Name that points to this machine without DNS?
 * @param {string} name host name
 * @returns {boolean}
 */
const localName = (name) => /^(localhost|.*\.localhost)$/i.test(String(name || ''));

/**
 * Report an attempt (stderr and log file).
 * @param {string} what z. B. 'tcp api.example.org:443'
 * @returns {Error} error for the caller
 */
function locked(what) {
  const text = `NETZSPERRE: ${what} abgewiesen (pid ${process.pid})`;
  process.stderr.write(`${text}\n`);
  if (LOG) { try { fs.appendFileSync(LOG, `${what}\n`); } catch { /* the log is only a help */ } }
  return Object.assign(new Error(`Netzsperre (Test): ${what} – nur Verbindungen zu diesem Rechner erlaubt`), { code: 'ENOTFOUND' });
}

// ---------- DNS: do not even query foreign names ----------
const origLookup = dns.lookup;
/**
 * Replacement for dns.lookup: localhost and IP addresses as usual, everything else ENOTFOUND.
 * @param {string} name host name
 * @param {any} opts options or callback
 * @param {Function} [cb] callback
 * @returns {void}
 */
function lockLookup(name, opts, cb) {
  const done = typeof opts === 'function' ? opts : cb;
  if (net.isIP(name) || localName(name)) return origLookup.call(dns, name, opts, cb);
  const err = locked(`dns ${name}`);
  process.nextTick(() => done(err));
}
dns.lookup = lockLookup;
dns.promises.lookup = (name, opts) => new Promise((resolve, reject) => {
  lockLookup(name, opts || {}, (err, addr, family) => (err ? reject(err) : resolve(Array.isArray(addr) ? addr : { address: addr, family })));
});

// ---------- TCP (http, https, fetch, MQTT, SMTP …) ----------
const origConnect = net.Socket.prototype.connect;
/**
 * Replacement for Socket.connect: check IP targets directly, names only after the resolution.
 * @param {...any} args wie net.Socket#connect
 * @returns {net.Socket}
 */
net.Socket.prototype.connect = function connect(...args) {
  if (typeof args[0] === 'number' || (typeof args[0] === 'string' && /^\d+$/.test(args[0]))) {   // connect(port, host?, cb?)
    args = [{ port: Number(args[0]), host: typeof args[1] === 'string' ? args[1] : 'localhost' }, ...args.filter((x) => typeof x === 'function')];
  }
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (!o || typeof o !== 'object' || o.path) return origConnect.apply(this, args);
  const host = o.host || 'localhost';
  if (net.isIP(String(host).replace(/^\[|\]$/g, ''))) {
    if (allowed(host)) return origConnect.apply(this, args);
    const err = locked(`tcp ${host}:${o.port}`);
    process.nextTick(() => this.destroy(err));
    return this;
  }
  const lookup = o.lookup || dns.lookup;
  o.lookup = (name, lo, cb) => lookup(name, lo, (err, addr, family) => {
    if (err) return cb(err);
    const list = Array.isArray(addr) ? addr.map((x) => x.address) : [addr];
    if (list.every(allowed)) return cb(null, addr, family);
    return cb(locked(`tcp ${name} (${list.join(', ')}):${o.port}`));
  });
  return origConnect.apply(this, args);
};

// ---------- UDP (Druckersuche per SSDP/Broadcast) ----------
const origSend = dgram.Socket.prototype.send;
/**
 * dgram send replacement: only to this machine.
 * @param {...any} args wie dgram.Socket#send
 * @returns {void}
 */
dgram.Socket.prototype.send = function send(...args) {
  const addr = args.slice(1).find((x) => typeof x === 'string');
  if (addr === undefined || allowed(addr)) return origSend.apply(this, args);
  const cb = args.find((x) => typeof x === 'function');
  const err = locked(`udp ${addr}`);
  if (cb) process.nextTick(() => cb(err));
};
