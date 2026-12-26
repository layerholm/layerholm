// Test: an address typed without http:// or https:// is refused with a message that says so (p17h B7), in every field
// that needs one. Nothing is added silently.
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const srv = await startServer();
const call = client(srv.H);
const BARE = 'guest.example.org';
/** Request is refused and the message asks for the missing part. @param {string} what @param {any} r @returns {void} */
/** The answer names the missing http://. @param {string} what @param {any} r answer of the server */
const asks = (what, r) => ok(r.status === 400 && /Schreib http:\/\/ oder https:\/\/ davor/.test(r.body?.error || ''), `${what}: ${r.status} ${r.body?.error}`);
try {
  await call('POST', 'auth/setup', { name: 'admin', password: 'test-password-123' });
  await setFeatures(call, { api_keys: true, import: true });
  for (const field of ['gateway_guest_address', 'ha_url', 'qr_base']) asks(field, await call('PUT', 'settings', { [field]: BARE }));
  asks('gateway_guest_address with port', await call('PUT', 'settings', { gateway_guest_address: `${BARE}:3100` }));
  asks('app_url', await call('PUT', 'notify/config', { app_url: BARE }));
  asks('webhook', await call('POST', 'interface/hooks', { name: 'x', url: BARE, events: ['print'] }));
  asks('spoolman', await call('POST', 'import/spoolman', { url: BARE }));
  const saved = await call('PUT', 'settings', { gateway_guest_address: `https://${BARE}` });
  ok(saved.status === 200, `with https:// the address is saved (${saved.status})`);
} finally {
  await srv.stop();
}
