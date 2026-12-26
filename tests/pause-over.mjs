// The pause between two attempts to send (lib/mail/retry-pace.js) is over: tests move the stored time instead of waiting for minutes.

/** End every pause. @param {any} db database of the app part under test */
export const pauseOver = (db) => db.prepare("UPDATE alert_state SET value = json_set(value, '$.next', 0, '$.hold', 0) WHERE key GLOB 'pace:*'").run();
