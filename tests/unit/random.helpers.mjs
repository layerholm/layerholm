// Seeded random numbers for the random-sequence tests: the same seed gives the same sequence, so a failure can be repeated.
// LH_SEED sets the first seed, LH_RUNS the number of sequences (default small, so that the committed run stays short).

/** First seed of a run. @param {number} fallback @returns {number} */
export const firstSeed = (fallback) => Number(process.env.LH_SEED) || fallback;
/** Number of sequences of a run. @param {number} fallback @returns {number} */
export const runs = (fallback) => Number(process.env.LH_RUNS) || fallback;

/**
 * mulberry32: small seeded generator with a few helpers.
 * @param {number} seed
 * @returns {{ next: () => number, int: (a: number, b: number) => number, pick: <T>(list: T[]) => T, chance: (p: number) => boolean }}
 */
export function rng(seed) {
  let s = seed >>> 0;
  /** Number in [0, 1). @returns {number} */
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** Whole number from a to b. @param {number} a @param {number} b @returns {number} */
  const int = (a, b) => a + Math.floor(next() * (b - a + 1));
  return { next, int, pick: (list) => list[int(0, list.length - 1)], chance: (p) => next() < p };
}
