// german-all: allow legacy names (request bodies of guest pages from before the update speak German names; this test sends them)
// Guest API names (gateway/lib/guest-names.js) as a real process: every answer is English, with or without the dialect header of the pages, request
// bodies accept the German names too, links from old mails stay.
import { carriesOldInfoKey } from './legacy/old-gateway.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start } from './gateway-helpers.mjs';

const PW = 'Lila-Pinguin-Tanzt-77!';
const NEW = { 'X-Guest-Dialect': 'en2' };
const HOUR = 3600;
const PUBLIC_DIR = path.resolve(import.meta.dirname, '..', 'layerholm', 'gateway', 'public');

/**
 * Request to a guest port.
 * @param {string} base guest port URL
 * @param {string} method HTTP method
 * @param {string} url path
 * @param {any} body JSON body or undefined
 * @param {{ cookie?: string, header?: Record<string, string> }} more cookie and extra headers
 * @returns {Promise<{ status: number, text: string, data: any, head: Headers, cookie: string }>}
 */
async function call(base, method, url, body, more = {}) {
  const head = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(more.cookie ? { Cookie: more.cookie } : {}), ...(more.header || {}) };
  const r = await fetch(`${base}${url}`, { method, headers: head, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
  const text = await r.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = {}; }
  return { status: r.status, text, data, head: r.headers, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

/**
 * Gateway with key; the command channel signs for the given key.
 * @returns {Promise<{ s: any, command: (kind: string, fields?: any) => Promise<any> }>}
 */
async function open() {
  const data = tempDir('lh-guest-dialect-');
  run(data, {}, '--create-key');
  const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
  const s = await start(data);
  let n = 0;
  return { s, command: (kind, fields = {}) => sendCommand(s.I, key, ++n, kind, fields) };
}

/** Invitation via command; returns the token. */
async function invite(g, name, ext) {
  const t = crypto.randomBytes(18).toString('base64url');
  await g.command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(t).digest('hex'), name, ext_id: ext,
    valid_until: Math.floor(Date.now() / 1000) + HOUR, account_expires_at: null, permanent: 1 });
  return t;
}

const g = await open();
if (!g.s.running) ok(false, `gateway does not start: ${g.s.log()}`);
else {
  const G = g.s.G;
  // ---- the answers are English, also without the header ----
  for (const more of [{}, { header: NEW }]) {
    const state = await call(G, 'GET', '/api/auth/state', undefined, more);
    ok(state.data.signed_in === false && !('angemeldet' in state.data), 'state answers English');
    const info = (await call(G, 'GET', '/api/auth/info', undefined, more)).data;
    ok('workshop' in info && 'delete_days' in info && !('werkstatt' in info) && info.https !== undefined, 'info has English names');
    ok((await call(G, 'GET', '/api/nope', undefined, more)).data.error === 'nicht gefunden', '404 answers with error');
  }
  ok((await call(G, 'POST', '/api/public/passwort-regeln', { passwort: 'abc' })).data.rules?.[0]?.required !== undefined, 'password rules: old route and old body name');
  const closed = await call(G, 'POST', '/api/auth/login', { name: 'x', passwort: 'y' });
  ok(closed.data.error && closed.status === 401, 'login error under error');

  // ---- request bodies: both names work ----
  const t1 = await invite(g, 'Anna', 301);
  const t2 = await invite(g, 'Bert', 302);
  const t3 = await invite(g, 'Carla', 303);
  const t4 = await invite(g, 'Dora', 304);
  const a1 = await call(G, 'POST', `/api/public/einladung/${t1}`, { password: PW }, { header: NEW });
  const a2 = await call(G, 'POST', `/api/public/einladung/${t2}`, { passwort: PW });
  const a3 = await call(G, 'POST', `/api/public/einladung/${t3}`, { passwort: PW }, { header: NEW });
  const a4 = await call(G, 'POST', `/api/public/einladung/${t4}`, { password: PW });
  ok([a1, a2, a3, a4].every((a) => a.status === 200 && a.cookie), 'invitation accepts password and passwort, with and without the header');
  ok((await call(G, 'POST', '/api/auth/login', { name: 'Anna', password: PW }, { header: NEW })).status === 200
    && (await call(G, 'POST', '/api/auth/login', { name: 'Bert', passwort: PW })).status === 200, 'login accepts both body names');
  const stateIn = await call(G, 'GET', '/api/auth/state', undefined, { cookie: a1.cookie, header: NEW });
  ok(stateIn.data.signed_in === true && stateIn.data.name === 'Anna', 'signed in: state in English');

  // ---- guest information: English keys ----
  const info = (await call(G, 'GET', '/api/auth/data-access', undefined, { cookie: a1.cookie })).data;
  ok(info.gateway?.account?.name && info.created && info.note && !carriesOldInfoKey(info), 'information: created, gateway.account, note (English keys)');

  // ---- keys that could pollute: __proto__ in a body is a plain key, nothing leaks ----
  const evil = await call(G, 'POST', '/api/auth/login', '{"name":"Anna","password":"x","__proto__":{"polluted":1}}', { header: NEW });
  ok(evil.status === 401 && ({}).polluted === undefined, '__proto__ in the body changes nothing');

  // ---- links from old mails and QR codes: paths stay ----
  const page = await call(G, 'GET', '/e/abcdefabcdefabcdefab');
  ok(page.status === 200 && /invitation\.js/.test(page.text), 'path /e/<token> still serves the setup page');
  ok((await call(G, 'GET', '/gast')).status === 200, 'path /gast still serves the guest page');

  // ---- reset link page (switch on): path stays ----
  ok((await g.command('access_reset_set', { enabled: true })).status === 200, 'reset switch on');
  ok((await call(G, 'GET', '/reset/abcdefabcdefabcdefab')).status === 200 && (await call(G, 'GET', '/api/auth/info', undefined, { header: NEW })).data.reset === true,
    'path /reset/<token> serves the page; info.reset is true');

  // ---- cache: pages never cached, no service worker, every fetch sends the header ----
  ok(/no-store/.test(page.head.get('cache-control') || ''), 'pages carry Cache-Control: no-store');
  ok((await call(G, 'GET', '/sw.js')).status === 404 && (await call(G, 'GET', '/manifest.webmanifest')).status === 404, 'no service worker, no manifest');
  const sources = fs.readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(path.join(PUBLIC_DIR, f), 'utf8')]);
  const senders = sources.filter(([, t]) => /\bfetch\(|XMLHttpRequest/.test(t));
  const withHeader = senders.every(([, t]) => /X-Guest-Dialect|GUEST_DIALECT_HEADERS/.test(t));
  // source guard: rule over all guest scripts. A new script that sends requests without the dialect header would be answered in the old dialect
  ok(senders.length >= 4 && withHeader, `every page script that sends requests sets the dialect header (${senders.map(([f]) => f).join(', ')})`);
  // source guard: contract with the gateway. The pages have to send exactly this word
  ok(/GUEST_DIALECT_HEADERS = \{ 'X-Guest-Dialect': 'en2' \}/.test(fs.readFileSync(path.join(PUBLIC_DIR, 'guest-head.js'), 'utf8')), 'the pages send the header en2');
}
await g.s.stop();
