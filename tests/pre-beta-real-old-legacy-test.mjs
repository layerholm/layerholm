// german-all: allow legacy names (starts real earlier versions, also one from before the beta)
// Real earlier versions fill a data folder; then this version starts on it. Before the beta: notice, the database file stays byte for byte.
// Public version v2026.12.29: everything starts and the data are there.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, skip, startServer, tempDir, client, waitUntil } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { PRE_BETA_TEXT } from '../layerholm/lib/core/legacy/pre-beta.js';

const BEFORE_BETA = '8585e4829~1', V29 = 'b8b5549f5';
const LOGIN = { name: 'Chef', password: 'correct-horse-battery' };
/** @param {string} f @returns {string} check sum of the file */
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** Data folder filled by the earlier version (first account and its first printer). Null when git is missing. @param {string} commit */
async function filledBy(commit) {
  const dir = extractCommit(commit, ['layerholm', 'server.js']);
  if (!dir) return null;
  const data = tempDir('lh-prebeta-real-');
  const s = await startServer({ data, dir: path.join(dir, 'layerholm'), keepData: true });
  const call = client(s.H);
  const made = await call('POST', 'auth/setup', LOGIN);
  ok(made.status < 300, `${commit}: the earlier version made an account (${made.status})`);
  const printers = (await call('GET', 'printers')).body;
  await s.stop();
  return { data, printers };
}

const before = await filledBy(BEFORE_BETA);
if (!before) skip('git or the earlier versions are missing: no real earlier version');
else {
  const db = path.join(before.data, 'layerholm.db');
  const sum = hash(db);
  const s = await startServer({ data: before.data, awaitState: false });
  let api = null;
  await waitUntil(async () => { try { api = await fetch(`${s.B}auth/state`); return true; } catch { return false; /* not listening yet */ } }, 30000);
  ok(api?.status === 503 && (await api.json()).error === PRE_BETA_TEXT, 'data of a real version from before the beta: notice instead of the app');
  s.srv.kill();
  await new Promise((r) => s.srv.once('exit', r));
  ok(hash(db) === sum, 'database file unchanged (same check sum)');
  fs.rmSync(before.data, { recursive: true, force: true, maxRetries: 5 });
}

const v29 = await filledBy(V29);
if (v29) {
  const s = await startServer({ data: v29.data });
  const call = client(s.H);
  ok((await call('POST', 'auth/login', LOGIN)).status === 200, 'data of v2026.12.29: starts and the account signs in');
  ok((await call('GET', 'printers')).body.length === v29.printers.length, 'data of v2026.12.29: the printers are there');
  await s.stop();
}
