// Old words that the round-trip tests (rollback-*-real-old) compare against. They are data of the previous version, so they live here.

/** Name of a row that the previous app creates in the d2 test. */
export const OLD_APP_ROW = 'in der alten Fassung';

/** Fields of the stored encryption setting after the update: the English fields plus the old ones as an echo. */
export const SETTING_WITH_ECHO = ['enabled', 'key', 'since', 'an', 'schluessel', 'seit'];

/**
 * The d4 rows of the previous version in the words of the new version (kinds, result, stored counters of the deletion log).
 * @param {string} text rows as JSON text
 * @returns {string}
 */
export function d4WordsNow(text) {
  return text.replaceAll('selbst', 'self').replaceAll('admin_konto', 'admin_account').replaceAll('abgelehnt', 'rejected')
    .replaceAll('\\"konten\\":', '\\"accounts\\":').replaceAll('\\"wuensche\\":', '\\"wishes\\":');
}
