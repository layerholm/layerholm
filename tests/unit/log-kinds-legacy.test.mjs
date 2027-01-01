// german-all: allow legacy names (old German hint keys)
// Package logarten: the hint counters of the gateway (quota.key of kind hint) are English words. Stored German keys are refused (gateway-pre-beta-legacy.test.mjs).
// Run: node --test tests/unit/log-kinds-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHints } from '../../layerholm/gateway/lib/hints.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';

test('gateway: hints.js counts under the English key and reads it', () => {
  const db = openDb(':memory:');
  const hints = createHints({ db, nowSec: () => 1766059200 });
  hints.tally('scan_error');
  hints.tally('scan_error');
  hints.tally('throttle');
  assert.deepEqual(db.prepare("SELECT key, value FROM quota WHERE kind = 'hint' ORDER BY key").all().map((r) => `${r.key}=${r.value}`), ['scan_error=2', 'throttle=1']);
  assert.equal(hints.current().scan_error, 2);
  db.close();
});
