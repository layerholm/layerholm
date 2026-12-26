// Sync protocol, mixed operation with real processes: every combination of the three states (the new one, the previous one P2_PREVIOUS_COMMIT that speaks
// protocol 10, and the oldest one OLD_COMMIT that speaks protocol 9) on the side of the app and of the gateway. The protocol that every pair settles on is the
// lower of the two: 11 for new + new, 10 as soon as the previous state is one of the sides, 9 as soon as the oldest is. A new app starts with 11 and steps down
// (11 -> 10 against a gateway that speaks 10, 11 -> 10 -> 9 against one that speaks 9); the refused probes are counted and may not exceed MAX_PROBES.
// "Old" states come from git (extractCommit), not rebuilt by hand. Every pair runs real traffic in both directions: a wish with message, parts, photo and appointment
// (guest -> app and back), a command with the protection level (app -> gateway), the information of Art. 15 (gateway -> guest), the account capsule (rebuild of the
// gateway from the app). A recording proxy in front of the internal port lists what crossed the wire: every path, key, header, query key, command name and word
// must be in the table (layerholm/shared/sync-names.js) for the protocol the exchange used (the claim of the app is read from its signed header).
// Counter-checks: (1) the pairs with an old side are NOT protocol 11 on any answered exchange, so the check "protocol = the lower of the two" can fail;
// (2) the stray-name check is run against a made-up exchange first and must find it.
import { ok, skip } from './helpers.mjs';
import { KEY_TABLE, pathToWire9 } from '../layerholm/shared/sync-names.js';
import { NEW_ROOT, P2_PREVIOUS_COMMIT, agreedProtocol, checkWireTable, oldRoot, previousRoot, syncOnly, unknownNames } from './sync-protocol-helpers.mjs';
import { connect, fullRun, inviteGuest, makeHarness, rebuild, stopAll, useApp, useGateway } from './sync-protocol-scenario.mjs';
import { accessFlow } from './sync-protocol-s3.mjs';
import { wishRound } from './sync-protocol-wish.mjs';

const OLDEST = oldRoot();
const PREVIOUS = previousRoot(P2_PREVIOUS_COMMIT);
const MAX_PROBES = 8;
const MIN_EXCHANGES = 50;
const HTTP_CONFLICT = 409;

/**
 * The mixed round: a wish both ways with information of Art. 15 (wishRound), the protection level as a command, and the rebuild of the gateway from the capsules.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} check
 * @returns {Promise<void>}
 */
async function mixedRound(h, check) {
  const anna = await inviteGuest(h, 'Anna');
  check(anna.id > 0 && Boolean(anna.cookie), 'mixed: the guest is invited and logged in (account capsule goes to the gateway)');
  const w = await wishRound(h, check, anna);
  await accessFlow(h, check, 'mixed');
  await rebuild(h, check, w.ref);
}

/**
 * The order in which the dialects were used, without repeats (11, 10, 9 for a full step-down).
 * @param {Array<{ dialect: number|null }>} exchanges
 * @returns {number[]}
 */
function dialectOrder(exchanges) {
  /** @type {number[]} */
  const order = [];
  for (const e of exchanges) if (e.dialect !== null && order.at(-1) !== e.dialect) order.push(e.dialect);
  return order;
}

/**
 * Is this the answer "the guest has changed the wish meanwhile" to a state of the workshop? The gateway refuses it on purpose; the app fetches the wish and
 * sends again (gateway-wish-send.js). Whether it happens depends on the moment of the pickup.
 * @param {{ method: string, path: string, status: number }} e
 * @returns {boolean}
 */
const isConflict = (e) => e.status === HTTP_CONFLICT && e.method === 'POST' && e.path === '/sync/state';

/**
 * Check the recorded traffic of one pair.
 * @param {any} h
 * @param {string} label
 * @param {string} appRoot
 * @param {string} gatewayRoot
 * @returns {void}
 */
