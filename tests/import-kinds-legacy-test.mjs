// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Import kinds are spools, costs, printers, prints. The old German kinds and template names still work:
//   '?kind=kosten' is read as costs, 'GET /templates/import-kosten.csv' answers the file import-costs.csv, an old last import in the settings is read and undone.
// Call: node tests/import-kinds-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APP, ok, startServer, client } from './helpers.mjs';

const OLD_TO_NEW = { rollen: 'spools', kosten: 'costs', drucker: 'printers', drucke: 'prints' };
const s = await startServer();
const call = client(s.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const kinds = await call('GET', 'import/kinds');
  ok(JSON.stringify(Object.keys(kinds)) === JSON.stringify(['spools', 'costs', 'printers', 'prints']), `Import kinds are answered in English (${Object.keys(kinds)})`);

  for (const [old, now] of Object.entries(OLD_TO_NEW)) {
    const a = await fetch(`${s.H}/templates/import-${old}.csv`), b = await fetch(`${s.H}/templates/import-${now}.csv`);
    const [ta, tb] = [Buffer.from(await a.arrayBuffer()), Buffer.from(await b.arrayBuffer())];
    ok(a.status === 200 && b.status === 200 && ta.equals(tb) && ta.length > 20, `Template ${old}: the old path answers the new file (${ta.length} bytes)`);
    // source guard: false hit. The bytes the running server answers are compared with the template file
    ok(tb.equals(fs.readFileSync(path.join(APP, 'public', 'templates', `import-${now}.csv`))), `Template ${now}: the file has the new name`);
  }

  const file = fs.readFileSync(path.join(APP, 'public', 'templates', 'import-costs.csv'));
  const preview = await call('POST', 'import/file?name=x.csv&kind=kosten', file, 'a', 'application/octet-stream');
  ok(preview.kind === 'costs' && preview.count > 0, `?kind=kosten is read as costs (${preview.kind}, ${preview.count})`);
  const run = await call('POST', 'import/run', { token: preview.token, mapping: preview.mapping });
  ok(run.kind === 'costs' && run.created === preview.count, 'the import runs and answers the new kind');
  ok((await call('GET', 'import/last')).kind === 'costs', 'the last import carries the new kind');

  // an import saved by an older version carries the German kind in the settings
  const db = new (await import('node:sqlite')).DatabaseSync(path.join(s.data, 'layerholm.db'));
  const row = db.prepare("SELECT value FROM settings WHERE key = 'last_import'").get();
  db.prepare("UPDATE settings SET value = ? WHERE key = 'last_import'").run(String(row.value).replace('"costs"', '"kosten"'));
  db.close();
  const last = await call('GET', 'import/last');
  ok(last.kind === 'costs' && last.kind_label === 'Kosten / Ausgaben', `an old stored kind is read as costs (${last.kind})`);
  const undo = await call('POST', 'import/undo', {});
  ok(undo.kind === 'costs' && undo.removed === preview.count, `undo works on an old stored kind (${undo.removed} removed)`);
} catch (e) { ok(false, `Error: ${e.message}`); }
finally { await s.stop(); }
