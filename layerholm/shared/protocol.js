// Shared source for the app and the gateway: gateway/lib/protocol.js is an identical copy (sync-check.mjs).
// Constants of the sync protocol between app and gateway: the protocol numbers and the headers of a signed request.
// Protocol 11 is the standard: English names and English values everywhere. Protocol 10 (English names, a few German values) and protocol 9
// (German names) are still spoken so that an update can run in two steps: the new gateway accepts 9, 10 and 11, the new app tries 11 first and falls back
// to 10 and 9 for an older gateway. The translation for 9 and 10 lives in legacy/wire9.tsv and is applied only at the border (sync-names.js).
// The app (lib/gateway/gateway-client.js) reads the same values; see docs/architecture.md, section "interface gateway to app".
import { headerNames } from './sync-names.js';

/** Newest protocol (English names and values); the app checks it in the body of /sync/events. */
export const PROTOCOL_LATEST = 11;
/** The protocol before: English names, but the German words for the levels of protection. */
export const PROTOCOL_PREVIOUS = 10;
/** Oldest protocol that is still spoken (German names, the state before the English rebuild). */
export const PROTOCOL_OLDEST = 9;
/** Program version of the gateway (comes with every sync answer). */
export const GATEWAY_VERSION = '0.11.0';

/** Headers of a signed request by protocol (lower case, as Node delivers them); the names are in legacy/wire9.tsv. */
export const HEADERS_BY_DIALECT = {
  [PROTOCOL_OLDEST]: headerNames(PROTOCOL_OLDEST),
  [PROTOCOL_PREVIOUS]: headerNames(PROTOCOL_PREVIOUS),
  [PROTOCOL_LATEST]: headerNames(PROTOCOL_LATEST),
};

// ---- Rule for the version numbers (j11-6) ----
// Raise PROTOCOL when one side no longer works correctly with the state of the other: a new or changed path under /sync/*, a new required field in a
// request or an answer, a changed meaning of a field or value, a new kind of event that the app must know.
// Purely inner changes, new optional fields that an older side ignores, and changes of text do not raise anything. Gateway and app speak the newest
// protocol and the two before it, as long as sync-names.js still has a dialect table for them; the gateway answers in the dialect of the request.
// Everything older (version 8 and below) stays a 401 answer with the reason "protocol".
// GATEWAY_VERSION follows every raise (the minor version counts), gateway/package.json carries the same number (test gateway-setup-files.test.mjs).
// When you raise it: change both files (this source only, then sync-check.mjs --write), add a row to the table below, and update docs/architecture.md
// section 5.11 and CHANGELOG.md.
//
//   PROTOCOL  GATEWAY_VERSION  Step    New
//   1         0.1.0            M1/M2   Skeleton, signed reconcile, accounts, sign-in, commands
//   2         0.2.0            M3      Wishes, messages, question catalog
//   3         0.3.0            M4      Files with scan
//   4         0.4.0            M6/M8   Gateway side of the move; pickup, appointment, photo, catalog by command
//   5         0.5.0            M6/M8   App side of the move, after M6 and M8 were merged
//   6         0.6.0            M7      Rebuild, information, deletion counter
//   7         0.7.0            L11R    /sync/state carries the edition of the app (title, link, material, quantity) that the guest sees after the acceptance (f11-5, D12)
//   8         0.8.0            M9      Guests only through the gateway: the paths /sync/move-* are gone, /sync/rebuild-wishes replaces /sync/move-wishes;
//                                      the commands set_operation and end_all_sessions are gone too (no further raise: version 8 appears for the first time)
//   9         0.9.0            BREACH  Emergency lock (command emergency_lock), check value of the program files (integrity) and state of the lock (emergency) in /sync/events;
//                                      also the hint counters virus and heavy_fetch; an older gateway does not know the lock, so the number rises
//   10        0.10.0           E1B2    English dialect (paths, command and event names, fields, headers); the gateway takes 9 and 10,
//                                      the app tries 10 and falls back to 9 (shared/sync-names.js is the table of names)
//   11        0.11.0           NAMES   English values, too (levels of protection); the gateway takes 9, 10 and 11, the app tries 11, then 10, then 9
