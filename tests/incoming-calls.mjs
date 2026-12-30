// Calls around the incoming list shared by tests/inflow-booking-test.mjs and tests/incoming-shipping-test.mjs.

/**
 * Helpers on one server.
 * @param {(method: string, path: string, body?: any) => Promise<any>} call client of tests/helpers.mjs
 */
export function incomingCalls(call) {
  /** Incoming entry by shop, or undefined. @param {string} shop @returns {Promise<any>} */
  const entry = async (shop) => (await call('GET', 'incoming')).body.find((x) => x.shop === shop);
  /** New incoming entry. @param {string} shop @param {any[]} items @param {Record<string, any>} [more] @returns {Promise<any>} */
  const order = async (shop, items, more = {}) => {
    await call('POST', 'incoming', { draft: { shop, items, ...more } });
    return entry(shop);
  };
  /** Book like the app: the loaded draft with the reference to its entry. @param {any} x @param {Record<string, any>} [change] @returns {Promise<any>} */
  const book = (x, change = {}) => call('POST', 'receipt', { ...x.draft, incoming_id: x.id, ...change });
  /** A spool line. @param {string} material @param {Record<string, any>} [more] @returns {Record<string, any>} */
  const spool = (material, more = {}) => ({ kind: 'spool', manufacturer: 'Test', material, color: 'Rot', weight_g: 1000, price: '20', qty: 1, ...more });
  return { entry, order, book, spool };
}
