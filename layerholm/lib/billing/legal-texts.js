// Imprint and privacy policy for the guest portal (setting "guests are also customers", guest_customers).
// The operator writes the texts; the app only checks length and characters. The portal shows them as plain text (never as HTML).
import { HttpError } from '../http/http-error.js';

// Entry points: legalText(value), LEGAL_TEXT_MAX.

/** Maximum number of characters per text (the portal rejects longer ones; both texts together fit into the portal's request) */
export const LEGAL_TEXT_MAX = 8000;

/** Characters that do not belong in a text (as in the portal): C0 except tab and line break, C1, line/paragraph separators, direction controls */
const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/**
 * Text for imprint or privacy policy: line breaks stay, other control characters are dropped, line endings become \n, trimmed at the end.
 * Texts that are too long are not silently shortened but rejected (the portal would cut them off otherwise).
 * @param {unknown} value Input
 * @returns {string} cleaned text
 * @throws {HttpError} 400 for non-text or a text that is too long
 */
export function legalText(value) {
  if (value !== null && typeof value === 'object') throw new HttpError(400, 'Ungültiger Text');
  const t = String(value ?? '').replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, ' ').replace(/[ \t]+\n/g, '\n').trim();
  if (t.length > LEGAL_TEXT_MAX) throw new HttpError(400, `Text zu lang (höchstens ${LEGAL_TEXT_MAX} Zeichen)`);
  return t;
}
