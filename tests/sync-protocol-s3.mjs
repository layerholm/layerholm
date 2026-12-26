// Package S3 (keys of files, photos, information, self-test, hints and settings are English inside the app and the gateway, the wire stays): the flows that
// carry the S3 keys. Every step compares an effect on the OTHER side, so a key that is renamed on one side only shows up as a missing value:
//  - settings: the app sends delete_days, ip_days, app_delete, workshop, contact, guests_are_customers, imprint, privacy_policy (command settings_set) and the access
//    choice (from_outside, protection); the gateway stores them under its English setting names and answers with from_outside and protection;
//  - self-test, hints, check value and "files on" travel in every answer of the event list and show up in the status of the app;
//  - files: file_id of the event, the file list of the wish (size_bytes), the result of the check (result) and the virus name (signature);
//  - photos: the switch guest_images of the command features_set, the information for the guest (Art. 15) has the current names;
//  - the wire itself: error body, event answer and the 404 before the dialect is known, in every protocol the gateway under test speaks (9 German, 10 and 11 English names).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { phoneJpeg } from './gateway-photo-builders.mjs';
import { setFeatures } from './helpers.mjs';
import { NEW_ROOT, protocolOfRoot } from './sync-protocol-helpers.mjs';
import { appWord, oldReport, oldRoute, separationWords } from './legacy/sync-names-p2.mjs';
import { inviteGuest } from './sync-protocol-scenario.mjs';
import { signedHeaders } from '../layerholm/gateway/lib/signature.js';
import { germanKeysIn, keysFromWire9, keysToWire9, targetToWire9, valuesFromWire10, valuesFromWire9, valuesToWire10, valuesToWire9 } from '../layerholm/shared/sync-names.js';

const OK_STATUS = 200;
const DAYS_BASE = 41;
const STL_TRIANGLES = 4;
const STL_HEADER_BYTES = 84;
const STL_TRIANGLE_BYTES = 50;
const STL_COUNT_OFFSET = 80;

/**
 * Binary STL with a number of triangles (the check of the app accepts any bytes with a right count).
 * @param {number} n
 * @returns {Buffer}
 */
export function stl(n = STL_TRIANGLES) {
  const b = Buffer.alloc(STL_HEADER_BYTES + STL_TRIANGLE_BYTES * n, 1);
  b.writeUInt32LE(n, STL_COUNT_OFFSET);
  return b;
}

/**
 * Rows of a table of the gateway database (read without the gateway).
 * @param {any} h
 * @param {string} sql
 * @param {...unknown} args
 * @returns {any[]}
 */
function gatewayRows(h, sql, ...args) {
  const db = new DatabaseSync(path.join(h.gatewayData, 'gateway.db'), { readOnly: true });
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}

/**
 * One setting of the gateway under its English name, as text ('' if there is none).
 * @param {any} h
 * @param {string} key
 * @returns {string}
 */
const gatewaySetting = (h, key) => String(gatewayRows(h, 'SELECT value FROM settings WHERE key = ?', key)[0]?.value ?? '');

/**
 * Raw request (bytes) to the guest port of the gateway.
 * @param {any} h
 * @param {string} method
 * @param {string} target
 * @param {Buffer} body
 * @param {string} cookie
 * @returns {Promise<{ status: number, data: any }>}
 */
async function rawGuest(h, method, target, body, cookie) {
  const url = `http://127.0.0.1:${h.ports.guestPort}${h.gatewayRoot === NEW_ROOT ? target : oldRoute(target)}`;
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/octet-stream', Cookie: cookie }, body });
  const text = await r.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = {}; }
  return { status: r.status, data };
}

/**
 * Settings of the app that become the fields of the command settings_set: the gateway stores them, the guest sees the periods in the information.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {number} n number of the round
 * @returns {Promise<void>}
 */
