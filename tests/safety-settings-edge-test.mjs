// Settings in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: the safety messages stand there as "immer an" without a box, the
// smoke detector card says when an alarm would reach nobody, and the hint goes once a way is set up. ntfy is a stand-in. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import http from 'node:http';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const ntfy = http.createServer((req, res) => { req.resume(); res.end('{}'); });
await new Promise((done) => ntfy.listen(0, '127.0.0.1', () => done(undefined)));
const ADDRESS = `http://127.0.0.1:${/** @type {any} */ (ntfy.address()).port}`;
const S = await startServer();
const call = client(S.H, { strictMode: true });
const WARNING = "document.querySelector('#smoke-noreach')";
let page;

/** Safety block, warning at the detector, webhook note. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  await call('PUT', 'notify/config', { channel: 'off' });
  await page.open('#settings?g=power&f=smoke-form', "!!document.querySelector('#smoke-form')");
  ok(await page.waitFor(`!!${WARNING} && !${WARNING}.hidden && ${WARNING}.offsetParent !== null`), `${tag}: ohne Meldeweg steht die Warnung beim Melder`);
  await page.check(tag, 'Warnung beim Rauchmelder', width);
  await page.shot(`rauchmelder-${file}`);
  await page.open('#settings?g=notify&f=nf-form', "!!document.querySelector('#nf-form')");
  ok(await page.inPage("document.body.innerText.includes('immer an') && !document.querySelector('[name=type_safety]') && !document.querySelector('[data-type=safety]')"),
    `${tag}: Sicherheit steht als „immer an“, ohne Häkchen`);
  await page.check(tag, 'Meldungen', width);
  await page.shot(`meldungen-${file}`);
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: ADDRESS, ntfy_topic: 'layerholm-test' });
  await page.open('#settings?g=power&f=smoke-form', "!!document.querySelector('#smoke-form')");
  ok(await page.waitFor(`!!${WARNING} && ${WARNING}.hidden && ${WARNING}.offsetParent === null`), `${tag}: mit ntfy keine Warnung`);
  await page.open('#settings?g=backup&f=api-settings', "!!document.querySelector('#api-settings')");
  ok(await page.waitFor("document.body.innerText.includes('Sicherheitsmeldungen kommen bei jedem Webhook an')"), `${tag}: Hinweis bei den Webhooks`);
  await page.check(tag, 'Webhooks', width);
  await page.shot(`webhooks-${file}`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { smoke_alarm: true, api_keys: true, tg_group: true });
  ok((await call('GET', 'notify/config')).types.safety === true, 'Sicherheit ist an');
  await call('PUT', 'notify/config', { types: { safety: false } });
  ok((await call('GET', 'notify/config')).types.safety === true, 'Sicherheit bleibt an');
  await edgeSession('edge-safety-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
  });
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stop();
} finally {
  ntfy.close();
}
