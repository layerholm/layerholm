// Reachability: "in the home network" or "this PC only" (lib/http/listen-scope.js, route auth/listen).
//  - setup default (LAYERHOLM_BIND_DEFAULT=local): the server listens only on 127.0.0.1 and ::1, the PC's network address is rejected,
//  - the setting takes effect only after the restart (restart_needed), but then wins over the setup default,
//  - only admins read and change it, invalid values → 400, HOST fixed → 409, "In the home network" not from outside.
// LAYERHOLM_CONTAINER=0: the test may itself run inside a container (Linux check chain in Docker, /.dockerenv exists) and must not be locked.
// ::1 is only checked when this machine has IPv6 loopback (a container with --network none may not).
// The server gets an empty HOST (the test helper otherwise sets 127.0.0.1 and the operator case HOST would apply).
import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import { ok, skip, startServer, client } from './helpers.mjs';
import { reachableAddresses } from '../layerholm/lib/http/listen-scope.js';

/** Does this machine have an IPv6 loopback? (probe: bind ::1 on a free port) @returns {Promise<boolean>} */
const hasIpv6 = () => new Promise((resolve) => {
  const probe = net.createServer();
  probe.once('error', () => resolve(false));
  probe.listen(0, '::1', () => probe.close(() => resolve(true)));
});
const HAS_V6 = await hasIpv6();
const PW = crypto.randomBytes(9).toString('hex');
/** First network address (IPv4) of this PC apart from loopback, or empty. @returns {string} */
const lanAddress = () => Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address || '';
/**
 * Open a connection: reachable?
 * @param {string} host address
 * @param {number} port Port
 * @returns {Promise<boolean>}
 */
