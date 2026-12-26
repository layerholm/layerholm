// States of a wish as guest and app see them, and the rules on who may write or change when (M3, protocol version 2).
// Entry: STATES, GUEST_CHANGEABLE, FINISHED, DONE, stateDisplay, mayGuestWrite. Pure functions without a database.

/** All states the app may set ("partial" exists only as a display: accepted with 0 < done < total). */
export const STATES = ['received', 'query', 'accepted', 'finished', 'ready_for_pickup', 'collected', 'rejected', 'withdrawn'];
/** In these states the guest may still change their wish. */
export const GUEST_CHANGEABLE = ['received', 'query'];
/** Finished states: nothing left to do, cleanup after delete_days. */
export const FINISHED = ['collected', 'rejected', 'withdrawn'];
/** The print is done: there is nothing left to withdraw. */
export const DONE = ['finished', 'ready_for_pickup'];
/** After acceptance the guest may only reply or write on their own once a day (as before in the app). */
export const GUEST_LATER = ['accepted', 'finished', 'ready_for_pickup'];
/** How long ago the last own message must be so that the guest may write on their own after acceptance (seconds). */
export const REWRITE_SEC = 24 * 3600;
/** Milliseconds per second */
const MS_PER_SEC = 1000;
const TEXTS = {
  received: 'Eingegangen', query: 'Rückfrage der Werkstatt', accepted: 'Angenommen', finished: 'Fertig gedruckt', ready_for_pickup: 'Abholbereit',
  collected: 'Abgeholt', rejected: 'Abgelehnt', withdrawn: 'Zurückgezogen',
};

/**
 * State for the display: "partial" if an accepted wish is partly printed; plus the text in everyday language (always with a word).
 * @param {{ state: string, parts_done: number, parts_total: number }} w
 * @returns {{ state: string, state_text: string }}
 */
export function stateDisplay(w) {
  const done = Number(w.parts_done);
  const total = Number(w.parts_total);
  if (w.state === 'accepted' && done > 0 && done < total) return { state: 'partial', state_text: `${done} von ${total} Teilen gedruckt` };
  return { state: w.state, state_text: /** @type {Record<string, string>} */ (TEXTS)[w.state] || 'In Bearbeitung' };
}

/**
 * May the guest write a message now? Received and query: always. After that only as a reply (the last message is from the
 * workshop) or once per 24 hours on their own; in finished states never.
 * @param {string} state
 * @param {{ sender: string, time: number }|null} last last message of the history (or none)
 * @param {number} now seconds
 * @returns {boolean}
 */
export function mayGuestWrite(state, last, now) {
  if (GUEST_CHANGEABLE.includes(state)) return true;
  if (!GUEST_LATER.includes(state)) return false;
  return !last || last.sender !== 'guest' || now - last.time >= REWRITE_SEC;
}

/** Time zone for days, deadlines and appointments: the app's (f11-x3, D8); as long as it reports none, Europe/Berlin. */
export const TIMEZONE_STANDARD = 'Europe/Berlin';
let zone = TIMEZONE_STANDARD;
const ZONE_FORM = /^[A-Za-z][A-Za-z0-9_+-/]{0,63}$/;

/**
 * Is this a time zone name the runtime knows (e.g. Europe/Berlin)?
 * @param {unknown} tz
 * @returns {boolean}
 */
export function timezoneValid(tz) {
  if (typeof tz !== 'string' || !ZONE_FORM.test(tz)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; /* unknown name */ }
}

/**
 * Take over the app's time zone; an invalid name leaves the previous one in place.
 * @param {unknown} tz
 * @returns {string} the time zone that applies now
 */
export function setTimezone(tz) {
  if (timezoneValid(tz)) zone = /** @type {string} */ (tz);
  return zone;
}

/**
 * Calendar day YYYY-MM-DD in the app's time zone (this is how the guest reads "created on" and enters wish dates).
 * @param {number} sec seconds since 1970
 * @returns {string}
 */
export function tagFrom(sec) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(sec * MS_PER_SEC)).map((t) => [t.type, t.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
