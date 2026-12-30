// Starts the connection to the guest gateway if it is set up (GATEWAY_URL and key file). Without setup, or when the
// feature "guest_gateway" is switched off, nothing happens: no network access, no files, the app behaves as before.
// Entry: startGuestGateway({ env, dataDir, featOn, guestDelete, event }) → null or { connection, collector, stop, status }.
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import path from 'node:path';
import { COLLECT_INTERVAL_MS, createGatewayCollector, createGatewayClient } from './gateway-client.js';
import { createGatewayLink } from './gateway-link.js';
import { legacyUseNote } from '../core/legacy-use.js';
import { oldNamesOf } from './gateway-legacy.js';
import { timesText } from '../util/util.js';

const INTERVAL_MIN_MS = 100;
/** Protocol of the gateway with German names on the wire (before S1) */
const OLD_PROTOCOL = 9;
const KEY_HEX = /^[0-9a-f]{64}$/;
const KEY_FILE_NAME = 'gateway-key.json';
/** The same error message is written to the log again at most every 30 minutes (otherwise the same line every 20 seconds). */
const LOG_REPETITION_MS = 30 * 60 * 1000;
/** How often the tick checks whether a pass is due (feature just switched on, quick retry) */
const CHECK_MS = 1000;
/** As long as the gateway has never or not lately responded: retry this quickly ... */
const RETRY_MS = 3000;
/** ... but at most this many times in a row (then the normal tick applies again, so no constant load on a gateway that is really missing) */
const RETRY_TRIES = 10;

/**
  * Message on a protocol change to the gateway; a change to protocol 9 (older gateway with German names on the wire) counts under More > Status > Old names.
  * @param {9|10|11} protocol protocol the app now speaks
 * @param {string} why reason for the change
 * @param {(level: 'info'|'warn', text: string) => void} report message into the log
 * @returns {void}
 */
export function protocolReport(protocol, why, report) {
  report('info', `Gast-Zugang: ${why}`);
  if (protocol === OLD_PROTOCOL) legacyUseNote('api_path', 'Gast-Zugang: Protokoll 9 (deutsche Namen)', 'Protokoll 10 (englische Namen)');
}

/**
  * One pass: pick up, then (if that worked) send the app's wishes to the gateway.
 * @param {ReturnType<typeof createGatewayCollector>} collector
 * @param {(() => Promise<void>)|undefined} toPass
 * @returns {Promise<void>}
 */
function collectAndSend(collector, toPass) {
  return collector.once().then(() => (toPass ? toPass() : undefined));
}

/**
  * Turns an asynchronous task into one that never runs twice at once (f11-x2): if a pass takes longer than the tick (download up to 120 s), the tick skips.
 * @param {() => Promise<unknown>} task
 * @returns {() => void}
 */
function single(task) {
  let running = false;
  return () => {
    if (running) return;
    running = true;
    task().finally(() => { running = false; });
  };
}

/**
  * Messages on outage and return of the connection; the same outage at most once per LOG_REPETITION_MS.
 * @param {ReturnType<typeof createGatewayCollector>} collector
 * @param {(level: 'info'|'warn', text: string) => void} report
 * @returns {{ again: () => void, disturbance: (e: Error) => void, disturbed: () => boolean, everConnected: () => boolean }}
 */
function outageReporter(collector, report) {
  let lastMessage = '', lastMessageMs = -Infinity, disturbed = false, everConnected = false;
  return {
    /** Report the return of the connection. */
    again() {
      everConnected = true;
      if (!disturbed) return;
      disturbed = false;
      lastMessage = '';
      report('info', 'Gast-Zugang: wieder verbunden');
    },
    /** Report an outage, the same one at most once per period. @param {Error} e */
    disturbance(e) {
      disturbed = true;
      const text = collector.status().lastError || e.message;
      if (text === lastMessage && monoMs() - lastMessageMs < LOG_REPETITION_MS) return;
      lastMessage = text;
      lastMessageMs = monoMs();
      report('warn', `Gast-Zugang: ${text}`);
    },
    disturbed: () => disturbed,
    everConnected: () => everConnected,
  };
}

