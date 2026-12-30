// A Bambu printer under a new IP address: moved only with the remembered certificate, else asked or warned. No network:
// the search and the other side are stand-ins, the one TLS handshake runs against 127.0.0.1.
import test from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import { DatabaseSync } from 'node:sqlite';
import { createRelocate, peerFingerprint, movedOf, DOWN_MS, SEARCH_GAP_MS } from '../../layerholm/lib/printers/printer-relocate.js';
import { certificateFolderSet, certificateCheck, certificatePinned } from '../../layerholm/lib/printers/printer-certificate.js';
import { redirectPorts } from '../fake-bambu.mjs';
import { REAL } from './tls-pairs.mjs';
import { startServer, client, setFeatures, lineRead } from '../helpers.mjs';
import path from 'node:path';

/** Write into the database of a test server. @param {string} data @param {string} sql @param {...any} values @returns {void} */
function lineRun(data, sql, ...values) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { db.prepare(sql).run(...values); } finally { db.close(); }
}

/**
 * Stand-ins for connection, search, other side, clock and messages; they count what was asked of them.
 * @param {any} db
 * @param {{ shows: string|null, found: Array<{ ip: string, serial: string }>, on: boolean }} opt
 */
function fakes(db, { shows, found, on }) {
  const seen = { searches: 0, peers: /** @type {string[]} */ ([]), told: /** @type {string[]} */ ([]), restarts: 0 };
  const clock = { at: 1000, status: 'error' };
  /** The connection reports the state of the test; a restart is counted, nothing is dialled. */
  const conn = { live: () => ({ status: clock.status }), restart() { seen.restarts++; } };
  const deps = {
    db, runtimes: new Map([[1, { iface: 'bambu', conn }]]), logEvent: Function.prototype,
    /** The switch of the function. */
    functionAn() { return on; },
    /** Clock of the test. */
    now() { return clock.at; },
    /** Nothing to sync here. */
    syncPrinters() {},
    /** Settings of the lost printer. */
    printerConfig() { return { enabled: true, serial: 'SERIAL0001', code: '12345678', ip: db.prepare('SELECT ip FROM printers').get().ip }; },
    /** Remember the message. */
    notify(_type, _key, msg) { seen.told.push(msg.text); },
    /** Stand-in for the search. */
    async discover() { seen.searches++; return found; },
    /** Stand-in for the other side. */
    async peer(host) { seen.peers.push(host); return shows; },
  };
  return { deps, seen, clock };
}

/**
 * One lost Bambu printer in a database of its own.
 * @param {{ pin?: boolean, shows?: string|null, found?: Array<{ ip: string, serial: string }>, on?: boolean }} [opt]
 */
function lostPrinter({ pin = true, shows = 'AA', found = [{ ip: '192.168.1.60', serial: 'serial0001' }], on = true } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER, ip TEXT, ip_before TEXT, ip_moved_at TEXT, ip_found TEXT, ip_found_why TEXT)');
  db.prepare("INSERT INTO printers (id, name, active, ip) VALUES (1, 'H2C', 1, '192.168.1.50')").run();
  certificateFolderSet(null);
  if (pin) certificateCheck(/** @type {any} */ ({ getPeerCertificate: () => ({ fingerprint256: 'AA' }) }), '192.168.1.50', 8883, true);
  const { deps, seen, clock } = fakes(db, { shows, found, on });
  const relocate = createRelocate(deps);
  /** First look, then long enough out of reach, then search. */
  const run = async () => { await relocate.check(); clock.at += DOWN_MS; await relocate.check(); };
  /** The printer as stored. */
  const row = () => db.prepare('SELECT * FROM printers').get();
  return { db, relocate, run, seen, clock, row };
}

/** Signed-in client with the role "workshop". @param {any} S server @param {any} admin client of the admin @returns {Promise<any>} */
async function handClient(S, admin) {
  const login = { name: 'hand', password: 'workshop-password-1234' };
  await admin('POST', 'users', { ...login, role: 'workshop' });
  const call = client(S.H);
  await call('POST', 'auth/login', login);
  return call;
}

