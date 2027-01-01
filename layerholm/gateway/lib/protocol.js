// Shared source for the app and the gateway: gateway/lib/protocol.js is an identical copy (sync-check.mjs).
// Constants of the sync protocol between app and gateway: the protocol number and the headers of a signed request.
// Only protocol 11 (English names and values) is spoken. Protocols 9 and 10 belonged to versions from before the beta.
/** The protocol of app and gateway; the app checks it in the body of /sync/events. */
export const PROTOCOL_LATEST = 11;
/** Program version of the gateway (comes with every sync answer). */
export const GATEWAY_VERSION = '0.11.0';

/** Headers of a signed request (lower case, as Node delivers them). */
export const HEADERS = Object.freeze({ time: 'x-time', nonce: 'x-nonce', signature: 'x-signature', protocol: 'x-gateway-protocol', fileSha: 'x-file-sha256' });

// ---- Rule for the version numbers (j11-6) ----
// Raise PROTOCOL when one side no longer works correctly with the state of the other: a new or changed path under /sync/*, a new required field in a
// request or an answer, a changed meaning of a field or value, a new kind of event that the app must know.
// Purely inner changes, new optional fields that an older side ignores, and changes of text do not raise anything. Gateway and app speak the newest
// protocol only.
// Every other number stays a 401 answer with the reason "protocol".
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
//   10        0.10.0           E1B2    English dialect (paths, command and event names, fields, headers)
//   11        0.11.0           NAMES   English values, too (levels of protection); since the beta the only protocol that is spoken