/**
  * Is a pass due? Normal tick, feature just switched on, or (as long as the gateway has never or not lately responded) a retry.
 * @param {{ on: boolean, switchedOn: boolean, since: number, intervalMs: number, retryMs: number, retriesLeft: boolean, unwell: boolean }} s
 * @returns {'regular'|'retry'|null}
 */
export function passDue({ on, switchedOn, since, intervalMs, retryMs, retriesLeft, unwell }) {
  if (!on) return null;
  if (switchedOn || since >= intervalMs) return 'regular';
  return unwell && retriesLeft && since >= retryMs ? 'retry' : null;
}

/**
  * Pickup tick: polls once every intervalMs milliseconds (only when the feature is on). Additionally: a pass right after the feature is switched on,
  * and as long as the gateway has never or not lately responded, a retry every retryMs (at most retryTries in a row), so that a
  * just-started gateway is connected after seconds instead of after a whole tick.
 * @param {{ collector: ReturnType<typeof createGatewayCollector>, featOn: () => boolean, intervalMs: number, reportOutage: (level: 'info'|'warn', text: string) => void,
 *   afterPass?: () => Promise<void>, retryMs?: number, retryTries?: number, checkMs?: number }} opt
  *   afterPass: runs after every successful pickup (send state and messages of the app to the gateway)
 * @returns {{ stop: () => void, disturbed: () => boolean }}
 */
export function startCycle({ collector, featOn, intervalMs, reportOutage, afterPass: toPass, retryMs = RETRY_MS, retryTries = RETRY_TRIES, checkMs = CHECK_MS }) {
  const outage = outageReporter(collector, reportOutage);
  let retries = 0, lastStart = 0, wasOn = false;
  const run = single(() => collectAndSend(collector, toPass).then(() => { retries = 0; outage.again(); }, outage.disturbance));
  const timer = setInterval(() => {
    const on = featOn();
    const due = passDue({ on, switchedOn: on && !wasOn, since: monoMs() - lastStart, intervalMs, retryMs, retriesLeft: retries < retryTries,
      unwell: outage.disturbed() || !outage.everConnected() });
    wasOn = on;
    if (!due) return;
    if (due === 'retry') retries += 1;
    lastStart = monoMs();
    run();
  }, Math.min(intervalMs, checkMs));
  timer.unref();
  return { stop: () => clearInterval(timer), disturbed: outage.disturbed };
}

/**
  * Pickup tick: default 20 seconds; GATEWAY_INTERVAL_MS (at least 100) applies to tests and special cases.
 * @param {Record<string, string|undefined>} env
 * @returns {number}
 */
function intervalOut(env) {
  const n = Number(env.GATEWAY_INTERVAL_MS);
  return Number.isFinite(n) && n >= INTERVAL_MIN_MS ? Math.floor(n) : COLLECT_INTERVAL_MS;
}

/**
  * Reporter for the clock deviation between gateway and app: at most every 30 minutes (otherwise pickup fails without an apparent reason after a gateway restart).
 * @param {(level: 'info'|'warn', text: string) => void} report
 * @returns {(sek: number) => void}
 */
function clockReporter(report) {
  let last = -Infinity;
  return (sec) => {
    if (monoMs() - last < LOG_REPETITION_MS) return;
    last = monoMs();
    report('warn', `Gast-Zugang: Uhr von Gast-Zugang und App weichen um ${sec} Sekunden ab. Stelle beide auf die richtige Zeit`);
  };
}

/**
  * Notices from the gateway (login throttle kicked in, virus scan failed) reported to the owner (a11a-3): at most once per hour and kind, and only if the
  * counter has risen since the last message. No names and addresses.
 * @param {(level: 'info'|'warn', text: string) => void} report
 * @param {() => number} [now]
 * @returns {(h: { throttle: number, scan_error: number, throttle_account: number }) => void}
 */
