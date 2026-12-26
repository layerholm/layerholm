// Package S4: all four pairs with real processes against the REAL previous
// version (P2_PREVIOUS_COMMIT, taken from git) and the change during operation (tests/sync-protocol-pairs.mjs). In every pair and after every change the flows
// of tests/sync-protocol-s4.mjs run; every pair must also have sent every command of the app (APP_COMMANDS) over the wire, each with a name of the table.
import { P2_PREVIOUS_COMMIT, previousRoot } from './sync-protocol-helpers.mjs';
import { runPairs } from './sync-protocol-pairs.mjs';
import { APP_COMMANDS, s4Round } from './sync-protocol-s4.mjs';

await runPairs(previousRoot(P2_PREVIOUS_COMMIT), { round: s4Round, minExchanges: 25, commands: APP_COMMANDS });
