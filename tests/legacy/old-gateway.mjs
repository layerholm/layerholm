// german-all: allow legacy names (the previous gateway speaks protocol 9 with German command names and keys)
// Requests to a real previous gateway (protocol 9: German paths, headers and command names), shared by the real-old checks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { sync } from '../gateway-helpers.mjs';
import { keysFromWire9, parseWire9, valuesFromWire9 } from '../../layerholm/shared/sync-names.js';

const WIRE_9 = parseWire9(fs.readFileSync(new URL('../../layerholm/shared/legacy/wire9.tsv', import.meta.url), 'utf8'));
const HEADERS_9 = new Map((WIRE_9.get('header') || []).map(([german, english]) => [english, german]));
const COMMANDS_9 = new Map(WIRE_9.get('command'));
const PATHS_9 = new Map(WIRE_9.get('path'));

/**
 * A request written in the words of protocol 9 as this clone's gateway takes it: English path, command and fields.
 * @param {string} route German or English path
 * @param {any} body JSON body or undefined
 * @returns {{ route: string, body: any }}
 */
export function inProtocol11(route, body) {
  const [path, query] = route.split('?');
  const named = body && typeof body === 'object' && body.kind !== undefined ? { ...body, kind: COMMANDS_9.get(body.kind) ?? body.kind } : body;
 
  return { route: `${PATHS_9.get(path) ?? path}${query ? `?${query.replace('seit=', 'since=')}` : ''}`,
    body: named === undefined ? undefined : valuesFromWire9(keysFromWire9(named)) };
}

/** The headers of a signed request as protocol 9 writes them: German names and the number 9. @param {Record<string, string>} signed @returns {Record<string, string>} */
export function headersOfProtocol9(signed) {
  return Object.fromEntries(Object.entries(signed).map(([name, value]) => [HEADERS_9.get(name.toLowerCase()) ?? name,
    name.toLowerCase() === 'x-gateway-protocol' ? '9' : value]));
}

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

/** Does the guest information still carry an old top-level key? @param {Record<string, any>} info @returns {boolean} */
export function carriesOldInfoKey(info) { return 'pforte' in info || 'erstellt' in info; }

/** Receipts and payments of the data access of a customer (names of the sales part, still German on the app side). @param {Record<string, any>} body */
export function salesAccess(body) { return { receipts: body['belege'], payments: body['zahlungen'] }; }
