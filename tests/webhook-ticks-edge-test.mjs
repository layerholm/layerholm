// New webhook in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: “Alle” and the single kinds exclude each other,
// and what the ticks show is what gets stored. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
/** Click a box by the end of its name, then report which are ticked. @param {string} kind */
const tick = (kind) => `(() => { document.querySelector('#modal [name="ev__${kind}"]').click(); return ticked(); })()`;
const TICKED = "window.ticked = () => [...document.querySelectorAll('#modal input[type=checkbox]:checked')].map((x) => x.name.replace('ev__', '')).join()";
let page;

/** Tick through the dialog, save, read back. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  await page.open('#settings?g=backup&f=api-settings', "!!document.querySelector('#hook-add')");
  await page.inPage("document.querySelector('#hook-add').click()");
  ok(await page.waitFor("!!document.querySelector('#modal [name=\"ev__*\"]')"), `${tag}: Dialog ist offen`);
  await page.inPage(TICKED);
  ok(await page.inPage("!document.querySelector('#modal').innerText.includes('Knöpfen')"), `${tag}: ein Webhook hat keine Knöpfe, der Dialog nennt keine`);
  const steps = [['print', 'print'], ['low', 'print,low'], ['*', '*'], ['*', '*'], ['print', 'print'], ['print', '*'], ['print', 'print']];
  for (const [kind, expected] of steps) {
    const now = await page.inPage(tick(kind));
    ok(now === expected, `${tag}: nach Klick auf ${kind} ist ${expected} angehakt (ist: ${now})`);
  }
  await page.check(tag, 'Neuer Webhook', width);
  await page.shot(`webhook-${tag.replace(/ /g, '-')}`);
  await page.inPage(`(() => { const f = document.querySelector('#modal form'); f.url.value = 'http://127.0.0.1:9/hook'; f.requestSubmit(); })()`);
  let hooks = [];
  for (let i = 0; i < 100 && !hooks.length; i += 1) { await new Promise((done) => setTimeout(done, 50)); hooks = (await call('GET', 'interface/hooks')).hooks; }
  ok(JSON.stringify(hooks[0]?.events) === '["print"]', `${tag}: gespeichert ist nur die angehakte Art (${JSON.stringify(hooks[0]?.events)})`);
  await call('DELETE', `interface/hooks/${hooks[0].id}`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { api_keys: true });
  await edgeSession('edge-webhook-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
  });
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stop();
}
