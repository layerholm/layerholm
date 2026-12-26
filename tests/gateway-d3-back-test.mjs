// Audit run 11, round 3, f3d3-3 and f3d3-4: When an older backup is restored, the state of the guest gateway (list of gateway guests, blocks and
// deletions in the queue) stays current, and the deletion log is kept. The log of the repeated deletion ("zurueckgespielt") is checked by gateway-d3-back-guest-test.mjs.
// Counter-check: a table of the app unrelated to the gateway (wishes) goes back to the state of the backup. Usage: node tests/gateway-d3-back-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Write to or read from the database of the test instance directly. @param {string} sql @param {...any} w @returns {any[]} */
function sql(q, ...w) {
  const d = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  d.exec('PRAGMA busy_timeout = 5000');
  try { return /^\s*select/i.test(q) ? d.prepare(q).all(...w) : (d.prepare(q).run(...w), []); } finally { d.close(); }
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true });
  await call('POST', 'wishes', { title: 'Vase' });
  const backup = (await call('POST', 'backups', {})).body[0].name;
  // State after the backup: a gateway guest, a pending block, an entry in the deletion log
  sql("INSERT INTO gateway_guests (user_id, status, invitation_until, account_created_at) VALUES (990, 'active', 0, '2026-12-01T00:00:00Z')");
  sql("INSERT INTO gateway_block_pending (user_id, since) VALUES (990, '2026-12-01T00:00:00Z')");
  sql("INSERT INTO gateway_deletion_log (time, kind, account_no, listed, notice) VALUES ('2026-12-02T00:00:00.000Z', 'self', 991, 1, 'before')");
  const t = "'2026-12-03T00:00:00Z'";
  sql(`INSERT INTO wishes (user_id, user_name, title, status, created_at, updated_at) VALUES (NULL, 'Test', 'New after backup', 'eingegangen', ${t}, ${t})`);
  const rs = await call('POST', `backups/${encodeURIComponent(backup)}/restore`, {});
  ok(rs.status === 200, `Zurückspielen (${rs.status})`);
  ok(sql('SELECT * FROM gateway_guests WHERE user_id = 990').length === 1, 'f3d3-3: der Pforten-Gast steht nach dem Zurückspielen noch in der Liste');
  ok(sql('SELECT * FROM gateway_block_pending WHERE user_id = 990').length === 1, 'f3d3-3: die wartende Sperre bleibt');
  ok(sql("SELECT * FROM gateway_deletion_log WHERE notice = 'before'").length === 1, 'f3d3-4: der Eintrag im Löschprotokoll bleibt');
  ok(sql("SELECT * FROM wishes WHERE title = 'New after backup'").length === 0, 'Gegenprobe: Wünsche gehen auf den Stand der Sicherung zurück');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
