// Emergency button "lock the gateway" (data breach, Guests page, admin only): effect in the gateway: all guest sessions end, open invitations become invalid,
// outside access is set to "off", and guests see only the "temporarily closed" page, also on the home network (command emergency_lock, gateway/lib/emergency.js).
// "Unlock" only takes the lock back. Afterwards the admin chooses outside access and invitations again (the app restores none of it by itself).
// The admin's wish is stored in the settings (gateway_emergency 1 or 0, gateway_emergency_open 1 while an unlock has not yet reached the gateway) and
// survives every restart of the app. The gateway reports its state in every reply (emergency); if it differs (gateway rebuilt, was unreachable), the app sends
// the command again after the next poll. If the gateway reports a lock the app does not know, the app adopts it (never opens by itself).
// Entry: createGatewayEmergency({ db, HttpError, featOn, settings, gateway, log }) → { state, lock, release, assertOpen, catchUp, route }.
import { settingDelete, settingSet } from '../core/setting-save.js';
import { accessSettings } from './gateway-access.js';
import { resetWithdrawAll } from './gateway-guest-reset.js';

const AN = 'gateway_emergency';
const OPEN = 'gateway_emergency_open';
const SINCE = 'gateway_emergency_since';
const MS_PER_SEC = 1000;

/**
 * State of the lock for the Guests page.
 * @typedef {{ locked: boolean, unlock_pending: boolean, gateway: boolean|null, since: string|null, confirmed: boolean, hint: string }} EmergencyState
 */

/**
 * Read a setting of the app (JSON in the table settings).
 * @param {import('../core/types.js').Db} db
 * @param {string} key
 * @returns {unknown} undefined if it does not exist
 */
function read(db, key) {
  try {
    const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return z ? JSON.parse(String(z.value)) : undefined;
  } catch { return undefined; /* unreadable value or missing table: counts as never set */ }
}

/**
 * Emergency lock of the app.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, featOn: (k: string) => boolean,
 *   settings: () => ({ dispatch: () => Promise<unknown> }|null),
 *   gateway: () => ({ connection: { client: { runCommand: (kind: string, fields?: object) => Promise<any> } }, status: () => Record<string, any> }|null),
 *   log?: (m: string) => void }} deps settings: sender of the settings (sends "outside: off" after locking)
 * @returns {{ state: () => EmergencyState, lock: (who: string) => Promise<EmergencyState>, release: (who: string) => Promise<EmergencyState>, catchUp: () => Promise<void>,
 *   assertOpen: () => void, route: (m: string, body: any, who: string) => Promise<EmergencyState> }}
 */
