// Sync protocol, change during operation with real processes: the gateway is replaced while the app keeps running (update, rollback) and the app is replaced
// while the gateway keeps running, across all three states (the new one speaks protocol 11, the previous one P2_PREVIOUS_COMMIT speaks 10, the oldest one
// OLD_COMMIT speaks 9; both come from git). After every change the pair must find each other again, speak the protocol that both understand (the status of the app
// names it, the new app steps down and up again by itself) and do a full round trip (wish, message, question). The recording proxy shows which protocol each exchange used.
// Counter-check: every step also asserts the protocol of the last good exchange, so a pair that stays on a protocol of an earlier step is red.
import { ok, skip } from './helpers.mjs';
import { NEW_ROOT, P2_PREVIOUS_COMMIT, agreedProtocol, checkNoStrays, oldRoot, previousRoot, syncOnly } from './sync-protocol-helpers.mjs';
import { connect, inviteGuest, makeHarness, quickRun, stopAll, useApp, useGateway } from './sync-protocol-scenario.mjs';

const OLDEST = oldRoot();
const PREVIOUS = previousRoot(P2_PREVIOUS_COMMIT);

/**
 * Wait until the app is connected and speaks the given protocol (an older app has no protocol in its status: it is taken as it is).
 * @param {any} h
 * @param {9|10|11} protocol
 * @returns {Promise<boolean>}
 */
const speaks = (h, protocol) => h.until(async () => {
  const s = (await h.call('GET', 'gateway/status')).body;
  return s.connected === true && (s.protocol === protocol || (s.protocol === undefined && h.appRoot !== NEW_ROOT));
});

/**
 * Protocol of the last /sync/ exchange with a good answer.
 * @param {any} h
 * @returns {9|10|11|null}
 */
function lastDialect(h) {
  const good = syncOnly(h.recorder.exchanges).filter((e) => e.status === 200);
  return good.length ? good[good.length - 1].dialect : null;
}

/**
 * One step of the sequence: change one side, then check the protocol and a round trip.
 * @param {any} h
 * @param {{ round: number }} state number of the steps so far (every step has its own guest: a guest may only have a few open wishes)
 * @param {[string, 'gateway'|'app', string]} step label, side to replace, root of the new state of that side
 * @returns {Promise<void>}
 */
async function step(h, state, [label, side, root]) {
  await (side === 'gateway' ? useGateway(h, root) : useApp(h, root));
  const protocol = agreedProtocol(h.appRoot, h.gatewayRoot);
  ok(await speaks(h, protocol), `${label}: connected, protocol ${protocol}`);
  const guest = await inviteGuest(h, `Gast${++state.round}`);
  await quickRun(h, ok, label.replace(/\W+/g, '-'), guest);
  ok(lastDialect(h) === protocol, `${label}: the last good exchange is in protocol ${protocol} (${lastDialect(h)})`);
}

if (!OLDEST || !PREVIOUS) skip('old states (git commits) not available: change during operation not tested');
else {
  const h = await makeHarness(OLDEST);
  try {
    await useGateway(h, OLDEST);
    await useApp(h, OLDEST);
    ok(await connect(h), 'oldest app + oldest gateway: connected');
    const state = { round: 0 };
    ok(await speaks(h, 9), 'a oldest app and oldest gateway: protocol 9');
    /** @type {Array<[string, 'gateway'|'app', string]>} */
    const steps = [['b gateway updated to the new one, oldest app keeps running', 'gateway', NEW_ROOT], ['c gateway back to the oldest one', 'gateway', OLDEST],
      ['d gateway updated to the previous one, oldest app keeps running', 'gateway', PREVIOUS], ['e app updated to the previous one', 'app', PREVIOUS],
      ['f gateway updated to the new one, previous app keeps running', 'gateway', NEW_ROOT], ['g gateway back to the previous one', 'gateway', PREVIOUS],
      ['h app updated to the new one, previous gateway keeps running (11 -> 10)', 'app', NEW_ROOT],
      ['i gateway updated to the new one, new app keeps running (up to 11)', 'gateway', NEW_ROOT],
      ['j gateway rolled back to the oldest one, new app keeps running (down to 9)', 'gateway', OLDEST], ['k gateway updated to the new one again', 'gateway', NEW_ROOT],
      ['l app rolled back to the previous one, new gateway keeps running', 'app', PREVIOUS], ['m app updated to the new one again', 'app', NEW_ROOT],
      ['n app rolled back to the oldest one, new gateway keeps running', 'app', OLDEST]];
    for (const s of steps) await step(h, state, s);
    checkNoStrays(h, 'every name and word on the wire is in the table');
  } catch (e) { ok(false, `unexpected error: ${/** @type {Error} */ (e).stack}`); } finally { await stopAll(h); }
}
