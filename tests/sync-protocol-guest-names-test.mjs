// Guest names package: all four pairs with real
// processes against the REAL previous version (P2_PREVIOUS_COMMIT, taken from git) and the change during operation (tests/sync-protocol-pairs.mjs).
// In every pair and after every change one guest sends a wish with everything (message, photo, appointment, parts, colours, pickup: tests/sync-protocol-wish.mjs)
// and the account flows of S2 run (invite, redeem with and without second factor, outside flag, extend, block, reset, delete). A pair ends with the rebuild of the gateway.
import { P2_PREVIOUS_COMMIT, previousRoot } from './sync-protocol-helpers.mjs';
import { runPairs } from './sync-protocol-pairs.mjs';
import { inviteGuest, rebuild } from './sync-protocol-scenario.mjs';
import { accountRound } from './sync-protocol-s2.mjs';
import { wishRound } from './sync-protocol-wish.mjs';

/**
 * One round: a guest sends a wish with everything, the workshop answers, then the account flows run.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} check
 * @param {string} tag
 * @param {number} n number of the round (0 in a pair: the guest is Anna, who comes back after the rebuild)
 * @returns {Promise<{ ref: string }>}
 */
async function round(h, check, tag, n) {
  const guest = await inviteGuest(h, n ? `Gast${n}` : 'Anna');
  const wish = await wishRound(h, check, guest, n ? `Dose ${tag}` : undefined);
  await accountRound(h, check, `G${tag}`);
  return wish;
}

await runPairs(previousRoot(P2_PREVIOUS_COMMIT), { round, finish: (h, check, w) => rebuild(h, check, w.ref), minExchanges: 25 });
