// Messages leave the house (ntfy, Telegram, mail): a wish entered in the app reports without the account name, the title and the
// colour. The whole way from the wish to the received message (local ntfy fake, no network). Counter-check: before, the message
// was "chef: Geschenk für Oma Erna × 2 (Oma-Rot)".
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';

const messages = [];
const ntfy = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => { messages.push(body); res.end('{}'); });
});
await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true });
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'privacy_test' });
  const r = await call('POST', 'wishes', { title: 'Geschenk für Oma Erna', color: 'Oma-Rot', qty: 2, note: 'Bitte für Tante Frieda' });
  ok(r.status === 201 || r.status === 200, `wish entered (${r.status})`);
  ok(await waitUntil(() => messages.some((m) => m.includes('Druckwunsch'))), 'the message arrived');
  const all = messages.join('\n');
  ok(!/chef|Oma|Erna|Frieda/i.test(all), `no name and no text of a person in the message (${all})`);
  ok(all.includes('Einzelheiten in der App'), 'it points to the app');
} finally {
  await s.stop();
  ntfy.close();
}
