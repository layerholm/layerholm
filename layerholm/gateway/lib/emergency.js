// Emergency lock of the gateway (data breach): the owner locks the gateway with a button in the app. The lock holds until they lift it in the app again.
// Command emergency_lock { on: true|false }. On: all guest sessions end, unused invitations become invalid, "outside access" is switched off. As long as
// the lock is set, the gateway shows guests only "Temporarily closed", also on the home network (lib/guest-api.js). Off: only the lock goes; "outside access" and
// the invitations stay as they are (the owner chooses them anew). The state is in the table settings and survives every restart.
// Entry point: emergencyLocked(db), emergencyCommands(db) → { emergency_lock } (hooked into lib/commands.js).
import { setting, setSetting } from './helpers.js';
import { RequestError } from './sync.js';
import { resetLinksEndAll } from './reset-links.js';

const KEY = 'emergency_lock';

/**
 * Is the emergency lock set?
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean}
 */
export function emergencyLocked(db) {
  return setting(db, KEY, '0') === '1';
}

/**
 * Commands of the emergency lock (they run inside the transaction of the command handler).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{ emergency_lock: (b: any) => { on: boolean, sessions: number, invitations: number } }}
 */
export function emergencyCommands(db) {
  return {
    /** Set or lift the lock; when setting, end sessions, invalidate open invitations, switch off outside access. */
    emergency_lock(b) {
      if (typeof b.on !== 'boolean') throw new RequestError(400, 'Feld on ungültig (true oder false).');
      if (!b.on) {
        setSetting(db, KEY, '0');
        return { on: false, sessions: 0, invitations: 0 };
      }
      setSetting(db, KEY, '1');
      setSetting(db, 'from_outside', '0');
      const sessions = Number(db.prepare('DELETE FROM sessions').run().changes);
      const invitations = Number(db.prepare('UPDATE invitations SET active = 0 WHERE used_at IS NULL AND active = 1').run().changes);
      resetLinksEndAll(db); // open reset links end like the open invitations
      return { on: true, sessions, invitations };
    },
  };
}