export async function settingsFlow(h, ok, tag, n) {
  const days = DAYS_BASE + n;
  const put = await h.call('PUT', 'settings', { gateway_delete_days: days, gateway_ip_days: 3, gateway_guest_delete: n % 2, biz_name: `Werkstatt ${tag}`,
    guest_privacy_contact: `dsb-${tag}@example.test`, guest_customers: 1, guest_imprint: `Impressum ${tag}`, guest_privacy_policy: `Erklärung ${tag}` });
  ok(put.status === OK_STATUS, `${tag} settings: saved in the app (${put.status})`);
  ok(await h.until(() => gatewaySetting(h, 'delete_days') === String(days)), `${tag} settings: the gateway has delete_days (${gatewaySetting(h, 'delete_days')})`);
  ok(await h.until(() => gatewaySetting(h, 'ip_days') === '3'), `${tag} settings: the gateway has ip_days`);
  ok(await h.until(() => gatewaySetting(h, 'app_delete') === String(n % 2)), `${tag} settings: the gateway has app_delete`);
  ok(await h.until(() => gatewaySetting(h, 'workshop').includes(tag) && gatewaySetting(h, 'contact').includes(tag)), `${tag} settings: workshop and contact arrive`);
  ok(await h.until(() => gatewaySetting(h, 'legal_imprint').includes(tag) && gatewaySetting(h, 'legal_privacy').includes(tag)),
    `${tag} settings: guests_are_customers, imprint and privacy_policy arrive`);
  ok(gatewaySetting(h, 'timezone') !== '', `${tag} settings: the timezone arrives`);
}

/**
 * The access choice: the command carries from_outside and protection, the answer carries them back (the app shows what the gateway took over).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @returns {Promise<void>}
 */
export async function accessFlow(h, ok, tag) {
  const put = await h.call('PUT', 'gateway/access', { choice: appWord(h.appRoot !== NEW_ROOT, 'strong_password'), confirmed: true });
  ok(put.status === OK_STATUS, `${tag} access: accepted (${put.status})`);
  ok(await h.until(async () => (await h.call('GET', 'gateway/access')).body.gateway === appWord(h.appRoot !== NEW_ROOT, 'strong_password')),
    `${tag} access: the app shows the answer of the gateway (protection)`);
  ok(await h.until(() => gatewaySetting(h, 'protection').includes(appWord(h.gatewayRoot !== NEW_ROOT, 'strong_password'))), `${tag} access: the gateway stored the protection`);
  const back = await h.call('PUT', 'gateway/access', { choice: appWord(h.appRoot !== NEW_ROOT, 'two_factor'), confirmed: true });
  ok(back.status === OK_STATUS, `${tag} access: second choice accepted`);
  ok(await h.until(async () => (await h.call('GET', 'gateway/access')).body.gateway === appWord(h.appRoot !== NEW_ROOT, 'two_factor')),
    `${tag} access: the answer follows the new choice`);
}

/**
 * Self-test, hints, "files on": the answer of the event list carries them, the status of the app shows them.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @returns {Promise<void>}
 */
export async function statusFlow(h, ok, tag) {
  /** @returns {Promise<any>} status of the gateway link in the app */
  const status = async () => (await h.call('GET', 'gateway/status')).body;
  ok(await h.until(async () => typeof (await status()).self_test?.permission_system === 'boolean'), `${tag} status: the self-test arrives (permission_system)`);
  ok(await h.until(async () => (await status()).gateway_files === true), `${tag} status: files_on arrives (the gateway runs with files)`);
  ok(separationWords(h.appRoot !== NEW_ROOT).includes((await status()).self_test?.separation), `${tag} status: the separation result is a known word`);
}

/**
 * A guest sends a file to a wish: the event names the file (file_id), the app asks the wish for the list (size_bytes), checks the model and reports the result.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {{ cookie: string }} anna
 * @returns {Promise<string>} ref of the wish
 */
export async function fileFlow(h, ok, tag, anna) {
  await setFeatures(h.call, { guest_gateway_files: true });
  const made = await h.guest('POST', '/api/wishes', { title: `Holder ${tag}` }, anna.cookie);
  const ref = made.data.ref;
  const up = await rawGuest(h, 'POST', `/api/wishes/${ref}/file?name=Holder.stl`, stl(), anna.cookie);
  ok(up.status === OK_STATUS, `${tag} file: the gateway takes the file (${up.status})`);
  /** @returns {Promise<any>} the wish of this round in the app */
  const wish = async () => ((await h.call('GET', 'wishes')).body.items || []).find((/** @type {any} */ w) => w.title === `Holder ${tag}`);
  ok(await h.until(async () => (await wish())?.file_name === 'Holder.stl'), `${tag} file: the app has the file at the wish (file_id, size_bytes)`);
  ok(await h.until(async () => (await h.guest('GET', `/api/wishes/${ref}`, undefined, anna.cookie)).data.file?.status === 'checked'),
    `${tag} file: the guest sees "checked" (result reported)`);
  ok(await h.until(() => gatewayRows(h, 'SELECT COUNT(*) AS n FROM files WHERE collected_at IS NOT NULL')[0].n >= 1), `${tag} file: the gateway marks the file as collected`);
  return ref;
}

