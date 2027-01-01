// Extra camera per printer (feature "extra_camera", Settings › Printer): a separate camera next to the printer, e.g. a
// Raspberry Pi with a camera or an IP camera with a still-image address. Only an admin enters the address; it replaces the
// camera image of the printer (test camera, Telegram, photo at end of print, timelapse).
// Only exactly this address is fetched: no redirects, no "user:password@", at most 10 MB;
// whether it really is an image is checked afterwards by snapshot() in lib/printers/bambu.js (lib/util/image-signature.js).
// Credentials in the query (?user=...&password=...) are allowed because many IP cameras want them that way. Therefore only
// an admin gets to see the address (lib/auth/auth.js, lib/db/tables-routes.js); everyone else sees the image through the server.
import { readWithLimit } from '../printers/adapters/common.js';
import { schemeMissing, schemeMissingText } from '../util/util.js';

/** Shown name of the feature in the log, and the area of the log it is written to. */
export const CAMERA_LABEL = 'Zusatzkamera';
export const CAMERA_LOG_AREA = 'Drucker';

/** http(s)://host[:port][/path?query] - without user/password ("@") and without fragment ("#") */
const CAMERA_URL_RE = /^https?:\/\/[\w.-]+(:\d{1,5})?(\/[\w./%?&=+~:,;!-]*)?$/i;
/** Maximum length of the address */
const MAX_CAMERA_URL = 300;
/** Time limit per still image */
const TIME_MS = 10000;
/** Highest valid port */
const MAX_PORT = 65535;

/**
 * Check the input of the extra camera: empty = no extra camera.
 * @param {unknown} text input
 * @returns {string} cleaned address or ''
 * @throws {Error} understandable message for an invalid address
 */
export function cameraUrlCheck(text) {
  const s = String(text ?? '').trim();
  if (!s) return '';
  if (schemeMissing(s)) throw new Error(schemeMissingText('Zusatzkamera', 'http://192.168.1.50/snapshot'));
  if (s.length > MAX_CAMERA_URL || !CAMERA_URL_RE.test(s)) {
    throw new Error('Zusatzkamera: Adresse ungültig (http:// oder https://, IP oder Name, optional :Port und Pfad, ohne name:passwort@)');
  }
  const port = Number((s.match(/^https?:\/\/[^/:?]+:(\d+)/i) || [])[1] || 0);
  if (port > MAX_PORT || !URL.canParse(s)) throw new Error('Zusatzkamera: Port ungültig');
  return s;
}

/**
 * Reason for an error answer of the camera.
 * @param {number} status HTTP status
 * @returns {string}
 */
const statusText = (status) => (status === 401 || status === 403
  ? `Zusatzkamera verlangt eine Anmeldung (HTTP ${status}). name:passwort@ in der Adresse geht nicht. Nimmt die Kamera Benutzer und Passwort `
    + 'im Pfad oder als Parameter an (z. B. ?user=…&password=…), trag die Adresse so ein' : `Zusatzkamera: HTTP ${status}`);

/**
 * Fetch one still image of the extra camera (unchecked; the caller does the image check).
 * @param {string} url checked address (cameraUrlCheck)
 * @returns {Promise<Buffer>}
 */
export async function extraCameraImage(url) {
  let r;
  try {
    r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIME_MS), headers: { Accept: 'image/*' } });
  } catch {
    throw new Error('Zusatzkamera nicht erreichbar (Adresse prüfen, keine Weiterleitungen)');
  }
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error(statusText(r.status)); } // ignore the cancel error
  return readWithLimit(r, undefined, 'Zusatzkamera: Bild');
}
