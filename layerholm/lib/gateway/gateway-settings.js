// Report deletion periods and texts to the gateway (M7): the gateway cleans up by itself (wishes after "delete_days", internet addresses after "ip_days") and shows
// guests the workshop and privacy contact. Until now the app never sent settings_set. Now it reports the values from Settings > Printing for others
// (gateway_delete_days, gateway_ip_days, gateway_guest_delete, company name, privacy contact) on every change and after every reconciliation with a new gateway.
// Plus access from outside (gateway_external, gateway_protection; Guests page, lib/gateway/gateway-access.js): these two fields are only included
// if the app setting is set.
// If it is empty (existing installation, never chosen), the app sends neither from_outside nor protection and loosens nothing at the gateway.
// The sender remembers the gateway response (what it has set now) for display.
// Entry: createSettingsSend({ db, client, getSettings, log }) → { dispatch, forget, payload, state }.

import { TZ } from '../util/util.js';
import { accessFields } from './gateway-access.js';
import { legalText } from '../billing/legal-texts.js';
import { cutText } from '../../shared/cut-text.js';

export const DELETE_DAYS_DEFAULT = 30;
export const IP_DAYS_DEFAULT = 7;
/** Guest gateway settings stored in settings: deletion periods, deletion queue, automatic rebuild (j11-4: one list for validation and reading) */
export const GATEWAY_SETTINGS = ['gateway_delete_days', 'gateway_ip_days', 'gateway_delete_queue', 'gateway_rebuild_auto'];
const DAYS_MAX = 3650;
// limits of the gateway (gateway/lib/commands.js: NAME_MAX, CONTACT_MAX); a longer text would reject the whole settings_set
const BIZ_NAME_MAX = 60;
const CONTACT_MAX = 200;
const MONTHS_MAX = 600;

/** Whole days from 1 to 3650, otherwise the default. @param {unknown} value @param {number} defaults @returns {number} */
export function days(value, defaults) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= DAYS_MAX ? n : defaults;
}

/** Text without control characters, shortened to the limit of the gateway; empty = do not send. @param {unknown} value @param {number} max @returns {string} */
function text(value, max) {
  return cutText(String(value ?? '').replace(/\p{Cc}/gu, ' ').trim(), max).trim();
}

/**
  * Fields of the settings_set command from the app settings. Plus the switch "guests are also customers" (guest_customers): imprint and privacy policy
  * are only included when "on", as is the duration of the backups in months (backup_months, computed by the server).
  * Older gateways ignore these fields (no new protocol number).
 * @param {Record<string, any>} s settings (gateway settings of the app)
 * @returns {Record<string, string|number|boolean>}
 */
export function payload(s) {
  /** @type {Record<string, string|number|boolean>} */
  const f = {
    delete_days: days(s.gateway_delete_days, DELETE_DAYS_DEFAULT),
    ip_days: Math.min(days(s.gateway_ip_days, IP_DAYS_DEFAULT), IP_DAYS_DEFAULT), // never longer than 7 days, even with an older, larger value
    app_delete: String(s.gateway_guest_delete ?? 1) !== '0',
    timezone: TZ,
  };
  const bizName = text(s.biz_name, BIZ_NAME_MAX), contact = text(s.guest_privacy_contact, CONTACT_MAX);
  if (bizName) f.workshop = bizName;
  if (contact) f.contact = contact;
  const months = Number(s.backup_months);
  if (Number.isInteger(months) && months >= 1) f.backup_months = Math.min(months, MONTHS_MAX);
  // Imprint and privacy policy only if guests are also customers; otherwise the app only reports "off", and the gateway deletes both texts
  const customers = String(s.guest_customers ?? 0) === '1';
  f.guests_are_customers = customers;
  if (customers) {
    f.imprint = legalText(s.guest_imprint);
    f.privacy_policy = legalText(s.guest_privacy_policy);
  }
  return { ...f, ...accessFields(s) };
}

/**
  * Sender of the deletion periods: reports them on change and after a gateway reconciliation.
 * @param {{ db?: import('../core/types.js').Db, client: () => any, getSettings: () => Record<string, any>, log?: (m: string) => void }} deps
 * @returns {{ dispatch: () => Promise<boolean>, forget: () => void, payload: () => Record<string, string|number|boolean>, state: () => { sent: boolean, fields:
 * Record<string, any>, answer: { from_outside: boolean, protection: string }|null, rejected: string } }}
 */
export function createSettingsSend({ client, getSettings, log = () => {} }) {
  /** Fields sent last (JSON); null = send next time. @type {string|null} */
  let sent = null;
  /** What the gateway reported as access from outside on the last send; null = no response yet. @type {{ from_outside: boolean, protection: string }|null} */
  let answer = null;
  /** Reason if the gateway rejected the last fields (empty = accepted). */
  let rejected = '';
  return {
    /** Sends if something has changed; a rejection (400) is reported and only retried after a change. @returns {Promise<boolean>} */
    async dispatch() {
      const f = payload(getSettings());
      const t = JSON.stringify(f);
      if (t === sent) return false;
      try {
        const r = await client().runCommand('settings_set', f);
        const erg = r && r.result;
        if (erg && typeof erg.from_outside === 'boolean') answer = { from_outside: erg.from_outside, protection: String(erg.protection ?? '') };
        rejected = '';
      } catch (e) {
        if (/** @type {any} */ (e).status !== 400) throw e;
        rejected = /** @type {Error} */ (e).message || 'rejected';
        log(`Gast-Pforte: Löschfristen abgelehnt (${/** @type {Error} */ (e).message}). Sie werden erst nach einer Änderung neu gemeldet`);
      }
      sent = t;
      return true;
    },
    /** New gateway: report again next time. */
    forget() { sent = null; answer = null; },
    payload: () => payload(getSettings()),
    state: () => ({ sent: sent !== null && sent === JSON.stringify(payload(getSettings())), fields: payload(getSettings()), answer: answer, rejected }),
  };
}
