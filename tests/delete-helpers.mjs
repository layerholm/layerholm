// Shared by the delete tests: the app database and the two sign-ins (admin, and "view only" as 'v').
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const PW = 'Test-Passwort-1';

/**
 * Query or run on the app database of a test server.
 * @param {{ data: string }} app test server
 * @returns {(fn: (db: DatabaseSync) => any) => any}
 */
export const database = (app) => (fn) => {
  const d = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { return fn(d); } finally { d.close(); }
};

/**
 * Set up the admin and sign a "view only" account in as 'v'.
 * @param {(...args: any[]) => Promise<any>} call client of the test server
 */
export async function signInWithViewer(call) {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'viewer', password: PW }, 'v');
}
