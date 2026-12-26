// Audit run 11, round 3, a72 (since M9 with rebuilt gateway guests): A wish without an account from before 10.12. (name "deleted guest"; the app deletes it at startup now)
// no longer accepts a message; a message to it fails (409) and the wish no longer hangs on the gateway. Counter-check: a wish of an existing guest accepts messages.
// Usage: node tests/guest-wish-deleted-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, guestCreate } from './helpers.mjs';

const srv = await startServer();
const api = client(srv.H);
const PASSWORD = crypto.randomBytes(9).toString('hex');
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  await setFeatures(api, { wishes: true });
  // the deleted one: guest without account (the gateway deleted them, the wish stayed anonymous); "hans": guest with account
  const gerda = guestCreate(srv.data, 'gerda', [{ title: 'Vase', status: 'new' }]);
  const hans = guestCreate(srv.data, 'hans', [{ title: 'Dose', status: 'new' }]);
  const wg = { id: gerda.wishIds[0] }, wh = { id: hans.wishIds[0] };
  await api('POST', `wishes/${wg.id}/project`);
  await api('POST', `wishes/${wh.id}/project`);
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(srv.data + '/layerholm.db');
  d.exec('PRAGMA busy_timeout = 5000');
  d.prepare('UPDATE wishes SET user_id = NULL, user_name = ? WHERE id = ?').run('gelöschter Gast', wg.id);
  d.close();
  const stays = (await api('GET', 'wishes')).body.items.find((x) => x.id === wg.id);
  ok(stays && stays.user_name === 'gelöschter Gast', 'der angenommene Wunsch bleibt stehen, ohne Namen');
  const r = await api('POST', `wishes/${wg.id}/question`, { text: 'Hallo?' });
  ok(r.status === 409 && /gelöscht/.test(r.body.error || ''), `Nachricht an einen gelöschten Gast: 409 (${r.status} ${r.body.error})`);
  ok((await api('POST', `wishes/${wh.id}/question`, { text: 'Hallo?' })).status === 200, 'Gegenprobe: ein vorhandener Gast bekommt die Nachricht');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  srv.stop();
}
