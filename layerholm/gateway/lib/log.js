// Gateway log: one line per event on standard output (service log/journald), with time and address.
// Entry point: createLog({ write, nowMs }) → (kind, fields) => void. Passwords, codes, secrets and tokens never belong in it:
// callers pass only kind, address and short identifiers. Values are stripped of control characters and shortened (no line injection).
import { shortenAddress } from './ip-log.js';
import { cutText } from './cut-text.js';

const VALUE_MAX = 80;
/** Kinds an outside client can trigger with every request: one console line per kind and window (the IP log in the database has its own limit) (s12d2-4). */
const THROTTLED_KINDS = new Set(['login_blocked', 'invitation_blocked', 'unencrypted_rejected']);
const THROTTLE_WINDOW_MS = 60000;

/**
 * Value for the log line: without control characters and spaces, shortened.
 * @param {unknown} value
 * @returns {string}
 */
export function logValue(value) {
  return cutText(String(value ?? '').replace(/[\p{Cc}\p{Cf}\s=]+/gu, '_'), VALUE_MAX);
}

/**
 * Window check per throttled kind.
 * @param {() => number} now clock in milliseconds
 * @returns {(kind: string) => number|null} null = skip the line; otherwise the number of lines skipped since the last written one
 */
function lineThrottle(now) {
  /** @type {Map<string, { from: number, suppressed: number }>} */
  const windows = new Map();
  return (kind) => {
    if (!THROTTLED_KINDS.has(kind)) return 0;
    const at = now();
    const w = windows.get(kind);
    if (!w) { windows.set(kind, { from: at, suppressed: 0 }); return 0; }
    if (at - w.from < THROTTLE_WINDOW_MS) { w.suppressed++; return null; }
    const more = w.suppressed;
    w.from = at;
    w.suppressed = 0;
    return more;
  };
}

/**
 * Build the logger.
 * @param {{ write?: (line: string) => void, nowMs?: () => number, sink?: (kind: string, fields: Record<string, unknown>) => void }} [opt] write for tests;
 *   sink takes the full details including the address (retention limited, lib/ip-log.js) - in the line the address appears only shortened
 * @returns {(kind: string, fields?: Record<string, unknown>) => void}
 */
export function createLog(opt = {}) {
  const write = opt.write || ((/** @type {string} */ z) => console.log(z));
  const now = opt.nowMs || Date.now;
  const skipped = lineThrottle(now);
  return (kind, fields = {}) => {
    if (opt.sink) opt.sink(kind, fields);
    const more = skipped(kind);
    if (more === null) return;
    const all = { ...fields, ...(more ? { more } : {}) };
    const rest = Object.entries(all).map(([k, v]) => `${k}=${logValue(k === 'address' ? shortenAddress(v) : v)}`).join(' ');
    write(`${new Date(now()).toISOString()} gateway ${logValue(kind)}${rest ? ` ${rest}` : ''}`);
  };
}
