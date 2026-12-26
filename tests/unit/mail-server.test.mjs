// Mail server: faults, pinned certificate and text of order mails

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { REAL, WRONG, VALID } from './tls-pairs.mjs';
import { sendMail, certificateExplore } from '../../layerholm/lib/mail/mail.js';
import { fingerprintNormal, fingerprintShort } from '../../layerholm/lib/mail/mail-certificate.js';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { mailHint, mailErrorInfo, secretsRemove } from '../../layerholm/lib/mail/mail-errors.js';
import fs from 'node:fs';
import { mailFileToText } from '../../layerholm/lib/util/mail-file.js';

// ---------- mail pin ----------
// Pin the mail server's certificate (lib/mail/mail-certificate.js, lib/mail/mail.js): the normal check comes first; if it fails, the
// connection is accepted only with an exactly matching pin, and before the first SMTP command over TLS. Fake server on 127.0.0.1 (ssl and starttls)
// that records every command; no real mail server.

/** @param {{ cert: Buffer }} pair @returns {string} fingerprint of the certificate */
const imprint = (pair) => new crypto.X509Certificate(pair.cert).fingerprint256;
const PIN_REAL = imprint(REAL), PIN_WRONG = imprint(WRONG);
/** Common name of the test certificate (read from it, not written down here). */
const NAME_REAL = /CN=(.+)/.exec(new crypto.X509Certificate(REAL.cert).subject.replace(/\n/g, ' '))?.[1]?.trim();
/**
 * Fake mail server that records the commands.
 * @typedef {{ port: number, commandLog: Array<{ tls: boolean, lineText: string }>, mails: number, shut: () => void }} SchemSmtp
 */

/**
 * Answer one command line of the fake server (and record it).
 * @param {net.Socket} sock connection
 * @param {SchemSmtp} srv transcript
 * @param {{ isEncrypted: boolean, data: boolean, pair: { key: Buffer, cert: Buffer }|null, received: (d: Buffer) => void }} st state of the connection
 * @param {string} line line without CRLF
 * @returns {void}
 */
function command(sock, srv, st, line) {
  if (st.data) { if (line === '.') { st.data = false; srv.mails++; sock.write('250 gespeichert\r\n'); } return; }
  srv.commandLog.push({ tls: st.isEncrypted, lineText: line.split(' ')[0].toUpperCase() });
  const u = line.toUpperCase();
  if (u.startsWith('EHLO')) sock.write(`250-schein\r\n${st.pair && !st.isEncrypted ? '250-STARTTLS\r\n' : ''}250-AUTH PLAIN\r\n250 8BITMIME\r\n`);
  else if (u === 'STARTTLS' && st.pair) {
    sock.write('220 los\r\n');
    sock.removeListener('data', st.received);
    const t = new tls.TLSSocket(sock, { isServer: true, ...st.pair });
    t.on('error', () => {});
    connection(t, srv, true, st.pair);
  } else if (u.startsWith('AUTH')) sock.write('235 ok\r\n');
  else if (u.startsWith('MAIL FROM') || u.startsWith('RCPT TO')) sock.write('250 OK\r\n');
  else if (u === 'DATA') { st.data = true; sock.write('354 los\r\n'); }
  else if (u === 'QUIT') { sock.write('221 tschüss\r\n'); sock.end(); } else sock.write('502 nö\r\n');
}

/**
 * One connection of the fake server: greeting, then read line by line.
 * @param {net.Socket} sock connection
 * @param {SchemSmtp} srv transcript
 * @param {boolean} encrypted already over TLS?
 * @param {{ key: Buffer, cert: Buffer }|null} starttlsPair certificate for STARTTLS (null = not offered)
 * @returns {void}
 */
function connection(sock, srv, encrypted, starttlsPair) {
  let buf = '';
  const st = { isEncrypted: encrypted, data: false, pair: starttlsPair,
    /** Read data and answer line by line. @param {Buffer} d @returns {void} */
    received: (d) => {
    buf += d.toString('latin1');
    for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      command(sock, srv, st, line);
    }
  } };
  sock.on('data', st.received);
  sock.on('error', () => {});
  if (!encrypted || !starttlsPair) sock.write('220 schein ESMTP\r\n');
}

