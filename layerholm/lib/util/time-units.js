// Time units as named numbers (instead of 3600 or 86400000 in the middle of the code).

/** Seconds per hour (print duration is in seconds, cost rates apply per hour) */
export const SECONDS_PER_HOUR = 3600;
/** Milliseconds per second */
export const MS_PER_SECOND = 1000;
/** Milliseconds per minute */
export const MS_PER_MINUTE = 60 * 1000;
/** Milliseconds per hour */
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;
/** Milliseconds per day (24 h; daylight-saving time does not matter for the intervals here) */
export const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Shift a date (YYYY-MM-DD) by n days – computed from 12:00 UTC so that daylight-saving time and time zone never shift the day.
 * @param {string} ymd
 * @param {number} days may be negative
 * @returns {string} YYYY-MM-DD
 */
export const addDays = (ymd, days) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
