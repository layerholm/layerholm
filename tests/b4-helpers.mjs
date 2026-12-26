// Shared steps of the B4 checks of the guest gateway in the app (b4-names-test.mjs and b4-names-legacy-test.mjs).
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures } from './helpers.mjs';
import { guestInvite } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const PW = 'admin-password-1234';

/**
 * Set up the owner account, a read-only user, one spool and the guest gateway features, then wait until the gateway is connected.
 * @param {(method: string, route: string, body?: unknown, who?: string) => Promise<any>} call
 * @param {(f: () => Promise<boolean>) => Promise<boolean>} waitUntil
 * @returns {Promise<void>}
 */
export async function setupOwner(call, waitUntil) {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'reader', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'reader', password: PW }, 'reader');
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await setFeatures(call, { guest_gateway: true, wishes: true, guest_gateway_pickup: true, guest_gateway_catalog: true });
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
}

/**
 * Check the line of one guest in the list, then invite a second guest and wait until the app knows the account.
 * @param {any} list answer of GET gateway/guests
 * @param {(method: string, route: string, body?: unknown, who?: string) => Promise<any>} call
 * @param {any} guest guest request function
 * @param {(f: () => Promise<boolean>) => Promise<boolean>} waitUntil
 * @returns {Promise<any>} the invited guest (id, cookie)
 */
export async function checkGuestLine(list, call, guest, waitUntil) {
  const line = list.body.guests.find((/** @type {any} */ g) => g.name === 'Anna');
  ok(['user_id', 'name', 'state', 'invitation_until', 'expires_at', 'permanent', 'account_created_at'].every((k) => k in line
    ), 'Zeile: state, invitation_until, expires_at, permanent, account_created_at');
  const anna = await guestInvite(call, guest, 'Chris');
  ok(await waitUntil(async () => (await call('GET', 'gateway/guests')).body.guests.find((/** @type {any} */ g) => g.user_id === anna.id)?.state === 'active'
    ), 'Chris: die App kennt das Konto');
  return anna;
}

/**
 * The stored catalog setting of the app database (text, empty if none).
 * @param {{ data: string }} app
 * @returns {string}
 */
export function storedCatalog(app) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'), { readOnly: true });
  const stored = String(db.prepare("SELECT value FROM settings WHERE key = 'gateway_catalog'").get()?.value || '');
  db.close();
  return stored;
}

/**
 * Plan the wish "Vase" and mark it printed.
 * @param {(method: string, route: string, body?: unknown, who?: string) => Promise<any>} call
 * @param {(title: string) => Promise<any>} appWish
 * @returns {Promise<{ id: number, day: string }>} the wish and a pickup day two days ahead
 */
export async function printedWish(call, appWish) {
  const id = (await appWish('Vase')).id;
  await call('POST', `wishes/${id}/plan`);
  await call('PUT', `wishes/${id}`, { status: 'printed' });
  return { id, day: localDay(2) };
}

/**
 * Check the answer of the pickup request (ready, hint and appointment).
 * @param {any} pick answer
 * @param {string} day expected day
 * @param {string} label text of the check
 * @returns {void}
 */
export function pickupOk(pick, day, label) {
  ok(pick.status === 200 && pick.body.ready_for_pickup === true && pick.body.pickup_hint === 'Tür links' && pick.body.appointment?.day === day
    && pick.body.appointment.time === '16:30',
  `${label} (${pick.status} ${pick.text.slice(0, 200)})`);
}
