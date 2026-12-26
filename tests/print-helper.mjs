// Helper for tests that need prints on given days.

/**
 * Create one print.
 * @param {Function} call API client from tests/helpers.mjs
 * @param {string} name print name
 * @param {string} date day (YYYY-MM-DD)
 * @param {object} [extra] more fields of the print
 * @returns {Promise<any>} answer
 */
export const printOn = (call, name, date, extra = {}) => call('POST', 'prints', { name, date, duration_s: 3600, items: [], ...extra });
