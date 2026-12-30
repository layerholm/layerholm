// Settings › HTTPS (Windows): switch on with an own certificate, fetch the page over https, wrong key, port in use, switch off while signed in
// over https. Edge at 375 and 1280 px, light and dark. The certificate is made here and lives in the temporary folder only.
import crypto from 'node:crypto';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { ok, startServer, client, fixedPort } from './helpers.mjs';
import { requireEdge, edgeSession, declineQuestions } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { clickOn } from './edge-click.mjs';
import { makePair } from './self-signed.mjs';
import { firewallCommand } from '../layerholm/lib/http/https-route.js';
import { tempDir } from '../tools/temp-run.mjs';

requireEdge();
const folder = tempDir('lh-https-page-');
const pair = makePair(folder, 'fullchain'), other = makePair(folder, 'other');
const S = await startServer({ env: { LAYERHOLM_WINDOWS: '1', LAYERHOLM_CONTAINER: '0' } });
const call = client(S.H, { strictMode: true });
const ROUTE = '#settings?g=account&f=acc-https';
const READY = "!!document.querySelector('#https-save')";
const port = await fixedPort();
const blocker = net.createServer();
let page, edge;

/** Body of the start page over https, '' = nobody answers. @returns {Promise<string>} */
const overHttps = () => new Promise((resolve) => {
  https.get({ host: 'localhost', port, path: '/', rejectUnauthorized: false, agent: false }, (res) => {
    let text = '';
    res.setEncoding('utf8').on('data', (part) => { text += part; }).on('end', () => resolve(text));
  }).on('error', () => resolve(''));
});

/** Fill the form. @param {{ on?: boolean, port?: number, cert?: string, key?: string }} form */
const fill = (form) => page.inPage(`(() => { const f = ${JSON.stringify(form)};
  if ('on' in f) document.querySelector('#https-on').checked = f.on;
  for (const k of ['port', 'cert', 'key']) if (k in f) document.querySelector('#https-' + k).value = f[k]; })()`);
const errorText = "document.querySelector('#https-error').textContent";

/** A wrong key and a taken port are said and nothing is stored. @param {string} tag */
async function checkRefusals(tag) {
  await fill({ on: true, port, cert: pair.cert, key: other.key });
  await clickOn(edge, '#https-save');
  const said = await page.waitFor(`${errorText}.includes('passen nicht zusammen')`);
  ok(said, `${tag}: falscher Schlüssel wird gesagt${said ? '' : `: ${await page.inPage(errorText)}`}`);
  ok((await overHttps()) === '', `${tag}: nichts gestartet`);
  const busy = await fixedPort();
  await new Promise((done) => blocker.listen(busy, '127.0.0.1', () => done(undefined)));
  await fill({ port: busy, key: pair.key });
  await clickOn(edge, '#https-save');
  ok(await page.waitFor(`${errorText}.includes('benutzt schon ein anderes Programm')`), `${tag}: belegter Port wird gesagt`);
  await new Promise((done) => blocker.close(done));
  ok((await call('GET', 'auth/https')).on === false, `${tag}: nichts gespeichert`);
  await page.check(tag, 'Fehlermeldung', Number.parseInt(tag, 10));
  await page.shot(`https-fehler-${tag.replaceAll(' ', '-')}`);
}

/** Switched on: state, address, and the page really comes over https. @param {string} tag */
async function checkOn(tag) {
  await fill({ on: true, port, cert: pair.cert, key: pair.key });
  await clickOn(edge, '#https-save');
  ok(await page.waitFor(`document.querySelector('#acc-https').innerText.includes('Port ${port}, Zertifikat gültig bis')`), `${tag}: an, Stand steht da`);
  ok((await overHttps()).includes('<title>'), `${tag}: die Seite kommt über https`);
  ok(await page.inPage(`document.querySelector('#acc-https a').href === 'https://localhost:${port}/'`), `${tag}: Adresse zum Öffnen`);
  ok(await page.inPage("document.querySelector('#acc-https').innerText.includes('nur auf diesem PC')"), `${tag}: nur dieser PC, kein Befehl`);
  await page.check(tag, 'HTTPS an', Number.parseInt(tag, 10));
  await page.shot(`https-an-${tag.replaceAll(' ', '-')}`);
}

