// Settings > Notifications in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: with a mail server set up, the channel ntfy or
// Telegram and "also by email" off, a hint offers to switch it on; a failed extra mail is shown right there. Stand-ins for ntfy and the mail server,
// no real mail. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
let mailBroken = false, mails = 0, pushes = 0, page;

/** Answer one command of the stand-in mail server. @param {net.Socket} socket @param {{ inData: boolean }} state @param {string} line @returns {void} */
function smtpLine(socket, state, line) {
  if (state.inData) {
    if (line === '.') { state.inData = false; mails += 1; socket.write('250 stored\r\n'); }
    return;
  }
  const command = line.toUpperCase();
  if (command.startsWith('EHLO')) socket.write('250 8BITMIME\r\n');
  else if (command.startsWith('MAIL FROM')) socket.write(mailBroken ? '550 Postfach voll\r\n' : '250 OK\r\n');
  else if (command.startsWith('RCPT TO')) socket.write('250 OK\r\n');
  else if (command === 'DATA') { state.inData = true; socket.write('354 go\r\n'); }
  else socket.write('221 bye\r\n');
}
const smtp = net.createServer(function (socket) {
  const state = { inData: false };
  let buffer = '';
  socket.on('error', function () {});
  socket.on('data', function (chunk) {
    buffer += chunk.toString('latin1');
    for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
      smtpLine(socket, state, buffer.slice(0, at));
      buffer = buffer.slice(at + 2);
    }
  });
  socket.write('220 stand-in ESMTP\r\n');
});
const ntfy = http.createServer(function (req, res) { pushes += 1; req.resume(); res.end('{}'); });
await new Promise((done) => smtp.listen(0, '127.0.0.1', done));
await new Promise((done) => ntfy.listen(0, '127.0.0.1', done));

const S = await startServer();
const call = client(S.H, { strictMode: true });
const ROUTE = '#settings?g=notify&f=nf-form';
const HINT = "document.querySelector('#nf-mail-hint')";
const SHOWN = `!!${HINT} && !${HINT}.hidden`;

/** Hint, one click to switch on, broken mail shown in place. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  mailBroken = false;
  await call('PUT', 'notify/config', { email_extra: false });
  await page.open(ROUTE, "!!document.querySelector('#nf-form')");
  ok(await page.waitFor(SHOWN), `${tag}: Hinweis steht`);
  await page.check(tag, 'Hinweis bei den Benachrichtigungen', width);
  await page.shot(`mail-hinweis-${file}`);
  await page.inPage("document.querySelector('[data-nfch=off]').click()");
  ok(await page.waitFor(`!(${SHOWN})`), `${tag}: bei „Aus“ kein Hinweis`);
  await page.inPage("document.querySelector('[data-nfch=ntfy]').click()");
  ok(await page.waitFor(SHOWN), `${tag}: bei ntfy wieder da`);
  await page.inPage("document.querySelector('#nf-mail-on').click()");
  ok(await waitUntil(async () => (await call('GET', 'notify/config')).email_extra === true), `${tag}: ein Tipp schaltet die Mail ein (Server)`);
  ok(await page.waitFor(`!${HINT} && !!document.querySelector('[name=email_extra]:checked')`), `${tag}: Hinweis weg, Häkchen gesetzt`);
  const before = mails;
  await sendTest();
  ok(await waitUntil(() => mails === before + 1), `${tag}: Testnachricht geht auch als Mail raus`);
  ok(await page.waitFor("!document.querySelector('#nf-mail-error')"), `${tag}: ohne Fehler keine Fehlerzeile`);
  await checkBroken(tag, width);
}

/** Press the test button and wait until the page is drawn again: until then the button is busy and ignores a second press. @returns {Promise<boolean>} */
async function sendTest() {
  await page.inPage("window.__button = document.querySelector('#nf-test'); window.__button.click()");
  return page.waitFor("!window.__button.isConnected && !!document.querySelector('#nf-test')");
}

/** A failed extra mail shows at the notifications and goes away after the next good one. @param {string} tag @param {number} width @returns {Promise<void>} */
async function checkBroken(tag, width) {
  const file = tag.replace(/ /g, '-');
  mailBroken = true;
  await sendTest();
  ok(await page.waitFor("(document.querySelector('#nf-mail-error') || {}).textContent?.includes('Postfach voll')"), `${tag}: Fehler der Mail steht bei den Benachrichtigungen`);
  await page.inPage('window.__errors = []'); // the failed test message is logged by the app, as expected
  await page.check(tag, 'Fehler der Zusatz-Mail', width);
  await page.shot(`mail-fehler-${file}`);
  mailBroken = false;
  await page.inPage("document.querySelector('#nf-test').click()");
  ok(await waitUntil(async () => !(await call('GET', 'notify/config')).mail_error), `${tag}: nach geglückter Mail ist der Fehler weg`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  const settings = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...(settings.ui || {}), features: { ...(settings.ui?.features || {}), email: true } } });
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'layerholm-test' });
  ok((await call('GET', 'notify/config')).mail_server === false, 'ohne Mailserver: kein Hinweis');
  await call('PUT', 'mail/config', { host: '127.0.0.1', port: smtp.address().port, secure: 'none', from: 'werkstatt@example.org' });
  ok((await call('GET', 'notify/config')).mail_server === true, 'mit Mailserver gemeldet');
  await edgeSession('edge-mail-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
  });
  ok(pushes > 0, 'ntfy-Attrappe hat die Meldungen bekommen');
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stop();
} finally {
  smtp.close();
  ntfy.close();
}