export function hintReporter(report, now = Date.now) {
  /** @type {Record<string, { n: number, time: number }>} */
  const reported = {};
  const texts = {
    throttle: (/** @type {number} */ n) =>
      `Gast-Zugang: Die Anmeldebremse hat in den letzten zwei Tagen ${timesText(n)} gegriffen (falsche Passwörter oder viele Versuche). Prüfe das Protokoll des Gast-Zugangs.`,
    throttle_account: (/** @type {number} */ n) =>
      `Gast-Zugang: In den letzten zwei Tagen wurde ${timesText(n)} ein Gast-Konto durch Fehlversuche für 15 Minuten gesperrt `
      + `(auch Fremde können das, ohne das Passwort zu kennen). `
      + 'Meldet ein Gast, er komme nicht hinein: Lass ihn warten, die Kontonummer steht im Protokoll des Gast-Zugangs.',
    scan_error: (/** @type {number} */ n) =>
      `Gast-Zugang: Der Virenscan des Gast-Zugangs ist in den letzten zwei Tagen ${timesText(n)} ausgefallen. Prüfe clamd; die App scannt die Dateien beim Abholen.`,
  };
  return (h) => {
    for (const kind of /** @type {Array<'throttle'|'scan_error'|'throttle_account'>} */ (Object.keys(texts))) {
      const old = reported[kind];
      if (!h[kind] || (old && (h[kind] <= old.n || now() - old.time < LOG_REPETITION_MS))) continue;
      reported[kind] = { n: h[kind], time: now() };
      report('warn', texts[kind](h[kind]));
    }
  };
}

/**
  * Path of the key file for the capsule, if set.
 * @param {Record<string, string|undefined>} env
 * @returns {string|undefined}
 */
function capsuleFile(env) {
  return env.GATEWAY_CAPSULE_KEY_FILE ? path.resolve(env.GATEWAY_CAPSULE_KEY_FILE) : undefined;
}

/**
 * Path of the key file of the gateway. The copy for the app is called gateway-key.json since R32 E1b (the name before is in lib/core/legacy/data-files.json, keyCopy);
 * a setting that still
 * names the old file keeps working, and when it names a file that is gone, the file of the other name in the same folder is taken.
 * @param {string} configured value of GATEWAY_KEY_FILE
 * @returns {string}
 */
export function keyFilePath(configured) {
  const file = path.resolve(configured);
  if (fs.existsSync(file)) return file;
  const old = oldNamesOf('file', KEY_FILE_NAME);
  const base = path.basename(file);
  const names = base === KEY_FILE_NAME ? old : old.includes(base) ? [KEY_FILE_NAME] : [];
  const sibling = names.map((n) => path.join(path.dirname(file), n)).find((p) => fs.existsSync(p));
  return sibling ?? file;
}

/**
  * After every pickup: first state and messages of the wishes, then the files; with neither there is nothing to do.
 * @param {{ afterPass: () => Promise<unknown> }|undefined} wishes
 * @param {{ afterPass: () => Promise<unknown> }|undefined} files
  * @param {(() => Promise<unknown>)|undefined} extra further step after every pickup (M7: deletion queue, rebuild, information catchUp)
 * @returns {(() => Promise<void>)|undefined}
 */
export function toPassFrom(wishes, files, extra) {
  if (!wishes && !files && !extra) return undefined;
  const steps = [wishes && (() => wishes.afterPass()), files && (() => files.afterPass()), extra].filter((s) => !!s);
  // every step runs even if an earlier one fails (a wish that fails does not hold up deletions); the first error is reported afterwards
  return async () => {
    /** @type {unknown[]} */
    const error = [];
    for (const step of steps) {
      try { await /** @type {() => Promise<unknown>} */ (step)(); } catch (e) { error.push(e); }
    }
    if (error.length) throw error[0];
  };
}

