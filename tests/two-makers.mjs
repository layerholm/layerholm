// Two printers of two makers, a Prusa MK4 and a Bambu A1 mini: the start of the tests about maker values and the access code.
import { ownerServer } from './edge-page.mjs';

/**
 * A test server with the two printers.
 * @returns {Promise<Awaited<ReturnType<typeof ownerServer>> & { mk4: any, bambu: any }>}
 */
export async function twoMakers() {
  const { S, call } = await ownerServer({ noPrinter: true });
  const mk4 = await call('POST', 'printers', { name: 'Prusa', active: true });
  const bambu = await call('POST', 'printers', { name: 'Bambu', active: true });
  // the model comes with the printer card, not with the printer itself
  await call('PUT', 'printer/config', { id: mk4.id, iface: 'prusalink', model: 'MK4' });
  await call('PUT', 'printer/config', { id: bambu.id, iface: 'bambu', model: 'A1M' });
  return { S, call, mk4, bambu };
}
