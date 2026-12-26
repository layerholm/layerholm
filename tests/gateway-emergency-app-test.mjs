// Data breach, emergency lock via the app against a real gateway (process as in the service, 127.0.0.1): guests page, route pforte/notfall for admin only (workshop 403),
// feature off = 404, without confirmation 400, locking ends the guest's session in the gateway, inviting locked (409), lifting, run survives restart of the app.
import path from 'node:path';
import { client, setFeatures, ok, startServer, tempDir, waitUntil } from './helpers.mjs';
import { guestRequest, start, run } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-emergency-app-');
run(data, {}, '--create-key');
const KEY_FILE = path.join(data, 'sync-key.json');
const PW = 'Lila-Pinguin-Tanzt-77!';
const gateway = await start(data);
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: KEY_FILE, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);
let running = app;
const guest = guestRequest(gateway.G);

if (!gateway.running || !app.isReady) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await call('POST', 'users', { name: 'worker', password: 'worker-pw-12345', role: 'workshop' });
  ok((await call('GET', 'gateway/emergency')).status === 404, 'Funktion aus: GET pforte/notfall ist 404');
  ok((await call('POST', 'gateway/emergency', { locked: true, confirmed: true })).status === 404, 'Funktion aus: Sperren ist 404');
  await setFeatures(call, { guest_gateway: true });
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 10000, 150), 'Pforte verbunden');
  await call('PUT', 'settings', { gateway_guest_address: 'https://gateway.example.test/' });
  await call('POST', 'auth/login', { name: 'worker', password: 'worker-pw-12345' }, 'w');
  ok((await call('GET', 'gateway/emergency', undefined, 'w')).status === 403, 'Werkstatt-Konto: Stand 403');
  ok((await call('POST', 'gateway/emergency', { locked: true, confirmed: true }, 'w')).status === 403, 'Werkstatt-Konto: Sperren 403');
  ok((await guest('GET', '/')).status === 200, 'Nach den abgelehnten Versuchen ist die Pforte offen');
  ok((await call('GET', 'gateway/emergency')).body.locked === false, 'Stand: nicht gesperrt');

  const e = await call('POST', 'gateway/guests', { name: 'Anna', permanent: true });
  const anna = await guest('POST', `/api/public/invitation/${e.body.path.slice(3)}`, { password: PW });
  ok(anna.cookie !== '' && (await guest('GET', '/api/auth/state', undefined, anna.cookie)).data.signed_in === true, 'Anna ist angemeldet');
  ok((await call('POST', 'gateway/emergency', { locked: true })).status === 400, 'Ohne Bestätigung: 400');
  ok((await call('POST', 'gateway/emergency', { locked: 'yes', confirmed: true })).status === 400, 'locked als Text: 400');
  ok((await guest('GET', '/')).status === 200, 'Nach 400 ist die Pforte offen');

  const s = await call('POST', 'gateway/emergency', { locked: true, confirmed: true });
  ok(s.status === 200 && s.body.locked === true, 'Sperren angenommen');
  ok(await waitUntil(async () => (await call('GET', 'gateway/emergency')).body.confirmed === true, 8000, 150), 'Die Pforte bestätigt die Sperre beim Abholen');
  ok((await guest('GET', '/')).status === 503, 'Die Pforte zeigt „Vorübergehend geschlossen“');
  ok((await guest('POST', '/api/auth/login', { name: 'Anna', password: PW })).status === 503, 'Anmeldung gesperrt');
  ok((await guest('GET', '/api/auth/state', undefined, anna.cookie)).data.signed_in !== true, 'Annas Sitzung ist beendet');
  ok((await call('POST', 'gateway/guests', { name: 'Bob' })).status === 409, 'Einladen gesperrt: 409');
  ok((await call('GET', 'gateway/emergency')).body.gateway === true, 'Stand nennt: die Pforte meldet gesperrt');

  const app2 = running = await app.restartServer();
  const call2 = client(app2.H);
  await call2('POST', 'auth/login', { name: 'chef', password: 'admin-password-1234' });
  ok(app2.isReady && await waitUntil(async () => (await call2('GET', 'gateway/emergency')).body.locked === true, 8000, 150), 'Nach Neustart der App: Sperre steht noch');
  ok((await guest('GET', '/')).status === 503, 'Pforte bleibt zu');

  const on = await call2('POST', 'gateway/emergency', { locked: false, confirmed: true });
  ok(on.status === 200 && on.body.locked === false, 'Aufheben');
  ok(await waitUntil(async () => (await guest('GET', '/')).status === 200, 8000, 150), 'Pforte ist wieder offen');
  ok((await guest('POST', '/api/auth/login', { name: 'Anna', password: PW })).status === 200, 'Anna meldet sich wieder an (Konto blieb)');
}
await running.stop();
await gateway.stop();
