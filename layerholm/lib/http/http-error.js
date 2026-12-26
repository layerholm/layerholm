// Error with HTTP status: modules throw it, server.js sends status and message to the app (for 500 only a generic text).

/** Error with HTTP status; the message goes to the app as is (except for 500). */
export class HttpError extends Error {
  /**
   * Error with HTTP status - routes answer with it instead of 500.
   * @param {number} status HTTP status, e.g. 400 or 404
   * @param {string} message message for the app
   */
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * The value must exist, otherwise 404 with the message - instead of "fetch, then if (!x) throw ..." at every place (concept 01.12., stage 3).
 * @template T
 * @param {T} value e.g. the loaded row
 * @param {string} message e.g. the "role not found" text
 * @returns {NonNullable<T>}
 * @throws {HttpError} 404 if the value is missing
 */
export function mustExist(value, message) {
  if (!value) throw new HttpError(404, message);
  return /** @type {NonNullable<T>} */ (value);
}

/**
 * The statement must have changed a row, otherwise 404: a delete or update on an unknown id must not report success.
 * @param {{ changes: number|bigint }} result result of run()
 * @param {string} message
 * @returns {void}
 * @throws {HttpError} 404 if nothing changed
 */
export function mustChange(result, message) {
  if (!Number(result.changes)) throw new HttpError(404, message);
}

/**
 * The row with this number must exist, otherwise 404 (for the lists below a parent, which would be empty for an unknown one).
 * @param {import('../core/types.js').Db} db
 * @param {'projects'|'invoices'} table
 * @param {number} id
 * @param {string} message
 * @returns {void}
 * @throws {HttpError} 404 if unknown
 */
export function mustHaveRow(db, table, id, message) {
  mustExist(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id), message);
}

/** Message for when the service may not write to a folder (systemd ReadWritePaths) */
export const READ_ONLY = 'Der Ordner ist für den Dienst schreibgeschützt. '
  + 'Den Ordner in der Dienstdatei unter ReadWritePaths eintragen (systemctl edit layerholm) und den Dienst neu starten. Einzelheiten stehen in der Anleitung.';

/**
 * Turn the system error EROFS (folder read-only for the service) into an understandable error without a path (bk3-C); everything else stays as it is.
 * The raw message with the path appears only in the server log.
 * @template {any} T
 * @param {T} e
 * @returns {T|Error}
 */
export function writeProtectError(e) {
  if (!e || typeof e !== 'object' || /** @type {any} */ (e).code !== 'EROFS') return e;
  console.error('Schreibzugriff verweigert (EROFS):', /** @type {any} */ (e).message);
  return Object.assign(new Error(READ_ONLY), { code: 'EROFS' });
}