/**
 * Start the fake mail server.
 * @param {'ssl'|'starttls'} kind ssl: TLS from the start; starttls: plaintext first, then STARTTLS
 * @param {{ key: Buffer, cert: Buffer }} pair certificate the server presents
 * @returns {Promise<SchemSmtp>}
 */
async function start(kind, pair) {
  const srv = /** @type {SchemSmtp} */ ({ port: 0, commandLog: [], mails: 0 }); // 'zu' is added below
  const sockets = new Set();
  const server = kind === 'ssl'
    ? tls.createServer(pair, (s) => { sockets.add(s); connection(s, srv, true, null); })
    : net.createServer((s) => { sockets.add(s); connection(s, srv, false, pair); });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  srv.port = /** @type {net.AddressInfo} */ (server.address()).port;
  /** Close the server and all connections. @returns {void} */
  srv.shut = () => { server.close(); for (const s of sockets) s.destroy(); };
  return srv;
}

/**
 * Try to send a mail through the fake server.
 * @param {SchemSmtp} srv Server
 * @param {'ssl'|'starttls'} kind connection
 * @param {string} [pin] pinned fingerprint
 * @param {boolean} [login] with user and password?
 * @returns {Promise<Error & { code?: string }|null>} the error or null (sent)
 */
async function attempt(srv, kind, pin, login = false) {
  try {
    await sendMail({ host: '127.0.0.1', port: srv.port, secure: kind, from: 'werkstatt@example.org', pin, ...(login ? { user: 'nas', pass: 'secret-0815' } : {}) },
      { to: 'kundin@beispiel.example', subject: 's', text: 't' }, { timeoutMs: 4000 });
    return null;
  } catch (e) { return /** @type {Error} */ (e); }
}
/** Commands received after the TLS setup (everything the app sent over the encryption) @param {SchemSmtp} srv @returns {string[]} */
const overTls = (srv) => srv.commandLog.filter((b) => b.tls).map((b) => b.lineText);

for (const kind of /** @type {const} */ (['ssl', 'starttls'])) {
  test(`${kind}: ohne Pin Zertifikatsfehler, nichts über TLS gesendet, Zertifikat lässt sich erkunden`, async () => {
    const srv = await start(kind, REAL);
    try {
      const error = await attempt(srv, kind, undefined, true);
      assert.ok(error && /SELF_SIGNED|CERT_UNTRUSTED/.test(String(error.code)), String(error && error.code));
      assert.deepEqual(overTls(srv), [], 'über TLS kam nichts an (kein EHLO, kein AUTH)');
      assert.equal(srv.mails, 0);
      srv.commandLog.length = 0;
      const z = await certificateExplore({ host: '127.0.0.1', port: srv.port, secure: kind });
      assert.ok(z);
      assert.equal(z.fingerprint256, PIN_REAL);
      assert.ok(NAME_REAL);
      assert.equal(z.name, NAME_REAL);
      assert.match(z.valid_until, /^2046-/);
      assert.match(z.error, /SELF_SIGNED|CERT_UNTRUSTED/);
      assert.deepEqual(overTls(srv), [], 'Erkundung sendet über TLS nichts');
      // with STARTTLS only EHLO and STARTTLS go out before the handshake, with ssl nothing at all
      assert.deepEqual(srv.commandLog.map((b) => b.lineText), kind === 'ssl' ? [] : ['EHLO', 'STARTTLS']);
    } finally { srv.shut(); }
  });

  test(`${kind}: mit passendem Pin geht die Mail durch (auch mit Anmeldung, Schreibweise egal)`, async () => {
    const srv = await start(kind, REAL);
    try {
      assert.equal(await attempt(srv, kind, PIN_REAL, true), null);
      assert.equal(srv.mails, 1);
      assert.ok(overTls(srv).includes('AUTH') && overTls(srv).includes('MAIL'));
      assert.equal(await attempt(srv, kind, PIN_REAL.replace(/:/g, '').toLowerCase()), null, 'ohne Doppelpunkte, klein');
      assert.equal(srv.mails, 2);
    } finally { srv.shut(); }
  });

  test(`${kind}: mit falschem Pin Abbruch, vor jedem Befehl über TLS (kein EHLO, kein AUTH, kein Passwort)`, async () => {
    const srv = await start(kind, REAL);
    try {
      const error = await attempt(srv, kind, PIN_WRONG, true);
      assert.ok(error);
      assert.equal(error.code, 'PIN_ABWEICHUNG');
      assert.match(/** @type {any} */ (error).hint, /anderes Zertifikat als das angeheftete/);
      assert.deepEqual(overTls(srv), [], 'über TLS kam nichts an');
      assert.equal(srv.mails, 0);
      // plaintext before the handshake: with starttls only EHLO and STARTTLS (never AUTH, MAIL)
      assert.deepEqual(srv.commandLog.map((b) => b.lineText), kind === 'ssl' ? [] : ['EHLO', 'STARTTLS']);
    } finally { srv.shut(); }
  });
}

