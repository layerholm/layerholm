// External access for the guest gateway (page Guests, admin only): guests only in the home network (default) or also from outside, then with two-factor or with a strong password.
// The app stores the choice in gateway_external (0 or 1) and gateway_protection (two_factor or strong_password) and sends it as from_outside and protection
// in the command settings_set (lib/gateway/gateway-settings.js). "none" (no two-factor and no password rule) is not offered by the app.
// The two keys are deliberately not in the list of the general settings: loosening needs a confirmation that only this route asks for.
// Entry point: createGatewayAccess({ db, HttpError, getSettings, settings, log }) → { state, applyChange } (route gateway/access), plus ACCESS_CHOICE, choiceOut(settings),
// accessCheck(body, before, HttpError), accessFields(settings), choiceOfGateway(answer).
import { settingSet } from '../core/setting-save.js';
import { oldNamesOf } from './gateway-legacy.js';

/** The three possibilities, from strict to loose */
export const ACCESS_CHOICE = ['off', 'two_factor', 'strong_password'];
/** Short name for display and log (no secrets, only the level) */
export const ACCESS_NAME = { off: 'nur Heimnetz', two_factor: 'von außen mit Zwei-Faktor', strong_password: 'von außen mit sicherem Passwort' };
/** The higher, the stricter */
const STRICT = { off: 3, two_factor: 2, strong_password: 1 };

/**
 * A level name from a request: the current name, or an old name from the alias table (old pages and scripts), else null.
 * @param {unknown} name
 * @returns {'off'|'two_factor'|'strong_password'|null}
 */
export function choiceName(name) {
  if (typeof name !== 'string') return null;
  const now = ACCESS_CHOICE.find((c) => c === name || oldNamesOf('value', c).includes(name));
  return /** @type {'off'|'two_factor'|'strong_password'|null} */ (now ?? null);
}

/**
 * Chosen access from the settings of the app.
 * @param {Record<string, any>} s settings
 * @returns {'off'|'two_factor'|'strong_password'|null} null = never chosen (the app then sends nothing)
 */
export function choiceOut(s) {
  const v = s.gateway_external;
  if (v === undefined || v === null || v === '') return null;
  if (String(v) !== '1') return 'off';
  return s.gateway_protection === 'strong_password' ? 'strong_password' : 'two_factor';
}

/**
 * Check the input of the page (old level names are accepted). Loosening (off → on, two-factor → strong password) needs confirmed: true. Who never chose stands at "off".
 * @param {any} body { choice, confirmed? }
 * @param {'off'|'two_factor'|'strong_password'|null} so
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ choice: 'off'|'two_factor'|'strong_password', loosens: boolean }}
 */
export function accessCheck(body, so, HttpError) {
  const fresh = choiceName(body && typeof body === 'object' ? body.choice : undefined);
  if (!fresh) throw new HttpError(400, 'Zugang: off, two_factor oder strong_password');
  const loosens = STRICT[fresh] < STRICT[so ?? 'off'];
  if (loosens && body.confirmed !== true) throw new HttpError(400, 'Lockern braucht deine Bestätigung (confirmed: true)');
  return { choice: fresh, loosens };
}

/**
 * Settings that belong to a choice.
 * @param {'off'|'two_factor'|'strong_password'} choice
 * @returns {{ gateway_external: number, gateway_protection: string }}
 */
export const accessSettings = (choice) => ({ gateway_external: choice === 'off' ? 0 : 1, gateway_protection: choice === 'strong_password' ? 'strong_password' : 'two_factor' });

/**
 * Fields for settings_set: only what the app really chose. Empty = send nothing, the gateway keeps its setting.
 * @param {Record<string, any>} s settings
 * @returns {{ from_outside?: boolean, protection?: string }}
 */
export function accessFields(s) {
  const choice = choiceOut(s);
  if (!choice) return {};
  return choice === 'off' ? { from_outside: false, protection: 'two_factor' } : { from_outside: true, protection: choice };
}

/**
 * What the gateway has set now, as a choice (or "none" for an old setting without protection).
 * @param {{ from_outside: boolean, protection: string }|null} answer
 * @returns {'off'|'two_factor'|'strong_password'|'none'|null}
 */
export function choiceOfGateway(answer) {
  if (!answer) return null;
  if (!answer.from_outside) return 'off';
  return answer.protection === 'strong_password' || answer.protection === 'none' ? answer.protection : 'two_factor';
}

/**
 * External access for the page Guests: read the state and change it.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {() => Record<string, any>} deps.getSettings settings of the app (straight from the table)
 * @param {() => ReturnType<typeof import('./gateway-settings.js').createSettingsSend>|null} deps.settings sender of the settings to the gateway
 * @param {(m: string) => void} deps.log
 * @returns {{ state: () => Record<string, any>, applyChange: (body: any, who: string) => Promise<Record<string, any>> }}
 */
export function createGatewayAccess({ db, HttpError, getSettings, settings: settings, log }) {
  /** false = the last attempt to send the access to the gateway failed (gateway not reachable) */
  let reachable = true;
  /** Choice of the app, what the gateway reported last and whether both match. @returns {Record<string, any>} */
  function state() {
    const choice = choiceOut(getSettings());
    const st = settings()?.state();
    const gateway = choiceOfGateway(st ? st.answer : null);
    const rejected = st ? st.rejected : '';
    const adopted = choice !== null && gateway === choice;
    const hint = choice === null ? 'Du hast noch nichts gewählt. Solange das so bleibt, nimmt der Gast-Zugang Gäste nur aus deinem Heimnetz an '
      + '(außer jemand hat es dort anders eingestellt).'
      : rejected ? `Der Gast-Zugang hat die Einstellung abgelehnt: ${rejected}`
      : adopted ? ''
      : reachable ? 'Der Gast-Zugang hat die Einstellung noch nicht bestätigt.'
      : 'Gast-Zugang nicht erreichbar, die Einstellung wird beim nächsten Abgleich gesendet.';
    return { choice, gateway, adopted, rejected, hint };
  }
  /**
   * Check (loosening needs confirmation), save, log and send to the gateway. If it is not reachable, the choice stays saved
   * and goes out at the next reconciliation.
   * @param {any} body { choice, confirmed? }
   * @param {string} who name of the admin (only for the log)
   * @returns {Promise<Record<string, any>>}
   */
  async function change(body, who) {
    const so = choiceOut(getSettings());
    const { choice } = accessCheck(body, so, HttpError);
    for (const [k, v] of Object.entries(accessSettings(choice))) settingSet(db, k, v);
    log(`Gast-Zugang: Zugang von außen geändert von „${ACCESS_NAME[so ?? 'off']}“ auf „${ACCESS_NAME[choice]}“${who ? ` (durch ${who})` : ''}`);
    reachable = true;
    try { await settings()?.dispatch(); } catch { reachable = false; /* gateway off or gone: the next reconciliation sends again */ }
    return state();
  }
  return { state, applyChange: change };
}
