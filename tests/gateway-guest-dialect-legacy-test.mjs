// german-all: allow legacy names (guest pages from before the update speak German names; this test checks the dialects old and new)
// Guest API dialects (gateway/lib/guest-names.js) as a real process: pages loaded before the update (no header) keep German names,
// new pages (header X-Guest-Dialect: en) get English names, request bodies accept both, the guest information keeps its German format.
// Counter-check: the real gateway c28d1df7 (before the change) ignores the header and answers German.
import { hasOldInfoKeys, carriesOldInfoKey } from './legacy/old-gateway.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';

const PREVIOUS = 'c28d1df7';
const PW = 'Lila-Pinguin-Tanzt-77!';
const NEW = { 'X-Guest-Dialect': 'en' };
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
 * @param {string} dir gateway folder (default: this clone)
 * @returns {Promise<{ s: any, command: (kind: string, fields?: any) => Promise<any>, data: string }>}
 */
async function open(dir) {
  const data = tempDir('lh-guest-dialect-');
  run(data, {}, '--create-key');
  const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
  const s = await (dir ? start(data, {}, dir) : start(data));
  let n = 0;
  return { s, data, command: (kind, fields = {}) => sendCommand(s.I, key, ++n, kind, fields) };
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
  // ---- no header: German names as before; header: English names ----
  const oldState = await call(G, 'GET', '/api/auth/state');
  const newState = await call(G, 'GET', '/api/auth/state', undefined, { header: NEW });
  ok(oldState.data['angemeldet'] === false && !('signed_in' in oldState.data), 'no header: state answers German (signed_in missing)');
  ok(newState.data.signed_in === false && !('angemeldet' in newState.data), 'header: state answers English');
  const oldInfo = (await call(G, 'GET', '/api/auth/info')).data;
  const newInfo = (await call(G, 'GET', '/api/auth/info', undefined, { header: NEW })).data;
  ok('werkstatt' in oldInfo && 'loesch_tage' in oldInfo && !('workshop' in oldInfo), 'no header: info has German names');
  ok('workshop' in newInfo && 'delete_days' in newInfo && !('werkstatt' in newInfo) && newInfo.https !== undefined, 'header: info has English names');
  ok((await call(G, 'POST', '/api/public/passwort-regeln', { passwort: 'abc' })).data['regeln']?.[0]?.['pflicht'] !== undefined
    && (await call(G, 'POST', '/api/public/passwort-regeln', { password: 'abc' }, { header: NEW })).data.rules?.[0]?.required !== undefined, 'password rules in both dialects');
  const closedOld = await call(G, 'POST', '/api/auth/login', { name: 'x', passwort: 'y' });
  const closedNew = await call(G, 'POST', '/api/auth/login', { name: 'x', password: 'y' }, { header: NEW });
  ok(closedOld.data['fehler'] && closedNew.data.error && closedOld.status === closedNew.status, 'login error: fehler without header, error with header, same status');
  ok((await call(G, 'GET', '/api/nope', undefined, { header: NEW })).data.error === 'nicht gefunden' && (await call(G, 'GET', '/api/nope')).data['fehler'] === 'nicht gefunden',
    '404 answers in both dialects');

  // ---- request bodies: both names work in both dialects ----
  const t1 = await invite(g, 'Anna', 301);
  const t2 = await invite(g, 'Bert', 302);
  const t3 = await invite(g, 'Carla', 303);
  const t4 = await invite(g, 'Dora', 304);
  const a1 = await call(G, 'POST', `/api/public/einladung/${t1}`, { password: PW }, { header: NEW });
  const a2 = await call(G, 'POST', `/api/public/einladung/${t2}`, { passwort: PW });
  const a3 = await call(G, 'POST', `/api/public/einladung/${t3}`, { passwort: PW }, { header: NEW });
  const a4 = await call(G, 'POST', `/api/public/einladung/${t4}`, { password: PW });
  ok([a1, a2, a3, a4].every((a) => a.status === 200 && a.cookie), 'invitation accepts password and passwort in both dialects');
  ok((await call(G, 'POST', '/api/auth/login', { name: 'Anna', password: PW }, { header: NEW })).status === 200
    && (await call(G, 'POST', '/api/auth/login', { name: 'Bert', passwort: PW })).status === 200, 'login accepts both body names');
  const stateIn = await call(G, 'GET', '/api/auth/state', undefined, { cookie: a1.cookie, header: NEW });
  ok(stateIn.data.signed_in === true && stateIn.data.name === 'Anna', 'signed in: state in English');
  ok((await call(G, 'GET', '/api/auth/state', undefined, { cookie: a1.cookie })).data['angemeldet'] === true, 'signed in: state in German without header');

  // ---- guest information: German keys without the header, English keys with it (the file my-data.json stays) ----
  const infoOld = (await call(G, 'GET', '/api/auth/data-access', undefined, { cookie: a1.cookie })).data;
  const infoNew = (await call(G, 'GET', '/api/auth/data-access', undefined, { cookie: a1.cookie, header: NEW })).data;
  ok(hasOldInfoKeys(infoOld), 'information without header: German keys');
  ok(infoNew.gateway?.account?.name && infoNew.created && infoNew.note && !carriesOldInfoKey(infoNew),
    'information with header: created, gateway.account, note (English keys)');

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
    'path /reset/<token> serves the page; info.reset is true in English');
  ok((await call(G, 'GET', '/api/auth/info')).data.reset === true, 'info.reset is also true without header (name unchanged)');

  // ---- cache: pages never cached, no service worker, every fetch sends the header ----
  ok(/no-store/.test(page.head.get('cache-control') || ''), 'pages carry Cache-Control: no-store');
  ok((await call(G, 'GET', '/sw.js')).status === 404 && (await call(G, 'GET', '/manifest.webmanifest')).status === 404, 'no service worker, no manifest');
  const sources = fs.readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(path.join(PUBLIC_DIR, f), 'utf8')]);
  const senders = sources.filter(([, t]) => /\bfetch\(|XMLHttpRequest/.test(t));
  const withHeader = senders.every(([, t]) => /X-Guest-Dialect|GUEST_DIALECT_HEADERS/.test(t));
  // source guard: rule over all guest scripts. A new script that sends requests without the dialect header would be answered in the old dialect
  ok(senders.length >= 4 && withHeader, `every page script that sends requests sets the dialect header (${senders.map(([f]) => f).join(', ')})`);
  // the pages of this version speak dialect en2 (English words); `en` is the page of release v2026.12.17 that may still be open in a tab
  // source guard: contract with the gateway, which answers en2 (tried below). The pages have to send exactly this word
  ok(/GUEST_DIALECT_HEADERS = \{ 'X-Guest-Dialect': 'en2' \}/.test(fs.readFileSync(path.join(PUBLIC_DIR, 'guest-head.js'), 'utf8')), 'the pages send the header en2');
  const oldTab = await call(G, 'GET', '/api/auth/state', undefined, { header: NEW });
  const newTab = await call(G, 'GET', '/api/auth/state', undefined, { header: { 'X-Guest-Dialect': 'en2' } });
  ok(oldTab.status === 200 && newTab.status === 200, 'both dialects are answered');
}
await g.s.stop();

// ---- counter-check: the gateway before the change ignores the header ----
const old = extractCommit(PREVIOUS, ['layerholm', 'gateway', 'server.js']);
if (!old) ok(false, `commit ${PREVIOUS} is missing`);
else {
  const o = await open(path.join(old, 'layerholm', 'gateway'));
  if (!o.s.running) ok(false, `old gateway does not start: ${o.s.log()}`);
  else {
    const r = await call(o.s.G, 'GET', '/api/auth/state', undefined, { header: NEW });
    ok(r.data['angemeldet'] === false && !('signed_in' in r.data), 'counter-check: the old gateway answers German even with the header');
    const l = await call(o.s.G, 'POST', '/api/auth/login', { name: 'x', password: 'y' }, { header: NEW });
    ok(l.data['fehler'] && !l.data.error, 'counter-check: the old gateway has no English error key');
  }
  await o.s.stop();
}
