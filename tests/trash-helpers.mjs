// Shared start of the tests about the trash and "Rückgängig": a server with its owner, and short ways to the common requests.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures } from './helpers.mjs';

/**
 * A server with an owner signed in. `must` answers with the body and throws on an error, `call` with status and body.
 * @param {Record<string, boolean>} features
 */
export async function trashServer(features) {
  const login = { name: 'owner', password: crypto.randomUUID() };
  const world = {
    server: await startServer({ keepData: true }),
    must: /** @type {any} */ (null),
    call: /** @type {any} */ (null),
    /** Start the app again on the same data and sign in. @returns {Promise<void>} */
    async restart() { this.server = await this.server.restartServer(); connect(); await this.call('POST', 'auth/login', login); },
    /** A spool. @param {object} [more] @returns {Promise<any>} */
    add(more) { return this.must('POST', 'spools', { manufacturer: 'Prusament', material: 'PLA', color: 'Orange', weight_g: 1000, status: 'opened', remaining_g: 600, ...more }); },
    /** @param {number} id @returns {Promise<any>} */
    spool(id) { return this.must('GET', `spools/${id}`); },
    /** Read or write the database directly. @param {(db: DatabaseSync) => any} fn */
    inDb(fn) {
      const db = new DatabaseSync(path.join(this.server.data, 'layerholm.db'));
      try { return fn(db); } finally { db.close(); }
    },
  };
  /** New cookie jar for the address the server has now. */
  const connect = () => { world.must = client(world.server.H, { strictMode: true }); world.call = world.must.plain; };
  connect();
  await world.call('POST', 'auth/setup', login);
  await setFeatures(world.must, features);
  return world;
}