/**
 * The switch for photos of guests travels as guest_images of the command features_set; a photo of the guest shows up in the information (Art. 15).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {{ id: number, cookie: string }} anna
 * @returns {Promise<void>}
 */
async function photoFlow(h, ok, tag, anna) {
  /** @returns {Promise<any>} options of the gateway for the guest */
  const options = async () => (await h.guest('GET', '/api/wishes/options', undefined, anna.cookie)).data;
  await setFeatures(h.call, { guest_gateway_photos: true });
  ok(await h.until(async () => (await options()).images?.on === true), `${tag} photos: the switch guest_images arrives (on)`);
  const up = await rawGuest(h, 'POST', '/api/images', phoneJpeg({ width: 12, height: 9 }), anna.cookie);
  ok(up.status === OK_STATUS, `${tag} photos: the photo is taken (${up.status})`);
  // the app hands on the document of the gateway: the app before the English names with its German names (read through the table), the new one with the current names
  const raw = (await h.call('GET', `wishes/data-info/${anna.id}`)).body;
  const doc = h.appRoot === NEW_ROOT ? raw : keysFromWire9(raw);
  const info = JSON.stringify(doc);
  ok(/"loose_photos"/.test(info) && /"width_px":\s*12/.test(info) && /"height_px":\s*9/.test(info), `${tag} information: loose photos with width and height`);
  ok(/"loose_files"/.test(info) && /"failed_attempts_counted"/.test(info) && /"open_events"/.test(info), `${tag} information: the format of Art. 15 with the names of the table`);
  ok(/"size_bytes":\s*\d+/.test(info) && /"picked_up_at"/.test(info), `${tag} information: file lines with size and pick-up time`);
  if (h.appRoot === NEW_ROOT) ok(germanKeysIn(doc).length === 0, `${tag} information: no old name in the document of Art. 15 (${germanKeysIn(doc).join(', ')})`);
  const guestUrl = `http://127.0.0.1:${h.ports.guestPort}`;
  const own = h.gatewayRoot === NEW_ROOT ? (await h.guest('GET', '/api/auth/data-access', undefined, anna.cookie)).data : await oldReport(guestUrl, anna.cookie);
  ok(JSON.stringify(own).includes('failed_attempts_counted'), `${tag} information: the guest's own information has the names of the table`);
  await setFeatures(h.call, { guest_gateway_photos: false });
  ok(await h.until(async () => (await options()).images?.on === false), `${tag} photos: the switch guest_images arrives (off)`);
}

/**
 * The sync key of the harness (the key file holds the key as hex text; the field name differs between the states, so the value is found by its form).
 * @param {any} h
 * @returns {Buffer}
 */
export function keyOf(h) {
  const content = JSON.parse(fs.readFileSync(h.keyFile, 'utf8'));
  return Buffer.from(content.key ?? Object.values(content).find((v) => /^[0-9a-f]{64}$/.test(String(v))), 'hex');
}

/**
 * Body of a request in the words and names of one protocol: 11 is the internal form, 10 has the German words, 9 the German names as well.
 * @param {9|10|11} dialect
 * @param {any} body in the internal form
 * @returns {any}
 */
export function bodyIn(dialect, body) {
  if (dialect === 11 || !body) return body;
  return dialect === 10 ? valuesToWire10(body) : keysToWire9(valuesToWire9(body));
}

/**
 * Signed request to the internal port in one protocol.
 * @param {any} h
 * @param {9|10|11} dialect
 * @param {string} method
 * @param {string} target path of protocol 11 with query (the helper translates it)
 * @param {object} [body] in the internal form
 * @returns {Promise<{ status: number, text: string }>}
 */
