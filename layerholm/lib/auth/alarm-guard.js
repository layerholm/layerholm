// While a smoke alarm runs nothing gets switched on or started by itself. A person signed in to the app is asked and may go ahead;
// bot, API key (Home Assistant, scripts) and everything without a person are refused. Switching off is never guarded.

/** The question to a person in the app */
const QUESTION = 'Der Rauchmelder meldet Alarm. Trotzdem einschalten?';
/** Why bot and interface get a no */
const REFUSED = 'Der Rauchmelder meldet Alarm. Bis er vorbei ist, geht Einschalten und Starten nur von Hand in der App.';

/**
 * Builds the check every way of switching on or starting goes through.
 * @param {{ locked: () => boolean, HttpError: import('../core/types.js').HttpErrorClass }} deps
 * @returns {(user?: { api?: boolean }|null, body?: { despite_alarm?: unknown }) => void} throws while an alarm runs;
 *   without a user: nobody who could be asked
 */
export function createAlarmGuard({ locked, HttpError }) {
  return (user, body) => {
    if (!locked()) return;
    const byHand = !!user && !user.api;
    if (byHand && body?.despite_alarm === true) return;
    throw Object.assign(new HttpError(409, byHand ? QUESTION : REFUSED), { alarm: byHand });
  };
}
