// One wish with everything the sync protocol carries for a wish, there and back (package S1): the guest sends title, link, material, colours, quantity,
// note, purpose and wanted date, a message and a pickup appointment; the app answers with progress, a parts list, the photo of the finished print, the
// pickup hint and an appointment. Every field is compared on the other side, so a key that is renamed on one side only shows up as a missing value.
import { germanKeysIn } from '../layerholm/shared/sync-names.js';
import { NEW_ROOT } from './sync-protocol-helpers.mjs';
import { oldReport, purposeWord } from './legacy/sync-names-p2.mjs';
import { appWish, gatewayWish, messagesOf, pngUrl } from './sync-protocol-scenario.mjs';
import { localDay } from './local-day.mjs';

/** Wanted date of the wish: the gateway takes days from today up to a year ahead. */
const WANTED = localDay(150);
const WISH = { title: 'Dose', link: 'https://example.org/dose', material: 'PETG', colors: [{ name: 'Rot', hex: '#ff0000' }, { name: 'Blau', hex: '#0000ff' }],
  quantity: 3, note: 'Bitte glatt', purpose: 'outdoor', wanted_by: WANTED };
const DAY_MS = 86_400_000;
/** A day inside the window of the appointment (today to 60 days) in the form of the gateway. @param {number} days @returns {string} */
const dayIn = (days) => localDay(days);

/**
 * The wish of the guest with all its fields and a message arrives in the app.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ cookie: string }} anna
 * @param {string} title title of the wish (unique per round)
 * @returns {Promise<{ id: number, ref: string }>}
 */
async function toApp(h, ok, anna, title) {
  const made = await h.guest('POST', '/api/wishes', { ...WISH, title }, anna.cookie);
  ok(made.status === 200 && !!made.data?.ref, `S1: the guest sends the wish (${made.status})`);
  ok(await h.until(async () => !!(await appWish(h, title))), 'S1: the wish arrives in the app');
  const w = await appWish(h, title);
  ok(w.link === WISH.link && w.material === 'PETG' && w.qty === 3 && w.note === 'Bitte glatt', 'S1: link, material, quantity and note arrive');
  ok(w.purpose === purposeWord(h.appRoot !== NEW_ROOT, WISH.purpose) && w.wanted_by === WANTED, 'S1: purpose and wanted date arrive');
  ok(w.color === 'Rot' && w.color_hex === '#ff0000' && w.more_colors?.[0]?.color === 'Blau' && w.more_colors[0].hex === '#0000ff', 'S1: both colours arrive');
  await h.guest('POST', `/api/wishes/${made.data.ref}/message`, { text: 'Bitte vor dem Sommer' }, anna.cookie);
  ok(await h.until(async () => messagesOf(await appWish(h, title)).some((n) => n.text === 'Bitte vor dem Sommer')), 'S1: the message arrives');
  return { id: w.id, ref: made.data.ref };
}

/**
 * Progress, parts list and photo go from the app to the guest.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ cookie: string }} anna
 * @param {{ id: number, ref: string }} w
 * @param {string} title
 * @returns {Promise<void>}
 */
async function progress(h, ok, anna, w, title) {
  await h.call('POST', `wishes/${w.id}/plan`);
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, w.ref)).parts_total === 3), 'S1: progress 0 of 3 reaches the guest');
  const first = (await appWish(h, title)).parts[0];
  await h.call('POST', `wishes/${w.id}/parts`, { parts: [{ id: first.id, qty: 2, material: 'PETG', color: 'Rot', color_hex: '#ff0000' },
    { qty: 1, material: 'PLA', color: 'Schwarz', color_hex: '#111111' }] });
  ok(await h.until(async () => ((await gatewayWish(h, anna.cookie, w.ref)).parts || []).length === 2), 'S1: the parts list reaches the guest');
  for (const row of (await appWish(h, title)).parts) await h.call('POST', `wishes/${w.id}/parts`, { mark: row.id });
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, w.ref)).parts_done === 3), 'S1: progress 3 of 3 reaches the guest');
  ok((await h.call('PUT', `gateway/wish/${w.id}/photo`, { photo: pngUrl() })).status === 200, 'S1: the photo of the finished print is sent');
  ok(await h.until(async () => (await gatewayWish(h, anna.cookie, w.ref)).photo === true), 'S1: the guest sees that the photo is there');
  ok((await h.guest('GET', `/api/wishes/${w.ref}/photo`, undefined, anna.cookie)).status === 200, 'S1: the guest gets the photo');
}

/**
 * Pickup hint, appointment of the workshop (the guest agrees) and appointment of the guest (the workshop confirms).
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ cookie: string }} anna
 * @param {{ id: number, ref: string }} w
 * @returns {Promise<void>}
 */
