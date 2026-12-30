// `--reset-password` leaves API keys valid and names them; `--revoke-api-keys` removes them. Both run next to the running app (data folder lock).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { ok, startServer, client } from './helpers.mjs';

const APP = fileURLToPath(new URL('../layerholm', import.meta.url));
const S = await startServer(), call = client(S.H);
/** Run a maintenance command of server.js on the same data folder. @param {string} flag @returns {string} what it printed */
const command = (flag) => {
  const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js', flag],
    { cwd: APP, encoding: 'utf8', timeout: 120000, env: { ...process.env, DATA_DIR: S.data } });
  return `${run.status}\n${run.stdout}`;
};
/** Stored API keys. @returns {number} */
const keys = () => {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return Number(db.prepare('SELECT COUNT(*) AS n FROM api_keys').get()?.['n']); } finally { db.close(); }
};
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const file = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  file.exec("INSERT INTO api_keys (name, hash) VALUES ('Scale', 'x')");
  file.close();
  const reset = command('--reset-password');
  ok(keys() === 1 && reset.startsWith('0\n') && reset.includes('1 API-Schlüssel gilt weiter'), `the reset keeps the key and says so (${reset})`);
  const revoke = command('--revoke-api-keys');
  ok(keys() === 0 && revoke.startsWith('0\n') && revoke.includes('1 API-Schlüssel widerrufen'), `the key is revoked next to the running app (${revoke})`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
