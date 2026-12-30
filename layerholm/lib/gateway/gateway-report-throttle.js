// Throttle for messages that originate from the guest gateway (a11b-1): a taken-over gateway must not flood the owner's channels (push, mail, Telegram, webhooks)
// or inject its own text. Per kind at most MESSAGES_PER_WINDOW messages per hour; anything above that is dropped and reported as a number with the first message of the
// next window. Entry point: createReportThrottle({ nowMs, max, windowMs }) -> (kind) => { permitted, addendum, firstDropped }; virusText(addendum).

import { plural } from '../util/util.js';

const WINDOW_MS = 60 * 60 * 1000;
const MESSAGES_PER_WINDOW = 10;

/**
 * Create a throttle.
 * @param {{ nowMs?: () => number, max?: number, windowMs?: number }} [opt]
 * @returns {(kind: string) => { permitted: boolean, followUp: number, firstDropped: boolean }}
 */
export function createReportThrottle({ nowMs = Date.now, max = MESSAGES_PER_WINDOW, windowMs: windowMs = WINDOW_MS } = {}) {
  /** @type {Map<string, { start: number, n: number, dropped: number }>} */
  const windows = new Map();
  return (kind) => {
    const now = nowMs();
    let z = windows.get(kind);
    const addendum = z && now - z.start >= windowMs ? z.dropped : 0;
    if (!z || now - z.start >= windowMs) { z = { start: now, n: 0, dropped: 0 }; windows.set(kind, z); }
    if (z.n >= max) { z.dropped += 1; return { permitted: false, followUp: 0, firstDropped: z.dropped === 1 }; }
    z.n += 1;
    return { permitted: true, followUp: addendum, firstDropped: false };
  };
}

/**
  * Fixed line for the addendum of dropped messages.
  * @param {number} addendum number of messages dropped in the last window
  * @returns {string} empty or a sentence with a leading space
 */
export const addendumText = (addendum) => (addendum > 0 ? ` Dazu ${addendum} ${plural(addendum,
    'weitere Meldung', 'weitere Meldungen')} der letzten Stunde, zusammengefasst.` : '');

/**
  * Text of the virus message: fixed, without any text from the gateway (the signature is in the event log).
 * @param {number} addendum
 * @returns {string}
 */
export const virusText = (addendum) => `Der Gast-Zugang hat eine Datei mit Schadsoftware abgewiesen. Sie wurde nicht gespeichert.${addendumText(addendum)}`;
