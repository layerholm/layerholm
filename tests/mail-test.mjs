// Email through a fake mail server (SMTP without TLS on the "eigenes Netz" (own network)), notification by mail, invoice with XRechnung
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { mails, smtpConnection } from './fake-smtp.mjs';
import { APP, APP_URL, DATA, ok, startServer, client, fontsMissing } from './helpers.mjs';
const { buildMessage, sendMail } = await import(`${APP_URL}/lib/mail/mail.js`);
const { legacyAliases } = await import(`${APP_URL}/shared/legacy-files.js`);
/** The old request value for "no attachment", read from the legacy table (an older browser still sends it). */
const OLD_NO_ATTACHMENT = legacyAliases(path.join(APP, 'legacy')).find((x) => x.kind === 'wire-value' && x.name === 'none')?.old;

const smtp = net.createServer(smtpConnection);
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
const SP = smtp.address().port;

// ---- direct: MIME and sending ----
const raw = buildMessage({ fromName: 'Müller Druck', from: 'a@example.org', to: ['b@example.org'], subject: 'Rechnung Nr. 1 – Ä', text: 'Hallo Ü', html: '<p>Hi</p>', attachments: [{ filename: 'x.xml', contentType: 'application/xml', content: Buffer.from('<a/>') }] });
ok(/^Subject: =\?UTF-8\?B\?/m.test(raw) && /From: =\?UTF-8\?B\?.*<a@example\.org>/m.test(raw) && /filename="x\.xml"/.test(raw) && /multipart\/alternative/.test(raw), 'MIME-Aufbau (Kopfzeilen kodiert, Anhang, Text+HTML)');
const r1 = await sendMail({ host: '127.0.0.1', port: SP, secure: 'none', from: 'werkstatt@example.org', from_name: 'Werkstatt' }, { to: 'kunde@example.org', subject: 'Test', text: '.Punkt am Anfang\nzweite Zeile' });
ok(r1.ok && mails.length === 1 && /kunde@example\.org/.test(mails[0].to[0]), 'Versand über Schein-Server');
let e1 = ''; try { await sendMail({ host: '127.0.0.1', port: SP, secure: 'none', user: 'x', pass: 'y', from: 'w@example.org' }, { to: 'k@example.org', subject: 's', text: 't' }); } catch (e) { e1 = e.message; }
ok(/verschlüsselte Verbindung/.test(e1), 'Anmeldung über unverschlüsselte Verbindung verweigert');
let e2 = ''; try { await sendMail({ host: '127.0.0.1', port: SP, secure: 'starttls', from: 'w@example.org' }, { to: 'k@example.org', subject: 's', text: 't' }); } catch (e) { e2 = e.message; }
ok(/kein STARTTLS/.test(e2), 'STARTTLS verlangt, Server bietet keins → Abbruch');
let e3 = ''; try { await sendMail({ host: '127.0.0.1', port: SP, secure: 'none', from: 'w@example.org' }, { to: 'kaputt@example.org', subject: 's', text: 't' }); } catch (e) { e3 = e.message; }
ok(/550/.test(e3), `abgelehnter Empfänger meldet den Grund (${e3})`);
let e4 = ''; try { await sendMail({ host: '127.0.0.1', port: SP, secure: 'none', from: 'w@example.org' }, { to: 'a@b.c\r\nBcc: x@y.z', subject: 's', text: 't' }); } catch (e) { e4 = e.message; }
ok(/Empfänger-Adresse ungültig/.test(e4), 'Zeilenumbruch in der Adresse abgelehnt');
// TLS with an untrusted certificate → rejected (the certificate is checked)
// Self-signed test certificate (only for this test, valid until 2046): tests/data/tls/k.pem + c.pem
const tlsKey = fs.readFileSync(process.argv[2] || path.join(DATA, 'tls', 'k.pem'));
const tlsCert = fs.readFileSync(process.argv[3] || path.join(DATA, 'tls', 'c.pem'));
/** Common name of the test certificate (read from it, not written down here). */
const certName = /CN=(.+)/.exec(new crypto.X509Certificate(tlsCert).subject.replace(/\n/g, ' '))?.[1]?.trim();
const tlsSrv = tls.createServer({ key: tlsKey, cert: tlsCert },(s) => { s.write('220 tls\r\n'); s.on('error', () => {}); });
await new Promise((r) => tlsSrv.listen(0, '127.0.0.1', r));
let e5 = ''; try { await sendMail({ host: '127.0.0.1', port: tlsSrv.address().port, secure: 'ssl', from: 'w@example.org' }, { to: 'k@example.org', subject: 's', text: 't' }, { timeoutMs: 5000 }); } catch (e) { e5 = e.message; }
ok(/self.signed|certificate|Zertifikat|altnames/i.test(e5), `selbst signiertes Zertifikat abgelehnt (${e5.slice(0, 60)})`);
tlsSrv.close();

