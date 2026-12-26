// german-all: allow legacy names (the previous gateway speaks protocol 9 with German command names and keys)
// Requests to a real previous gateway (protocol 9: German paths, headers and command names), shared by the real-old checks.
import crypto from 'node:crypto';
import { sync } from '../gateway-helpers.mjs';

/** Signed request to the previous gateway (protocol 9: German paths and headers). */
export const oldSync = (I, key, route, opt = {}) => sync(I, key, route, { ...opt, dialect: 9 });

/**
 * Account of the previous gateway through an invitation command; returns the cookie of the logged-in guest.
 * @param {(method: string, route: string, body?: unknown, cookie?: string) => Promise<any>} guest guest request function
 * @param {(kind: string, fields: Record<string, unknown>) => Promise<any>} command command function of the previous gateway
 * @param {string} name
 * @param {number} ext id of the account in the app
 * @returns {Promise<string>}
 */
export async function oldAccount(guest, command, name, ext) {
  const token = crypto.randomBytes(18).toString('base64url');
  const invitation = { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: ext, gueltig_bis: Math.floor(Date.now() / 1000) + 3600 };
  await command('konto_anlegen_einladung', { ...invitation, konto_laeuft_ab_am: null, dauerhaft: 0 });
  return (await guest('POST', `/api/public/einladung/${token}`, { passwort: 'Lila-Pinguin-Tanzt-77!' })).cookie;
}

/** Command of the app to a previous gateway (protocol 9): German path and names of the command wrapper. */
export function oldCommand(id, kind, fields) {
  return { path: '/sync/befehl', body: { befehl_id: id, art: kind, ...fields } };
}

/** Old guest-page names of two wish fields (purpose and wanted-by), for the dialect check against the real previous gateway. */
export const OLD_WISH_FIELDS = { purpose: 'zweck', wantedBy: 'wunsch_bis' };

/** The guest information of the old dialect: German keys on top. @param {Record<string, any>} info @returns {boolean} */
export function hasOldInfoKeys(info) { return Boolean(info['pforte'] && info['erstellt'] && info['hinweis'] && info['pforte']['konto']); }

/** Does the guest information still carry an old top-level key? @param {Record<string, any>} info @returns {boolean} */
export function carriesOldInfoKey(info) { return 'pforte' in info || 'erstellt' in info; }

/** Receipts and payments of the data access of a customer (names of the sales part, still German on the app side). @param {Record<string, any>} body */
export function salesAccess(body) { return { receipts: body['belege'], payments: body['zahlungen'] }; }
