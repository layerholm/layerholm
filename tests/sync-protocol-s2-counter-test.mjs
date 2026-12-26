// Counter-test of package S2 with real processes: a key that is renamed on ONE side only must turn the flows red.
// The app is started from a copy of this clone in which one key of the command "permanent" has another name; the gateway is this clone.
// The steps of sync-protocol-s2-test.mjs that are green there must now fail (the gateway keeps the flag unset), and the wire check must find the stray name.
// The wait is short on purpose: every red step would otherwise wait the full 20 s of the normal test.
import fs from 'node:fs';
import { ok, waitUntil } from './helpers.mjs';
import { NEW_ROOT, unknownNames } from './sync-protocol-helpers.mjs';
import { mutatedCopy } from './sync-protocol-pairs.mjs';
import { connect, makeHarness, stopAll, useApp, useGateway } from './sync-protocol-scenario.mjs';
import { lifetime, redeem } from './sync-protocol-s2.mjs';

const SHORT_WAIT_MS = 3000;
const POLL_MS = 150;
const mutant = mutatedCopy('layerholm-s2-mutant-', ['layerholm', 'lib', 'gateway', 'gateway-link.js'], 'ext_id: extId, permanent: on', 'ext_id: extId, permanently: on');
const h = await makeHarness(NEW_ROOT);
/** @type {string[]} */
const failed = [];
try {
  await useGateway(h, NEW_ROOT);
  await useApp(h, mutant);
  ok(await connect(h), 'counter: gateway connected');
  h.until = (/** @type {() => Promise<boolean>|boolean} */ f) => waitUntil(f, SHORT_WAIT_MS, POLL_MS);
  const { dora } = await redeem(h, (c, m) => { if (!c) failed.push(m); }, 'G');
  ok(failed.length === 0, `counter: the steps before the mutated key are green (${failed.join(' | ')})`);
  await lifetime(h, (c, m) => { if (!c) failed.push(m); }, 'G', dora);
  ok(failed.some((m) => m.includes('permanent')), `counter: the flow is red when one side renames a key (${failed.length} failed steps: ${failed.slice(0, 3).join(' | ')})`);
  ok(unknownNames(h.recorder.exchanges).some((l) => l.includes('permanently')), 'counter: the wire check finds the stray name');
} catch (e) { ok(false, `counter: unexpected error: ${/** @type {Error} */ (e).stack}`); } finally { await stopAll(h); fs.rmSync(mutant, { recursive: true, force: true }); }