export async function directRequest(h, dialect, method, target, body) {
  const key = keyOf(h);
  const wire = dialect === 9 ? targetToWire9(target) : target;
  const text = body ? JSON.stringify(bodyIn(dialect, body)) : '';
  const head = signedHeaders(key, { httpMethod: method, path: wire, payload: text, dialect });
  const r = await fetch(`http://127.0.0.1:${h.ports.internalPort}${wire}`, { method, headers: head, body: body ? text : undefined });
  return { status: r.status, text: await r.text() };
}

/**
 * A signed command straight at the internal port in the protocol both sides speak; the answer comes back with the internal names.
 * @param {any} h
 * @param {string} kind command name (internal)
 * @param {Record<string, unknown>} [fields]
 * @param {9|10|11} [dialect] default: what the gateway under test speaks
 * @returns {Promise<{ status: number, data: any, text: string }>}
 */
export async function commandTo(h, kind, fields = {}, dialect = protocolOfRoot(h.gatewayRoot)) {
  const id = `c-${Math.random().toString(16).slice(2, 10)}-${Date.now() % 100000}`;
  const r = await directRequest(h, dialect, 'POST', '/sync/command', { command_id: id, kind, ...fields });
  let data = {};
  try { data = JSON.parse(r.text); } catch { data = {}; }
  const internal = dialect === 9 ? valuesFromWire9(keysFromWire9(data)) : dialect === 10 ? valuesFromWire10(data) : data;
  return { status: r.status, data: internal, text: r.text };
}

/**
 * The names of the wire, read straight from the gateway in every protocol it speaks: error body and event answer (self-test, hints, check value),
 * and the 404 before the dialect is known.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @returns {Promise<void>}
 */
async function wireFlow(h, ok, tag) {
  const speaks = protocolOfRoot(h.gatewayRoot);
  const wire9 = /** @type {any} */ (keysToWire9({ error: 1, self_test: { permission_system: 1 } }));
  const names = { 9: { error: Object.keys(wire9)[0], selfTest: Object.keys(wire9)[1], rights: Object.keys(wire9[Object.keys(wire9)[1]])[0] },
    10: { error: 'error', selfTest: 'self_test', rights: 'permission_system' }, 11: { error: 'error', selfTest: 'self_test', rights: 'permission_system' } };
  for (const dialect of /** @type {Array<9|10|11>} */ ([9, 10, 11]).filter((d) => d <= speaks)) {
    const n = names[dialect];
    const unknown = await directRequest(h, dialect, 'POST', '/sync/command', { command_id: `w${dialect}-${tag}-aaaaaaaa`, kind: 'not_a_command' });
    ok(unknown.status === 400 && unknown.text.startsWith(`{"${n.error}":`), `${tag} wire ${dialect}: the error body says "${n.error}" (${unknown.text.slice(0, 40)})`);
    const events = await directRequest(h, dialect, 'GET', '/sync/events?since=0');
    ok(events.status === OK_STATUS && events.text.includes(`"${n.selfTest}":{"${n.rights}":`),
      `${tag} wire ${dialect}: the event answer has ${n.selfTest} with the names of that protocol`);
    if (dialect !== 9) ok(germanKeysIn(JSON.parse(events.text)).length === 0, `${tag} wire ${dialect}: no old name outside protocol 9`);
  }
  const lost = await fetch(`http://127.0.0.1:${h.ports.internalPort}/sync/not-there`, { headers: signedHeaders(keyOf(h), { httpMethod: 'GET', path: '/sync/not-there' }) });
  ok(lost.status === 404, `${tag} wire: an unknown path is a 404`);
}

/**
 * All flows of the S3 package with one tag (every round has its own names, a guest may be invited only once).
 * @param {any} h connected harness
 * @param {(c: unknown, m: string) => void} ok
 * @param {string} tag
 * @param {number} [n] number of the round
 * @returns {Promise<void>}
 */
export async function s3Round(h, ok, tag, n = 0) {
  const anna = await inviteGuest(h, `Anna${tag}`);
  ok(anna.id > 0 && Boolean(anna.cookie), `${tag} guest invited and logged in`);
  await settingsFlow(h, ok, tag, n);
  await accessFlow(h, ok, tag);
  await statusFlow(h, ok, tag);
  await fileFlow(h, ok, tag, anna);
  await photoFlow(h, ok, tag, anna);
  await wireFlow(h, ok, tag);
}
