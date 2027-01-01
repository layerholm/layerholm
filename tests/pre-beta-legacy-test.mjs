// german-all: allow legacy names (recognises the folders and file names from before the beta)
// Data from before the beta (before v2026.12.26) are only recognised: one notice instead of an empty app, nothing changed, restore refused.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { APP, ok, startServer, tempDir, client, waitUntil } from './helpers.mjs';
import { PRE_BETA_TEXT, PRE_BETA_EXIT, BETA_SCHEMA } from '../layerholm/lib/core/legacy/pre-beta.js';

/** Database with one table and the given user_version. @param {string} file @param {number} version */
function database(file, version) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS kept (name TEXT); INSERT INTO kept VALUES ('Spule 1'); PRAGMA user_version = ${version}`);
  db.close();
}
/** Every file below the folder with its check sum. @param {string} dir @returns {string} */
const state = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => `${e.name} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(e.parentPath, e.name))).digest('hex')}`).sort().join('\n');
/** The command line check of the installers. @param {string} dir */
const check = (dir) => spawnSync(process.execPath, [path.join(APP, 'lib', 'core', 'legacy', 'pre-beta.js'), dir], { encoding: 'utf8', timeout: 60000 });

/** The app on such a folder: notice on every page and API call, healthy, and the folder stays as it was. */
async function notice(what, fill) {
  const data = tempDir('lh-prebeta-');
  fill(data);
  const before = state(data);
  const cli = check(data);
  ok(cli.status === PRE_BETA_EXIT && cli.stdout.includes(PRE_BETA_TEXT), `${what}: the installers' check exits ${PRE_BETA_EXIT} with the notice`);
  const s = await startServer({ data, awaitState: false });
  let page = null;
  await waitUntil(async () => { try { page = await fetch(`${s.H}/`); return true; } catch { return false; /* not listening yet */ } }, 30000);
  ok(!!page && (await page.text()).includes(PRE_BETA_TEXT), `${what}: the start page says where the data belong`);
  const api = await fetch(`${s.B}auth/state`);
  ok(api?.status === 503 && (await api.json()).error === PRE_BETA_TEXT, `${what}: the API answers the notice instead of an empty app`);
  ok((await fetch(`${s.H}/health`))?.status === 200, `${what}: health check stays good`);
  ok(s.log().includes(PRE_BETA_TEXT), `${what}: the log says it`);
  s.srv.kill();
  await new Promise((r) => s.srv.once('exit', r));
  ok(state(data) === before, `${what}: nothing changed, deleted or added`);
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}

await notice('old database', (d) => database(path.join(d, 'layerholm.db'), 1));
await notice('old Home Assistant copy only', (d) => database(path.join(d, 'ha-sicherung.db'), 1));
await notice('old folders without database', (d) => { fs.mkdirSync(path.join(d, 'bibliothek')); fs.writeFileSync(path.join(d, 'bibliothek', 'teil.stl'), 'x'); });

{ // installed before the beta and updated since: old leftovers next to a current database do not count
  const data = tempDir('lh-prebeta-');
  database(path.join(data, 'layerholm.db'), BETA_SCHEMA);
  database(path.join(data, 'ha-sicherung.db'), 1);
  ok(check(data).status === 0, 'current database: the check passes, also with an old copy next to it');
  fs.rmSync(data, { recursive: true, force: true });
  const empty = tempDir('lh-prebeta-');
  fs.mkdirSync(path.join(empty, 'bibliothek'));
  ok(check(empty).status === 0, 'empty data folder (and an empty old folder): no notice');
  fs.rmSync(empty, { recursive: true, force: true });
}

{ // restore of a backup from before the beta: refused, the data stay
  const s = await startServer();
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'Chef', password: 'correct-horse-battery' });
  const name = 'layerholm-2026-01-01.db';
  fs.mkdirSync(path.join(s.data, 'backups'), { recursive: true });
  const live = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  live.prepare('VACUUM INTO ?').run(path.join(s.data, 'backups', name));
  live.close();
  const db = new DatabaseSync(path.join(s.data, 'backups', name));
  db.exec('PRAGMA user_version = 1');
  db.close();
  const spools = (await call('GET', 'spools')).body;
  const answer = await call('POST', `backups/${name}/restore`, {});
  ok(answer.status === 409 && answer.body.error === PRE_BETA_TEXT, `restoring an old backup is refused with the notice (${answer.status})`);
  ok(JSON.stringify((await call('GET', 'spools')).body) === JSON.stringify(spools) && (await call('GET', 'backups/pre')).body.length === 0,
    'refused restore: data unchanged, no snapshot taken');
  await s.stop();
}
