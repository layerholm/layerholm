// Access for devices (scale, chip reader) with their own key: check of the X-Scale-Key header, brake for wrong keys, limit per minute
// and the optional separate key for the chip reader. The routes themselves live in lib/util/device-routes.js.
import { monoMs } from '../util/clock.js';
import crypto from 'node:crypto';
import { sameConstantTime } from '../util/util.js';
import { brakeAddressOf } from '../auth/auth.js';
import { createKeyThrottle } from '../http/key-throttle.js';

// Limits per key (a2cd2-01): the scale reports rarely; anyone asking more often gets 429
const DEVICE_MAX_PER_MINUTE = 120;
const MS_MINUTE = 60000, MS_HOUR = 3600000;
/** the warning to the log remembers at most this many addresses */
const WARNED_MAX = 500;
/** length of the random key in bytes (gives 24 hex characters) */
const KEY_BYTES = 12;
// Routes on which the chip reader's own key applies (a2cd2-06)
const READER_WAY = '/api/spooltag/';

/**
 * Check of the device key: the scale may send without the app password if the X-Scale-Key header matches. After several
 * wrong keys from one address, 429 (audit run 5, A1-H3). The correct key is limited to DEVICE_MAX_PER_MINUTE requests per minute
 * (a2cd2-01). If a separate key is set for the chip reader (scale_reader_key), it applies only to /api/spooltag/…
 * and the scale key no longer applies there; by default one shared key applies (a2cd2-06).
 * @param {import('../core/types.js').GetSettingsFn} getSettings
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {(level: string, area: string, text: string) => void} [logEvent]
 * @returns {(req: any, path?: string) => boolean}
 */
export function createScalesAccess(getSettings, HttpError, logEvent) {
  const throttle = createKeyThrottle(HttpError, 'Waagen-Schlüssel');
  /** @type {Map<string, number>} address → time of the last warning written to the log */
  const warned = new Map();
  /** @type {Map<string, { n: number, t: number }>} key kind → requests in the current minute */
  const rate = new Map();
  /** Count a request, 429 above the limit. @param {string} kind @returns {void} */
  function count(kind) {
    const now = monoMs(), slot = rate.get(kind);
    if (!slot || now - slot.t >= MS_MINUTE) { rate.set(kind, { n: 1, t: now }); return; }
    if (++slot.n > DEVICE_MAX_PER_MINUTE) throw new HttpError(429, 'Zu viele Anfragen von der Waage, in einer Minute wieder versuchen');
  }
  /** Report a blocked address to the log at most once per hour. @param {string} address @returns {void} */
  function warn(address) {
    const now = monoMs();
    if (!logEvent || now - (warned.get(address) ?? -Infinity) < MS_HOUR) return;
    if (warned.size > WARNED_MAX) warned.clear();
    warned.set(address, now);
    logEvent('warn', 'Sicherheit', `Geräte-Schlüssel: zu viele falsche Versuche von ${address}, die Adresse wird gesperrt`);
  }
  return (req, path = '') => {
    // only from the home network: the scale sits there, a leaked key must not book anything from outside (audit run 6, A1-05)
    if (req.isExternal) return false;
    const settings = getSettings();
    const reader = path.startsWith(READER_WAY) && !!settings.scale_reader_key;
    const key = reader ? settings.scale_reader_key : settings.scale_key;
    const sent = String(req.headers['x-scale-key'] || '');
    if (!key || !sent) return false;
    const address = brakeAddressOf(req);
    const ok = sameConstantTime(sent, String(key));
    // the correct key always passes the brake for wrong keys, only the number of requests per minute is limited (A8a-03)
    if (ok) { throttle.success(address); count(reader ? 'reader' : 'scale'); return true; }
    try { throttle.check(address); } catch (e) { warn(address); throw e; }
    throttle.failedAttempt(address);
    return false;
  };
}

/**
 * Key of the scale; generated randomly on first call (or on request anew) and stored.
 * @param {import('../core/types.js').GetSettingsFn} getSettings
 * @param {(key: string, value: unknown) => unknown} setSetting
 * @returns {(renew?: boolean) => string} the key (24 hex characters)
 */
export function createScaleKey(getSettings, setSetting) {
  return (renew = false) => {
    let key = getSettings().scale_key;
    if (!key || renew) { key = crypto.randomBytes(KEY_BYTES).toString('hex'); setSetting('scale_key', key); }
    return key;
  };
}

/**
 * Separate key for the chip reader (setting scale_reader_key): create, renew or remove (then the shared key applies again).
 * @param {import('../core/types.js').GetSettingsFn} getSettings
 * @param {(key: string, value: unknown) => unknown} setSetting
 * @returns {(enabled: boolean, renew?: boolean) => string|null} returns the key or null
 */
export function createReaderKey(getSettings, setSetting) {
  return (enabled, renew = false) => {
    const old = String(getSettings().scale_reader_key || '');
    if (!enabled) { if (old) setSetting('scale_reader_key', ''); return null; }
    if (old && !renew) return old;
    const fresh = crypto.randomBytes(KEY_BYTES).toString('hex');
    setSetting('scale_reader_key', fresh);
    return fresh;
  };
}