async function pickup(h, ok, anna, w) {
  const path = `gateway/wish/${w.id}/pickup`, seen = () => gatewayWish(h, anna.cookie, w.ref), asked = async () => (await h.call('GET', path)).body.appointment;
  await h.call('PUT', path, { ready_for_pickup: true, pickup_hint: 'Bitte klingeln', appointment: { day: dayIn(2), time: '16:30' } });
  ok(await h.until(async () => (await seen()).pickup_note === 'Bitte klingeln' && /^\d{4}-\d{2}-\d{2}$/.test((await seen()).ready_day)),
    'S1: pickup hint and day reach the guest');
  ok(await h.until(async () => { const t = (await seen()).appointment; return t?.day === dayIn(2) && t.time === '16:30' && t.by === 'workshop' && t.state === 'proposed'; }),
    'S1: the proposal of the workshop reaches the guest');
  ok((await h.guest('POST', `/api/wishes/${w.ref}/accept`, { day: dayIn(2), time: '16:30' }, anna.cookie)).status === 200, 'S1: the guest agrees');
  ok(await h.until(async () => (await asked())?.state === 'confirmed'), 'S1: the app takes over the agreement');
  await h.call('PUT', path, { appointment: null });
  ok(await h.until(async () => (await seen()).appointment === null), 'S1: the appointment is removed in the gateway');
  ok((await h.guest('POST', `/api/wishes/${w.ref}/appointment`, { day: dayIn(3), time: '09:15' }, anna.cookie)).status === 200, 'S1: the guest proposes an appointment');
  ok(await h.until(async () => { const t = await asked(); return t?.by === 'guest' && t.day === dayIn(3) && t.time === '09:15'; }),
    'S1: the app takes over the proposal of the guest');
  await h.call('PUT', path, { confirm_appointment: true, appointment_seen: { day: dayIn(3), time: '09:15' } });
  ok(await h.until(async () => (await seen()).appointment?.state === 'confirmed'), 'S1: the guest sees the confirmation');
}

/**
 * The line of a wish in the document of Art. 15 (found by its reference, wherever the document keeps its wishes).
 * @param {any} node part of the document
 * @param {string} ref reference of the wish
 * @returns {Record<string, any>|undefined}
 */
function lineOf(node, ref) {
  if (!node || typeof node !== 'object') return undefined;
  if (!Array.isArray(node) && node.ref === ref) return node;
  for (const v of Object.values(node)) { const found = lineOf(v, ref); if (found) return found; }
  return undefined;
}

/**
 * The document the guest downloads (Art. 15) has the wish with every field: the current gateway gives the current names, a previous gateway its German ones
 * (read through the table of the wire), and no old name leaks into the current document.
 * @param {any} h
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ cookie: string }} anna
 * @param {{ ref: string }} w
 * @param {string} title
 * @returns {Promise<void>}
 */
async function report(h, ok, anna, w, title) {
  const isNew = h.gatewayRoot === NEW_ROOT;
  const a = isNew ? (await h.guest('GET', '/api/auth/data-access', undefined, anna.cookie)).data : await oldReport(`http://127.0.0.1:${h.ports.guestPort}`, anna.cookie);
  const line = lineOf(a, w.ref) || {};
  ok(line.title === title && line.quantity === 3 && line.purpose === 'outdoor' && line.wanted_by === WANTED, 'S1: the report has title, quantity, purpose and date');
  ok(line.colors?.length === 2 && line.parts_total === 3 && line.parts_list?.length === 2 && line.parts_list[0].quantity >= 1, 'S1: the report has colours, progress and parts');
  ok(line.pickup_hint === 'Bitte klingeln' && line.appointment?.state === 'confirmed' && line.finished_print_photo && line.note === 'Bitte glatt',
    'S1: the report has pickup, appointment, photo and note');
  if (isNew) ok(germanKeysIn(a).length === 0, `S1: no old name leaks into the document of the guest (${germanKeysIn(a).join(', ')})`);
}

/**
 * The whole round of one wish through the wire, with the guest side and the app side checked field by field.
 * @param {any} h connected harness (see connect)
 * @param {(c: unknown, m: string) => void} ok
 * @param {{ id: number, cookie: string }} anna the logged-in guest
 * @param {string} [title] title of the wish (unique per round)
 * @returns {Promise<{ id: number, ref: string }>} the wish
 */
export async function wishRound(h, ok, anna, title = WISH.title) {
  const w = await toApp(h, ok, anna, title);
  await progress(h, ok, anna, w, title);
  await pickup(h, ok, anna, w);
  await report(h, ok, anna, w, title);
  return w;
}
