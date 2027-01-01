// Shared JSDoc types for server.js and lib/**: a pure type file, contains no executable code.
// Use: /** @param {import('./types.js').Db} db */  (from server.js: import('../lib/core/types.js').Db)
// Checked with tools/type-check.mjs (tsc with checkJs); the file is not needed at runtime.

/**
 * Error object with HTTP status (class HttpError in server.js); auth = login required (lib/auth/auth.js).
 * @typedef {Error & { status: number, auth?: boolean, code?: string }} HttpErrorObj
 */
/**
 * The class HttpError from server.js, as the modules get it through their dependencies.
 * @typedef {new (status: number, message: string) => HttpErrorObj} HttpErrorClass
 */

/**
 * Record from SQLite. Which columns and kinds of values occur depends on the query,
 * so deliberately arbitrary (node:sqlite returns null | number | bigint | string | Uint8Array).
 * @typedef {Record<string, any>} DbRow
 */
/** @typedef {import('node:sqlite').SQLInputValue} DbValue a value that may be bound to an SQL placeholder */
/**
 * Prepared statement; like StatementSync, but rows as DbRow.
 * @typedef {Omit<import('node:sqlite').StatementSync, 'get' | 'all' | 'iterate'> & {
 *   get: { (...values: DbValue[]): DbRow | undefined, (named: Record<string, DbValue>, ...values: DbValue[]): DbRow | undefined },
 *   all: { (...values: DbValue[]): DbRow[], (named: Record<string, DbValue>, ...values: DbValue[]): DbRow[] },
 *   iterate: { (...values: DbValue[]): IterableIterator<DbRow>, (named: Record<string, DbValue>, ...values: DbValue[]): IterableIterator<DbRow> },
 * }} DbStatement
 */
/**
 * Database of the app (DatabaseSync from node:sqlite), rows as DbRow.
 * @typedef {Omit<import('node:sqlite').DatabaseSync, 'prepare'> & { prepare: (sql: string, options?: import('node:sqlite').PrepareOptions) => DbStatement }} Db
 */

/** @typedef {import('node:http').IncomingMessage & { me?: AppUser | null, isExternal?: boolean, internal?: boolean }} AppRequest Request with signed-in user */
/** @typedef {{ name: string, role: string, api?: boolean, id?: number, areas?: Record<string, boolean> | null }} AppUser signed-in user or API key (lib/auth/auth.js) */
/** @typedef {import('node:http').ServerResponse & { staticPage?: boolean }} AppResponse Response (staticPage = page without scripts) */

/** @typedef {(res: import('node:http').ServerResponse, status: number, data?: any) => any} SendFn send a JSON response (lib/http/http-answer.js send) */
/** @typedef {(req: import('node:http').IncomingMessage) => Promise<any>} ReadBodyFn read the JSON body (lib/http/http-answer.js readBody); content comes from the caller,
 * therefore arbitrary */
/** @typedef {(table: string, id: number) => DbRow | undefined} GetRowFn Record by table and ID */
/** @typedef {<T>(fn: () => T) => T} TransactionFn Work in a transaction (server.js transaction) */
/** @typedef {() => Record<string, any>} GetSettingsFn all settings (values differ by key) */
/** @typedef {(featureKey: string) => boolean} FeatOnFn is the feature switched on? */
/** @typedef {() => string} TodayFn today's date as YYYY-MM-DD */
/** @typedef {{ ok?: boolean, description?: string, error_code?: number, result?: any }} TelegramAnswer Response of the bot interface (result differs by method) */
/**
 * State of a Home Assistant entity (GET /api/states/…); attributes depend on the entity.
 * @typedef {{ entity_id: string, state: string, attributes?: Record<string, any>, last_changed?: string }} HaEntityState
 */
/** @typedef {Record<string, any>} JsonBody JSON body of a request (readBody); content comes from the browser, therefore arbitrary, the handler checks the fields */
/**
 * An API request as the area handlers get it (handle() in lib/http/routes-table.js).
 * @typedef {object} ApiRoute
 * @property {AppRequest} req
 * @property {AppResponse} res
 * @property {string[]} parts path parts after /api/
 * @property {URL} url
 * @property {string} method HTTP method
 * @property {string} [resource] first path part (area)
 * @property {string} [action] second path part
 * @property {string} [sub] third path part
 * @property {number|null} numericId second path part as a number (otherwise null)
 */
/** @typedef {(route: ApiRoute) => boolean | Promise<boolean>} RouteFn Area handler: true = answered, false = not responsible */
/** @typedef {Record<string, Record<string, RouteFn>>} RouteTable table 'action → { method → handler }' (routeHandler in lib/http/routes-helper.js) */
/**
 * Access to a target outside the container (lib/backup/network-target.js): share '\\server\freigabe\ordner' or absolute folder.
 * Contains the password, use only in the server, never give to the browser.
 * @typedef {{ target: string, user: string, pass: string, domain: string }} NetworkAccess
 */

export {};
