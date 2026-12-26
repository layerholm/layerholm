// Monthly report "Jetzt schicken" by e-mail, against a stand-in mail server on 127.0.0.1: once with e-mail as the channel, once as the
// extra mail beside ntfy. Without any channel the refusal names e-mail.
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { mails, smtpConnection } from './fake-smtp.mjs';
import { localDay } from './local-day.mjs';

const smtp = net.createServer(smtpConnection);
let pushes = 0;
const ntfy = http.createServer((req, res) => { pushes += 1; req.resume(); res.end('{}'); });
const stubs = [smtp, ntfy];
await Promise.all(stubs.map((stub) => new Promise((done) => stub.listen(0, '127.0.0.1', done))));
const S = await startServer();
const call = client(S.H, { strictMode: true });
const month = localDay().slice(0, 7);
/** The last mail as readable text (header and body decoded). @returns {string} */
const lastMail = () => mails.at(-1).data.replace(/(?:^[A-Za-z0-9+/=]{4,}\r?\n)+/gm, (block) => Buffer.from(block, 'base64').toString('utf8'));
/** "Jetzt schicken" and wait for the next mail. @param {string} tag @returns {Promise<void>} */
async function sendNow(tag) {
  const before = mails.length;
  const answer = await call.plain('POST', `comfort/report?month=${month}`, {});
  ok(answer.status === 200, `${tag}: „Jetzt schicken“ angenommen (${answer.status} ${answer.body?.error || ''})`);
  ok(await waitUntil(() => mails.length === before + 1), `${tag}: eine Mail kommt an`);
  ok(mails.at(-1).to.some((line) => line.includes('bericht@example.org')) && /Im Lager/.test(lastMail()), `${tag}: an die Adresse, mit dem Bericht`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { email: true, monthly_report: true, notify: true });
  await call('PUT', 'mail/config', { host: '127.0.0.1', port: smtp.address().port, secure: 'none', from: 'werkstatt@example.org' });
  const none = await call.plain('POST', `comfort/report?month=${month}`, {});
  ok(none.status === 400 && /E-Mail/.test(none.body.error), `ohne Kanal: Absage nennt E-Mail (${none.body.error})`);
  await call('PUT', 'notify/config', { channel: 'email', email_to: 'bericht@example.org' });
  await sendNow('Kanal E-Mail');
  await call('PUT', 'notify/config', { channel: 'ntfy', email_extra: true, ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'layerholm-test' });
  await sendNow('ntfy mit Zusatz-Mail');
  ok(pushes === 1, `ntfy-Attrappe hat den Bericht (${pushes})`);
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
} finally {
  await S.stop();
  for (const stub of stubs) stub.close();
}
