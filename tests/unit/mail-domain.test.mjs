// Unit tests: what the mail client sends to the server for an address with umlauts (lib/mail/mail.js). The domain goes out as Punycode,
// umlauts before the @ get a message that names the address. Fake server on 127.0.0.1; no real mail server.
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mails, smtpConnection } from '../fake-smtp.mjs';
import { source, cut } from './browser-source.mjs';
import vm from 'node:vm';

const APP = process.env.LAYERHOLM_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const { sendMail } = await import(pathToFileURL(path.join(APP, 'lib', 'mail', 'mail.js')).href);

test('a domain with umlauts goes to the server as Punycode', async () => {
  const server = net.createServer(smtpConnection);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const cfg = { host: '127.0.0.1', port: server.address().port, secure: 'none', from: 'post@bücher.de' };
    const sent = await sendMail(cfg, { to: 'kunde@müller.de', replyTo: 'info@bücher.de', subject: 'Test', text: 'x' });
    assert.deepEqual(sent.to, ['kunde@müller.de'], 'the app keeps the address as typed');
    const mail = mails.at(-1);
    assert.equal(mail.from, 'MAIL FROM:<post@xn--bcher-kva.de>');
    assert.deepEqual(mail.to, ['RCPT TO:<kunde@xn--mller-kva.de>']);
    for (const head of ['From: <post@xn--bcher-kva.de>', 'To: <kunde@xn--mller-kva.de>', 'Reply-To: <info@xn--bcher-kva.de>']) assert.ok(mail.data.includes(head), head);
    await assert.rejects(sendMail(cfg, { to: 'jürgen@example.org', subject: 'Test', text: 'x' }), /Empfänger-Adresse: Vor dem @ stehen Umlaute/);
    await assert.rejects(sendMail({ ...cfg, from: 'büro@example.org' }, { to: 'a@example.org', subject: 'T', text: 'x' }), /Absender-Adresse: Vor dem @/);
  } finally { server.close(); }
});

test('the form says why the browser refuses an address with umlauts before the @', () => {
  const ctx = vm.createContext({});
  vm.runInContext(cut(source('forms.js'), 'function formInvalidText'), ctx);
  /** A mail field as the browser reports it. */
  const field = (value) => ({ type: 'email', value, validity: {}, closest: () => ({ firstChild: { textContent: 'An' } }) });
  assert.equal(ctx.formInvalidText(field('jürgen@example.org')), 'An: Vor dem @ sind keine Umlaute erlaubt');
  assert.equal(ctx.formInvalidText(field('kunde@example')), 'Bitte prüfen: An');
});
