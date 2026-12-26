// Counter-test of package S1 with real processes: a key that is renamed on ONE side only must turn the wish round red.
// The app is started from a copy of this clone in which one key of the sync body (`parts_total`) has another name; the gateway is this clone.
// The same round that is green in sync-protocol-s1-test.mjs must now fail (progress of the parts does not arrive), and the wire check must find the stray name.
// The wait is short on purpose: every red step would otherwise wait the full 20 s of the normal test (the counter-test took 165 s with it).
import fs from 'node:fs';
import { ok, waitUntil } from './helpers.mjs';
import { NEW_ROOT, unknownNames } from './sync-protocol-helpers.mjs';
import { mutatedCopy } from './sync-protocol-pairs.mjs';
import { connect, inviteGuest, makeHarness, stopAll, useApp, useGateway } from './sync-protocol-scenario.mjs';
import { wishRound } from './sync-protocol-wish.mjs';

const SHORT_WAIT_MS = 4000;
const POLL_MS = 150;
const mutant = mutatedCopy('layerholm-s1-mutant-', ['layerholm', 'lib', 'gateway', 'gateway-wish-send.js'], 'parts_total', 'parts_all');
const h = await makeHarness(NEW_ROOT);
/** @type {string[]} */
const failed = [];
try {
  await useGateway(h, NEW_ROOT);
  await useApp(h, mutant);
  ok(await connect(h), 'counter: gateway connected');
  h.until = (/** @type {() => Promise<boolean>|boolean} */ f) => waitUntil(f, SHORT_WAIT_MS, POLL_MS);
  const anna = await inviteGuest(h, 'Anna');
  await wishRound(h, (c, m) => { if (!c) failed.push(m); }, anna, 'Dose Gegenprobe');
  ok(failed.some((m) => m.includes('progress')), `counter: the round is red when one side renames a key (${failed.length} failed steps: ${failed.slice(0, 3).join(' | ')})`);
  ok(unknownNames(h.recorder.exchanges).some((l) => l.includes('parts_all')), 'counter: the wire check finds the stray name');
} catch (e) { ok(false, `counter: unexpected error: ${/** @type {Error} */ (e).stack}`); } finally { await stopAll(h); fs.rmSync(mutant, { recursive: true, force: true }); }
