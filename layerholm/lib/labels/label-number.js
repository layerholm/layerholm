// Read the batch number from the label (function "label_number"): photo → local text recognition (Tesseract, only on this machine, no
// external service) → number like "C29/005" (Filament Unger prints no barcode, only this number).
//   POST codes/ocr { image: data:image/…;base64,… } → { number: string|null }
// The app then assigns the number to a variety like a barcode (lib/inventory/variety-profile.js, GET codes/<number>).
import { recognize } from '../billing/receipt-reader/ocr.js';
import { findBatchesNumber } from '../util/barcode.js';

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
/** Recognition one after another: two runs at once slow the server down (the queue lives in recognize) – only the time limit here */
const OCR_TIMEOUT_MS = 60000;

/**
 * Read the batch number from a photo.
 * @param {{ HttpError: import('../core/types.js').HttpErrorClass, featOn: (key: string) => boolean }} deps
 * @param {Record<string, any>} body request with image (data URL)
 * @returns {Promise<{ number: string|null, text?: string }>} number = null: nothing suitable found
 */
export async function readBatchNumber({ HttpError, featOn }, body) {
  if (!featOn('label_number')) throw new HttpError(403, 'Nummer vom Etikett lesen ist unter Einstellungen › Funktionen abgeschaltet');
  const m = String(body.image || '').match(DATA_URL);
  if (!m) throw new HttpError(400, 'Bild fehlt (JPEG/PNG)');
  let text;
  try { text = await recognize(Buffer.from(m[2], 'base64'), m[1] === 'jpeg' ? 'jpg' : m[1], { timeoutMs: OCR_TIMEOUT_MS }); } catch (e) {
    throw new HttpError(503, `Texterkennung nicht möglich: ${e.message}`);
  }
  return { number: findBatchesNumber(text) };
}
