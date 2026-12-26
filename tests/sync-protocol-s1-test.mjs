// Package S1: all four pairs with real processes against the REAL previous
// version (P2_PREVIOUS_COMMIT, taken from git) and the change during operation (tests/sync-protocol-pairs.mjs). In every pair one wish with message, photo,
// appointment, parts, colours and pickup goes there and back (tests/sync-protocol-wish.mjs); a pair ends with the rebuild of the gateway. After every change
// a new guest sends a wish (a guest may propose only a few appointments a day, so every round has its own guest).
import { P2_PREVIOUS_COMMIT, previousRoot } from './sync-protocol-helpers.mjs';
import { runPairs } from './sync-protocol-pairs.mjs';
import { inviteGuest, rebuild } from './sync-protocol-scenario.mjs';
import { wishRound } from './sync-protocol-wish.mjs';

/**
 * One round: a guest sends a wish with everything and the workshop answers.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} check
 * @param {string} tag
 * @param {number} n number of the round (0 in a pair: the guest is Anna, who comes back after the rebuild)
 * @returns {Promise<{ ref: string }>}
 */
async function round(h, check, tag, n) {
  const guest = await inviteGuest(h, n ? `Gast${n}` : 'Anna');
  return wishRound(h, check, guest, n ? `Dose ${tag}` : undefined);
}

await runPairs(previousRoot(P2_PREVIOUS_COMMIT), { round, finish: (h, check, w) => rebuild(h, check, w.ref) });