function checkWire(h, label, appRoot, gatewayRoot) {
  const agreed = agreedProtocol(appRoot, gatewayRoot);
  const sync = syncOnly(h.recorder.exchanges);
  const refused = sync.filter((e) => e.status !== 200 && !isConflict(e));
  const lastConflict = sync.findLastIndex(isConflict);
  ok(sync.length > MIN_EXCHANGES, `${label}: many exchanges recorded (${sync.length})`);
  ok(sync.filter((e) => e.status === 200).every((e) => e.dialect === agreed), `${label}: every answered exchange is in protocol ${agreed}`);
  ok(refused.every((e) => e.dialect > agreed) && refused.length <= MAX_PROBES,
    `${label}: only probes of a higher protocol are refused (${refused.map((e) => `${e.dialect} ${e.method} ${e.path} -> ${e.status}`).join(' | ')})`);
  const order = dialectOrder(sync);
  const stepsDown = order.every((d, i) => i === 0 || d < order[i - 1]);
  ok(stepsDown && order.at(-1) === agreed, `${label}: the app steps down to ${agreed} and never up again (${order.join(' -> ')})`);
  ok(lastConflict < 0 || sync.slice(lastConflict + 1).some((e) => e.path === '/sync/state' && e.status === 200),
    `${label}: after "the wish has changed" the app sends the state again`);
  checkWireTable(label, h.recorder.exchanges);
}

/**
 * One pair: start both, run the scenario, check the traffic and the protocol the app reports.
 * @param {string} label
 * @param {string} appRoot
 * @param {string} gatewayRoot
 * @param {(h: any, check: (c: unknown, m: string) => void) => Promise<unknown>} run
 * @returns {Promise<void>}
 */
async function pair(label, appRoot, gatewayRoot, run) {
  const h = await makeHarness(gatewayRoot);
  try {
    await useGateway(h, gatewayRoot);
    await useApp(h, appRoot);
    ok(await connect(h), `${label}: gateway connected`);
    await run(h, (c, m) => ok(c, `${label}: ${m}`));
    checkWire(h, label, appRoot, gatewayRoot);
    const status = (await h.call('GET', 'gateway/status')).body;
    const agreed = agreedProtocol(appRoot, gatewayRoot);
    ok(status.protocol === undefined || status.protocol === agreed, `${label}: the status of the app names the protocol (${status.protocol})`);
    if (appRoot === NEW_ROOT) ok(status.protocol === agreed, `${label}: the new app names the protocol it settled on`);
  } finally { await stopAll(h); }
}

const German = /** @type {any} */ ({ method: 'POST', path: '/sync/command', status: 200, query: [], requestHeaders: [], response: {}, claimed: 11,
  request: { [KEY_TABLE.toGerman.get('command_id') ?? '']: 'x' } });
ok(unknownNames([German]).length === 1 && unknownNames([{ ...German, claimed: undefined, path: pathToWire9('/sync/command') }]).length === 0,
  'counter: a German key on protocol 11 is found, on protocol 9 it is not');
await pair('new app + new gateway', NEW_ROOT, NEW_ROOT, mixedRound);
if (!PREVIOUS) skip('previous state (git commit) not available: pairs with the previous state skipped');
else {
  await pair('new app + previous gateway (11 -> 10)', NEW_ROOT, PREVIOUS, mixedRound);
  await pair('previous app + new gateway', PREVIOUS, NEW_ROOT, mixedRound);
  await pair('previous app + previous gateway', PREVIOUS, PREVIOUS, mixedRound);
}
if (!OLDEST) skip('oldest state (git commit) not available: pairs with the oldest state skipped');
else {
  await pair('new app + oldest gateway (11 -> 10 -> 9)', NEW_ROOT, OLDEST, fullRun);
  await pair('oldest app + new gateway', OLDEST, NEW_ROOT, fullRun);
  await pair('oldest app + oldest gateway', OLDEST, OLDEST, fullRun);
  if (PREVIOUS) {
    await pair('previous app + oldest gateway (10 -> 9)', PREVIOUS, OLDEST, fullRun);
    await pair('oldest app + previous gateway', OLDEST, PREVIOUS, fullRun);
  }
}
