// A smoke detector that cannot be asked shows on the status page and in the safety status of the real app.
import crypto from 'node:crypto';
import { startServer, client, ok, setFeatures, waitUntil } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);
/** The status line of the smoke detectors. @returns {Promise<any>} */
const line = async () => (await call('GET', 'status')).body.items.find((i) => i.name === 'Rauchmelder');

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  ok(!(await line()), 'feature off: no line');
  await setFeatures(call, { smoke_alarm: true });
  await call('PUT', 'settings', { ha_url: 'http://127.0.0.1:9', ha_token: 'x' });
  await call('PUT', 'safety/smoke', { entities: 'binary_sensor.smoke' });
  await waitUntil(async () => (await line()).state === 'warn', 60000, 1000);
  const shown = await line();
  ok(shown.state === 'warn' && /ausgefallen: binary_sensor\.smoke/.test(shown.text), `status page names it (${shown.state} ${shown.text})`);
  const smoke = (await call('GET', 'safety/status')).body.smoke;
  ok(smoke.outages.length === 1 && smoke.outages[0].reason && !smoke.alarm, `safety status too (${JSON.stringify(smoke.outages)})`);
} finally {
  await app.stop();
}
