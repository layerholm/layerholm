// Unknown paths (lib/http/static.js sendUnknownPath): paths with a subfolder or file extension get a plain 404 page
// without scripts instead of the app with relative paths pointing nowhere (truncated link /w/abc, /a/short/); simple
// paths like /lager still show the app, valid pages and files stay unchanged.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
/**
 * Fetch a page without login.
 * @param {string} path
 * @returns {Promise<{ status: number, text: string, csp: string }>}
 */
const fetchPath = async (path) => {
  const r = await fetch(`${s.H}${path}`, { redirect: 'manual' });
  return { status: r.status, text: await r.text(), csp: r.headers.get('content-security-policy') || '' };
};

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  for (const path of ['/w/abc123', '/a/short/', '/anything/deep/inside', '/missing.css', '/favicon.ico']) {
    const r = await fetchPath(path);
    ok(r.status === 404 && /Diese Seite gibt es nicht/.test(r.text) && !/<script/i.test(r.text) && /script-src|default-src 'none'/.test(r.csp),
      `${path}: 404-Seite ohne Skripte (${r.status})`);
  }
  const app = await fetchPath('/stock');
  ok(app.status === 200 && /<script src="early.js">/.test(app.text), `einfacher Pfad /stock zeigt weiter die App (${app.status})`);
  const start = await fetchPath('/');
  ok(start.status === 200 && /<script src="early.js">/.test(start.text), 'Startseite unverändert');
  ok((await fetchPath('/style.css')).status === 200, 'vorhandene Datei unverändert');
  const qr = await fetchPath('/R/7');
  ok(qr.status === 302, `QR-Weiterleitung unverändert (${qr.status})`);
  // unknown ID in the API: 404 instead of a server error (audit run 9, A9b-04)
  for (const path of ['printer/jobs/999/fetch', 'wishes/999/scan']) {
    const r = await call('POST', path, {});
    ok(r.status === 404, `POST ${path} mit unbekannter ID: 404 (${r.status})`);
  }
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  const errs = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
  ok(!errs.length, `keine Programmfehler im Log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  s.stop();
}
