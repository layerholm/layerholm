// Package S2 (keys of accounts and guests are English inside the app and the gateway, the wire stays): the flows of an owner and a guest that carry the S2 keys.
// Every step compares an effect on the OTHER side, so a key that is renamed on one side only shows up as a missing value:
// invite, redeem with and without second factor, extend, permanent, block, release, end sessions, delete, reset access, emergency lock.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures } from './helpers.mjs';
import { commandTo } from './sync-protocol-s3.mjs';
import { NEW_ROOT } from './sync-protocol-helpers.mjs';
import { appWord } from './legacy/sync-names-p2.mjs';
import { inviteGuest, rebuild } from './sync-protocol-scenario.mjs';
import { codeNow, newSecret } from '../layerholm/gateway/lib/totp.js';

const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
const NEW_PASSWORD = 'Gruener-Tiger-Laeuft-55?';
const DAY = 86400;
const OK_STATUS = 200;
const STEP_MS = 30000;

/**
 * The guest of the list of the app.
 * @param {any} h
 * @param {string} name
 * @returns {Promise<any>}
 */
const listed = async (h, name) => ((await h.call('GET', 'gateway/guests')).body.guests || []).find((/** @type {any} */ g) => g.name === name);

/**
 * The account in the database of the gateway (what the command did there, read without the app).
 * @param {any} h
 * @param {number} extId
 * @returns {any}
 */
function gatewayAccount(h, extId) {
  const db = new DatabaseSync(path.join(h.gatewayData, 'gateway.db'), { readOnly: true });
  try { return db.prepare('SELECT permanent, expires_at FROM accounts WHERE ext_id = ?').get(extId); } finally { db.close(); }
}

/**
 * Log a guest in at the gateway.
 * @param {any} h
 * @param {string} name
 * @param {string} password
 * @param {string} [code] code of the second factor
 * @returns {Promise<any>}
 */
const login = (h, name, password, code) => h.guest('POST', '/api/auth/login', { name, password, ...(code ? { code } : {}) });

/**
 * Is the session of a cookie still valid at the gateway?
 * @param {any} h
 * @param {string} cookie
 * @returns {Promise<boolean>}
 */
export const alive = async (h, cookie) => (await h.guest('GET', '/api/auth/state', undefined, cookie)).data.signed_in === true;

/**
 * Invite with and without second factor: the account arrives in the app (event with the account number and the end date) and the factor is asked at login.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag unique part of the names
 * @returns {Promise<{ dora: any, erna: any }>}
 */
export async function redeem(h, ok, tag) {
  const secret = newSecret();
  const dora = await inviteGuest(h, `Dora${tag}`, { account_days: 30 }, secret);
  ok(dora.status === OK_STATUS, `${tag} redeem with second factor: the link works`);
  ok(await h.until(async () => (await listed(h, `Dora${tag}`))?.state === 'active'), `${tag} redeem: the app knows the account (event account_created)`);
  const row = await listed(h, `Dora${tag}`);
  ok(row.expires_at > Math.floor(Date.now() / 1000) + 29 * DAY && row.permanent === false, `${tag} redeem: the end date of the account arrives in the app`);
  ok((await login(h, `Dora${tag}`, PASSWORD)).status !== OK_STATUS, `${tag} redeem: the second factor is asked at login`);
  ok((await login(h, `Dora${tag}`, PASSWORD, codeNow(secret, Date.now() + STEP_MS))).status === OK_STATUS,
    `${tag} redeem: with the code of the next step the login works (the code of the redeem is used up)`);
  const erna = await inviteGuest(h, `Erna${tag}`, { permanent: true });
  ok(erna.status === OK_STATUS, `${tag} redeem without second factor: the link works`);
  ok(await h.until(async () => (await listed(h, `Erna${tag}`))?.state === 'active'), `${tag} redeem: the account of Erna arrives in the app`);
  return { dora: { ...dora, secret }, erna };
}

/**
 * Extend, make permanent, make fixed-term again: the date and the flag change in the app and in the gateway (checked through the guest list and the login).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {{ id: number }} dora
 * @returns {Promise<void>}
 */
export async function lifetime(h, ok, tag, dora) {
  const before = (await listed(h, `Dora${tag}`)).expires_at;
  ok((await h.call('PUT', `gateway/guests/${dora.id}`, { action: appWord(h.appRoot !== NEW_ROOT, 'extend'), days: 10 })).status === OK_STATUS, `${tag} extend: accepted`);
  ok((await listed(h, `Dora${tag}`)).expires_at > before, `${tag} extend: the new end date is in the list`);
  ok(await h.until(async () => gatewayAccount(h, dora.id)?.expires_at > before), `${tag} extend: the gateway has the new end date`);
  ok((await h.call('PUT', `gateway/guests/${dora.id}`, { action: appWord(h.appRoot !== NEW_ROOT, 'permanent') })).status === OK_STATUS, `${tag} permanent: accepted`);
  ok(await h.until(async () => (await listed(h, `Dora${tag}`)).permanent === true), `${tag} permanent: the list says permanent`);
  ok(await h.until(async () => gatewayAccount(h, dora.id)?.permanent === 1), `${tag} permanent: the gateway has the flag`);
  ok((await h.call('PUT', `gateway/guests/${dora.id}`, { action: appWord(h.appRoot !== NEW_ROOT, 'limit'), days: 20 })).status === OK_STATUS, `${tag} fixed-term again: accepted`);
  ok(await h.until(async () => (await listed(h, `Dora${tag}`)).permanent === false), `${tag} fixed-term again: the list says fixed-term`);
  ok(await h.until(async () => gatewayAccount(h, dora.id)?.permanent === 0), `${tag} fixed-term again: the gateway took the flag back`);
}

