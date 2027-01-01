// Shared set-up for rights tests: a view-only and a workshop account, logged in as client accounts "v" and "w", and "n": a workshop account
// with every area removed.

import { AREAS } from '../layerholm/lib/auth/rights.js';

/**
 * Create the accounts "viewer" (view only), "workshopper" (workshop) and "arealess" and log them in under the tags "v", "w" and "n".
 * @param {(...a: any[]) => Promise<any>} call API client with an admin session
 * @param {string} password password of both accounts
 * @returns {Promise<void>}
 */
export async function loginTestAccounts(call, password) {
  await call('POST', 'users', { name: 'viewer', password, role: 'view' });
  await call('POST', 'users', { name: 'workshopper', password, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'viewer', password }, 'v');
  await call('POST', 'auth/login', { name: 'workshopper', password }, 'w');
  const areas = Object.fromEntries(Object.keys(AREAS).map((area) => [area, false]));
  await call('POST', 'users', { name: 'arealess', password, role: 'workshop', areas });
  await call('POST', 'auth/login', { name: 'arealess', password }, 'n');
}
