// Public pages without sign-in: order status for customers (/a/<key>, data /api/public/order/...), old wish link
// /w/... (404), license texts and QR code redirect (/R/7, /S/...). Invitations for guests now exist only in the
// guest gateway (M9): /e/... and the public invitation API are no longer known to the app. Entry point: createPublicPages({ ... }) -> { sendPublicPages,
// sendLegalText }, redirectQrCode.
// Created in server.js (after core and auth); handleRequest there decides when which page is served.
import fs from 'node:fs';
import path from 'node:path';
import { send, sendSimplePage } from './http-answer.js';
import { parseQrLink } from '../util/qr-link.js';

/** Old addresses of the two legal text pages -> new (lib/http/legacy/static-names.json); they stay valid for good */
const OLD_PAGES = JSON.parse(fs.readFileSync(new URL('./legacy/static-names.json', import.meta.url), 'utf8')).pages;

/** @typedef {import('../core/types.js').AppRequest} AppRequest Request */
/** @typedef {import('./http-answer.js').AppResponse} AppResponse Response */

// QR codes: /R7 or /R/7 = lid 7, /S/... = roll, /T/... = variety, /D/... = print, /F/1-01 = shelf compartment, /G2 = printer -> redirect into the app
/** @type {Record<string, (value: string) => string>} */
const QR_TARGETS = {
  R: (value) => `/#lid?no=${value}`,
  S: (value) => `/#spool?id=${value}`,
  T: (value) => `/#variety?id=${value}`,
  D: (value) => `/#prints?id=${value}`,
  F: (value) => `/#compartment?code=${value}`,
  G: (value) => `/#printer?t=live&p=${value}`,
};
const QR_PATH_START_RE = /^\/[RFSTDG][/\d]/i; // only paths that start like this can be a QR link
const PUBLIC_ORDER_API_RE = /^\/api\/public\/order\/([\w-]{20,40})$/;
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
 * @param {string} deps.APP_DIR Program folder (LICENSE and the third-party notices file)
 * @returns {{ sendPublicPages: (req: AppRequest, res: AppResponse, url: URL) => Promise<boolean>,
 *   sendLegalText: (res: AppResponse, url: URL) => boolean }}
 */
export function createPublicPages({ core, serveStatic, APP_DIR }) {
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
   * License and notices about third-party content (located next to server.js).
   * @param {AppResponse} res Response
   * @param {URL} url Address
   * @returns {boolean} true if the request was answered
   */
  function sendLegalText(res, url) {
    const page = Object.hasOwn(OLD_PAGES, url.pathname) ? OLD_PAGES[url.pathname] : url.pathname;
    if (page !== '/license' && page !== '/third-party') return false;
    const file = path.join(APP_DIR, page === '/license' ? 'LICENSE' : 'THIRD-PARTY.md');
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
    if (PUBLIC_ORDER_PAGE_RE.test(url.pathname) && get) { serveStatic(req, res, '/order.html'); return true; }
    if (!OLD_WISH_PAGE_RE.test(url.pathname)) return false;
    sendSimplePage(res, 404, 'Diese Seite gibt es nicht.');
    return true;
  }

  return { sendPublicPages, sendLegalText };
}
