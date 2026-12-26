// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Session cookie and API keys under their current names, against the REAL previous version (git commit PREVIOUS):
// the previous app signs in (cookie dw_s) and creates a key (ds_…). The new app keeps both working, the way back keeps the browser signed in,
// and both cookie names are handled together at sign-in, sign-out, password change and ended sessions.
// Counter-check: on the previous version the same browser requests with the current cookie are refused (first checks of part 3).
// Run: node tests/short-names-legacy-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, tempDir } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';

const PREVIOUS = 'f253d187';
const OLD = 'dw_s', NOW = 'layerholm_session';
const PASSWORD = 'passwort-fuer-den-test';

const prev = extractCommit(PREVIOUS, ['layerholm', 'server.js']);
if (!prev) { skip(`git oder Commit ${PREVIOUS} fehlt: Test gegen die echte alte Fassung übersprungen`); process.exit(0); }
const data = tempDir('lh-short-');
/** Start the previous version on the data folder. */
const startOld = () => startServer({ dir: path.join(prev, 'layerholm'), data, keepData: true });
/** Start the current version on the data folder. */
const startNew = () => startServer({ data, keepData: true });

/**
 * One request with exactly these cookies.
 * @param {{ B: string, H: string }} s server
 * @param {string} method
 * @param {string} route path below /api/
 * @param {{ cookies?: Record<string, string>, body?: unknown, bearer?: string }} [more]
 * @returns {Promise<{ status: number, body: any, set: Record<string, string> }>} set = cookie name → value of Set-Cookie ('' = removed)
 */
async function ask(s, method, route, more = {}) {
  const headers = { 'content-type': 'application/json', origin: s.H };
  const cookie = Object.entries(more.cookies || {}).map(([n, v]) => `${n}=${v}`).join('; ');
  if (cookie) headers.cookie = cookie;
  if (more.bearer) headers.authorization = `Bearer ${more.bearer}`;
  const r = await fetch(s.B + route, { method, headers, body: more.body === undefined ? undefined : JSON.stringify(more.body) });
  const set = Object.fromEntries(r.headers.getSetCookie().map((line) => line.split(';')[0].split('=')));
  return { status: r.status, body: await r.json().catch(() => null), set }; // not every answer is JSON
}
/** Name of the signed-in account for these cookies. */
const who = async (s, cookies) => (await ask(s, 'GET', 'auth/state', { cookies })).body?.user?.name ?? null;
/** Sign in with the test password. */
const login = async (s, name, cookies = {}) => ask(s, 'POST', 'auth/login', { body: { name, password: PASSWORD }, cookies });
/** Number of stored sessions. */
const sessions = () => {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'), { readOnly: true });
  try { return Number(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n); } finally { db.close(); }
};

// ---------- 1. the previous version: two accounts, a session and an API key ----------
let s = await startOld();
const setup = await ask(s, 'POST', 'auth/setup', { body: { name: 'anna', password: PASSWORD } });
const first = setup.set[OLD];
ok(setup.status === 200 && first, `previous version signs in with the cookie ${OLD}`);
const anna = { [OLD]: first };
await ask(s, 'PUT', 'settings', { cookies: anna, body: { ui: { features: { api_keys: true } } } });
ok((await ask(s, 'POST', 'users', { cookies: anna, body: { name: 'ben', password: PASSWORD, role: 'admin' } })).status === 201, 'second account');
const made0 = await ask(s, 'POST', 'interface/keys', { cookies: anna, body: { name: 'waage', rights: 'write' } });
const oldKey = made0.body?.key;
ok(/^ds_/.test(oldKey), 'previous version creates a key with the old beginning');
await s.stop();

// ---------- 2. the new version on the same data ----------
s = await startNew();
let r = await ask(s, 'GET', 'auth/state', { cookies: anna });
ok(r.body.user?.name === 'anna', 'signed in stays signed in after the update');
ok(r.set[NOW] === first && !(OLD in r.set), `the session is also set as ${NOW}, the old cookie stays for the way back`);
ok((await ask(s, 'GET', 'spools', { bearer: oldKey })).status === 200, 'an existing key keeps working');
const made = await ask(s, 'POST', 'interface/keys', { cookies: anna, body: { name: 'neu', rights: 'read' } });
ok(/^lh_[A-Za-z0-9_-]{32}$/.test(made.body?.key) && made.body.prefix === made.body.key.slice(0, 7), 'a new key begins with lh_');
ok((await ask(s, 'GET', 'spools', { bearer: made.body.key })).status === 200, 'the new key works');
ok((await ask(s, 'GET', 'spools', { bearer: `lh_${'a'.repeat(32)}` })).status === 401, 'a wrong new key is refused');
await s.stop();

// ---------- 3. the way back: the previous version on the same data ----------
s = await startOld();
ok(await who(s, { [NOW]: first }) === null, 'counter-check: the previous version does not know the current name');
ok(await who(s, { [OLD]: first, [NOW]: first }) === 'anna', 'way back: the browser is still signed in');
r = await login(s, 'ben');
const benOld = r.set[OLD];
ok(r.status === 200 && benOld, 'on the previous version another person signs in');
await s.stop();

// ---------- 4. update again: the cookie the previous version wrote last counts ----------
s = await startNew();
r = await ask(s, 'GET', 'auth/state', { cookies: { [OLD]: benOld, [NOW]: first } });
ok(r.body.user?.name === 'ben' && r.set[NOW] === benOld, 'two cookies: the one of the earlier version wins and takes over');
ok(await who(s, { [OLD]: 'f'.repeat(64), [NOW]: first }) === 'anna', 'an ended session in the old cookie: the current one counts');
ok(await who(s, { [NOW]: first }) === 'anna' && await who(s, { [NOW]: 'e'.repeat(64) }) === null, 'the current cookie alone; an unknown token does not');

r = await login(s, 'anna', { [OLD]: benOld });
ok(r.status === 200 && r.set[NOW] && r.set[OLD] === '', 'a new sign-in removes the old cookie');
const fresh = r.set[NOW];
r = await login(s, 'anna');
ok(!(OLD in r.set), 'without an old cookie nothing about it is sent');
const other = r.set[NOW];

r = await ask(s, 'POST', 'auth/password', { cookies: { [OLD]: fresh, [NOW]: other }, body: { old: PASSWORD, password: `${PASSWORD}-2` } });
ok(r.status === 200, 'password change with two cookies of one account');
ok(await who(s, { [OLD]: fresh }) === 'anna' && await who(s, { [NOW]: other }) === null, 'this session stays, the other ones of the account end');

r = await login(s, 'ben');
const benNow = r.set[NOW];
const before = sessions();
r = await ask(s, 'POST', 'auth/logout', { cookies: { [OLD]: fresh, [NOW]: benNow } });
ok(r.set[NOW] === '' && r.set[OLD] === '', 'sign out removes both cookies');
ok(sessions() === before - 2 && await who(s, { [OLD]: fresh }) === null && await who(s, { [NOW]: benNow }) === null, 'and ends both sessions');

// ---------- 5. throttle: wrong keys of both beginnings count together ----------
const wrong = [`ds_${'b'.repeat(32)}`, `lh_${'c'.repeat(32)}`];
let locked = 0;
for (let i = 0; i < 14 && !locked; i++) if ((await ask(s, 'GET', 'spools', { bearer: wrong[i % 2] })).status === 429) locked = i + 1;
ok(locked > 9 && locked <= 12, `wrong keys are throttled, old and new beginning together (429 at try ${locked})`);
ok((await ask(s, 'GET', 'spools', { bearer: oldKey })).status === 200, 'a valid key still gets through');
await s.stop();
