// Fakes for tests of the HTTP parts (lib/http/): response, request and the modules of the request chain. No assertions, no network.
import { EventEmitter } from 'node:events';

/** Response fake: collects status, headers and body. */
export class FakeRes extends EventEmitter {
  code = 0;
  statusCode = 200;
  body = '';
  writableEnded = false;
  /** @type {Record<string, any>} */
  headers = {};

  /**
   * Set a header.
   * @param {string} k Name
   * @param {any} v value
   * @returns {void}
   */
  setHeader(k, v) {
    this.headers[k.toLowerCase()] = v;
  }

  /**
   * Read a header.
   * @param {string} k Name
   * @returns {any}
   */
  getHeader(k) {
    return this.headers[k.toLowerCase()];
  }

  /**
   * Set status and headers.
   * @param {number} code status
   * @param {any} [h] headers
   * @returns {this}
   */
  writeHead(code, h) {
    this.code = code;
    this.statusCode = code;
    for (const [k, v] of Object.entries(h && typeof h === 'object' ? h : {})) this.headers[k.toLowerCase()] = v;
    return this;
  }

  /**
   * End the response.
   * @param {any} [b] body
   * @returns {this}
   */
  end(b) {
    this.body = String(b || '');
    this.writableEnded = true;
    this.emit('finish');
    return this;
  }
}

/**
 * Create a response dummy.
 * @returns {any}
 */
export function fakeRes() {
  return new FakeRes();
}

/**
 * Request fake with headers and address.
 * @param {Record<string, string>} headers
 * @param {string} [ip]
 * @returns {any}
 */
export function fakeReq(headers, ip = '192.168.1.5') {
  return { headers, socket: { remoteAddress: ip } };
}

/**
 * Function that returns a fixed value.
 * @param {any} value
 * @returns {() => any}
 */
function fixed(value) {
  return () => value;
}

/**
 * Asynchronous function that records its call in `calls` and returns a fixed value.
 * @param {string[]} calls order of the calls
 * @param {string|null} name name in the log (null = do not record)
 * @param {any} value return value
 * @returns {() => Promise<any>}
 */
function noting(calls, name, value = false) {
  return async () => {
    if (name) calls.push(name);
    return value;
  };
}

/**
 * Synchronous function that records its call in `calls` and returns a fixed value.
 * @param {string[]} calls order of the calls
 * @param {string} name name in the log
 * @param {any} value return value
 * @returns {() => any}
 */
function notingSync(calls, name, value) {
  return () => {
    calls.push(name);
    return value;
  };
}

/**
 * Fakes for createApiChain; `calls` collects the order of the steps.
 * @param {{ me?: any, allowed?: boolean, userCount?: number }} [o] logged-in user, permissions, number of accounts
 * @returns {{ calls: string[], deps: any }}
 */
export function chainDeps(o = {}) {
  /** @type {string[]} */
  const calls = [];
  /**
   * Module fake that records its call and is not responsible.
   * @param {string} name
   * @returns {{ handle: () => Promise<any> }}
   */
  function area(name) {
    return { handle: noting(calls, name) };
  }
  const deps = {
    core: { apiEntry: { apiUser: fixed(null), handle: noting(calls, null) }, metrics: { handleApi: fixed(false) }, logEvent: fixed(undefined),
      stockWorkshop: area('stock-workshop'), handle: noting(calls, 'core') },
    auth: { userOf: notingSync(calls, 'auth.userOf', o.me ?? null), handle: noting(calls, null), userCount: fixed(o.userCount ?? 1),
      allowed: notingSync(calls, 'allowed', o.allowed ?? true) },
    ai: area('ai'), migration: area('migration'), demo: area('demo'), gatewayRebuild: area('gateway'), gatewayGuests: area('gateway'), gatewayPickup: area('gateway'),
    gatewayCatalog: area('gateway'), uiSetting: notingSync(calls, 'feature-lock', null), handleTrash: fixed(false), handleSpoolBulk: fixed(undefined),
    rejectBlockedDeletes: fixed(undefined), handleShopGroup: noting(calls, null), handleTable: noting(calls, 'table', true),
    handlePurchaseRoutes: noting(calls, null), handleIncoming: noting(calls, null), handleInfoRoutes: fixed(false),
    assistants: { api: fixed(false), tidy: fixed(undefined), handles: fixed(false) },
  };
  return { calls, deps };
}

/** Request with body: records the time limits that bodyIdle sets. */
export class FakeBodyReq extends EventEmitter {
  complete = true;
  socket = { bytesRead: 0 };
  /** @type {number[]} */
  timeouts = [];

  /**
   * Create a request with these headers.
   * @param {Record<string, string>} headers headers of the request
   */
  constructor(headers) {
    super();
    this.headers = headers;
  }

  /**
   * Remember the time limit (like http.IncomingMessage.setTimeout).
   * @param {number} ms
   * @returns {this}
   */
  setTimeout(ms) {
    this.timeouts.push(ms);
    return this;
  }

  /**
   * Abort the connection (the dummy does nothing).
   * @returns {void}
   */
  destroy() {}
}

/** Error with HTTP status, as the modules under test get it handed in. */
export class HttpError extends Error {
  /**
   * Keep status and message.
   * @param {number} status HTTP status
   * @param {string} message message
   */
  constructor(status, message) { super(message); this.status = status; }
}