test('gültiges Zertifikat: die normale Prüfung zählt, ein falscher Pin stört dann nicht; ohne Pin wie bisher', async () => {
  const before = tls.getCACertificates('default');
  tls.setDefaultCACertificates([...before, VALID.cert.toString()]);
  const srv = await start('ssl', VALID);
  try {
    assert.equal(await attempt(srv, 'ssl', undefined, true), null, 'ohne Pin');
    assert.equal(await attempt(srv, 'ssl', PIN_WRONG, true), null, 'mit (falschem) Pin: die normale Prüfung besteht, der Pin wird nicht gebraucht');
    assert.equal(srv.mails, 2);
  } finally { srv.shut(); tls.setDefaultCACertificates(before); }
});

test('unverschlüsselt: keine Erkundung, Anmeldung bleibt gesperrt', async () => {
  assert.equal(await certificateExplore({ host: '127.0.0.1', port: 9, secure: 'none' }), null);
  const error = await attempt({ port: 9 }, /** @type {any} */ ('none'), PIN_REAL, true);
  assert.ok(error);
});

test('Abdruck: Schreibweisen, Kurzform, Ungültiges', () => {
  assert.equal(fingerprintNormal(PIN_REAL.toLowerCase()), PIN_REAL);
  assert.equal(fingerprintNormal(PIN_REAL.replace(/:/g, '')), PIN_REAL);
  assert.equal(fingerprintNormal(` ${PIN_REAL} `), PIN_REAL);
  for (const wrong of ['', 'AB:CD', 'zz'.repeat(32), PIN_REAL.slice(0, -3), `${PIN_REAL}:00`, null, undefined, 42]) assert.equal(fingerprintNormal(wrong), '', String(wrong));
  assert.equal(fingerprintShort(PIN_REAL), `${PIN_REAL.split(':').slice(0, 6).join(':')}…`);
  assert.equal(fingerprintShort(''), '');
});

// ---------- mail error ----------
// Mail errors (lib/mail/mail-errors.js, sendMail): self-signed certificate, wrong login, connection refused, wrong mode each yield
// a readable hint above the raw text; password and AUTH data never appear in the text or the log; the browser display masks HTML.
// Only fake servers on 127.0.0.1 (TLS with the test certificates from tests/data/tls), no real mail server.

/** Pieces of the hint texts by which the kind can be recognized */
const CERTIFICATE = /dem die App nicht traut/;
const LOGIN = /Benutzer und Passwort/;
const REACHABLE = /nicht erreichbar/;
const MODE = /Port und Verbindung passen nicht zusammen/;

/**
 * Start a fake server (TLS or plaintext) and report its port.
 * @param {net.Server} srv
 * @returns {Promise<number>} port on 127.0.0.1
 */
const startError = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(/** @type {net.AddressInfo} */ (srv.address()).port)));

/**
 * Run sendMail and collect the error together with the log lines.
 * @param {Record<string, any>} cfg mail server
 * @returns {Promise<{ error: Error & { hint?: string, code?: string }, log: string }>}
 */
async function fail(cfg) {
  const lines = [];
  const old = console.error;
  /** Collect a log line. @param {...any} a @returns {void} */
  console.error = (...a) => { lines.push(a.join(' ')); };
  try {
    await sendMail({ from: 'werkstatt@example.org', ...cfg }, { to: 'customer@example.invalid', subject: 's', text: 't' }, { timeoutMs: 3000 });
  } catch (e) { return { error: e, log: lines.join('\n') }; } finally { console.error = old; }
  throw new Error('sendMail hätte scheitern müssen');
}