/**
  * Start the connection and tick if the gateway is set up; otherwise null.
 * @param {{ env: Record<string, string|undefined>, dataDir: string, featOn: () => boolean, intervalMs?: number, log?: (m: string) => void,
 *   guestDelete?: (g: import('./gateway-guest-delete.js').GuestDeletion) => unknown,
 *   accountEvent?: (e: { kind: string, extId: number|null, accountId: string|null, fromGateway?: boolean }) => void,
 *   wishes?: { event: (e: { kind: string, ref: string, extId: number|null, rev: number|null, messageId: number|null }) => Promise<void>,
 *   reconcile: () => Promise<void>, afterPass: () => Promise<void> },
 *   files?: { event: (e: { kind: string, payload: any }) => void, afterPass: () => Promise<number> }, event?: (level: 'info'|'warn', text: string) => void,
 *   afterPass?: () => Promise<unknown>, newDatabase?: (info: { dbId: string|null, rolledBack: boolean }) => void,
 *   security?: (a: Parameters<NonNullable<Parameters<typeof createGatewayCollector>[0]['reportAnswer']>>[0]) => void }} opt
  *   security: security messages to the owner (lib/gateway/gateway-security.js), receives every checked gateway response
  *   files: guest files (lib/gateway/gateway-files.js: reserve, fetch after every pickup, check, report result);
  *   wishes: guest wishes (lib/gateway/gateway-wishes.js: fetch events, compare after the reconciliation, send state after every pickup);
  *   guestDelete: the app cleans up when a guest deletes their account in the gateway (lib/gateway/gateway-guest-delete.js); event: entry in the event log of the
  *   app (connection outage and recovery, j2d2-3). GATEWAY_CAPSULE_KEY_FILE puts the capsule key in a different location (a2bd2-5).
 * @returns {{ connection: ReturnType<typeof createGatewayLink>, collector: ReturnType<typeof createGatewayCollector>, stop: () => void,
 *   status: () => { address: string, protocol: 9|10|11, lastSync: number|null, errors: number, lastError: string, skipped: number, connected: boolean,
 *   selfTest: ReturnType<typeof import('./gateway-client.js').selfTestOut>, hints: ReturnType<typeof import('./gateway-client.js').hintsOut>,
 *   emergency: boolean|null, filesOn: boolean|null, homeUnknown: boolean|null } }|null}
 */
export function startGuestGateway({ event = () => {}, env, dataDir, featOn, intervalMs = intervalOut(env), log = console.log, guestDelete,
  accountEvent, wishes, files, afterPass: toPass, newDatabase, security }) {
  if (!env.GATEWAY_URL || !env.GATEWAY_KEY_FILE) return null;
  const content = JSON.parse(fs.readFileSync(keyFilePath(env.GATEWAY_KEY_FILE), 'utf8'));
  const oldField = oldNamesOf('field', 'key').find((n) => content[n] !== undefined);
  const key = String(content.key ?? (oldField && content[oldField])); // R32 E1b: the field is "key" now; older files carry the old field
  if (!KEY_HEX.test(key)) throw new Error('GATEWAY_KEY_FILE: Schlüsseldatei ungültig');
  /** Report to the app log (console) and the event log. */
  const report = (/** @type {'info'|'warn'} */ level, /** @type {string} */ text) => { log(text); event(level, text); };
  const client = createGatewayClient({ address: env.GATEWAY_URL, key: Buffer.from(key, 'hex'), onProtocol: (protocol, why) => protocolReport(protocol, why, report) });
  /** Report an invalid gateway event. */
  const reportInvalid = (/** @type {number} */ seq, /** @type {string} */ reason) => report('warn', `Gast-Zugang: Ereignis ${seq} übersprungen (${reason})`);
  const reportClock = clockReporter(report);
  const link = createGatewayLink({ dir: dataDir, client, keyFile: capsuleFile(env),
    onAccount: accountEvent,
    onSelfDelete: guestDelete ? (g) => guestDelete(g) : undefined, onWish: wishes?.event, onFile: files?.event,
    wishReconcile: wishes?.reconcile, log: (m) => report('warn', m) });
  const collector = createGatewayCollector({ client, handleEvent: link.handleEvent, reportInvalid, reconcile: link.reconcile, reportClock, reportHints:
    hintReporter(report),
    reportAnswer: security, newDatabase });
  const clock = startCycle({ collector, featOn, intervalMs, reportOutage: report, afterPass: toPassFrom(wishes, files, toPass) });
  return { connection: link, collector, stop: clock.stop,
    status: () => ({ address: client.address, protocol: client.protocol(), ...collector.status(), connected: !clock.disturbed() && collector.status().lastSync !== null }) };
}
