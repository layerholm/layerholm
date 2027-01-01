// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Counter for old names (m12d2-V8): 'Mehr › Status' (More › Status) gets the field legacy_use in the status JSON with the old API paths and the old
// environment variables that this instance has used (count, first and last time, new name). Counting only, nothing is switched off.
// Control check: without legacyUseNote in api-aliases.js / env-start.js the lists stay empty.
// Run: node tests/legacy-use-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer({ env: { KOERPER_LEERLAUF_MS: '60000', NO_BOT: '1' } });
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') }, 'a');
  // s12d3-2: anonymous requests with old paths must not fill the 200 slots of the counter
  const words = ['gutschrift', 'mahnung', 'mahnungen', 'mahnliste', 'storno', 'zahlung', 'angebot', 'auswahl', 'buch', 'offen', 'projekt', 'pruefen', 'steuerart'];
  for (let i = 0; i < 260; i++) await fetch(`${s.H}/api/rechnung/${words[i % 13]}/${words[Math.floor(i / 13) % 13]}/${words[(i * 7) % 13]}`).then((r) => r.arrayBuffer());
  const first = (await call('GET', 'status', undefined, 'a')).body;
  ok(!first.legacy_use.api_paths.some((p) => p.old.startsWith('/api/rechnung')), 'anonyme Anfragen mit altem Pfad werden nicht gezählt');
  ok(first.legacy_use && typeof first.legacy_use.since === 'string', 'Status-JSON hat legacy_use mit since');
  ok(Array.isArray(first.legacy_use.scripts) && first.legacy_use.scripts.length === 0, 'scripts: ohne legacy-names.tsv leer');
  // R32 E1a: the setup scripts note old names of scripts, switches and services in <data folder>/legacy-names.tsv
  fs.writeFileSync(`${s.data}/legacy-names.tsv`, '2026-12-16T08:00:00Z\t--zurueck\t--rollback\n2026-12-16T09:00:00Z\t--zurueck\t--rollback\n');
  const noted = (await call('GET', 'status', undefined, 'a')).body.legacy_use.scripts;
  ok(noted.length === 1 && noted[0].old === '--zurueck' && noted[0].new === '--rollback' && noted[0].count === 2, `Vermerk der Skripte erscheint: ${JSON.stringify(noted)}`);
  ok(Array.isArray(first.legacy_use.api_paths) && Array.isArray(first.legacy_use.env), 'api_paths und env sind Listen');
  const env = first.legacy_use.env.find((e) => e.old === 'KOERPER_LEERLAUF_MS');
  ok(env && env.new === 'BODY_IDLE_MS' && env.count === 1, `alte Umgebungsvariable gezählt: ${JSON.stringify(env)}`);
  ok(!first.legacy_use.env.some((e) => e.old === 'BODY_IDLE_MS'), 'neue Namen zählen nicht');

  for (let i = 0; i < 3; i++) await call('GET', 'verkauf/tafel', undefined, 'a');
  await call('GET', 'komfort/leiste', undefined, 'a');
  await call('GET', 'sales/board', undefined, 'a');
  const after = (await call('GET', 'status', undefined, 'a')).body.legacy_use;
  const board = after.api_paths.find((p) => p.old === '/api/verkauf/tafel');
  ok(board && board.new === '/api/sales/board' && board.count === 3, `/api/verkauf/tafel dreimal gezählt, /api/sales/board nie: ${JSON.stringify(board)}`);
  ok(after.api_paths.some((p) => p.old === '/api/komfort/leiste' && p.new === '/api/comfort/tabbar' && p.count === 1), '/api/komfort/leiste einmal');
  ok(!after.api_paths.some((p) => p.old === '/api/sales/board'), 'neuer Pfad steht nicht in der Liste');
  ok(after.api_paths[0].count >= after.api_paths[1].count, 'meist genutzte zuerst');
  ok(Date.parse(board.first_at) <= Date.parse(board.last_at), 'erster Zeitpunkt vor dem letzten');
} finally {
  await s.stop();
}
