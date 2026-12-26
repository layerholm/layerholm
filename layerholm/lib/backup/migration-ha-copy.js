// Migration, Home Assistant copy part (item M): password from the header and the route for the encrypted copy
// that the start could not take over (lib/db/database-start.js stores it as HA_COPY_WAITS).
//   GET  /api/migration/ha-copy { present, encrypted }
//   POST /api/migration/ha-copy { password } – restores the copy and deletes it afterwards
import fs from 'node:fs';
import path from 'node:path';
import { HA_COPY_WAITS } from './ha-backup.js';
import { isEncrypted } from '../auth/encryption.js';
import { PASSWORD_HEADERS, NOT_TAKEN } from '../core/package-names.js';
import { fieldAliasBody } from '../http/field-aliases.js';

const HTTP_NOT_FOUND = 404;
/**
 * Password of an encrypted backup from the header X-Package-Password (the header of earlier versions is still read, see package-files.json),
 * URL-encoded; never in the address, it ends up in logs.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string}
 */
export function passwordOutHead(req) {
  const raw = PASSWORD_HEADERS.map((name) => req.headers[name]).find((value) => value) || '';
  try { return decodeURIComponent(String(raw)); } catch { return ''; } // broken encoding = no password
}
/**
 * Password from a JSON body (if missing: empty = try unencrypted).
 * @param {Record<string, any>} body
 * @returns {string}
 */
export function passwordOutBody(body) { return typeof body.password === 'string' ? body.password : ''; }
/** Password and the confirmation of an unencrypted package from the body of a restore. @param {Record<string, any>} body */
export const restoreOptions = (body) => ({ password: passwordOutBody(body), plaintextConfirmed: body.plaintext_confirmed === true });
/**
 * Route for the deferred copy from the Home Assistant backup.
 * @param {{ DATA_DIR: string, HttpError: import('../core/types.js').HttpErrorClass, send: (res: import('node:http').ServerResponse, status: number, body: any) => void,
 *   userCount: () => number, importer: { importFile: (file: string, opt?: { password?: string }) => Promise<{ tables: number, files: number }> },
 *   afterImport: (result: { tables: number, files: number }) => void, readJson: (req: import('node:http').IncomingMessage) => Promise<any>,
 *   onlyAdmin: (me: any) => never, setupCode: { require: (req: any) => void } }} abh
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, me: any) => Promise<boolean>} true = beantwortet
 */
export function createHaCopyRoute({ DATA_DIR, HttpError, send, userCount, importer, afterImport, readJson, onlyAdmin, setupCode }) {
  const copy = path.join(DATA_DIR, HA_COPY_WAITS);
  return async (req, res, me) => {
    // without an account (fresh installation) anyone may restore, otherwise admins only – as with the import
    if (!(me && me.role === 'admin') && userCount() > 0) onlyAdmin(me);
    if (!(me && me.role === 'admin')) setupCode.require(req); // set-up code (s12d3-3)
    if (req.method === 'GET') { send(res, 200, { present: fs.existsSync(copy), encrypted: isEncrypted(copy) }); return true; }
    if (req.method !== 'POST') return false;
    if (!fs.existsSync(copy)) throw new HttpError(HTTP_NOT_FOUND, 'Keine Kopie aus der Home-Assistant-Sicherung gefunden');
    const body = await readJson(req);
    const result = await importer.importFile(copy, { password: passwordOutBody(body) });
    afterImport(result);
    fs.rmSync(copy, { force: true }); // restored (the "state before" is in backups/)
    // the files came back with the Home Assistant backup itself: of the package note only what is never taken over applies
    send(res, 200, { ok: true, tables: result.tables, files: result.files, users: userCount(), ...receiptsHint({ ...result, packageLeftOut: NOT_TAKEN }) });
    return true;
  };
}

const HTTP_FORBIDDEN = 403, HTTP_NOT_LOGGED_IN = 401, HTTP_TOO_LARGE = 413;
const MAX_JSON_BYTES = 65536; // request body of the NAS and copy routes (credentials and password only)
/**
 * Small helpers of the migration routes: the "admins only" answer and reading a small JSON body.
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ onlyAdmin: (me: any) => never, readJson: (req: import('node:http').IncomingMessage) => Promise<any> }}
 */
export function createMigrationHelpers(HttpError) {
  return {
    /** Answer "admins only" (signed in) or "please sign in". @param {any} me @returns {never} */
    onlyAdmin: (me) => { throw new HttpError(me ? HTTP_FORBIDDEN : HTTP_NOT_LOGGED_IN, me ? 'Nur für Admins' : 'Bitte anmelden'); },
    /** Read a small JSON body (at most 64 KB, old field names for admins only). @param {import('node:http').IncomingMessage} req @returns {Promise<any>} */
    async readJson(req) {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > MAX_JSON_BYTES) throw new HttpError(HTTP_TOO_LARGE, 'Zu groß'); }
      try { return fieldAliasBody(req, raw ? JSON.parse(raw) : {}); } catch { throw new HttpError(400, 'Ungültige Angaben'); }
    },
  };
}
/**
 * Notices for the response: "receipts missing" (purchase receipts without a file, see media package) and "gateway files ignored" (unencrypted package with
 * capsules and the gateway's key: they are not taken over).
 * @param {{ receiptsMissing?: number, gatewayIgnored?: boolean, testNotice?: string, packageLeftOut?: string }} result result of importFile
 * @returns {{ receipts_missing?: number, gateway_files_ignored?: boolean, test_notice?: string, package_note?: string }}
 */
export function receiptsHint(result) {
  return { ...(result.receiptsMissing ? { receipts_missing: result.receiptsMissing } : {}), ...(result.gatewayIgnored ? { gateway_files_ignored: true } : {}),
    ...(result.testNotice ? { test_notice: result.testNotice } : {}), ...(result.packageLeftOut ? { package_note: result.packageLeftOut } : {}) };
}