/**
 * Block, release and end the sessions of the account (the command goes straight to the internal port).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {{ id: number, cookie: string }} erna
 * @returns {Promise<void>}
 */
async function blockAndSessions(h, ok, tag, erna) {
  ok((await h.call('PUT', `gateway/guests/${erna.id}`, { action: appWord(h.appRoot !== NEW_ROOT, 'block') })).status === OK_STATUS, `${tag} block: accepted`);
  ok(await h.until(async () => !(await alive(h, erna.cookie))), `${tag} block: the session of the guest ends`);
  ok((await login(h, `Erna${tag}`, PASSWORD)).status !== OK_STATUS, `${tag} block: no login while blocked`);
  ok((await h.call('PUT', `gateway/guests/${erna.id}`, { action: appWord(h.appRoot !== NEW_ROOT, 'release') })).status === OK_STATUS, `${tag} release: accepted`);
  ok(await h.until(async () => (await login(h, `Erna${tag}`, PASSWORD)).status === OK_STATUS), `${tag} release: login works again`);
  const cookie = (await login(h, `Erna${tag}`, PASSWORD)).cookie;
  const ended = await commandTo(h, 'sessions_end', { ext_id: erna.id });
  ok(ended.status === OK_STATUS && ended.data.result?.sessions >= 1, `${tag} end sessions: the answer counts the sessions (${JSON.stringify(ended.data)})`);
  ok(!(await alive(h, cookie)), `${tag} end sessions: the session is gone`);
}

/**
 * Reset access: a link of the owner, the guest sets a new password, the old session and the old password are dead.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {{ id: number, cookie: string }} erna
 * @returns {Promise<void>}
 */
async function resetAccess(h, ok, tag, erna) {
  await setFeatures(h.call, { guest_gateway_reset: true });
  const made = await h.call('POST', `gateway/guests/${erna.id}/reset-link`, {});
  ok(made.status === 201 && Boolean(made.body.token), `${tag} reset: the link is made (${made.status})`);
  const done = await h.guest('POST', `/api/public/reset/${made.body.token}`, { password: NEW_PASSWORD });
  ok(done.status === OK_STATUS, `${tag} reset: the guest sets a new password`);
  ok((await login(h, `Erna${tag}`, PASSWORD)).status !== OK_STATUS && (await login(h, `Erna${tag}`, NEW_PASSWORD)).status === OK_STATUS,
    `${tag} reset: old password dead, new one works`);
  ok(await h.until(async () => !(await listed(h, `Erna${tag}`)).reset_until), `${tag} reset: the app knows the link is used`);
  await setFeatures(h.call, { guest_gateway_reset: false });
}

/**
 * Emergency lock on and off, then delete the account: the gateway closes, opens again, and the deleted guest is gone.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {{ id: number }} erna
 * @returns {Promise<void>}
 */
async function lockAndDelete(h, ok, tag, erna) {
  ok((await h.call('POST', 'gateway/emergency', { locked: true, confirmed: true })).status === OK_STATUS, `${tag} emergency lock: on`);
  ok(await h.until(async () => (await login(h, `Erna${tag}`, NEW_PASSWORD)).status !== OK_STATUS), `${tag} emergency lock: the gateway is closed for the guest`);
  ok((await h.call('POST', 'gateway/emergency', { locked: false, confirmed: true })).status === OK_STATUS, `${tag} emergency lock: off`);
  ok(await h.until(async () => (await login(h, `Erna${tag}`, NEW_PASSWORD)).status === OK_STATUS), `${tag} emergency lock: open again`);
  const cookie = (await login(h, `Erna${tag}`, NEW_PASSWORD)).cookie;
  ok((await h.call('DELETE', `gateway/guests/${erna.id}`)).status === OK_STATUS, `${tag} delete: accepted`);
  ok(await h.until(async () => !(await alive(h, cookie)) && (await login(h, `Erna${tag}`, NEW_PASSWORD)).status === 401), `${tag} delete: the account is gone in the gateway`);
}

/**
 * All flows of the S2 package with one tag (every round has its own names, a guest may be invited only once).
 * @param {any} h connected harness
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @returns {Promise<void>}
 */
export async function accountRound(h, ok, tag) {
  const { dora, erna } = await redeem(h, ok, tag);
  await lifetime(h, ok, tag, dora);
  await blockAndSessions(h, ok, tag, erna);
  await resetAccess(h, ok, tag, erna);
  await lockAndDelete(h, ok, tag, erna);
}

/**
 * The gateway loses its database and the app rebuilds it: the accounts come back from the capsules (name, password, end date, permanent flag).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @returns {Promise<void>}
 */
export async function rebuildAccounts(h, ok) {
  const anna = await inviteGuest(h, 'Anna', { permanent: true });
  ok(anna.status === OK_STATUS, 'rebuild: Anna is invited and redeems');
  ok(await h.until(async () => (await listed(h, 'Anna'))?.state === 'active'), 'rebuild: the app knows Anna');
  await rebuild(h, ok);
}
