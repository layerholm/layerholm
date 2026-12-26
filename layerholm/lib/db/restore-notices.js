// What a restore does with the state of the messages: table alert_state and the phone queue notify_queue (used by lib/db/trash.js).
// Into this installation (accounts stay): the state as it is now stays, or old webhooks would go out again and reported things would be reported again.
// Into a new installation: what counts as reported comes along, so that not everything is reported at once; nothing that still waits to be sent does.
// Marks that belong to the data (badges, lent slots, open steps of a print) come from the backup in both cases.

/** Keys of what still waits to be sent, and of the pace of sending */
const WAITING = ['hook:', 'resend:', 'pace:', 'dropped:'];
/** SQL condition for keys with one of these beginnings. @param {string[]} beginnings @returns {string} */
const startingWith = (beginnings) => beginnings.map((b) => `key GLOB '${b}*'`).join(' OR ');
/** Everything that says what was reported, what waits, and the check value of the gateway files (lib/gateway/gateway-security.js) */
const SENDING_STATE = `${startingWith(['n:', 'w:', ...WAITING])} OR key = 'gateway_integrity'`;

/**
 * The state of the messages before the restore.
 * @param {import('../core/types.js').Db} db
 * @returns {{ state: any[], queue: any[] }}
 */
export function noticesRead(db) {
  return { state: db.prepare(`SELECT key, value FROM main.alert_state WHERE ${SENDING_STATE} ORDER BY rowid`).all(),
    queue: db.prepare('SELECT id, ts, type, msg FROM main.notify_queue ORDER BY id').all() };
}

/**
 * After the tables of the backup were taken over: drop what of its state must not stay and put the state from before back on top.
 * @param {import('../core/types.js').Db} db
 * @param {ReturnType<typeof noticesRead>} before
 * @param {boolean} sameInstallation false = move into a new installation: the reported marks of the backup stay
 * @returns {void}
 */
export function noticesKeep(db, before, sameInstallation) {
  db.exec(`DELETE FROM main.alert_state WHERE ${sameInstallation ? SENDING_STATE : startingWith(WAITING)}`);
  db.exec('DELETE FROM main.notify_queue');
  const mark = db.prepare('INSERT OR REPLACE INTO main.alert_state (key, value) VALUES (?, ?)');
  for (const r of before.state) mark.run(r.key, r.value);
  const row = db.prepare('INSERT INTO main.notify_queue (id, ts, type, msg) VALUES (?, ?, ?, ?)');
  for (const r of before.queue) row.run(r.id, r.ts, r.type, r.msg);
}
