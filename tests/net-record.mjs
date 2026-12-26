// Preload for tests/fresh-install-network-test.mjs (node --import): a listener instead of the network. Every attempt to reach
// another machine is written to stderr as "NETREC <target>" and refused, so nothing leaves this machine. Timers of 5 s and more run
// a hundred times faster: the start delays and intervals of the app (20 s … 24 h) then fall into the few seconds of a test.
// Self-contained on purpose: the gateway runs with --permission and may only read its own folder and tests/.
import dgram from 'node:dgram';
import dns from 'node:dns';
import net from 'node:net';

const SPEED = 100;
const FAST_FROM_MS = 5000;

/** Loopback or "this machine" by name or address? @param {unknown} host @returns {boolean} */
const local = (host) => /^(127\.|0\.0\.0\.0$|::1?$|::ffff:127\.|localhost$|.*\.localhost$)/i.test(String(host || 'localhost').replace(/^\[|\]$/g, ''));

/** Note an attempt. @param {string} target @returns {Error} the refusal */
function note(target) {
  process.stderr.write(`NETREC ${target}\n`);
  return Object.assign(new Error(`refused by the test: ${target}`), { code: 'ENOTFOUND' });
}

for (const name of /** @type {const} */ (['setTimeout', 'setInterval'])) {
  const real = globalThis[name];
  /** @type {any} */ (globalThis)[name] = (fn, ms, ...args) => real(fn, ms >= FAST_FROM_MS ? Math.round(ms / SPEED) : ms, ...args);
}

const realFetch = globalThis.fetch;
/** fetch: only to this machine. @param {any} input @param {any} [init] @returns {Promise<Response>} */
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (local(url.hostname)) return realFetch(input, init);
  throw new TypeError('fetch failed', { cause: note(url.hostname) });
};

const realConnect = net.Socket.prototype.connect;
/** TCP: only to this machine. @param {...any} args as net.Socket#connect @returns {any} */
net.Socket.prototype.connect = function connect(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = first && typeof first === 'object' ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
  if (options.path || local(options.host)) return realConnect.apply(this, args);
  const refusal = note(String(options.host));
  process.nextTick(() => this.destroy(refusal));
  return this;
};

const realLookup = dns.lookup;
/** Names are not even looked up. @param {string} name @param {any} options @param {any} [done] @returns {void} */
/** @type {any} */ (dns).lookup = function lookup(name, options, done) {
  const callback = typeof options === 'function' ? options : done;
  if (net.isIP(name) || local(name)) return realLookup.call(dns, name, options, done);
  const refusal = note(`dns ${name}`);
  return process.nextTick(() => callback(refusal));
};
for (const method of ['resolve', 'resolve4', 'resolve6', 'resolveTxt', 'resolveMx', 'resolveSrv']) {
  /** @type {any} */ (dns.promises)[method] = async (name) => { throw note(`dns ${name}`); };
}

const realSend = dgram.Socket.prototype.send;
/** UDP: only to this machine. @param {...any} args as dgram.Socket#send @returns {any} */
dgram.Socket.prototype.send = function send(...args) {
  const address = args.slice(1).find((x) => typeof x === 'string');
  if (address === undefined || local(address)) return realSend.apply(this, args);
  const refusal = note(`udp ${address}`);
  const callback = args.find((x) => typeof x === 'function');
  if (callback) process.nextTick(() => callback(refusal));
  return undefined;
};
