// Test helpers: a fresh installation with an admin, and statements on the database of a test server.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client } from './helpers.mjs';

/** Run a statement on the database of a running test server. @param {{ data: string }} server @returns {(sql: string, ...args: any[]) => any[]} */
export const databaseOf = (server) => (sql, ...args) => {
  const file = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  try { return file.prepare(sql).all(...args); } finally { file.close(); }
};

/**
 * A new installation with an admin.
 * @param {Array<{ stop: () => Promise<void> }>} servers receives the server, the test stops it at its end
 * @returns {Promise<{ call: any, db: (sql: string, ...args: any[]) => any[] }>}
 */
export async function freshInstall(servers) {
  const server = await startServer({ noPrinter: true }), call = client(server.H, { strictMode: true });
  servers.push(server);
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  return { call, db: databaseOf(server) };
}

/** Preview of a file as the given import kind ("stock" is the kind of the stock export). */
export const previewFile = (at, kind, text) => at.call('POST', `import/file?name=x.csv&kind=${kind === 'stock' ? 'spools' : kind}`, Buffer.from(text), 'a',
  'application/octet-stream');
