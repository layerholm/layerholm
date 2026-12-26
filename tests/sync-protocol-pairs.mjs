// The four pairs and the change during operation, shared by the tests of the packages S1, S2 and later ones: every package says what one round does
// (`round`) and what happens at the end of a pair (`finish`); this file starts the real processes of this clone and of the previous version, checks the
// recorded traffic (the protocol both sides agree on, every name in the table) and replaces one side after the other while the second keeps running.
import fs from 'node:fs';
import path from 'node:path';
import { ok, skip, waitUntil, tempDir } from './helpers.mjs';
import { NEW_ROOT, agreedProtocol, checkNoStrays, checkWireTable, syncOnly } from './sync-protocol-helpers.mjs';
import { connect, makeHarness, stopAll, useApp, useGateway } from './sync-protocol-scenario.mjs';

const MIN_EXCHANGES = 40;

/**
 * One pair: start both, one round, the end step, then check the traffic.
 * @param {{ round: Function, finish?: Function, minExchanges?: number, commands?: string[] }} what minExchanges: fewest /sync/ exchanges a pair must
 *   record (default 40); commands: names that must have crossed the wire
 * @param {string} label
 * @param {string} appRoot
 * @param {string} gatewayRoot
 * @returns {Promise<void>}
 */
async function pair(what, label, appRoot, gatewayRoot) {
  const h = await makeHarness(gatewayRoot);
  /** @type {(c: unknown, m: string) => void} */
  const check = (c, m) => ok(c, `${label}: ${m}`);
  try {
    await useGateway(h, gatewayRoot);
    await useApp(h, appRoot);
    ok(await connect(h), `${label}: gateway connected`);
    const result = await what.round(h, check, 'P', 0);
    if (what.finish) await what.finish(h, check, result);
    const sync = syncOnly(h.recorder.exchanges);
    ok(sync.length > (what.minExchanges ?? MIN_EXCHANGES), `${label}: many exchanges recorded (${sync.length})`);
    const agreed = agreedProtocol(appRoot, gatewayRoot);
    ok(sync.filter((e) => e.status === 200).every((e) => e.dialect === agreed), `${label}: every answered exchange in protocol ${agreed}`);
    ok(sync.filter((e) => e.status !== 200).every((e) => e.dialect >= agreed), `${label}: a refused exchange is a probe of a higher protocol (the app asks for the newest first)`);
    const commands = checkWireTable(label, h.recorder.exchanges);
    const missing = (what.commands ?? []).filter((c) => !commands.seen.has(c));
    if (what.commands) ok(missing.length === 0, `${label}: the app sent every command of the round (missing: ${missing.join(', ')})`);
  } finally { await stopAll(h); }
}

/**
 * Replace one side and run the round again.
 * @param {any} h
 * @param {{ round: Function }} what
 * @param {[string, 'gateway'|'app'|null, string]} step label, side to replace (null: none), root of the new state
 * @param {number} n number of the round
 * @returns {Promise<void>}
 */
async function swapStep(h, what, [label, side, root], n) {
  if (side) await (side === 'gateway' ? useGateway(h, root) : useApp(h, root));
  ok(await h.until(async () => (await h.call('GET', 'gateway/status')).body.connected === true), `swap ${label}: connected`);
  await what.round(h, (/** @type {unknown} */ c, /** @type {string} */ m) => ok(c, `swap ${label}: ${m}`), `S${n}`, n);
  const agreed = agreedProtocol(h.appRoot, h.gatewayRoot);
  ok(syncOnly(h.recorder.exchanges).filter((e) => e.status === 200).at(-1)?.dialect === agreed, `swap ${label}: protocol ${agreed}`);
}

/**
 * The change during operation: replace one side while the other keeps running; after each change one round goes there and back.
 * @param {{ round: Function }} what
 * @param {string} previous root of the previous version
 * @returns {Promise<void>}
 */
