// Shared by the test mode scripts: invoice details of an invented seller, the features they need, and a call that must succeed.

/** Features the test mode scripts switch on. */
const FEATURES = { invoicing: true, customers: true, board: true, dunning: true, email: true, yearly_list: true, api_keys: true, monthly_report: true };
/** Invented seller details, enough for a valid invoice. */
const SELLER = { quote_vat_pct: 19, biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt',
  biz_taxno: '12/345/67890', biz_email: 'ich@example.org', biz_phone: '01234 5678', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_pay_days: 14 };
/** Invented address for the customers of the scripts. */
export const ADDRESS = { street: 'Weg 2', zip: '54321', city: 'Ort' };

/**
 * A call that has to succeed: returns the body, any error status is thrown.
 * @param {Function} call client of helpers.mjs
 * @returns {(method: string, url: string, body?: unknown, who?: string) => Promise<any>}
 */
export function mustCall(call) {
  return async (method, url, body, who) => {
    const r = await call(method, url, body, who);
    if (r.status >= 400) throw new Error(`${method} ${url}: ${r.status} ${r.body?.error || ''}`);
    return r.body;
  };
}
/**
 * First admin, features and invoice details.
 * @param {ReturnType<typeof mustCall>} must call that has to succeed
 * @param {string} password of the admin
 * @returns {Promise<void>}
 */
export async function setUpSeller(must, password) {
  await must('POST', 'auth/setup', { name: 'chef', password });
  const st = await must('GET', 'settings');
  await must('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...(st.ui?.features || {}), ...FEATURES } }, ...SELLER });
}