// ---- Through the app ----
const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  ok((await call('POST', 'mail/test', {})).status === 403, 'Funktion aus → gesperrt');
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), email: true, customers: true, board: true, invoicing: true } },
    biz_name: 'Muster Druck', biz_owner: 'Max Muster', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '11/111/11111', biz_email: 'rechnung@example.org', biz_phone: '0123 456', biz_small: '1' });
  const cfg = await call('PUT', 'mail/config', { host: '127.0.0.1', port: SP, secure: 'none', from: 'werkstatt@example.org', from_name: 'Muster Druck', pass: 'secret123' });
  ok(cfg.status === 200 && cfg.body.pass_set === true && !('pass' in cfg.body), 'Mailserver gespeichert, Passwort nicht zurückgegeben');
  const sett = (await call('GET', 'settings')).body;
  ok(!('smtp_pass' in sett) && sett.smtp_pass_set === true, 'Passwort auch in den Einstellungen verborgen');
  await call('PUT', 'mail/config', { pass: '-' }); // without password: server on the own network, no login
  const n0 = mails.length;
  const t = await call('POST', 'mail/test', {});
  ok(t.status === 200 && mails.length === n0 + 1 && /werkstatt@example\.org/.test(mails[n0].to[0]), 'Test-Mail an die Absender-Adresse');
  // Error with hint: mail server with untrusted certificate → 502 with text, code and hint; log without password
  const tlsSrv2 = tls.createServer({ key: tlsKey, cert: tlsCert }, smtpConnection);
  await new Promise((r) => tlsSrv2.listen(0, '127.0.0.1', r));
  await call('PUT', 'mail/config', { port: tlsSrv2.address().port, secure: 'ssl', user: 'nas', pass: 'secret-4711' });
  const bad = await call('POST', 'mail/test', {});
  ok(bad.status === 502 && /dem die App nicht traut/.test(bad.body.hint) && /SELF_SIGNED|certificate/i.test(bad.body.error),
    `Zertifikatsfehler mit Hinweis (${bad.body.error})`);
  ok(!JSON.stringify(bad.body).includes('secret-4711') && !s.log().includes('secret-4711'), 'Passwort weder in der Antwort noch im Log');
  ok(/E-Mail-Versand gescheitert \(127\.0\.0\.1:\d+, ssl\)/.test(s.log()), 'Fehlschlag steht im Server-Protokoll');
  // Pin the certificate: the test mail returns the presented certificate for comparison
  const realImprint = new crypto.X509Certificate(tlsCert).fingerprint256;
  const wrongImprint = new crypto.X509Certificate(fs.readFileSync(path.join(DATA, 'tls', 'c2.pem'))).fingerprint256;
  const z = bad.body.certificate;
  ok(z && z.fingerprint256 === realImprint && z.name === certName && /^2046-/.test(z.valid_until) && 'issuer' in z && 'error' in z,
    `Fehlerantwort trägt das Zertifikat (${JSON.stringify(z)})`);
  ok(!JSON.stringify(bad.body).includes('secret-4711'), 'Zertifikat-Antwort ohne Passwort');
  await call('PUT', 'mail/config', { user: '', pass: '-' }); // the fake server knows no login
  ok((await call('PUT', 'mail/config', { pin: 'no-fingerprint' })).status === 400, 'ungültiger Abdruck → 400');
  ok((await call('PUT', 'mail/config', { pin: realImprint.slice(0, -3) })).status === 400, 'zu kurzer Abdruck → 400');
  await call('POST', 'users', { name: 'shop', password: 'shop-password-123', role: 'workshop' });
  await call('POST', 'auth/login', { name: 'shop', password: 'shop-password-123' }, 'w');
  ok((await call('PUT', 'mail/config', { pin: realImprint }, 'w')).status === 403, 'Nicht-Admin darf kein Zertifikat anheften');
  ok(!(await call('GET', 'mail/config')).body.pin, 'nach dem Versuch des Nicht-Admins kein Pin');
  const set = await call('PUT', 'mail/config', { pin: realImprint.toLowerCase().replace(/:/g, '') });
  ok(set.status === 200 && set.body.pin === realImprint, 'Admin heftet an (Normalform mit Doppelpunkten)');
  const n1 = mails.length;
  const withPin = await call('POST', 'mail/test', {});
  ok(withPin.status === 200 && mails.length === n1 + 1, `mit angeheftetem Zertifikat geht die Test-Mail durch (${withPin.status})`);
  await call('PUT', 'mail/config', { pin: wrongImprint });
  const n2 = mails.length;
  const abw = await call('POST', 'mail/test', {});
  ok(abw.status === 502 && /anderes Zertifikat als das angeheftete/.test(abw.body.hint) && !abw.body.certificate && mails.length === n2,
    `anderes Zertifikat als angeheftet → Abbruch, nichts gesendet (${abw.status}, ${abw.body.hint})`);
  ok(/zeigt ein anderes Zertifikat als das angeheftete/.test(s.log()), 'Abweichung steht im Server-Protokoll');
  // Another mail server (name or port) → the pinned certificate is dropped
  await call('PUT', 'mail/config', { pin: realImprint });
  const same = await call('PUT', 'mail/config', { host: '127.0.0.1', port: tlsSrv2.address().port, secure: 'ssl' });
  ok(same.body.pin === realImprint, 'gleicher Server und Port (wie beim Speichern des Formulars): Pin bleibt');
  const other = await call('PUT', 'mail/config', { host: 'localhost' });
  ok(other.status === 200 && other.body.pin === '', 'anderer Mailserver: Pin gelöscht');
  await call('PUT', 'mail/config', { host: '127.0.0.1', pin: realImprint });
  const otherPort = await call('PUT', 'mail/config', { port: SP });
  ok(otherPort.body.pin === '', 'anderer Port: Pin gelöscht');
  await call('PUT', 'mail/config', { port: tlsSrv2.address().port, pin: realImprint });
  const forgotten = await call('PUT', 'mail/config', { pin: '' });
  ok(forgotten.body.pin === '', 'Vergessen: Pin leer');
  const log = JSON.stringify((await call('GET', 'log?limit=100')).body);
  ok(log.includes('Zertifikat des Mailservers 127.0.0.1 angeheftet (65:00:11:CF:84:7F…)'), 'Anheften steht im Protokoll');
  ok(/Angeheftetes Zertifikat des Mailservers 127\.0\.0\.1 vergessen/.test(log) && !log.includes(realImprint),
    'Vergessen steht im Protokoll, ohne den vollen Abdruck');
  tlsSrv2.close();
  await call('PUT', 'mail/config', { port: SP, secure: 'none', user: '' });
  // message by email
  await call('PUT', 'notify/config', { channel: 'email', email_to: 'ich@example.org' });
  const nt = await call('POST', 'notify/test', {});
  ok(nt.status === 200 && /ich@example\.org/.test(mails[mails.length - 1].to[0]) && /Testnachricht/.test(Buffer.from((mails[mails.length - 1].data.split('base64\r\n\r\n')[1] || '').replace(/\r\n/g, ''), 'base64').toString()), 'Meldung kommt per E-Mail');
  // invoice with XRechnung
  const cu = (await call('POST', 'customers', { name: 'Kunde GmbH', email: 'kunde@example.org', street: 'Str. 2', zip: '54321', city: 'Stadt' })).body;
  const pj = (await call('POST', 'projects', { name: 'Schilder' })).body;
  await call('PUT', `projects/${pj.id}`, { name: 'Schilder', customer_id: cu.id, price_agreed: 50 });
  const inv = (await call('POST', `invoices/project/${pj.id}`, {})).body;
  ok(inv && inv.no, `Rechnung ${inv.no} gestellt`);
  const id = (await call('GET', `invoices/ledger?year=${new Date().getFullYear()}`)).body;
  const invId = (JSON.stringify(id).match(/"id":(\d+),"no":"[^"]*-001"/) || [])[1] || inv.id;
  const nm = mails.length;
  const mr = await call('POST', 'mail/receipt', { invoice_id: Number(invId), subject: `Rechnung ${inv.no}`, text: 'Hallo, anbei die Rechnung.', html: '<!doctype html><html><head><link rel="stylesheet" href="/print-receipt.css"></head><body><table data-css="width:auto"><tr><td>x</td></tr></table></body></html>' });
  { const hp = Buffer.from(((mails[mails.length - 1] || {}).data || '').split('text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1]?.split('--')[0].replace(/\r\n/g, '') || '', 'base64').toString(); ok(/<style>[^<]*\.foot/.test(hp) && /style="width:auto"/.test(hp) && !/data-css|print-receipt\.css/.test(hp) && /Hallo, anbei/.test(hp), 'HTML-Teil: Stil eingebettet, Text des Absenders oben'); }
  if (mr.status !== 200) console.log('   Antwort:', JSON.stringify(mr.body));
  const last = mails[mails.length - 1];
  ok(mr.status === 200 && mails.length === nm + 1 && /kunde@example\.org/.test(last.to[0]) && mr.body.xml === true && /\.xml"/.test(last.data) && /application\/xml/.test(last.data), 'Rechnung an die Kunden-Adresse, mit XRechnung im Anhang');
  const xmlB64 = (last.data.split('Content-Type: application/xml')[1] || '').split('\r\n\r\n')[1] || '';
  const xmlTxt = Buffer.from(xmlB64.split('--')[0].replace(/\r\n/g, ''), 'base64').toString();
  ok(/xrechnung_3\.0/.test(xmlTxt) && xmlTxt.includes(inv.no), 'Anhang ist die XRechnung zu genau dieser Rechnung');
  ok(/Reply-To: <rechnung@example\.org>/.test(last.data), 'Antworten gehen an die Firmen-E-Mail');
  const ang = await call('POST', 'mail/receipt', { to: 'neu@example.org', subject: 'Angebot', text: 'Hallo', html: '<p>Angebot</p>', label: 'Angebot' });
  ok(ang.status === 200 && ang.body.xml === false, 'Angebot ohne Anhang');
  for (const format of ['none', OLD_NO_ATTACHMENT]) {
    const noAttachment = await call('POST', 'mail/receipt', { invoice_id: Number(invId), subject: 'R', text: 'Hallo', html: '<p>x</p>', format });
    const shown = JSON.stringify(noAttachment.body.attachments);
    ok(noAttachment.status === 200 && noAttachment.body.xml === false && noAttachment.body.attachments.length === 0, `Rechnung ohne Anhang mit format "${format}" (${shown})`);
  }
  if (!(await fontsMissing('Mail mit PDF-Anhang (ZUGFeRD, Angebot)'))) {
  const zf = await call('POST', 'mail/receipt', { invoice_id: Number(invId), subject: 'R', text: 'Hallo', html: '<p>x</p>', format: 'zugferd' });
  const lz = mails[mails.length - 1];
  ok(zf.status === 200 && /\.pdf$/.test(zf.body.attachments[0]) && /application\/pdf/.test(lz.data), `ZUGFeRD als Anhang (${JSON.stringify(zf.body.attachments)})`);
  const pdfB64 = (lz.data.split('Content-Type: application/pdf')[1] || '').split('\r\n\r\n')[1] || '';
  const pdf = Buffer.from(pdfB64.split('--')[0].replace(/\r\n/g, ''), 'base64').toString('latin1');
  ok(pdf.startsWith('%PDF-1.7') && /factur-x\.xml/.test(pdf), 'Anhang ist ein PDF mit factur-x.xml');
  const of = await call('POST', 'mail/receipt', { project_id: pj.id, to: 'neu@example.org', subject: 'Angebot', text: 'Hallo', html: '<p>A</p>', label: 'Angebot', format: 'pdf' });
  ok(of.status === 200 && /^Angebot_.*\.pdf$/.test(of.body.attachments[0]), `Angebot mit PDF (${of.body.attachments})`);
  }
  // the workshop cannot send an invoice to the address of another customer by naming that customer's project (sec21b 3)
  const second = (await call('POST', 'customers', { name: 'Zweite GmbH', email: 'zweite@example.org' })).body;
  const otherProject = (await call('POST', 'projects', { name: 'Fremd' })).body;
  await call('PUT', `projects/${otherProject.id}`, { name: 'Fremd', customer_id: second.id });
  const mails0 = mails.length;
  const wrong = { invoice_id: Number(invId), project_id: otherProject.id, to: 'zweite@example.org', subject: 'R', text: 'x', format: 'none' };
  const foreign = await call('POST', 'mail/receipt', wrong, 'w');
  ok(foreign.status === 403 && mails.length === mails0, `Werkstatt: Rechnung an die Adresse eines anderen Kunden abgelehnt (${foreign.status})`);
  const admin = await call('POST', 'mail/receipt', { invoice_id: Number(invId), to: 'neu@example.org', subject: 'R', text: 'x', format: 'none' });
  ok(admin.status === 200 && JSON.stringify((await call('GET', 'log?limit=20')).body).includes('an neu@example.org (nicht die gespeicherte Adresse des Kunden)'),
    'Admin: fremde Adresse geht, das Protokoll nennt die Abweichung');
  ok((await call('POST', 'mail/receipt', { to: 'nix', text: 'x' })).status === 400, 'ungültige Adresse abgelehnt');
  const prot = (await call('GET', 'log?limit=50')).body;
  ok(/an kunde@example\.org \(Anhang: [^"]+\.xml\)/.test(JSON.stringify(prot)), 'Versand steht mit Empfänger und XRechnung-Anhang im Protokoll');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(s.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { smtp.close(); if (process.exitCode) console.log(s.log().slice(-2000)); await s.stop(); process.exit(process.exitCode || 0); }
