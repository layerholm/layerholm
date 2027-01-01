// A restore demands the end of the archive (lib/core/package-info.js). Backups of the published versions must still restore: they are written here with the
// REAL code of v2026.12.26, v2026.12.27-2 and v2026.12.29 (extracted with git archive), night package, media package and the move package of the running app.
// Run: node tests/backup-end-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, skip, startServer, client, tempDir } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { packagesOf, putBack, realOldModules } from './package-real-old-helpers.mjs';
import { createPackageImport } from '../layerholm/lib/core/package-info.js';

const VERSIONS = { 'v2026.12.26': '84c032b18', 'v2026.12.27-2': '23bd97378', 'v2026.12.29': 'b8b5549f5' };
const END_BYTES = 1024;
/** Does the package end with the two empty blocks? @param {string} file @returns {boolean} */
const ended = (file) => fs.readFileSync(file).subarray(-END_BYTES).equals(Buffer.alloc(END_BYTES));

const root = tempDir('lh-end-');
for (const [version, commit] of Object.entries(VERSIONS)) {
  const real = await realOldModules(commit);
  if (!real) { skip(`git oder Commit ${commit} fehlt: Pakete von ${version} nicht geprüft`); continue; }
  const made = await packagesOf(real.oldBackup.createBackup, root, commit);
  for (const [kind, file] of [['night package', made.night], ['media package', made.media]]) {
    ok(ended(file), `${version}: the ${kind} ends with two empty blocks`);
    const r = await putBack({ createPackageImport }, file, made);
    ok(r.answer && !r.error && r.photo === (kind === 'media package'), `${version}: the ${kind} restores (${r.error || 'ok'})`);
  }
}

const LOGIN = { name: 'Chef', password: 'correct-horse-battery' };
const old = extractCommit(VERSIONS['v2026.12.29'], ['layerholm', 'server.js']);
if (old) {
  const from = await startServer({ dir: path.join(old, 'layerholm') }), to = await startServer();
  try {
    const call = client(from.H);
    await call('POST', 'auth/setup', LOGIN);
    const pack = (await call.plain('GET', 'migration/export')).buf;
    const r = await client(to.H)('POST', 'migration/import', pack, 'a', 'application/octet-stream');
    ok(r.status === 200 && r.body.users === 1, `the move package of a running v2026.12.29 restores (${r.status} ${r.body.error ?? ''})`);
  } finally { await from.stop(); await to.stop(); }
}
