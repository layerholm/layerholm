// Shared set-up for rights tests: a view-only and a workshop account, logged in as client accounts "v" and "w".

/**
 * Create the accounts "viewer" (view only) and "workshopper" (workshop) and log them in under the tags "v" and "w".
 * @param {(...a: any[]) => Promise<any>} call API client with an admin session
 * @param {string} password password of both accounts
 * @returns {Promise<void>}
 */
export async function loginTestAccounts(call, password) {
  await call('POST', 'users', { name: 'viewer', password, role: 'view' });
  await call('POST', 'users', { name: 'workshopper', password, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'viewer', password }, 'v');
  await call('POST', 'auth/login', { name: 'workshopper', password }, 'w');
}
