// german-all: allow legacy names (the previous gateway reads the old file names, folder names and the old key field)
// The Docker way back has no script that does it: the guide gives the commands. Here the documented command of the gateway runs with the real
// gateway program on a data folder of this version, for both setups (one container, gateway in its own container).
// The entrypoint ignores the given command in a GATEWAY_ONLY container unless it runs without root, so both commands must say --user.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { putKeyOn } from '../../layerholm/gateway/lib/keys.js';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUIDE = fs.readFileSync(path.join(ROOT, 'layerholm', 'LEGACY-NAMES.md'), 'utf8');
// the commands for a version from before 15.12.2026; those of the normal way are run in doc-rollback-text
const OLD_STANDS = GUIDE.split('#### Stände vor dem 15.12.2026')[1].split('## API-Schlüssel nach einem Rückweg')[0];
const COMMANDS = OLD_STANDS.split('\n').filter((l) => /^\s*docker compose run .*gateway\/server\.js --names-back/.test(l)).map((l) => l.trim());

// source guard: the guide names the commands
test('the guide has a command for both setups, each without root', () => {
  assert.deepEqual(COMMANDS.map((c) => / (layerholm|guest-gateway) node /.exec(c)?.[1]).sort(), ['guest-gateway', 'layerholm']);
  for (const command of COMMANDS) assert.match(command, /--user 10100 /);
});

// source guard: the command comes from the guide and is run here
test('the documented command puts the files of the gateway back, with the key the previous version reads', () => {
  for (const command of COMMANDS) {
    const dir = tempDir('gw-wayback-');
    putKeyOn(path.join(dir, 'sync-key.json'), 1);
    fs.mkdirSync(path.join(dir, 'files'));
    const args = command.split(' node /app/gateway/server.js ')[1].split(' ');
    const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'layerholm', 'gateway', 'server.js'), ...args],
      { timeout: 300000, encoding: 'utf8', env: { ...process.env, GATEWAY_DATA_DIR: dir, GATEWAY_ENABLED: '0' } });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['dateien', 'sync-schluessel.json'], command);
    const key = JSON.parse(fs.readFileSync(path.join(dir, 'sync-schluessel.json'), 'utf8'));
    assert.equal(key.schluessel, key.key, command);
  }
});
