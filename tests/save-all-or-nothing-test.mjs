// A request that saves several values saves all of them or none (audit run 13, s13a-5): every body below begins with a valid change
// and ends with a refused value - the answer is 400 and what is stored afterwards is what was stored before.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures, ok } from './helpers.mjs';

const s = await startServer();
try {
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'Chefin', password: 'secret-123456' });
  await setFeatures(call, { email: true, queue_order: true });
  await call('POST', 'users', { name: 'worker', password: 'secret-123456', role: 'workshop' });
  // a queue entry without the detour over a sliced file
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const plannedId = Number(db.prepare("INSERT INTO planned_prints (name, qty, created_at) VALUES ('Holder', 2, ?)").run(new Date().toISOString()).lastInsertRowid);
  db.close();

  /** Send a half-good body and compare what the reading route says before and after. */
  const refused = async (label, path, body, read, pick = (b) => b) => {
    const before = JSON.stringify(pick((await call('GET', read)).body));
    const answer = await call('PUT', path, body);
    const after = JSON.stringify(pick((await call('GET', read)).body));
    ok(answer.status === 400, `${label}: the refused value answers 400 (${answer.status} ${JSON.stringify(answer.body).slice(0, 120)})`);
    ok(before === after, `${label}: nothing is stored (before ${before.slice(0, 200)} / after ${after.slice(0, 200)})`);
  };

  await refused('idle times', 'idle', { min: 45, off_min: 5, off: true }, 'idle');
  await refused('printer connection', 'printer/config', { iface: 'bambu', ip: '192.168.7.7', login: 'nicht erlaubt!' }, 'printer/config');
  await refused('account', `users/${(await call('GET', 'users')).body.users.find((u) => u.name === 'worker').id}`, { role: 'view', password: 'x' }, 'users');
  await refused('mail server', 'mail/config', { host: 'mail.example.org', port: 99999 }, 'mail/config');
  await refused('notifications', 'notify/config', { channel: 'ntfy', low_g: 5 }, 'notify/config');
  await refused('AI', 'ai/settings', { ai_url: 'http://127.0.0.1:9', ai_threads: 9999 }, 'ai/settings');
  await refused('backup plan', 'backup-plan', { receipts_only_new: true, levels: { local: { daily: -1, weekly: 'x', monthly: 1e9 } } }, 'backup-plan',
    (b) => ({ levels: b.complete.levels, only_new: b.complete.receipts_only_new }));
  await refused('queue entry', `planned/${plannedId}`, { qty: 9, priority: 'sofort und gleich' }, 'planned');
} finally {
  await s.stop();
}
