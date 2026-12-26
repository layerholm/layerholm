// Notification settings are saved as a whole (f13c-3): a request with one wrong field changes nothing – channel, quiet hours, mail server.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  /** The stored settings as the page shows them. */
  const now = async () => (await call('GET', 'notify/config')).body;
  const before = await now();

  /** A request that must be refused and must change nothing. @param {Record<string, any>} body @param {string} what */
  async function refused(body, what) {
    const res = await call('PUT', 'notify/config', body);
    const after = await now();
    ok(res.status === 400, `${what}: abgelehnt (${res.status} ${res.body?.error})`);
    ok(JSON.stringify(after) === JSON.stringify(before), `${what}: nichts gespeichert (${after.channel}, ${after.quiet_from}–${after.quiet_to})`);
  }
  await refused({ channel: 'ntfy', ntfy_topic: 'ungültig mit leerzeichen' }, 'Kanal mit falschem Thema');
  await refused({ channel: 'ntfy', ntfy_topic: 'gutes-thema', quiet_from: 24, quiet_to: 7 }, 'Stunde 24');
  await refused({ quiet_from: 22, quiet_to: '' }, 'halbe Ruhezeit');
  const both = await call('PUT', 'notify/config', { quiet_from: 22, quiet_to: 7 });
  ok(both.status === 200 && both.body.quiet_from === 22 && both.body.quiet_to === 7, 'ganze Ruhezeit wird gespeichert');
  const off = await call('PUT', 'notify/config', { quiet_from: '', quiet_to: '' });
  ok(off.status === 200 && off.body.quiet_from == null && off.body.quiet_to == null, 'beide leer: Ruhezeit aus');

  await setFeatures(call, { email: true });
  /** The stored mail settings. */
  const mail = async () => (await call('GET', 'mail/config')).body;
  await call('PUT', 'mail/config', { host: 'smtp.example.invalid', port: 587 });
  const stored = await mail();
  const wrong = [[{ host: 'other.example.invalid', from: 'no-at-sign' }, 'falsche Absender-Adresse'], [{ host: 'other.example.invalid', port: 70000 }, 'Port 70000']];
  for (const [body, what] of wrong) {
    const res = await call('PUT', 'mail/config', body);
    ok(res.status === 400 && JSON.stringify(await mail()) === JSON.stringify(stored), `Mail, ${what}: abgelehnt, nichts gespeichert (${res.status})`);
  }
} finally { await s.stop(); }
