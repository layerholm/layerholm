// p17e: tidying up names the files of prints and queue entries that wait in the recycle bin; they can come back and need them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer(), call = client(S.H, { strictMode: true });
/** Run a statement on the database of the app. @param {string} sql */
const db = (sql, ...args) => {
  const file = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return file.prepare(sql).run(...args); } finally { file.close(); }
};

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  fs.mkdirSync(path.join(S.data, 'photos'), { recursive: true });
  fs.writeFileSync(path.join(S.data, 'photos', 'p1.jpg'), 'x');
  const id = Number(db("INSERT INTO prints (name, date, photo) VALUES ('Vase', '2026-05-01', 'p1.jpg')").lastInsertRowid);
  await call('DELETE', `prints/${id}`);
  const list = await call('GET', 'storage/files?kind=photos');
  const entry = list.entries.find((e) => e.id === 'p1.jpg');
  ok(entry?.attached_to.some((t) => /„Vase“ im Papierkorb/.test(t)) && entry.print_id === null, `photo of a deleted print is marked (${JSON.stringify(entry)})`);
  const answer = await call('POST', 'storage/files', { kind: 'photos', ids: ['p1.jpg'] }).catch((e) => e.message);
  ok(/confirm_needed/.test(answer) && fs.existsSync(path.join(S.data, 'photos', 'p1.jpg')), `deleting it asks first (${JSON.stringify(answer)})`);
} finally { await S.stop(); }
