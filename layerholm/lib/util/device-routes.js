// Routes a device (scale, chip reader) may open with its own key – without login, POST only.
// Each route stands on its own, with exactly its method. Everything not listed here stays closed to the key
// (401), including other methods on the same paths and all other paths under /api/scale/.
// The routes of scale "level 2" (level2: true) apply only while the "scale level 2" switch is on (setting scale_level2). The job poll (restWeigh: true)
// is also open while "weigh with scale" is on (setting scale_rest): the scale has to learn that the app waits for a weight.

/**
 * An allowed route.
 * @typedef {object} DevicePath
 * @property {string} method HTTP method (always POST)
 * @property {string|RegExp} path whole path (string) or pattern that matches the whole path
 * @property {boolean} [level2] only with the "scale level 2" switch on
 * @property {boolean} [restWeigh] a level 2 route that the "weigh with scale" switch opens as well
 */

/** @type {DevicePath[]} */
export const DEVICE_PATHS = [
  { method: 'POST', path: '/api/scale' },            // measurement (since level 1)
  { method: 'POST', path: '/api/spooltag/raw' },     // chip reader
  // ---- Level 2 ----
  { method: 'POST', path: /^\/api\/scale\/\d{1,9}\/book$/, level2: true }, // W1: book own measurement (last 10 minutes)
  { method: 'POST', path: '/api/scale/recent', level2: true },             // W2/W5: one page (8 spools, offset) to choose from
  { method: 'POST', path: '/api/scale/pending', level2: true, restWeigh: true }, // which job is the app waiting for (stock weighing, weigh with scale)?
];

/**
 * May a device with a key make this request (without checking the key itself)?
 * @param {string} method HTTP method
 * @param {string} pathname path of the request (already cleaned)
 * @param {boolean} level2 is the "scale level 2" switch on?
 * @param {boolean} [restWeigh] is "weigh with scale" on?
 * @returns {boolean}
 */
export function isDevicesWay(method, pathname, level2, restWeigh = false) {
  return DEVICE_PATHS.some((w) => w.method === method && (!w.level2 || level2 || (!!w.restWeigh && restWeigh))
    && (typeof w.path === 'string' ? w.path === pathname : w.path.test(pathname)));
}
