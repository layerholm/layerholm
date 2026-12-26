// Package S2: all four pairs with real processes against the REAL
// previous version (P2_PREVIOUS_COMMIT, taken from git) and the change during operation (tests/sync-protocol-pairs.mjs). In every pair and after every change the flows of
// tests/sync-protocol-s2.mjs run: invite, redeem with and without second factor, extend, permanent, block, release, end sessions, reset access, emergency lock, delete.
import { P2_PREVIOUS_COMMIT, previousRoot } from './sync-protocol-helpers.mjs';
import { runPairs } from './sync-protocol-pairs.mjs';
import { accountRound, rebuildAccounts } from './sync-protocol-s2.mjs';

await runPairs(previousRoot(P2_PREVIOUS_COMMIT), { round: accountRound, finish: (h, check) => rebuildAccounts(h, check) });
