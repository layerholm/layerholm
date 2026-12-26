// german-all: allow legacy names (old file names of the gateway must stay ignored by git)
// A version before the rename wrote sync-schluessel.json, pforte.env and pforte.db into the folders; they hold keys and must never be committed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notIgnored } from './gitignore-probe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Old file names that never belong in the repository. */
const OLD_SECRET = [
  'layerholm/gateway/data/sync-schluessel.json', 'layerholm/gateway/data/pforte.env', 'layerholm/gateway/data/pforte.db', 'layerholm/gateway/data/pforte.db-wal',
  'layerholm/data/sync-schluessel.json', 'sync-schluessel.json', 'pforte.env',
];

// source guard: git itself judges the rules of .gitignore
test('.gitignore covers the old key and settings file names', (t) => {
  const open = notIgnored(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), OLD_SECRET);
  if (open === null) return t.skip('git not usable');
  assert.deepEqual(open, []);
});