export function createGatewayEmergency({ db, HttpError, featOn, settings: settings, gateway, log = () => {} }) {
  /** The running, connected gateway or null. */
  const reachable = () => {
    const p = featOn('guest_gateway') ? gateway() : null;
    return p && p.status().connected ? p : null;
  };
  /** Does the admin want the lock? undefined = never used. */
  const wanted = () => { const v = read(db, AN); return v === undefined ? undefined : Number(v) === 1; };
  /** Is an unlock waiting for the gateway? */
  const isOpen = () => Number(read(db, OPEN)) === 1;
  /** State of the lock in the gateway according to the last reply; null = unknown. */
  const inGateway = () => {
    const p = featOn('guest_gateway') ? gateway() : null;
    const n = p ? p.status().emergency : null;
    return typeof n === 'boolean' ? n : null;
  };
  /** Command to the gateway; true if it accepted it. */
  const send = async (/** @type {boolean} */ an) => {
    const p = reachable();
    if (!p) return false;
    try { await p.connection.client.runCommand('emergency_lock', { on: an }); } catch { return false; /* not accepted: the app sends again on the next poll */ }
    return true;
  };
  /** State of the lock: wish of the app, report of the gateway, hint on a mismatch. @returns {EmergencyState} */
  const state = () => {
    const an = wanted() === true, pf = inGateway(), waits = isOpen();
    const since = typeof read(db, SINCE) === 'string' ? String(read(db, SINCE)) : null;
    const confirmed = an ? pf === true : !waits && pf !== true;
    const hint = an && pf !== true ? 'Der Gast-Zugang hat die Sperre noch nicht bestätigt. Die App sendet sie bei jedem Abholen erneut.'
      : !an && waits ? 'Der Gast-Zugang hat das Aufheben noch nicht bestätigt. Die App sendet es bei jedem Abholen erneut.'
      : !an && pf === true ? 'Der Gast-Zugang meldet noch die Sperre. Die Anzeige aktualisiert sich beim nächsten Abholen.' : '';
    return { locked: an, unlock_pending: waits, gateway: pf, since, confirmed, hint };
  };
  /** End the sessions of the app's guests (shadow accounts) and mark open invitations as expired. */
  const appPage = () => {
    db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM gateway_guests)').run();
    const now = Math.floor(Date.now() / MS_PER_SEC);
    db.prepare("UPDATE gateway_guests SET invitation_until = ? WHERE status = 'invited' AND invitation_until > ?").run(now, now);
    resetWithdrawAll(db); // open reset links end like the open invitations
  };
  /** With the feature switch off there is nothing to lock. */
  const needFunction = () => {
    if (!featOn('guest_gateway')) throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
  };
  /** Lock: first record it in the app, then send it to the gateway; if it does not answer, the app sends again on the next poll. */
  const lock = async (/** @type {string} */ who) => {
    needFunction();
    settingSet(db, AN, 1);
    settingSet(db, SINCE, new Date().toISOString());
    settingDelete(db, OPEN);
    for (const [k, v] of Object.entries(accessSettings('off'))) settingSet(db, k, v);
    appPage();
    const ok = await send(true);
    try { await settings()?.dispatch(); } catch { /* on the next sync */ }
    const later = ok ? '' : '; der Gast-Zugang hat noch nicht geantwortet, die App sendet die Sperre erneut';
    log(`Gast-Zugang: Notfall-Sperre gesetzt${who ? ` (durch ${who})` : ''}. Zugang von außen steht auf „aus“${later}`);
    return state();
  };
  /** Unlock: only takes the lock back. */
  const undo = async (/** @type {string} */ who) => {
    needFunction();
    settingSet(db, AN, 0);
    settingSet(db, OPEN, 1);
    const ok = await send(false);
    if (ok) settingDelete(db, OPEN);
    const later = ok ? '' : '; der Gast-Zugang hat noch nicht geantwortet, die App sendet es erneut';
    log(`Gast-Zugang: Notfall-Sperre aufgehoben${who ? ` (durch ${who})` : ''}. Zugang von außen und Einladungen wählst du neu${later}`);
    return state();
  };
  return {
    state, lock, release: undo,
    /** Inviting is not possible while the lock is wanted (the gateway is closed). */
    assertOpen() {
      if (wanted() === true) throw new HttpError(409, 'Der Gast-Zugang ist gesperrt. Hebe die Sperre auf, bevor du jemanden einlädst.');
    },
    /** After every poll: send the lock again if the gateway does not report locked; send the unlock again while it is open; adopt a foreign lock. */
    async catchUp() {
      const pf = inGateway();
      if (pf === null) return;
      if (wanted() === undefined && pf) { // locked in the gateway, the app knows no lock (new app database): adopt it, never open by itself
        settingSet(db, AN, 1);
        log('Gast-Zugang: Er meldet eine Notfall-Sperre, die diese App nicht kennt. Die App übernimmt sie; heben kannst du sie auf der Seite Gäste auf');
        return;
      }
      if (wanted() === true && !pf) await send(true);
      else if (wanted() === false && isOpen() && await send(false)) settingDelete(db, OPEN);
    },
    /** Route gateway/emergency: GET returns the state, POST { locked, confirmed } locks or unlocks; both need the confirmation. */
    async route(m, body, who) {
      if (m === 'GET') return state();
      if (body?.confirmed !== true || typeof body.locked !== 'boolean') throw new HttpError(400, 'Notfall-Sperre braucht { locked: true|false, confirmed: true }');
      return body.locked ? lock(who) : undo(who);
    },
  };
}
