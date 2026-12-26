// Calendar day and hour in the app's display time zone (TZ_DISPLAY, default Europe/Berlin), the way the app's today() and the
// 03:00 start rule of the backups read them. Tests use this instead of `new Date().toISOString().slice(0, 10)` (the UTC day)
// or the process zone (getFullYear/getHours): a test process on UTC (Docker, Linux CI) would see another day and hour than the
// server, which rules in the display zone. Between 23:00 and 24:00 UTC that is the next day (and hour 0 to 2).
const ZONE = process.env.TZ_DISPLAY || 'Europe/Berlin';
const DAY_FORMAT = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const HOUR_FORMAT = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' });

/**
 * Calendar day in the display zone, optionally shifted by whole days.
 * @param {number} [days] days to add (negative = past)
 * @returns {string} YYYY-MM-DD
 */
export function localDay(days = 0) {
  const [y, m, d] = DAY_FORMAT.format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10); // calendar arithmetic, no daylight-saving drift
}

/**
 * Hour (0 to 23) in the display zone, now.
 * @returns {number} hour
 */
export function localHour() {
  return Number(HOUR_FORMAT.format(new Date()));
}