async function swaps(what, previous) {
  const h = await makeHarness(previous);
  const steps = /** @type {Array<[string, 'gateway'|'app'|null, string]>} */ ([['0 previous app and previous gateway', null, previous],
    ['a gateway updated, previous app keeps running', 'gateway', NEW_ROOT], ['b gateway back to the previous one', 'gateway', previous],
    ['c app updated, previous gateway keeps running', 'app', NEW_ROOT], ['d gateway updated, new app keeps running', 'gateway', NEW_ROOT],
    ['e gateway rolled back, new app keeps running', 'gateway', previous], ['f app rolled back, previous gateway keeps running', 'app', previous]]);
  try {
    await useGateway(h, previous);
    await useApp(h, previous);
    ok(await connect(h), 'swap: previous app and previous gateway connected');
    for (const [i, step] of steps.entries()) await swapStep(h, what, step, i + 1);
    checkNoStrays(h, 'swap: no name or word outside the table');
  } catch (e) {
    ok(false, `swap: error ${/** @type {Error} */ (e).stack}`);
  } finally { await stopAll(h); }
}

/**
 * All four pairs and the change during operation against the previous version (its protocol is worked out from its root: 10 for the previous commit, 9 for the oldest).
 * @param {string|null} previous root of the previous version (null: the tests are skipped)
 * @param {{ round: (h: any, check: (c: unknown, m: string) => void, tag: string, n: number) => Promise<any>, finish?: (h: any, check: (c: unknown,
   m: string) => void, result: any) => Promise<void>, minExchanges?: number, commands?: string[] }} what
 * @returns {Promise<void>}
 */
export async function runPairs(previous, what) {
  if (!previous) { skip('previous state (git commit) or tar not available: the pairs with the previous state are skipped'); return; }
  await pair(what, 'new app + new gateway', NEW_ROOT, NEW_ROOT);
  await pair(what, 'new app + previous gateway', NEW_ROOT, previous);
  await pair(what, 'previous app + new gateway', previous, NEW_ROOT);
  await pair(what, 'previous app + previous gateway', previous, previous);
  await swaps(what, previous);
}

/**
 * Copy of this clone with one text of the app replaced (for the counter-tests: one key has another name on one side only, the gateway keeps the right name).
 * @param {string} prefix name prefix of the temp folder
 * @param {string[]} file path of the changed file below the copy, starting with layerholm
 * @param {string} from text that must be in the file
 * @param {string} to what replaces it (all places)
 * @returns {string} folder that holds layerholm/
 */
export function mutatedCopy(prefix, file, from, to) {
  const dir = tempDir(prefix);
  fs.cpSync(path.join(NEW_ROOT, 'layerholm'), path.join(dir, 'layerholm'), { recursive: true, filter: (src) => !src.includes('node_modules') && !src.endsWith('.db') });
  const target = path.join(dir, ...file);
  const text = fs.readFileSync(target, 'utf8');
  if (!text.includes(from)) throw new Error(`"${from}" is not in ${file.join('/')} any more: adjust the counter-test`);
  fs.writeFileSync(target, text.replaceAll(from, to));
  return dir;
}

/**
 * Start this clone's gateway and an app from a changed copy, connect them, and run the steps of a counter-test with a short wait (every red step would otherwise
 * wait the full 20 s of the normal test). The copy is deleted at the end.
 * @param {string} mutant folder with the changed copy of the app (see mutatedCopy)
 * @param {(h: any, note: (c: unknown, m: string) => void, failed: string[], longUntil: Function) => Promise<void>} steps
 * @returns {Promise<void>}
 */
export async function counterRun(mutant, steps) {
  const shortWaitMs = 3000;
  const pollMs = 150;
  const h = await makeHarness(NEW_ROOT);
  /** @type {string[]} */
  const failed = [];
  try {
    await useGateway(h, NEW_ROOT);
    await useApp(h, mutant);
    ok(await connect(h), 'counter: gateway connected');
    const longUntil = h.until;
    h.until = (/** @type {() => Promise<boolean>|boolean} */ f) => waitUntil(f, shortWaitMs, pollMs);
    await steps(h, (/** @type {unknown} */ c, /** @type {string} */ m) => { if (!c) failed.push(m); }, failed, longUntil);
  } catch (e) { ok(false, `counter: unexpected error: ${/** @type {Error} */ (e).stack}`); } finally { await stopAll(h); fs.rmSync(mutant, { recursive: true, force: true }); }
}
