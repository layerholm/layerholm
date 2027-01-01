// The shape of API keys (lib/core/interface.js), in one place: the sign-in by Bearer header and every part that blanks keys before
// text reaches a file (lib/util/log.js, lib/core/diagnosis-redact.js) must know the same beginnings, also those of earlier versions.
import fs from 'node:fs';

/** Start of the keys the app creates */
export const KEY_PREFIX = 'lh_';
/** Starts that stay valid for keys of earlier versions (data: lib/util/legacy/key-prefixes.json) */
const OLD_PREFIXES = /** @type {string[]} */ (JSON.parse(fs.readFileSync(new URL('./legacy/key-prefixes.json', import.meta.url), 'utf8')).old);
const ANY_PREFIX = `(?:${[KEY_PREFIX, ...OLD_PREFIXES].join('|')})`;

/** Header Authorization: „Bearer lh_…“ with a key 30–80 characters long after the beginning; group 1 = the key */
export const BEARER_KEY_PATTERN = new RegExp(`^Bearer\\s+(${ANY_PREFIX}[A-Za-z0-9_-]{30,80})$`);
/**
 * A key anywhere in a text; group 1 = its beginning. Shorter than a key can be (16 characters), so a cut off key is blanked too;
 * the start that the list of keys shows (7 characters) stays readable.
 */
export const KEY_IN_TEXT = new RegExp(`(?<![A-Za-z0-9])(${ANY_PREFIX}|lh[arc]_)[A-Za-z0-9_-]{16,}`, 'g'); // lha_, lhr_, lhc_: assistant tokens and codes