test('Zuordnung: Zertifikat, Anmeldung, Erreichbarkeit, Modus, Namensauflösung', () => {
  for (const code of ['SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID']) {
    assert.match(mailHint(code, 'egal'), CERTIFICATE, code);
  }
  assert.match(mailHint('', 'self-signed certificate in certificate chain'), CERTIFICATE);
  assert.match(mailHint('', "Hostname/IP does not match certificate's altnames: IP: 10.0.0.5 is not in the cert's list"), CERTIFICATE);
  assert.match(mailHint('CERT_HAS_EXPIRED', 'certificate has expired'), /abgelaufen/);
  assert.match(mailHint('', 'Mailserver: Anmeldung → 535 5.7.8 Authentication failed'), LOGIN);
  assert.match(mailHint('', 'Mailserver: Anmeldung (Passwort) → 535 nein'), LOGIN);
  for (const code of ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH']) assert.match(mailHint(code, 'x'), REACHABLE, code);
  assert.match(mailHint('', 'Mailserver antwortet nicht'), REACHABLE);
  assert.match(mailHint('ERR_SSL_WRONG_VERSION_NUMBER', 'error:0A00010B:SSL routines:ssl3_get_record:wrong version number'), MODE);
  assert.match(mailHint('ENOTFOUND', 'getaddrinfo ENOTFOUND mail.example'), /Name des Mailservers/);
  assert.equal(mailHint('', 'Mailserver: RCPT → 550 Postfach gibt es nicht'), '', 'unbekannte Art: kein Hinweis, Rohtext genügt');
});

test('name resolution that fails for a moment (EAI_AGAIN) gets the same hint as an unknown name', () => {
  assert.match(mailHint('EAI_AGAIN', 'getaddrinfo EAI_AGAIN mail.example'), /Name des Mailservers/);
});

test('selbst ausgestelltes Zertifikat (wie das Standardzertifikat eines NAS): Rohtext mit Code und Hinweis, Protokollzeile ohne Geheimnisse', async () => {
  const srv = tls.createServer(REAL, (s) => { s.write('220 nas\r\n'); s.on('error', () => {}); });
  const port = await startError(srv);
  try {
    const { error, log } = await fail({ host: '127.0.0.1', port, secure: 'ssl', user: 'nas-user', pass: 'Secret-4711' });
    console.log('Rohmeldung:', error.message, '| Code:', error.code);
    assert.match(error.message, /self.signed|certificate/i);
    assert.match(error.message, /\((SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT)\)$/, 'Fehlercode steht dabei');
    assert.match(String(error.hint), CERTIFICATE);
    assert.match(log, new RegExp(`E-Mail-Versand gescheitert \\(127\\.0\\.0\\.1:${port}, ssl\\)`));
    for (const forbidden of ['Secret-4711', 'customer@', 'example.invalid', 'AUTH']) {
      assert.ok(!log.includes(forbidden) && !error.message.includes(forbidden), `${forbidden} fehlt in Text und Protokoll`);
    }
  } finally { srv.close(); }
});

test('Verbindung abgelehnt: Code ECONNREFUSED und Hinweis auf Host, Port, Firewall', async () => {
  const srv = net.createServer();
  const port = await startError(srv);
  await new Promise((r) => srv.close(() => r(undefined))); // port is closed now
  const { error } = await fail({ host: '127.0.0.1', port, secure: 'none' });
  assert.equal(error.code, 'ECONNREFUSED');
  assert.match(String(error.hint), REACHABLE);
});

test('falscher Modus: SSL/TLS auf einem Klartext-Port ergibt den Hinweis zu Port und Verbindung', async () => {
  const srv = net.createServer((s) => { s.write('220 klartext ESMTP\r\n'); s.on('error', () => {}); });
  const port = await startError(srv);
  try {
    const { error } = await fail({ host: '127.0.0.1', port, secure: 'ssl' });
    console.log('Rohmeldung (SSL auf Klartext-Port):', error.message);
    assert.match(String(error.hint), MODE);
  } finally { srv.close(); }
});

test('Passwort und AUTH-Daten kommen nicht in den angezeigten Text, auch wenn der Server sie zurückspiegelt', () => {
  const pass = 'Secret-4711';
  /** @param {string} s @returns {string} */
  const b64 = (s) => Buffer.from(s).toString('base64');
  const mirror = `535 Fehler bei ${pass}; Zeile AUTH PLAIN ${b64(`\0nas\0${pass}`)} und ${b64(pass)} abgelehnt`;
  const info = mailErrorInfo(new Error(`Mailserver: Anmeldung → ${mirror}`), { user: 'nas', pass });
  assert.ok(!info.text.includes(pass), 'Klartext fehlt');
  assert.ok(!info.text.includes(b64(pass)) && !info.text.includes(b64(`\0nas\0${pass}`)), 'Base64 fehlt');
  assert.match(info.hint, LOGIN);
  assert.equal(secretsRemove(`ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef==`), '***', 'lange Base64-Blöcke werden ersetzt');
  assert.equal(secretsRemove('Mailserver: RCPT → 550 nein', { pass: 'x' }), 'Mailserver: RCPT → 550 nein', 'normale Texte bleiben');
  assert.ok(mailErrorInfo(new Error('a'.repeat(5000))).text.length <= 400, 'Länge begrenzt');
  assert.ok(!/[\r\n]/.test(mailErrorInfo(new Error('zeile1\r\nzeile2')).text), 'Zeilenumbrüche weg');
});

test('Anzeige im Browser: Text und Hinweis maskiert, Erfolg grün, Kopierknopf nur beim Fehler', () => {
  const s = source('interface.js'), g = source('basics.js');
  const k = {};
  vm.runInNewContext([g.match(/^const esc = .*$/m)[0], cut(s, 'function interfaceSmtpResultHtml'), 'this.f = interfaceSmtpResultHtml;'].join('\n'), k);
  const html = /** @type {any} */ (k).f;
  const bad = '<img src=x onerror=alert(1)> & "q"';
  const error = html({ ok: false, text: bad, hint: '<b>Hinweis</b>' });
  assert.ok(!/<img|<b>/.test(error), 'kein rohes HTML');
  assert.ok(error.includes('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;') && error.includes('&lt;b&gt;Hinweis'));
  assert.match(error, /<pre[^>]*id="mail-error-text"/);
  assert.match(error, /id="mail-error-copy"/);
  const gut = html({ ok: true, text: 'Test-Mail an <x@y.de> geschickt' });
  assert.match(gut, /ok-txt/);
  assert.ok(!gut.includes('<x@y.de>') && !gut.includes('mail-error-copy'));
  assert.equal(html(null), '');
});

// ---------- mail smtp errors ----------
// Unit test: how a mail server can fail, end to end through the real mail client. Nothing counts as sent without the final 250, and the owner gets a hint.
// Stand-in: reply codes of RFC 5321 (https://www.rfc-editor.org/rfc/rfc5321#section-4.2), AUTH replies 334/235/535 of RFC 4954
// (https://www.rfc-editor.org/rfc/rfc4954#section-6). The hint for a refused login is found from the text the client writes, so both run together here.

/** A file of the test certificate. */
const pem = (name) => fs.readFileSync(new URL(`../data/tls/${name}.pem`, import.meta.url));
const PAIR = { key: pem('k'), cert: pem('c') };
const PIN = new crypto.X509Certificate(PAIR.cert).fingerprint256;

/**
 * One session: answers each line of the client with the reply for its command word.
 * @param {tls.TLSSocket} socket
 * @param {Record<string, string|null>} r replies
 */
function session(socket, r) {
  let buffer = '', inBody = false, login = 0;
  socket.on('error', () => {}); // the client gives up in most cases here
  /** Send a reply, say nothing ("") or hang up (null). @param {string|null} text */
  const say = (text) => { if (text === null) socket.destroy(); else if (text) socket.write(`${text}\r\n`); };
  /** One line of the client. @param {string} line */
  const take = (line) => {
    if (inBody) { inBody = line !== '.'; if (!inBody) say(r.BODY); return; }
    if (login) { login -= 1; say(login ? '334 UGFzcw==' : r.PASSWORD); return; }
    if (line === 'AUTH LOGIN') { login = 2; say('334 VXNlcg=='); return; }
    const word = line.split(' ')[0];
    if (word === 'DATA' && r.DATA?.startsWith('354')) inBody = true;
    say(r[word] ?? '250 ok');
  };
  socket.on('data', (d) => {
    const lines = (buffer + d).split('\r\n');
    buffer = String(lines.pop());
    lines.forEach(take);
  });
  say(r.GREETING);
}

/**
 * A server with one reply per command word; "" = say nothing, null = hang up.
 * @param {Record<string, string|null>} replies GREETING, EHLO, AUTH, PASSWORD, MAIL, RCPT, DATA, BODY
 * @returns {Promise<{ port: number, close: () => void }>}
 */
async function mailServer(replies) {
  const r = { GREETING: '220 x', EHLO: '250-x\r\n250 AUTH PLAIN', AUTH: '235 ok', PASSWORD: '235 ok', MAIL: '250 ok', RCPT: '250 ok', DATA: '354 go',
    BODY: '250 queued', ...replies };
  const open = new Set();
  const server = tls.createServer(PAIR, (s) => { open.add(s); session(s, r); });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(undefined)); });
  /** Stop the server and its connections. */
  const close = () => { for (const s of open) s.destroy(); server.close(); };
  return { port: /** @type {any} */ (server.address()).port, close };
}

