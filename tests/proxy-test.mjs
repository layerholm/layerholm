// Test: trusted proxies (Settings › Access from outside). Server on all addresses, access through the
// own LAN address = "other device". X-Forwarded-For may only count if this address is registered as a proxy.
import os from 'node:os';
import { ok, skip, startServer, waitUntil } from './helpers.mjs';

const lanIp = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
if (!lanIp) { skip('Keine LAN-Adresse – Test übersprungen'); process.exit(0); }
// on all addresses so that the own LAN address arrives as "other device"
const srv = await startServer({ env: { HOST: '0.0.0.0' } });
let cookie = '';
/**
 * API call to a specific address of the server.
 * @param {string} base address (http://host:port)
 * @param {string} m HTTP method
 * @param {string} p path under /api/
 * @param {any} [body] body (sent as JSON)
 * @param {Record<string, string>} [headers] additional headers
 * @returns {Promise<{ s: number, j: any }>} status and response
 */
const call = async (base, m, p, body, headers = {}) => {
  const r = await fetch(`${base}/api/${p}`, { method: m, headers: { 'content-type': 'application/json', cookie, origin: base, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { s: r.status, j };
};
const local = srv.H, lan = `http://${lanIp}:${srv.port}`;
try {
  await call(local, 'POST', 'auth/setup', { name: 'admin', password: 'test-password-123' });
  const outside = { 'x-forwarded-for': '8.8.8.8' };
  // "from outside" with access switched off = block page (403); home network = normal response (200)
  const seenAs = async (base, headers) => ((await call(base, 'GET', 'auth/state', undefined, headers)).s === 403 ? 'outside' : 'home');
  ok(await seenAs(local, outside) === 'outside', 'Proxy auf demselben Rechner: X-Forwarded-For zählt (von außen erkannt)');
  ok(await seenAs(lan, outside) === 'outside', 'Proxy auf einem anderen Gerät ohne Eintrag: Internet bleibt Internet');
  ok(await seenAs(lan, { 'x-forwarded-for': '8.8.8.8:51234' }) === 'outside', 'dasselbe mit Port an der Adresse');
  ok(await seenAs(lan, { 'x-forwarded-for': '[2003:db8::1]:443' }) === 'outside', 'dasselbe mit IPv6 und Port');
  ok(await seenAs(lan, { 'x-forwarded-for': '192.168.178.50' }) === 'home', 'derselbe Proxy, Gerät aus dem Heimnetz: Heimnetz');
  ok(await seenAs(lan, { 'x-forwarded-for': 'unknown' }) === 'home', 'keine Adresse im Kopf: zählt nicht');
  const page = await fetch(`${lan}/`, { headers: { ...outside, 'x-forwarded-proto': 'https' } });
  ok(page.status === 403 && /Reverse-Proxy/.test(await page.text()), 'die Seite nennt den fehlenden Eintrag');
  await call(local, 'PUT', 'auth/external', { enabled: true });
  ok(await seenAs(lan, { ...outside, 'x-forwarded-proto': 'https' }) === 'outside', 'auch bei eingeschaltetem Zugriff von außen erst nach dem Eintrag');
  await call(local, 'PUT', 'auth/external', { enabled: false });
  ok((await call(local, 'PUT', 'auth/external', { proxies: '8.8.8.8' })).s === 400, 'Proxy-Adresse aus dem Internet abgelehnt');
  ok((await call(local, 'PUT', 'auth/external', { proxies: 'nas.local' })).s === 400, 'Name statt IP abgelehnt');
  const saved = await call(local, 'PUT', 'auth/external', { proxies: `${lanIp}, ${lanIp}` });
  ok(saved.s === 200 && saved.j.proxies.length === 1 && saved.j.enabled === false, `Proxy gespeichert, doppelt nur einmal, Zugriff von außen bleibt aus (${JSON.stringify(saved.j)})`);
  ok(await seenAs(lan, outside) === 'outside', 'eingetragener Proxy: von außen erkannt (gesperrt)');
  ok(await seenAs(lan, {}) === 'home', 'eingetragener Proxy ohne X-Forwarded-For: Heimnetz');
  const login = await call(lan, 'POST', 'auth/login', { name: 'admin', password: 'test-password-123' }, outside);
  ok(login.s === 403, `Anmeldung von außen bei ausgeschaltetem Zugriff abgelehnt (${login.s})`);
  await call(local, 'PUT', 'auth/external', { proxies: [] });
  ok(await seenAs(lan, outside) === 'outside', 'Eintrag entfernt: wieder abgewiesen');

  // body is not an object → 400 instead of a server error
  for (const body of [null, 5, 'text', [1]]) ok((await call(local, 'PUT', 'auth/external', body)).s === 400, `PUT auth/external mit ${JSON.stringify(body)} → 400`);
  // proxy addresses and peer only for admins (not for other accounts and API keys)
  await call(local, 'PUT', 'auth/external', { proxies: [lanIp] });
  const adminView = (await call(local, 'GET', 'auth/external')).j;
  ok(Array.isArray(adminView.proxies) && adminView.proxies.length === 1 && 'seen_from' in adminView, 'Admin sieht Proxys und Gegenstelle');
  const adminCookie = cookie;
  await call(local, 'POST', 'users', { name: 'shop1', password: 'test-password-123', role: 'workshop' });
  const st0 = (await call(local, 'GET', 'settings')).j;
  await call(local, 'PUT', 'settings', { ui: { ...(st0.ui || {}), features: { ...((st0.ui || {}).features || {}), api_keys: true } } });
  const key = (await call(local, 'POST', 'interface/keys', { name: 'read', rights: 'read' })).j.key;
  cookie = '';
  await call(local, 'POST', 'auth/login', { name: 'shop1', password: 'test-password-123' });
  const factoryView = await call(local, 'GET', 'auth/external');
  cookie = '';
  const keyView = await call(local, 'GET', 'auth/external', undefined, { authorization: `Bearer ${key}` });
  ok(factoryView.s === 200 && !('proxies' in factoryView.j) && !('seen_from' in factoryView.j) && 'enabled' in factoryView.j,
    `Werkstatt: ohne Proxys/Gegenstelle (${Object.keys(factoryView.j || {}).join(',')})`);
  // keys cannot reach /api/auth/* at all (403); if they ever do (internal call), then without proxies
  ok(keyView.s === 403 || (keyView.s === 200 && !('proxies' in keyView.j) && !('seen_from' in keyView.j)), `API-Schlüssel: keine Proxys/Gegenstelle (${keyView.s})`);
  cookie = adminCookie;
  await call(local, 'PUT', 'auth/external', { proxies: [] });
} catch (err) { console.log('FEHLER', err.stack); process.exitCode = 1; }

// Health check (Docker HEALTHCHECK) with APP_PASSWORD: /health without login 200 and without data, rest 401
{
  const s2 = await startServer({ env: { APP_PASSWORD: 'secret-123' } });
  const p2 = s2.port;
  try {
    let h = null;
    await waitUntil(async () => { try { return (h = await fetch(`http://127.0.0.1:${p2}/health`)); } catch { return false; /* not listening yet */ } }, 30000, 200);
    const hb = h ? await h.text() : '';
    const root = await fetch(`http://127.0.0.1:${p2}/`);
    ok(h && h.status === 200 && hb === '{"ok":true}' && root.status === 401, `APP_PASSWORD: /health → ${h && h.status} ${hb}, „/“ → ${root.status}`);
    // Throttle (external review EXT-3): 10 wrong passwords → then 429, even with the right password until it expires
    const basic = (pw) => fetch(`http://127.0.0.1:${p2}/`, { headers: { authorization: `Basic ${Buffer.from(`x:${pw}`).toString('base64')}` } });
    ok((await basic('secret-123')).status !== 401, 'APP_PASSWORD: richtiges Passwort geht');
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await basic(`falsch-${i}`)).status);
    ok(codes.slice(0, 9).every((c) => c === 401) && codes.slice(10).every((c) => c === 429), `APP_PASSWORD: Bremse nach 10 Fehlversuchen (${codes.join(',')})`);
    ok((await basic('secret-123')).status === 429, 'APP_PASSWORD: während der Sperre auch das richtige Passwort gebremst');
  } catch (err) { console.log('FEHLER', err.stack); process.exitCode = 1; }
  await s2.stop();
}
const errs = srv.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError|Unbehandelter Fehler/.test(x));
ok(errs.length === 0, 'keine Programmfehler im Log' + (errs.length ? ': ' + errs.join(' | ') : ''));
await srv.stop();
