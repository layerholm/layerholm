// A test profile of Edge must carry a name edgeStop can clean up; another name is refused before Edge starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeStart } from '../edge-cdp.mjs';

test('a profile name without „edge-“ is refused by name', async () => {
  for (const prefix of ['guesttap-', 'edge_tap-']) await assert.rejects(edgeStart(prefix), /must start with „edge-“.*tap-/s);
});
