// Shared set-up for the quote tests: invoicing and product photos switched on, seller data, one customer, one project with an agreed price.
import { setFeatures } from './helpers.mjs';

/**
 * Prepare a server (admin account exists) for quotes with product photos.
 * @param {(...a: any[]) => Promise<any>} call client() with strictMode off or on
 * @returns {Promise<number>} id of the project "Halter" (agreed price 119 euro)
 */
export async function setupQuoteProject(call) {
  await setFeatures(call, { invoicing: true, customers: true, quote_photos: true });
  await call('PUT', 'settings', { biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt',
    biz_taxno: '12/345/67890', biz_email: 'rechnung@example.org', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_pay_days: 14, quote_vat_pct: 19 });
  const made = await call('POST', 'customers', { name: 'Muster GmbH', street: 'Industriestr. 10', zip: '54321', city: 'Beispielstadt', email: 'a@example.com',
    customer_type: 'company' });
  const customerId = (made.body || made).id;
  const project = await call('POST', 'projects', { name: 'Halter' });
  const id = (project.body || project).id;
  await call('PUT', `projects/${id}`, { name: 'Halter', customer_id: customerId, price_agreed: 119 });
  return id;
}
