// Shared source for app and gateway (concept 4.1): gateway/lib/password.js is an identical copy (check: node layerholm/shared/sync-check.mjs).
// Strict password policy of the guest accounts. Today only the gateway needs it (gateway/lib/guest-api.js); the app has no second version.
// Entry points: passwordRules, passwordDefects. The gateway imports nothing from the app, so the code lives in both folders.
/** Minimum length of the strict policy */
export const PASSWORD_MIN_STRICT = 12;
/** Length of a "simple sequence" (1234, abcd, aaaa) */
export const SEQUENCE_LENGTH = 4;
/** Shorter names do not count in the name check */
export const NAME_MIN = 3;
/**
 * Common passwords and word parts (self-made list, lower case, no digits; German and English words, one string per line). The check asks whether the
 * password, lower-cased and with digits/special characters read as letters (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, at sign→a, $→s), contains an entry.
 */
export const PASSWORD_FREQUENT = [
  'passwort password kennwort geheim qwertz qwerty asdfgh yxcvbn hallo willkommen welcome letmein admin login master sommer',
  'winter fruehling herbst sonne schatz liebe ichliebedich iloveyou monkey dragon football fussball baseball superman',
  'batman pokemon princess sunshine shadow freedom whatever trustno starwars hunter killer computer internet samsung iphone',
  'google microsoft schalke borussia bayern werder hamburg berlin muenchen deutschland germany mustermann test abcabc',
  'drucker printer filament bambu prusa creality',
].flatMap((line) => line.split(' '));

/**
 * Password "read": lower case, common substitute characters as letters, everything but letters removed (to compare with PASSWORD_FREQUENT).
 * @param {string} password
 * @returns {string}
 */
export function passwordRead(password) {
  /** @type {Record<string, string>} */
  const substitutes = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };
  return String(password).toLowerCase().replace(/[013457@$!]/g, (z) => substitutes[z]).replace(/ä/g, 'ae').replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');
}

/**
 * Does the password contain a simple sequence or repetition (four equal characters, four ascending or descending characters like 1234,
 * abcd, 4321, or four keys of a keyboard row)?
 * @param {string} password
 * @returns {boolean}
 */
export function passwordHasSequence(password) {
  const text = String(password).toLowerCase();
  if (/(.)\1\1\1/.test(text)) return true;
  const rows = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertzuiopü', 'qwertyuiop', 'asdfghjklöä', 'yxcvbnm', 'zxcvbnm'];
  for (let i = 0; i + SEQUENCE_LENGTH <= text.length; i++) {
    const piece = text.slice(i, i + SEQUENCE_LENGTH), backwards = piece.split('').reverse().join('');
    if (rows.some((row) => row.includes(piece) || row.includes(backwards))) return true;
  }
  return false;
}

/**
 * All rules of the strict password policy with their result (for the "what is still missing" display and the check on the server).
 * @param {string} password
 * @param {string[]} names account name, name from the invitation … (must not be contained; shorter than 3 characters does not count)
 * @returns {Array<{ key: string, text: string, ok: boolean }>}
 */
export function passwordRules(password, names) {
  const pw = String(password || ''), lower = pw.toLowerCase();
  // whole name and every name part (first, last): "Erika Muster" also blocks "erika" and "muster"
  const nameParts = (names || []).flatMap((n) => { const s = String(n || '').trim().toLowerCase(); return [s, ...s.split(/[ ._,-]+/)]; });
  const forbidden = ['layerholm', ...nameParts].filter((n) => n.length >= NAME_MIN);
  const readable = passwordRead(pw);
  return [
    { key: 'length', text: `mindestens ${PASSWORD_MIN_STRICT} Zeichen`, ok: pw.length >= PASSWORD_MIN_STRICT },
    { key: 'upper', text: 'ein Großbuchstabe', ok: /\p{Lu}/u.test(pw) },
    { key: 'lower', text: 'ein Kleinbuchstabe', ok: /\p{Ll}/u.test(pw) },
    { key: 'digit', text: 'eine Ziffer', ok: /\d/.test(pw) },
    { key: 'special', text: 'ein Sonderzeichen (z. B. ! ? # % & -)', ok: /[^\p{L}\p{N}]/u.test(pw) },
    { key: 'name', text: 'nicht den Namen oder „layerholm“ enthalten', ok: !forbidden.some((n) => lower.includes(n)) },
    { key: 'sequence', text: 'keine einfachen Folgen oder Wiederholungen (1234, abcd, aaaa)', ok: !passwordHasSequence(pw) },
    { key: 'common', text: 'kein häufiges Passwort oder Wort wie „Passwort“, „Hallo“, „Sommer“', ok: !PASSWORD_FREQUENT.some((w) => readable.includes(w)) },
  ];
}

/** What the strict policy still lacks (empty = met). @param {string} password @param {string[]} names @returns {string[]} */
export const passwordDefects = (password, names) => passwordRules(password, names).filter((r) => !r.ok).map((r) => r.text);