/** Send one mail to the server and return the error. @param {Record<string, string|null>} replies @returns {Promise<any>} */
async function failureOf(replies) {
  const server = await mailServer(replies);
  try {
    await sendMail({ host: '127.0.0.1', port: server.port, secure: 'ssl', pin: PIN, user: 'nas', pass: 'secret-0815', from: 'w@example.org' },
      { to: 'to@example.org', subject: 's', text: 't' }, { timeoutMs: 300 });
    return null;
  } catch (e) { return e; /* the test looks at the error */ } finally { server.close(); }
}

const CASES = [
  ['wrong password (AUTH PLAIN)', { AUTH: '535 5.7.8 Authentication credentials invalid' }, /Anmeldung.*535/, /Benutzer|Passwort/],
  ['wrong password (AUTH LOGIN)', { EHLO: '250-x\r\n250 AUTH LOGIN', PASSWORD: '535 5.7.8 nope' }, /Anmeldung \(Passwort\).*535/, /Benutzer|Passwort/],
  ['the server says nothing', { GREETING: '' }, /antwortet nicht/, /Port|Firewall/],
  ['unreadable greeting', { GREETING: 'HTTP/1.1 400 Bad Request' }, /antwortet nicht/, /Port|Firewall/],
  ['hangs up after the text, before the 250', { BODY: null }, /Verbindung beendet/, /Port|Firewall/],
  ['refuses the recipient for now', { RCPT: '451 4.7.1 try again later' }, /RCPT.*451/, /^$/],
  ['refuses the text', { BODY: '554 5.7.1 message rejected' }, /554/, /^$/],
];
for (const [name, replies, text, hint] of CASES) {
  test(`mail server: ${name} → error, never "sent"`, async () => {
    const error = await failureOf(replies);
    assert.ok(error, 'must not resolve');
    assert.match(error.message, text);
    assert.match(String(error.hint), hint);
    assert.doesNotMatch(error.message, /secret-0815|c2VjcmV0/);
  });
}

test('control: the same stand-in takes a mail when nothing is wrong', async () => {
  assert.equal(await failureOf({}), null);
});

// ---------- mail file entities ----------
// HTML order mails (lib/util/mail-file.js htmlToText): named characters such as "&times;" are converted - the shop parsers
// expect "PLA × 2"; before, "&times;" stayed in place and the line item silently dropped out.

const EML = [
  'From: Shop <bestellung@shop.example>',
  'Subject: Bestellung 1001',
  'MIME-Version: 1.0',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<html><body><p>PolyTerra PLA &times; 2</p><p>Gr&ouml;&szlig;e 1&nbsp;kg &ndash; 39,98&nbsp;&euro;</p><p>Tom &amp;times; Jerry</p></body></html>',
].join('\r\n');

test('&times;, Umlaute und Gedankenstrich werden zu Zeichen', () => {
  const text = mailFileToText('order.eml', Buffer.from(EML, 'utf8'));
  assert.match(text, /PolyTerra PLA × 2/);
  assert.match(text, /Größe 1 kg – 39,98 €/);
  assert.match(text, /Tom &times; Jerry/, '„&amp;times;“ nur einmal umwandeln');
});
