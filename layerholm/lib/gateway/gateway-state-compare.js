// What the gateway allows beyond the app's own list (pure functions; runtime in gateway-state-check.js). Only ever "stricter" counts as something to do:
// blocked in the app but not there, a longer term or "permanent" there, an old invitation or reset link still open, a looser access from outside.
// What the gateway handles more strictly than the app stays; it is only named in the rebuild report.
// Everything from the gateway counts as untrusted: stateOut takes only known fields in a fixed form and drops the rest.
// Entry: stateOut(answer), accountDiff(row, account), staleInvitation(row, link, nowSec), looserAccess(choice, access).
import { ACCESS_CHOICE, choiceOfGateway } from './gateway-access.js';

const HASH_FORM = /^[0-9a-f]{64}$/;
const STATUS = ['active', 'blocked'];
/** Strictness of an access level; the higher, the stricter. */
const STRICT = { off: 3, two_factor: 2, strong_password: 1, none: 0 };

/** A time in seconds or "no end". @param {unknown} v @returns {boolean} */
const termOk = (v) => v === null || (Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0);
/** A usable account line. @param {any} a @returns {boolean} */
const accountOk = (a) => !!a && Number.isSafeInteger(a.ext_id) && STATUS.includes(a.status) && termOk(a.expires_at) && (a.permanent === 0 || a.permanent === 1);
/** A usable link line. @param {any} l @returns {boolean} */
const linkOk = (l) => !!l && Number.isSafeInteger(l.ext_id) && typeof l.token_hash === 'string' && HASH_FORM.test(l.token_hash);
/** The usable lines of a list. @param {unknown} list @param {(line: any) => boolean} ok @returns {any[]} */
const usable = (list, ok) => (Array.isArray(list) ? list.filter(ok) : []);

/**
 * The checked state from the answer of the gateway. An older gateway answers with the account list only (no links, no access).
 * @param {any} a
 * @returns {{ accounts: Array<{ ext_id: number, status: string, expires_at: number|null, permanent: number }>,
 *   invitations: Array<{ ext_id: number, token_hash: string }>, resetLinks: Array<{ ext_id: number, token_hash: string }>,
 *   access: { from_outside: boolean, protection: string }|null }}
 */
export function stateOut(a) {
  const access = a?.access;
  return { accounts: usable(a?.accounts, accountOk), invitations: usable(a?.invitations, linkOk), resetLinks: usable(a?.reset_links, linkOk),
    access: access && typeof access.from_outside === 'boolean' && typeof access.protection === 'string' ? access : null };
}

/**
 * Compare the term: what the app has to set, or in which way the gateway is stricter.
 * @param {Record<string, any>} row row of gateway_guests
 * @param {{ expires_at: number|null, permanent: number }} account
 * @returns {{ looser: Array<{ kind: 'limit' }|{ kind: 'term', until: number }>, stricter: string[] }}
 */
function termDiff(row, account) {
  if (row.permanent) return { looser: [], stricter: !account.permanent && account.expires_at !== null ? ['dort befristet'] : [] };
  /** @type {Array<{ kind: 'limit' }|{ kind: 'term', until: number }>} */
  const looser = account.permanent ? [{ kind: 'limit' }] : [];
  const until = row.expires_at === null ? null : Number(row.expires_at);
  const there = account.expires_at;
  if (until !== null && (there === null || there > until)) looser.push({ kind: 'term', until });
  const shorter = !account.permanent && there !== null && (until === null || there < until);
  return { looser, stricter: shorter ? ['mit kürzerer Frist'] : [] };
}

/**
 * Compare one account with the row of the app (status "active" or "blocked").
 * @param {Record<string, any>} row row of gateway_guests
 * @param {{ status: string, expires_at: number|null, permanent: number }} account
 * @returns {{ looser: Array<{ kind: 'block' }|{ kind: 'limit' }|{ kind: 'term', until: number }>, stricter: string[] }}
 */
export function accountDiff(row, account) {
  const term = termDiff(row, account);
  const block = row.status === 'blocked' && account.status !== 'blocked';
  const blockedThere = row.status === 'active' && account.status === 'blocked';
  return { looser: [...(block ? [{ kind: /** @type {const} */ ('block') }] : []), ...term.looser], stricter: [...(blockedThere ? ['dort gesperrt'] : []),...term.stricter] };
}

/**
 * Is an open invitation of the gateway one the app has closed or replaced? Only for a guest the app knows.
 * @param {Record<string, any>} row row of gateway_guests
 * @param {{ token_hash: string }} link
 * @param {number} nowSec
 * @returns {boolean}
 */
export function staleInvitation(row, link, nowSec) {
  if (row.status === 'deleting') return false;
  if (row.status !== 'invited') return true;
  return !!row.token_hash && (row.token_hash !== link.token_hash || Number(row.invitation_until) <= nowSec);
}

/**
 * Is the access from outside looser in the gateway than the app has chosen?
 * @param {'off'|'two_factor'|'strong_password'|null} choice choice of the app; null = never chosen, then the gateway keeps its setting
 * @param {{ from_outside: boolean, protection: string }|null} access
 * @returns {boolean}
 */
export function looserAccess(choice, access) {
  const there = choiceOfGateway(access);
  if (!choice || !there || !ACCESS_CHOICE.includes(choice)) return false;
  return STRICT[choice] > STRICT[there];
}
