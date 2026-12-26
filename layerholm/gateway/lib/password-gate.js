// Gate in front of the password checks (a11a-1, D14): scrypt is expensive, so only a few checks run at the same time (in total and per account).
// Whoever sends more at once gets 429; the others wait in the queue, which is itself limited (s2-2: changing names from one address would otherwise
// all get their turn before the throttle counts). Entry: createPasswordGate().
import { RequestError } from './sync.js';

const PLACES = 4;
const PER_KEY = 2;
/** At most this many wait in the queue; beyond that there is an immediate 429 */
const WAIT_MAX = 50;

/**
 * Create the gate.
 * @param {{ places?: number, perKey?: number, maxWait?: number }} [opt]
 * @returns {<T>(key: string, work: () => Promise<T>) => Promise<T>}
 */
export function createPasswordGate(opt = {}) {
  const places = opt.places ?? PLACES;
  const keyLimit = opt.perKey ?? PER_KEY;
  const waitMax = opt.maxWait ?? WAIT_MAX;
  /** @type {Map<string, number>} */
  const running = new Map();
  /** @type {Array<() => void>} */
  const queue = [];
  let taken = 0;
  /** Take a slot or wait in the queue. */
  const takePlace = () => {
    if (taken < places) { taken += 1; return Promise.resolve(); }
    return new Promise((r) => queue.push(() => r(undefined)));
  };
  /** Pass the slot on to the next one waiting, or release it. */
  const givePlace = () => { const next = queue.shift(); if (next) next(); else taken -= 1; };
  return async (key, work) => {
    const n = running.get(key) || 0;
    if (n >= keyLimit || (taken >= places && queue.length >= waitMax)) throw new RequestError(429,
      'Zu viele Versuche gleichzeitig. Warte einen Moment und versuche es noch einmal.');
    running.set(key, n + 1);
    try {
      await takePlace();
      try { return await work(); } finally { givePlace(); }
    } finally {
      const rest = (running.get(key) || 1) - 1;
      if (rest > 0) running.set(key, rest); else running.delete(key);
    }
  };
}
