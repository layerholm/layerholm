// Who may trigger what with consequences: printers, sockets, the emergency switch, money and deleting. One line per route, so
// that a lost or widened rule in lib/auth/auth.js shows up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed } from '../../layerholm/lib/auth/auth.js';

/** Method, path, then who may: a = admin, w = workshop, v = view only, k = API key with write permission. */
const RULES = [
  ['POST', 'safety/emergency-stop', 'aw'],
  ['POST', 'safety/dryer', 'aw'],
  ['POST', 'safety/smoke', 'a'],
  ['POST', 'printer/control', 'aw'],
  ['POST', 'printer/power', 'a'],
  ['PUT', 'idle/config', 'a'],
  ['POST', 'power/switch', 'a'],
  ['POST', 'printers', 'a'],
  ['PUT', 'settings', 'a'],
  ['PUT', 'scale/config', 'a'],
  ['GET', 'scale/config', 'a'],
  ['DELETE', 'trash/1', 'a'],
  ['POST', 'invoices/1/cancel', 'a'],
  ['POST', 'invoices/1/credit-note', 'a'],
  ['POST', 'invoices/payment/1', 'a'],
  ['PUT', 'spools/1', 'awk'],
  ['DELETE', 'prints/1', 'awk'],
  ['GET', 'spools', 'awvk'],
  ['GET', 'customers', 'awk'],
];
const WHO = { a: { role: 'admin' }, w: { role: 'workshop' }, v: { role: 'view' }, k: { role: 'workshop', api: true } };

test('roles and API keys: exactly these may', () => {
  for (const [method, route, who] of RULES) {
    const got = Object.entries(WHO).filter(([, user]) => allowed(/** @type {any} */ (user), method, route.split('/'))).map(([letter]) => letter).join('');
    assert.equal(got, who, `${method} /api/${route}`);
  }
});

test('nobody signed in, and a guest account, may nothing', () => {
  for (const user of [null, { role: 'guest' }]) for (const [method, route] of RULES) assert.equal(allowed(/** @type {any} */ (user), method, route.split('/')), false, route);
});