/** In the home network: the command for the firewall (the test server binds to this PC only, so the page gets that state handed in). @param {string} tag */
async function checkCommand(tag) {
  await page.inPage(`api('GET', 'auth/https').then((info) => httpsSettingsDraw(document.querySelector('#acc-https'),
    { ...info, local_only: false, command: ${JSON.stringify(firewallCommand(port, 'C:\\Program Files\\Layerholm\\runtime\\node.exe'))} }))`);
  ok(await page.waitFor("document.querySelector('#https-command')?.value.includes('New-NetFirewallRule')"), `${tag}: Befehl für die Firewall`);
  await clickOn(edge, '#https-copy');
  ok(await page.waitFor("/Kopiert|markieren und kopieren/.test(document.body.innerText)"), `${tag}: Kopieren sagt, was passiert ist`);
  await page.check(tag, 'Firewall-Befehl', Number.parseInt(tag, 10));
  await page.shot(`https-befehl-${tag.replaceAll(' ', '-')}`);
}

/** Another window changed the choice meanwhile: the page asks first, "no" leaves it. */
async function checkChangedElsewhere() {
  ok(await page.open(ROUTE, READY), 'zweites Gerät: Seite offen');
  await page.settled();
  await call('PUT', 'auth/https', { on: false, port, cert: other.cert, key: other.key });
  const asked = await declineQuestions(page);
  await fill({ on: true, port, cert: pair.cert, key: pair.key });
  await clickOn(edge, '#https-save');
  ok(await page.waitFor("window.asked.length > 0"), 'zweites Gerät: erst die Frage');
  ok((await asked()).includes('HTTPS'), 'zweites Gerät: die Frage nennt HTTPS');
  ok((await call('GET', 'auth/https')).cert === other.cert, 'zweites Gerät: Nein lässt den anderen Stand');
}

/** Where the app cannot do HTTPS (Linux, Docker) neither heading nor fold stays. */
async function checkElsewhere() {
  ok(await page.open(ROUTE, READY), 'ohne Windows: Seite offen');
  await page.settled();
  await page.inPage(`(window.api = ((real) => (m, p, ...r) => (p === 'auth/https' ? Promise.resolve({ available: false }) : real(m, p, ...r)))(window.api),
    httpsSettingsSection(document.querySelector('#acc-https')))`);
  const titles = "[...document.querySelectorAll('[data-grp=account] .section-title')].map((e) => e.textContent).join('|')";
  ok(await page.waitFor(`!document.querySelector('#acc-https') && !${titles}.includes('HTTPS') && ${titles}.includes('Erreichbar')`),
    'ohne Windows: kein Abschnitt HTTPS, Erreichbar bleibt');
}

/** Signed in over https: a question first; "no" changes nothing, "yes" closes the port and names the http address. */
async function checkOffOverHttps() {
  await edge.dispatch('Security.enable');
  await edge.dispatch('Security.setIgnoreCertificateErrors', { ignore: true });
  ok(await page.open(`https://127.0.0.1:${port}/${ROUTE}`, READY), 'https: Einstellungen offen');
  const asked = await declineQuestions(page);
  await fill({ on: false });
  await clickOn(edge, '#https-save');
  ok((await asked()).includes(`http://127.0.0.1:${S.port}`), 'https: vorher steht die http-Adresse in der Frage');
  ok((await call('GET', 'auth/https')).on === true, 'https: Nein ändert nichts');
  await page.inPage('window.confirm = () => true');
  await clickOn(edge, '#https-save');
  ok(await page.waitFor(`document.querySelector('#acc-https a')?.getAttribute('href') === 'http://127.0.0.1:${S.port}'`), 'https: danach der Weg über http');
  ok((await overHttps()) === '', 'https: der Port ist zu');
  ok((await call('GET', 'auth/https')).on === false, 'https: aus gespeichert');
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await edgeSession('edge-https-', S, call, async (p, e) => {
    page = p;
    edge = e;
    await eachScreen(edge, async ({ tag }) => {
      await call('PUT', 'auth/https', { on: false, port, cert: path.join(folder, 'x.pem'), key: path.join(folder, 'y.pem') });
      ok(await page.open(ROUTE, READY), `${tag}: Abschnitt HTTPS`);
      await page.settled(); // the jump to the section and the sections above it come in one after another
      await checkRefusals(tag);
      await checkOn(tag);
      await checkCommand(tag);
    });
    await checkElsewhere();
    await checkOffOverHttps();
    await checkChangedElsewhere(); // HTTPS is off now
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
blocker.close();
