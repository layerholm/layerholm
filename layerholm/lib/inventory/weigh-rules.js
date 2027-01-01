// When is a weighed spool implausibly heavier than before? A spool only loses filament, so a clear increase means the wrong spool, a wrong empty-spool
// weight or a typo. The browser gets the same source text via /gen/rules.js (weighRulesScript), the scale uses it on the server.

/** Below this many grams more, nothing is said: empty spools of one maker differ by some ten grams, the scale by a few, print debits are estimates */
export const WEIGH_HEAVIER_MIN_G = 50;
/** For large spools the limit grows with the spool: share of its full weight (3 kg → 90 g) */
export const WEIGH_HEAVIER_SHARE = 0.03;

/**
 * Grams the new remainder is above the old one, if that is more than measuring explains.
 * @param {number|null|undefined} before last known remainder; unknown says nothing
 * @param {number} now new remainder
 * @param {number} full grams of a full spool
 * @returns {number} 0 = plausible
 */
export function weighHeavierBy(before, now, full) {
  if (before === null || before === undefined) return 0;
  const more = now - Number(before);
  return more > Math.max(WEIGH_HEAVIER_MIN_G, full * WEIGH_HEAVIER_SHARE) ? Math.round(more) : 0;
}

/** The rule as browser script. @returns {string} */
export function weighRulesScript() {
  return `const WEIGH_HEAVIER_MIN_G = ${WEIGH_HEAVIER_MIN_G};\nconst WEIGH_HEAVIER_SHARE = ${WEIGH_HEAVIER_SHARE};\n${weighHeavierBy}\n`;
}
