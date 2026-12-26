// p17e: the move package carries the real files, byte for byte: purchase receipts, print archive, queue, library and photos.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const PASSWORD = crypto.randomBytes(9).toString('hex');
const S = await startServer(), target = await startServer();
const call = client(S.H, { strictMode: true });
/** Name below the data folder → content */
const FILES = Object.fromEntries(['purchase-receipts/r1.pdf', 'archive/Vase.gcode.3mf', 'queue/q1.gcode', 'library/Tools/hook.stl', 'photos/1-done.jpg']
  .map((name) => [name, crypto.randomBytes(70000)]));

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  for (const [name, data] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(S.data, name)), { recursive: true });
    fs.writeFileSync(path.join(S.data, name), data);
  }
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { db.prepare("INSERT INTO purchase_receipt_docs (shop, file, file_name) VALUES ('S', 'r1.pdf', 'receipt.pdf')").run(); } finally { db.close(); }
  const pack = (await call.plain('GET', 'migration/export')).buf;
  const moved = await client(target.H)('POST', 'migration/import', pack, 'a', 'application/octet-stream');
  ok(moved.status === 200 && !moved.body.receiptsMissing, `package restored (${moved.status}, ${JSON.stringify(moved.body)})`);
  for (const [name, data] of Object.entries(FILES)) {
    const file = path.join(target.data, name);
    ok(fs.existsSync(file) && fs.readFileSync(file).equals(data), `${name} arrives unchanged`);
  }
} finally { await S.stop(); await target.stop(); }
