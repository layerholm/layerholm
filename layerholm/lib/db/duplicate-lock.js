// Lock against duplicate submission (audit run 9, F9d-10): goods receipt and recording a print booked two receipts or two prints
// when two identical requests arrived shortly after each other (double click, retry by the network, two tabs), and the role was
// charged twice. Invoice, payment and credit note have their own locks; this is the same idea for bookings without a number.
// Only a fingerprint (SHA-256) of the input is remembered, not the input itself: large requests otherwise filled the memory (A9e-02).
import { nameKey } from '../util/name-key.js';
import crypto from 'node:crypto';
import { HttpError } from '../http/http-error.js';
import { germanDay } from '../util/util.js';

/** For this long the same input from the same account counts as a duplicate */
const LOCK_MS = 5000;
/** At most this many fingerprints at once; after that the oldest drops out */
const MAX_ENTRIES = 1000;
/** @type {Map<string, number>} fingerprint → time of the booking (in insertion order, so oldest first) */
const last = new Map();

/**
 * JSON with sorted keys: { a, b } and { b, a } are the same input (F9e-01).
 * @param {unknown} value
 * @returns {string}
 */
function sorted(value) {
  if (Array.isArray(value)) return `[${value.map(sorted).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${sorted(/** @type {Record<string, unknown>} */ (value)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Book only once: the same input from the same account within LOCK_MS a second time → 409. If the first run fails,
 * it does not count (a corrected or repeated input then goes through immediately).
 * @template T
 * @param {string} kind Kind of booking (receipt, print, print:<reserved>)
 * @param {{ id?: number|string|null }|null|undefined} me Signed-in account
 * @param {unknown} body Input
 * @param {() => T} run The actual booking
 * @returns {T}
 */
export function once(kind, me, body, run) {
  const now = Date.now();
  for (const [k, t] of last) if (now - t > LOCK_MS) last.delete(k); else break;
  const account = me && me.id !== undefined && me.id !== null ? me.id : '';
  const key = crypto.createHash('sha256').update(`${kind}\u0000${account}\u0000${sorted(body)}`).digest('base64');
  if (last.has(key)) throw new HttpError(409, 'Das wurde gerade schon gebucht. Prüfe in der Liste, bevor du es noch einmal abschickst.');
  if (last.size >= MAX_ENTRIES) last.delete(/** @type {string} */ (last.keys().next().value));
  last.set(key, now);
  try {
    return run();
  } catch (e) {
    last.delete(key);
    throw e;
  }
}

/** For tests: number of remembered fingerprints and length of the longest key. @returns {{ count: number, longest: number }} */
export const lockState = () => ({ count: last.size, longest: Math.max(0, ...[...last.keys()].map((k) => k.length)) });

// The same receipt booked a second time (same shop, same number) needs a yes: the server answers 409 with `duplicate`,
// the app asks and sends the request again with allow_duplicate (public/basics.js apiBookOnce).

/** Shop names compared without case and surrounding blanks; two receipts without a shop count as the same shop. @param {unknown} v @returns {string} */
const shopKey = (v) => nameKey(String(v ?? '').trim());


/**
 * Stop with 409 if one of the receipts with this number comes from the same shop. Without a number nothing is claimed.
 * @param {{ number: unknown, shop: unknown, rows: Array<Record<string, any>>, allow: unknown }} input rows { date, shop } with the same number
 * @returns {void}
 */
export function refuseBookedNumber({ number, shop, rows, allow }) {
  const no = String(number ?? '').trim();
  if (allow || !no) return;
  const hit = rows.find((r) => shopKey(r.shop) === shopKey(shop));
  if (!hit) return;
  const from = hit.shop ? ` von ${hit.shop}` : '';
  const when = hit.date ? ` am ${germanDay(hit.date)}` : '';
  throw Object.assign(new HttpError(409, `Die Nummer „${no}“${from} hast du schon${when} gebucht.`), { duplicate: true,
    hint: 'Trotzdem buchen: die Anfrage noch einmal mit "allow_duplicate": true senden.' });
}
