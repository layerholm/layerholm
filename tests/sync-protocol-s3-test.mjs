// Package S3: all four pairs with
// real processes against the REAL previous version (P2_PREVIOUS_COMMIT, taken from git) and the change during operation (tests/sync-protocol-pairs.mjs).
// In every pair and after every change the flows of tests/sync-protocol-s3.mjs run: settings, access, status, file, photo, information and the names on the wire.
import { P2_PREVIOUS_COMMIT, previousRoot } from './sync-protocol-helpers.mjs';
import { runPairs } from './sync-protocol-pairs.mjs';
import { s3Round } from './sync-protocol-s3.mjs';

await runPairs(previousRoot(P2_PREVIOUS_COMMIT), { round: s3Round, minExchanges: 25 });
