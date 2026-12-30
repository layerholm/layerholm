// Deleting a guest removes the library copy made from their file (row, folder, parts, share copy with the same content), and nothing else:
// the workshop's own model, a same-named share file with other content and the other guest's wish stay. Real tables, real function.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { guestDataRemove } from '../layerholm/lib/guests/guest-data.js';
import { shareCopyNote } from '../layerholm/lib/guests/share-copy.js';
import { nameKeyRegister } from '../layerholm/lib/util/name-key.js';

const app = await startServer({ keepData: true });
const call = client(app.H);
const PW = 'Test-Passwort-1';
const printfiles = path.join(app.data, 'share');

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { library: true, wishes: true });
  const ids = [];
  for (const name of ['guest.stl', 'kept.stl', 'own.stl']) {
    ids.push(Number((await call('POST', `library/upload?name=${name}`, Buffer.from(`solid ${name}\n`), 'a', 'application/octet-stream')).body.id));
  }
  await app.stop();
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  nameKeyRegister(db); // like the server's own connection
  const [mine, others, own] = ids;
  /** Size of a file in bytes. */
  const size = (id) => db.prepare('SELECT file, size FROM models WHERE id = ?').get(id);
  fs.mkdirSync(printfiles, { recursive: true });
  /** Stored file of a library model. */
  const stored = (id) => ({ full: path.join(app.data, 'library', String(id), size(id).file), file: size(id).file });
  /** Like core.library.fileOf. */
  const modelOf = (id) => (size(id) ? stored(id) : null);
  fs.copyFileSync(stored(mine).full, path.join(printfiles, size(mine).file));
  shareCopyNote(db, printfiles, { file: size(mine).file, present: false }); // as "put in share" notes it
  fs.writeFileSync(path.join(printfiles, 'own.stl'), 'other content');
  const wish = db.prepare("INSERT INTO wishes (user_id, user_name, title, model_id, model_from_wish, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'x', 'x')");
  wish.run(70, 'Anna', 'Vase', mine);
  wish.run(71, 'Ben', 'Lampe', others);
  db.prepare("INSERT INTO model_parts (model_id, part_id, qty) VALUES (?, 1, 1), (?, 1, 1)").run(mine, own);
  db.prepare("INSERT INTO planned_prints (name, created_at, model_id, done) VALUES ('own print', 'x', ?, 0)").run(mine);

  const removed = [];
  /** Delete the guest data of one account. */
  const drop = (id) => { removed.push(id); db.prepare('DELETE FROM models WHERE id = ?').run(id); };
  const n = guestDataRemove(db, { dataDir: app.data, printfilesDir: printfiles, removeModel: drop, modelOf }, 70);
  const models = db.prepare('SELECT id FROM models ORDER BY id').all().map((r) => r.id);
  ok(n === 1 && removed.join() === `${mine}` && models.join() === `${others},${own}`, `only the guest's library copy gone (${removed}, ${models})`);
  ok(!fs.existsSync(path.join(printfiles, 'guest.stl')) && fs.existsSync(path.join(printfiles, 'own.stl')), 'its share copy with the same content gone, other files stay');
  ok(db.prepare('SELECT model_id FROM model_parts').all().map((r) => r.model_id).join() === `${own}`, 'its parts list gone, the other stays');
  ok(db.prepare('SELECT model_id FROM planned_prints').get().model_id === null, 'the queue entry of the workshop stays without the model');
  ok(db.prepare('SELECT user_name FROM wishes').all().map((r) => r.user_name).join() === 'Ben', "the other guest's wish stays");

  // without a library removal (library switched off) the row goes all the same
  fs.writeFileSync(path.join(printfiles, size(others).file), Buffer.alloc(size(others).size)); // same size, other content
  guestDataRemove(db, { dataDir: app.data, printfilesDir: printfiles, modelOf }, 71);
  ok(db.prepare('SELECT id FROM models').all().map((r) => r.id).join() === `${own}` && fs.existsSync(path.join(printfiles, 'kept.stl')),
    'without library removal: row gone, a share file of the same size with other content stays');
  ok(guestDataRemove(db, { dataDir: app.data }, 999999) === 0 && db.prepare('SELECT COUNT(*) AS n FROM models').get().n === 1, 'unknown account: nothing removed');
  db.close();
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await app.stop();
  fs.rmSync(app.data, { recursive: true, force: true });
}