const reachable = (host, port) => new Promise((resolve) => {
  const socket = net.connect({ host, port, timeout: 2000 });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
  socket.once('error', () => resolve(false));
});
let s = await startServer({ env: { HOST: '', LAYERHOLM_CONTAINER: '0', LAYERHOLM_BIND_DEFAULT: 'local' } });
try {
  let call = client(s.H);
  await call('POST', 'auth/setup', { name: 'chef', password: PW }, 'a');
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' }, 'a');
  await call('POST', 'auth/login', { name: 'viewer', password: PW }, 'v');

  const first = await call('GET', 'auth/bind', undefined, 'a');
  ok(first.status === 200 && first.body.scope === 'local' && first.body.running === 'local' && first.body.source === 'setup' && first.body.restart_needed === false
    && first.body.locked === false, `Vorgabe des Setups: nur dieser PC, nichts offen (${first.text})`);
  const lan = lanAddress();
  if (!lan) skip('Netzadresse nicht prüfbar: dieser Rechner hat keine IPv4-Netzadresse');
  ok(await reachable('127.0.0.1', s.port), 'nur dieser PC: 127.0.0.1 antwortet');
  if (lan) ok(!(await reachable(lan, s.port)), `nur dieser PC: die Netzadresse des Rechners (${lan.replace(/\d+$/, 'x')}) wird abgewiesen`);
  ok(/läuft auf http:\/\/127\.0\.0\.1:\d+ {2}\(nur dieser Rechner\)/.test(s.log()), 'Startzeile sagt „nur dieser Rechner“');
  const v6 = await reachable('::1', s.port);
  if (HAS_V6) ok(v6, `nur dieser PC: ::1 antwortet (${v6})`);
  else skip('::1 nicht prüfbar: dieser Rechner hat keinen IPv6-Loopback');

  const viewer = await call('GET', 'auth/bind', undefined, 'v');
  ok(viewer.status === 403, `„Nur ansehen“ liest die Einstellung nicht (${viewer.status})`);
  const viewerPut = await call('PUT', 'auth/bind', { scope: 'network' }, 'v');
  ok(viewerPut.status === 403, `„Nur ansehen“ ändert die Einstellung nicht (${viewerPut.status})`);
  const bad = await call('PUT', 'auth/bind', { scope: 'alle' }, 'a');
  ok(bad.status === 400, `ungültiger Wert → 400 (${bad.status})`);
  const none = await call('PUT', 'auth/bind', {}, 'a');
  ok(none.status === 400, `ohne Wert → 400 (${none.status})`);

  const put = await call('PUT', 'auth/bind', { scope: 'network' }, 'a');
  ok(put.status === 200 && put.body.scope === 'network' && put.body.running === 'local' && put.body.restart_needed === true && put.body.source === 'setting',
    `Heimnetz gespeichert, gilt erst nach dem Neustart (${put.text})`);
  ok(!(lan && await reachable(lan, s.port)), 'vor dem Neustart ändert sich nichts an der Erreichbarkeit');

  // p14c: the set-up offers the phone only addresses that lead here
  const hidden = (await call('GET', 'ui/addresses', undefined, 'a')).body;
  ok(!hidden.ips.length && (!lan || hidden.only_this_pc === true), `nur dieser PC: keine Adresse fürs Handy (${JSON.stringify(hidden.ips)})`);

  // Restart: the saved setting wins over the setup default
  s = await s.restartServer({ HOST: '', LAYERHOLM_CONTAINER: '0', LAYERHOLM_BIND_DEFAULT: 'local' });
  call = client(s.H);
  await call('POST', 'auth/login', { name: 'chef', password: PW }, 'a');
  const second = await call('GET', 'auth/bind', undefined, 'a');
  ok(second.status === 200 && second.body.scope === 'network' && second.body.running === 'network' && second.body.restart_needed === false,
    `nach dem Neustart: Heimnetz (Einstellung schlägt Vorgabe des Setups) (${second.text})`);
  if (lan) ok(await reachable(lan, s.port), 'Heimnetz: die Netzadresse des Rechners antwortet');
  const shown = (await call('GET', 'ui/addresses', undefined, 'a')).body;
  ok(!lan || (shown.ips.some((u) => u.includes(lan)) && !shown.only_this_pc), `Heimnetz: die Netzadresse steht da (${shown.ips.length})`);
  ok(String(reachableAddresses(['10.0.0.1', '10.0.0.2'], ['10.0.0.2'])) === '10.0.0.2', 'HOST auf eine Karte: nur diese Adresse');

  // back to this PC only
  await call('PUT', 'auth/bind', { scope: 'local' }, 'a');
  s = await s.restartServer({ HOST: '', LAYERHOLM_CONTAINER: '0', LAYERHOLM_BIND_DEFAULT: '' });
  call = client(s.H);
  await call('POST', 'auth/login', { name: 'chef', password: PW }, 'a');
  const third = await call('GET', 'auth/bind', undefined, 'a');
  ok(third.body.scope === 'local' && third.body.running === 'local', `zurück auf nur dieser PC (${third.text})`);
  if (lan) ok(!(await reachable(lan, s.port)), 'nur dieser PC: Netzadresse wieder abgewiesen');
  ok(await reachable('127.0.0.1', s.port), 'nur dieser PC: 127.0.0.1 antwortet weiter');

  // HOST fixed by the operator: the app does not change it
  s = await s.restartServer({ HOST: '127.0.0.1', LAYERHOLM_CONTAINER: '0', LAYERHOLM_BIND_DEFAULT: '' });
  call = client(s.H);
  await call('POST', 'auth/login', { name: 'chef', password: PW }, 'a');
  const fixed = await call('GET', 'auth/bind', undefined, 'a');
  ok(fixed.body.locked === true && fixed.body.source === 'env' && fixed.body.scope === 'local', `HOST gesetzt: fest, nur dieser PC (${fixed.text})`);
  const fixedPut = await call('PUT', 'auth/bind', { scope: 'network' }, 'a');
  ok(fixedPut.status === 409 && /HOST/.test(fixedPut.body.error), `HOST gesetzt: Änderung abgelehnt (${fixedPut.status} ${fixedPut.text})`);
} finally {
  await s.stop();
}
