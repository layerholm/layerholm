// A taken-over gateway reports guest accounts as deleted (audit run 13, s13a gaps): a report the app does not accept (a permanent account
// "expired", an administrator, a wrong kind of account) changes nothing - the guest stays in the guest list.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures, ok, tempDir } from './helpers.mjs';
import { guestInvite, setupConnected, run, start, guestRequest, wishHelpers, syncRounds } from './gateway-helpers.mjs';

const data = tempDir('lh-forged-');
run(data, {}, '--create-key');
const gateway = await start(data);
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: `${data}/sync-key.json`, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H), guest = guestRequest(gateway.G);
try {
  await setupConnected({ gateway, app, call, guest, ...wishHelpers(call, guest) }, setFeatures);
  const anna = await guestInvite(call, guest, 'Anna');
  await syncRounds(call);
  /** Guests and accounts as the app lists them. @returns {Promise<string>} */
  const read = async () => JSON.stringify([(await call('GET', 'gateway/guests')).body.guests.map((g) => [g.user_id, g.name, g.state]),
    (await call('GET', 'users')).body.users.map((u) => [u.id, u.name, u.role])]);
  const before = await read();
  ok(before.includes('Anna'), `control: the guest is in the list (${before})`);

  const db = new DatabaseSync(path.join(data, 'gateway.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  /** Write a deletion report into the gateway's event table. @param {object} payload */
  const forge = (payload) => db.prepare("INSERT INTO events (kind, payload, created_at) VALUES ('account_deleted', ?, ?)")
    .run(JSON.stringify(payload), Math.floor(Date.now() / 1000));
  forge({ ext_id: anna.id, expired: true });
  forge({ ext_id: 1, self: true, name: 'chef' });
  db.close();
  await syncRounds(call, 4);
  ok((await read()) === before, `the forged reports change neither guests nor accounts (${await read()})`);
} finally {
  await app.stop();
  await gateway.stop();
}
