// Public pages without sign-in: order status for customers (/a/<key>, data /api/public/order/...), old wish link
// /w/... (404), license and notice texts and QR code redirect (/R/7, /S/...). Invitations for guests now exist only in the
// guest gateway (M9): /e/... and the public invitation API are no longer known to the app. Entry point: createPublicPages({ ... }) -> { sendPublicPages,
// sendLegalText }, redirectQrCode.
// Created in server.js (after core and auth); handleRequest there decides when which page is served.
import fs from 'node:fs';
import path from 'node:path';
import { send, sendSimplePage, readBody } from './http-answer.js';
import { parseQrLink } from '../util/qr-link.js';
import { createKeyThrottle } from './key-throttle.js';
import { HttpError } from './http-error.js';
import { clientIp } from '../auth/outside.js';

/** Old addresses of the two legal text pages -> new (lib/http/legacy/static-names.json); they stay valid for good */
const OLD_PAGES = JSON.parse(fs.readFileSync(new URL('./legacy/static-names.json', import.meta.url), 'utf8')).pages;

/** @typedef {import('../core/types.js').AppRequest} AppRequest Request */
/** @typedef {import('./http-answer.js').AppResponse} AppResponse Response */

/** Address of a legal text -> file next to server.js */
/** @type {Record<string, string>} address → file next to server.js */
const LEGAL_FILES = { '/license': 'LICENSE', '/notice': 'NOTICE', '/third-party': 'THIRD-PARTY.md' };

// QR codes: /R7 or /R/7 = lid 7, /S/... = roll, /T/... = variety, /D/... = print, /F/1-01 = shelf compartment, /G2 = printer -> redirect into the app
/** @type {Record<string, (value: string) => string>} */
const QR_TARGETS = {
  R: (value) => `/#lid?no=${value}`,
  S: (value) => `/#spool?id=${value}`,
  T: (value) => `/#variety?id=${value}`,
  D: (value) => `/#prints?id=${value}`,
  F: (value) => `/#compartment?code=${value}`,
  G: (value) => `/#printer?t=live&at=device&p=${value}`,
};
const QR_PATH_START_RE = /^\/[RFSTDG][/\d]/i; // only paths that start like this can be a QR link
const PUBLIC_ORDER_API_RE = /^\/api\/public\/order\/([\w-]{20,40})$/;
const PUBLIC_ANSWER_API_RE = /^\/api\/public\/order\/([\w-]{20,40})\/answer$/;
const PUBLIC_ORDER_PAGE_RE = /^\/a\/[\w-]{20,40}\/?$/;
// The former wish link without an account (/w/<key>) and the app's invitation link (/e/<key>) are switched off: 404 instead of the app.
const OLD_WISH_PAGE_RE = /^\/[we]\/[^/]+\/?$/;
/**
 * Redirect a QR code address (/R/7, /S/...) to the matching page of the app.
 * @param {AppResponse} res Response
 * @param {URL} url Address
 * @returns {boolean} true if redirected
 */
export function redirectQrCode(res, url) {
  const link = QR_PATH_START_RE.test(url.pathname) ? parseQrLink(url.pathname) : null;
  if (!link) return false;
  res.writeHead(302, { Location: QR_TARGETS[link.kind](encodeURIComponent(link.value)), 'Cache-Control': 'no-store' });
  res.end();
  return true;
}

/**
 * Create public pages.
 * @param {object} deps
 * @param {import('../core/core.js').CoreApi} deps.core Core (order status)
 * @param {(req: AppRequest, res: AppResponse, pathname: string) => any} deps.serveStatic serve order.html (static.js)
 * @param {string} deps.APP_DIR Program folder (LICENSE, NOTICE and the third-party notices file)
 * @returns {{ sendPublicPages: (req: AppRequest, res: AppResponse, url: URL) => Promise<boolean>,
 *   sendLegalText: (res: AppResponse, url: URL) => boolean }}
 */
export function createPublicPages({ core, serveStatic, APP_DIR }) {
  // the only write without sign-in here: refused answers count per address, as wrong keys do
  const throttle = createKeyThrottle(HttpError, 'Antworten');

  /**
   * POST /api/public/order/<key>/answer: accept or decline the released offer. JSON only, so no foreign page can send a form.
   * @param {AppRequest} req Request
   * @param {AppResponse} res Response
   * @param {string} token key
   * @returns {Promise<void>}
   */
  async function sendAnswer(req, res, token) {
    const address = clientIp(req);
    res.setHeader('Cache-Control', 'no-store');
    throttle.check(address);
    try {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Nur JSON');
      const order = core.publicAnswer(token, await readBody(req));
      if (!order) throw new HttpError(404, 'Link ungültig oder abgelaufen');
      send(res, 200, order);
    } catch (e) {
      throttle.failedAttempt(address);
      throw e;
    }
  }
  /**
   * Guest link for customers (feature "guest_link"): order status without sign-in, only name/status/due date/progress.
   * @param {AppRequest} req Request
   * @param {AppResponse} res Response
   * @param {URL} url Address
   * @returns {boolean} true if the request was answered
   */
  function sendPublicOrder(req, res, url) {
    const match = url.pathname.match(PUBLIC_ORDER_API_RE);
    if (!match || req.method !== 'GET') return false;
    const order = core.publicOrder(match[1]);
    res.setHeader('Cache-Control', 'no-store');
    if (order) send(res, 200, order);
    else send(res, 404, { error: 'Link ungültig oder abgelaufen' });
    return true;
  }

  /**
   * License, legal notice and notices about third-party content (located next to server.js).
   * @param {AppResponse} res Response
   * @param {URL} url Address
   * @returns {boolean} true if the request was answered
   */
  function sendLegalText(res, url) {
    const page = Object.hasOwn(OLD_PAGES, url.pathname) ? OLD_PAGES[url.pathname] : url.pathname;
    if (!Object.hasOwn(LEGAL_FILES, page)) return false;
    const file = path.join(APP_DIR, LEGAL_FILES[page]);
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return true; }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(file));
    return true;
  }

  /**
   * Public pages without sign-in: order status (/a/...); the old wish link (/w/...) gives 404.
   * @param {AppRequest} req Request
   * @param {AppResponse} res Response
   * @param {URL} url Address
   * @returns {Promise<boolean>} true if answered
   */
  async function sendPublicPages(req, res, url) {
    const get = req.method === 'GET';
    if (sendPublicOrder(req, res, url)) return true;
    const answered = req.method === 'POST' && url.pathname.match(PUBLIC_ANSWER_API_RE);
    if (answered) { await sendAnswer(req, res, answered[1]); return true; }
    if (PUBLIC_ORDER_PAGE_RE.test(url.pathname) && get) { serveStatic(req, res, '/order.html'); return true; }
    if (!OLD_WISH_PAGE_RE.test(url.pathname)) return false;
    sendSimplePage(res, 404, 'Diese Seite gibt es nicht.');
    return true;
  }

  return { sendPublicPages, sendLegalText };
}
