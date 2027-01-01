// Restoring in the running app: a damaged database is answered with 400 and nothing changes; an interrupted restore is named at the next start.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir } from './helpers.mjs';

const LOGIN = { name: 'chef', password: 'correct-horse-battery' };
let S = await startServer({ keepData: true });
try {
  const call = client(S.H);
  await call('POST', 'auth/setup', LOGIN);
  fs.mkdirSync(path.join(S.data, 'library'), { recursive: true });
  const model = path.join(S.data, 'library', 'x.stl');
  fs.writeFileSync(model, 'from the package');
  const pack = (await call.plain('GET', 'migration/export')).buf;
  // damage one page of the table printers inside the package: the file still opens and lists its tables
  let at = 0;
  while (!pack.toString('latin1', at, at + 100).startsWith('layerholm.db')) at += 512;
  const start = at + 512, copy = path.join(tempDir('lh-restore-db-'), 'x.db');
  fs.writeFileSync(copy, pack.subarray(start, start + parseInt(pack.toString('latin1', at + 124, at + 135), 8)));
  const db = new DatabaseSync(copy);
  const size = Number(db.prepare('PRAGMA page_size').get()?.page_size);
  const page = Number(db.prepare("SELECT rootpage FROM sqlite_master WHERE name = 'printers'").get()?.rootpage);
  db.close();
  pack.fill(0x5a, start + size * (page - 1), start + size * page);
  fs.writeFileSync(model, 'as it is now');
  fs.writeFileSync(path.join(S.data, 'backups', 'layerholm-2026-01-01.tar'), pack);
  for (const [label, answer] of [['upload', () => call('POST', 'migration/import', pack, 'a', 'application/octet-stream')],
    ['night backup', () => call('POST', 'backups/layerholm-2026-01-01.tar/restore', {})]]) {
    const r = await answer();
    ok(r.status === 400 && /beschädigt.*nichts geändert/.test(r.body.error), `${label}: damaged database answers 400 (${r.status} ${r.body.error})`);
    ok(fs.readFileSync(model, 'utf8') === 'as it is now', `${label}: the file is not overwritten`);
  }
  fs.mkdirSync(path.join(S.data, 'backups', 'replaced-files-2026-01-01T00-00-00-abc'));
  S = await S.restartServer();
  ok(logged(), 'the next start names the folder of an interrupted restore');
} finally { await S.stop(); fs.rmSync(S.data, { recursive: true, force: true, maxRetries: 5 }); }

/** Is the folder named in the log of the app? @returns {boolean} */
function logged() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'), { readOnly: true });
  try { return !!db.prepare("SELECT 1 FROM app_log WHERE text LIKE '%replaced-files-2026-01-01%'").get(); } finally { db.close(); }
}