test('same certificate at the new address: moved, old address kept, fingerprint taken along', async () => {
  const p = lostPrinter();
  await p.run();
  const row = p.row();
  assert.deepEqual([row.ip, row.ip_before, !!row.ip_moved_at, row.ip_found], ['192.168.1.60', '192.168.1.50', true, null]);
  assert.deepEqual([certificatePinned('192.168.1.60'), certificatePinned('192.168.1.50')], ['AA', null]);
  assert.equal(p.seen.restarts, 1);
  assert.match(p.seen.told[0], /neue Adresse: 192\.168\.1\.60 \(vorher 192\.168\.1\.50\)/);
  assert.deepEqual(movedOf(row), { ip: '192.168.1.60', before: '192.168.1.50' });
});

test('another certificate: nothing moves, warned once, searched at most every ten minutes', async () => {
  const p = lostPrinter({ shows: 'BB' });
  await p.run();
  await p.relocate.check();
  assert.equal(p.seen.searches, 1);
  p.clock.at += SEARCH_GAP_MS;
  await p.relocate.check();
  assert.equal(p.seen.searches, 2);
  assert.deepEqual([p.row().ip, movedOf(p.row()), p.seen.told.length], ['192.168.1.50', { found: '192.168.1.60', why: 'cert' }, 1]);
  assert.equal(certificatePinned('192.168.1.50'), 'AA');
});

test('no certificate remembered: only asked, the other side is not even contacted', async () => {
  const p = lostPrinter({ pin: false });
  await p.run();
  assert.deepEqual([p.row().ip, movedOf(p.row()), p.seen.peers], ['192.168.1.50', { found: '192.168.1.60', why: 'unproven' }, []]);
});

test('off, connected, wrong serial, public address or no TLS answer: nothing happens', async () => {
  const off = lostPrinter({ on: false });
  await off.run();
  assert.equal(off.seen.searches, 0);
  const connected = lostPrinter();
  connected.clock.status = 'connected';
  await connected.run();
  assert.equal(connected.seen.searches, 0);
  for (const opt of [{ found: [{ ip: '192.168.1.60', serial: 'OTHER00001' }] }, { found: [{ ip: '8.8.8.8', serial: 'SERIAL0001' }] }, { shows: null }]) {
    const p = lostPrinter(opt);
    await p.run();
    assert.deepEqual([p.seen.searches, p.row().ip, p.row().ip_found, p.seen.told], [1, '192.168.1.50', null, []], JSON.stringify(opt));
  }
});

test('the handshake reads the fingerprint and sends nothing', async (t) => {
  let received = 0;
  const server = tls.createServer(REAL, (s) => { s.on('data', (d) => { received += d.length; }); s.on('error', () => {}); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  redirectPorts(t.mock, () => ({ 8883: port }));
  try {
    assert.match(String(await peerFingerprint('127.0.0.1')), /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    await new Promise((ok) => setTimeout(ok, 100)); // time itself matters: nothing may arrive after the handshake
    assert.equal(received, 0);
  } finally { server.close(); }
});

test('answering: adopt only an unproven address, only admins, off by default', async () => {
  const S = await startServer({ keepData: true });
  try {
    const call = client(S.H);
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    const id = (await call('POST', 'printers', { name: 'H2C' })).body.id;
    lineRun(S.data, "UPDATE printers SET ip = '192.168.1.50' WHERE id = ?", id); // without monitoring: nothing is dialled
    /** Set the found address as the search would. @param {string} why */
    const found = (why) => lineRun(S.data, 'UPDATE printers SET ip_found = ?, ip_found_why = ? WHERE id = ?', '192.168.1.60', why, id);
    assert.equal((await call('POST', 'printer/moved', { id, action: 'adopt' })).status, 403, 'off by default');
    await setFeatures(call, { printer_relocate: true });
    found('cert');
    assert.equal((await call('POST', 'printer/moved', { id, action: 'adopt' })).status, 409);
    found('unproven');
    const hand = await handClient(S, call);
    assert.equal((await hand('POST', 'printer/moved', { id, action: 'adopt' })).status, 403);
    assert.equal((await call('POST', 'printer/moved', { id, action: 'adopt' })).status, 200);
    assert.deepEqual({ ...lineRead(S.data, 'SELECT ip, ip_before, ip_found FROM printers WHERE id = ?', id) },
      { ip: '192.168.1.60', ip_before: '192.168.1.50', ip_found: null });
    found('unproven');
    assert.equal((await call('PUT', 'printer/config', { id, ip: '192.168.1.70' })).status, 200);
    assert.equal(lineRead(S.data, 'SELECT ip_found FROM printers WHERE id = ?', id).ip_found, null, 'typed in by hand: the old news go');
  } finally { await S.stop(); }
});
