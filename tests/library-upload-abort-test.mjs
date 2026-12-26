// Test run 9, BT9-05: if the server crashed in the middle of uploading into the library, a model "new" stayed with a half file
// under the real name. Now: upload first as ….part, then rename; at start, entries without a size whose
// folder holds only the half file disappear. A fully uploaded model stays.
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

let s = await startServer();
const call = client(s.H);
/** Folder of a model in the library. @param {number} id @returns {string} */
const folder = (id) => path.join(s.data, 'library', String(id));
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { library: true });
  const stl = Buffer.from('solid t\nendsolid t\n');
  const answer = await call('POST', 'library/upload?name=Holder.stl', stl, 'a', 'application/octet-stream');
  const gut = answer.body;
  ok(!!gut && gut.size === stl.length, `Upload fertig (${answer.status} ${JSON.stringify(gut).slice(0, 120)})`);
  ok(fs.existsSync(path.join(folder(gut.id), 'Holder.stl')) && !fs.existsSync(path.join(folder(gut.id), 'Holder.stl.part')),
    'Datei unter echtem Namen, keine .part übrig');
  // simulate the crash: entry without a size, only the half file in the folder
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const halb = Number(db.prepare("INSERT INTO models (name, file, kind) VALUES ('crash', 'crash.stl', 'stl')").run().lastInsertRowid);
  db.close();
  fs.mkdirSync(folder(halb), { recursive: true });
  fs.writeFileSync(path.join(folder(halb), 'crash.stl.part'), Buffer.alloc(3000));
  s = await s.restartServer();
  const db2 = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const ids = db2.prepare('SELECT id FROM models').all().map((r) => r.id);
  db2.close();
  ok(!ids.includes(halb) && !fs.existsSync(folder(halb)), `abgebrochener Upload nach dem Neustart weg (${ids.join(',')})`);
  ok(ids.includes(gut.id) && fs.existsSync(path.join(folder(gut.id), 'Holder.stl')), 'fertiges Modell bleibt');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  await s.stop();
}
