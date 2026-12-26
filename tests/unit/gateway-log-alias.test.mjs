// german-all: allow legacy names (the old query parameter 'alle' of the deletion log still counts until the page moves in package 3)
// Alias: GET /api/gateway/deletion-log?alle=1 means ?all=1 (alias table layerholm/legacy/aliases-p2.tsv). Counter-check: other values do not count as "all".
// Run: node --test tests/unit/gateway-log-alias.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logCount } from '../../layerholm/lib/gateway/gateway-guests.js';

test('deletion log: the old query parameter alle=1 gives all entries, other values do not (Gegenprobe)', () => {
  assert.equal(logCount('/api/gateway/deletion-log?alle=1'), 500);
  assert.equal(logCount('/api/gateway/deletion-log?alle=0'), 100);
  assert.equal(logCount('/api/gateway/deletion-log?alle=yes'), 100);
  assert.equal(logCount('/api/gateway/deletion-log?all=1'), 500);
});
