// Consumption per day of a spool or variety: the one calculation behind the empty forecast on the spool card, the range table of the
// overview and the order suggestion, so that they show the same grams per week.

/** Bookings of this many days count */
export const USE_WINDOW_DAYS = 60;
/** A rate is spread over at least this many days, otherwise one large print would be extrapolated */
export const USE_MIN_DAYS = 14;
const DAY_MS = 86400000;

/** SQL: bookings of the window. @param {string} column date column @returns {string} */
export const useWindowSql = (column) => `${column} >= date('now', local_offset(),'-${USE_WINDOW_DAYS} day')`;

/**
 * Grams per day since the first booking inside the window (that day counts).
 * @param {number} grams consumption inside the window
 * @param {string} first date of the first booking inside the window
 * @returns {number}
 */
export function usePerDay(grams, first) {
  const days = (Date.now() - Date.parse(first)) / DAY_MS + 1;
  return grams / Math.max(USE_MIN_DAYS, Math.min(USE_WINDOW_DAYS, days));
}
