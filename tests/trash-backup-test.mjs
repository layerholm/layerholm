// Test run 6, F6-2: print recorded → backup → print deleted (spool credited, entry in the trash) → backup restored →
// "restore" in the trash must NOT charge the spool a second time, but reports 409 "is already back".
// Call: node tests/trash-backup-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'backups', {}); // wait for the start backup
  const spool = (await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', color: 'Red', weight_g: 1000, remaining_g: 500 })).body;
  const printRes = (await call('POST', 'prints', { name: 'Holder', date: localDay(), duration_s: 600,
    items: [{ spool_id: spool.id, grams: 100 }] })).body;
  const rest = async () => (await call('GET', `spools/${spool.id}`)).body.remaining_g;
  ok(await rest() === 400, `print deducts 100 g (${await rest()})`);
  const bk = await call('POST', 'backups', {});
  const tar = Array.isArray(bk.body) && bk.body[0] && bk.body[0].name;
  ok(bk.status === 201 && !!tar, `backup created (${tar})`);
  ok((await call('DELETE', `prints/${printRes.id}?restore=1`)).status === 200 && await rest() === 500, 'print deleted with credit, spool back to 500 g');
  const entry = ((await call('GET', 'trash')).body.items || (await call('GET', 'trash')).body).find((t) => t.kind === 'prints' || /Holder/.test(t.label || ''));
  ok(!!entry, 'entry in the trash');
  ok((await call('POST', `backups/${tar}/restore`, {})).status === 200, 'backup restored');
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(await rest() === 400, `400 g again after restoring (${await rest()})`);
  const r = await call('POST', `trash/${entry.id}/restore`);
  ok(r.status === 409, `restore reports 409 instead of success (${r.status} ${JSON.stringify(r.body).slice(0, 90)})`);
  ok(await rest() === 400, `spool not charged twice (${await rest()} g, correct 400)`);
  // F9b-05: deleted → backup → taken back from the trash → backup restored: the entry is in the trash again
  const blue = (await call('POST', 'spools', { manufacturer: 'Y', material: 'PETG', color: 'Blue', weight_g: 1000 })).body;
  await call('DELETE', `spools/${blue.id}`);
  /** Trash entry of the blue spool. @returns {Promise<any>} */
  const blueInTrash = async () => { const k = (await call('GET', 'trash')).body; return (k.items || k).find((t) => /Blue/.test(t.label || '')); };
  const e2 = await blueInTrash();
  const bk2 = await call('POST', 'backups', {});
  const back = await call('POST', `trash/${e2.id}/restore`);
  ok(back.status === 200 && !(await blueInTrash()), `taken back, hidden in the trash (${back.status})`);
  ok((await call('POST', `backups/${bk2.body[0].name}/restore`, {})).status === 200, 'backup (without the blue spool) restored');
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const again = await blueInTrash();
  const second = again ? await call('POST', `trash/${again.id}/restore`) : { status: 0 };
  ok(!!again && second.status === 200 && (await call('GET', `spools/${blue.id}`)).status === 200,
    `F9b-05: entry in the trash again and restorable (${again ? again.id : 'missing'}, ${second.status})`);
} catch (err) {
  ok(false, `aborted: ${err.message}`);
} finally {
  s.stop();
}
