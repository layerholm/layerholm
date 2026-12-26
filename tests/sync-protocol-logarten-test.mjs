// Package logarten: all four pairs with real processes against the REAL previous version (P2_PREVIOUS_COMMIT, taken from git) and the change during operation
// (tests/sync-protocol-pairs.mjs). The wire stays; the deletion log of the app and the hint counters of the gateway carry English words inside.
import { P2_PREVIOUS_COMMIT, previousRoot } from './sync-protocol-helpers.mjs';
import { runPairs } from './sync-protocol-pairs.mjs';
import { APP_COMMANDS } from './sync-protocol-s4.mjs';
import { logartenRound } from './sync-protocol-logarten.mjs';

await runPairs(previousRoot(P2_PREVIOUS_COMMIT), { round: logartenRound, minExchanges: 25, commands: APP_COMMANDS });
