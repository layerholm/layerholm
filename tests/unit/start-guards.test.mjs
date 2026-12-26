// Unit tests: helpers of the start and of large files (audit BT13B): a data folder that takes no lock still starts, a taken port ends
// with a sentence, "… ago" never turns negative, and of a large G-code file only start and end are parsed.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { lockFolder, LOCK_FILE } from '../../layerholm/shared/data-guard.js';
import { openWithRetry } from '../../layerholm/shared/port-open.js';
import { ago, clockAhead } from '../../layerholm/lib/util/ago.js';
import { gcodeEnds, parseGcode, GCODE_HEAD_BYTES, GCODE_END_BYTES } from '../../layerholm/lib/printing/gcode-meta.js';
import { tempDir } from '../../tools/temp-run.mjs';

test('a data folder is locked once; where no lock can be set, the answer says so', () => {
  const folder = tempDir('lh-lock-');
  const odd = tempDir('lh-lock-');
  fs.mkdirSync(path.join(odd, LOCK_FILE)); // like a share without locks: the lock file cannot be opened
  assert.equal(lockFolder(odd, { waitMs: 100 }).state, 'unsupported');
  assert.equal(lockFolder(folder, { waitMs: 100 }).state, 'held');
  assert.equal(lockFolder(folder, { waitMs: 100 }).state, 'busy');
});

test('a taken port is tried again and then ends with a sentence', async () => {
  const first = http.createServer(), second = http.createServer();
  await new Promise((r) => first.listen(0, '127.0.0.1', () => r(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (first.address()).port;
  await assert.rejects(openWithRetry(second, { port, host: '127.0.0.1', portName: 'PORT', hostName: 'HOST', tries: 2, waitMs: 10 }),
    /Port \d+ ist belegt/);
  first.close();
});

test('a time in the future is named as such, not as a negative age', () => {
  const later = new Date(Date.now() + 3 * 86400000).toISOString();
  assert.equal(clockAhead(later), true);
  assert.match(ago(later), /liegt in der Zukunft/);
  assert.doesNotMatch(ago(new Date(Date.now() + 60000).toISOString()), /-/);
  assert.match(ago(new Date(Date.now() - 7200000).toISOString()), /^vor 2 h/);
});

test('of a large G-code file the comments at start and end are read', () => {
  const moves = 'G1 X1 Y1 E1\n'.repeat(Math.ceil((GCODE_HEAD_BYTES + GCODE_END_BYTES) / 12) + 100000);
  const file = Buffer.from(`; printer_model = X1\n${moves}; estimated printing time (normal mode) = 1h 2m\n; filament used [g] = 12.5\n`);
  const ends = gcodeEnds(file);
  assert.ok(ends.length <= GCODE_HEAD_BYTES + GCODE_END_BYTES + 1, String(ends.length));
  assert.equal(parseGcode(ends.toString('utf8'), 'a.gcode').plates[0].duration_s, 3720);
  assert.equal(parseGcode(ends.toString('utf8'), 'a.gcode').plates[0].printer_model, 'X1');
});
