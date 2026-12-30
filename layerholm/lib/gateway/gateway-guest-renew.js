// New invitation link for a guest who has not signed up yet (owner decision 15.12.2026, l12d3-5). Belongs to lib/gateway/gateway-guests.js.
// The new link goes the same way as the first one (the page shows it with copy, share, WhatsApp and mail), the old link stops working at once: the gateway
// deactivates every unused link of the guest in the same step that stores the new one (command account_create_invitation with replace).
// Only a guest in the state "invited" qualifies, that is an invitation that was not redeemed, whether its link is still valid or expired: a guest has an
// account from the moment he redeems the link, and the account is the first sign-in (the gateway sets last_login then). A later "never signed in" does not exist.
// A guest whose account ran out is in the state 'expired', which the extend and time-limit actions handle. A cap per guest and per hour keeps a tired admin or a stuck
// script from creating links in bulk (the same fixed-window counter as the reports of the gateway, lib/gateway/gateway-report-throttle.js).
import crypto from 'node:crypto';
import { createReportThrottle } from './gateway-report-throttle.js';
import { TAG_SEC } from './gateway-time.js';

/** At most this many new links per guest and hour */
const PER_GUEST_PER_HOUR = 3;
/** At most this many new links for all guests together per hour */
const ALL_PER_HOUR = 20;
/** Account runtime in days when an old invitation row has none stored */
const ACCOUNT_DAYS_FALLBACK = 30;

/**
 * Check that the guest may get a new link: the state must be "invited"; the caps must not be used up.
 * @param {Record<string, any>} g row of gateway_guests with name
 * @param {(key: string) => { permitted: boolean }} cap
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 * @throws {Error} HttpError 409 or 429
 */
function allowed(g, cap, HttpError) {
  if (g.status === 'deleting') throw new HttpError(409, 'Die Löschung dieses Gasts steht aus. Ein neuer Link hilft nicht mehr');
  if (g.status !== 'invited') {
    throw new HttpError(409, 'Dieser Gast hat sich schon angemeldet. Einen neuen Link gibt es nur, solange die Einladung noch nicht angenommen ist');
  }
  if (!cap(`guest-${g.user_id}`).permitted || !cap('all').permitted) {
    throw new HttpError(429, 'Du hast gerade schon mehrere neue Links erzeugt. Warte eine Stunde oder lösche den Gast und lade ihn neu ein');
  }
}

/**
 * Renewal of invitation links.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, log: (m: string) => void,
 *   getSettings: () => Record<string, any>, linkDays: (value: unknown) => number, nowSec: () => number, displayLine: (g: Record<string, any>, now: number) => Record<string, any>,
 *   guestLine: (id: number) => Record<string, any>|undefined, command: (f: () => Promise<any>) => Promise<any>,
 *   emergency: { assertOpen: () => void }, needGateway: () => any }} deps
 *   linkDays reads and checks the days of the link from the request; needGateway returns the connected gateway or throws; command runs a command at the gateway
 * @returns {{ renew: (id: number, body: Record<string, any>, who: string) => Promise<Record<string, any>> }}
 */
export function createGuestRenewal({ db, HttpError, log, getSettings, linkDays, nowSec, displayLine, guestLine, command, emergency, needGateway }) {
  const perGuest = createReportThrottle({ max: PER_GUEST_PER_HOUR });
  const all = createReportThrottle({ max: ALL_PER_HOUR });
  /** One counter for both caps: the key "all" counts every link, any other key counts one guest. @param {string} key @returns {{ permitted: boolean }} */
  const cap = (key) => (key === 'all' ? all('all') : perGuest(key));
  /**
   * Write the new link into the row of the guest: hash (so that "Pforte neu aufbauen" returns this link, not the old one), validity, account end.
   * @param {Record<string, any>} g
   * @param {string} token
   * @param {{ linkUntil: number, expiry: number|null }} t
   * @returns {void}
   */
  function save(g, token, t) {
    db.prepare('UPDATE gateway_guests SET token_hash = ?, invitation_until = ?, expires_at = ? WHERE user_id = ?')
      .run(crypto.createHash('sha256').update(token).digest('hex'), t.linkUntil, g.permanent ? null : t.expiry, g.user_id);
  }
  return {
    /** New link: the gateway stores it and stops the old one; then the app notes it. The reply has the same shape as a new invitation. */
    async renew(id, body, who) {
      emergency.assertOpen();
      const p = needGateway();
      const g = guestLine(id);
      if (!g) throw new HttpError(404, 'Gast nicht gefunden');
      allowed(g, cap, HttpError);
      const now = nowSec();
      const linkDaysCount = linkDays(body.link_days);
      const accountDays = g.permanent ? null : Number(g.account_days) || ACCOUNT_DAYS_FALLBACK;
      const t = { linkUntil: now + linkDaysCount * TAG_SEC, expiry: accountDays ? now + accountDays * TAG_SEC : null };
      const { token } = await command(() => p.connection.commands.invitation({ name: String(g.name), extId: g.user_id, validUntil: t.linkUntil, accountExpiresAt: t.expiry,
        permanent: Boolean(g.permanent), accountDays, replace: true }));
      save(g, token, t);
      log(`Gast-Zugang: Neuer Einladungslink für Gast ${g.user_id} erzeugt, der alte Link gilt nicht mehr${who ? ` (durch ${who})` : ''}`);
      const base = String(getSettings().gateway_guest_address || '');
      return { guest: displayLine(guestLine(g.user_id) || {}, now), token, path: `/e/${token}`, url: base ? `${base}/e/${token}` : null, guest_address: base,
        link_days: linkDaysCount };
    },
  };
}
