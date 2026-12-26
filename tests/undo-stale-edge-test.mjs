// Audit run 18 (p18g M2), real clicks in Edge at 375 and 1280 px, light and dark: the stock list still shows the old remainder while
// another device books a print; "Verbraucht" and "Rückgängig" must leave that booking alone. Without Edge: skipped.
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok, setFeatures } from './helpers.mjs';

requireEdge();
const { S: server, call } = await ownerServer();
await setFeatures(call, { undo: true });
/** The page helpers and the Edge connection of this run. */
let page;
/** The spool as the server holds it. @param {number} id */
const stored = async (id) => (await call('GET', 'spools')).find((x) => x.id === id);
/** Text of the notice. @returns {Promise<string>} */
const notice = () => page.inPage('document.querySelector("#toast").textContent');

/** Open the stock list and unfold groups until the button of this spool is there. @param {number} id @param {string} act */
async function show(id, act) {
  await page.open('#stock', `!!state.spools.find((s) => s.id === ${id}) && !!document.querySelector('#view [data-gid]')`);
  const unfold = `(() => { const row = () => document.querySelector('[data-act="${act}"][data-id="${id}"]');
    for (const gid of [...document.querySelectorAll('#view [data-gid]')].map((e) => e.dataset.gid)) {
      if (row()) break;
      [...document.querySelectorAll('#view [data-gid]')].find((e) => e.dataset.gid === gid)?.click();
    }
    return !!row(); })()`;
  ok(await page.inPage(unfold), `the row of spool ${id} is shown`);
}

/** One screen: book elsewhere, tap "Verbraucht", tap "Rückgängig". @param {string} tag @param {number} width @returns {Promise<void>} */
async function stale(tag, width) {
  const s = await call('POST', 'spools', { manufacturer: 'Prusament', material: 'PLA', color: `Orange ${tag}`, weight_g: 1000, status: 'opened', remaining_g: 424 });
  await show(s.id, 'empty');
  // the print elsewhere changes the roll, so the app asks first: go on. "No" to the reorder question, which would stop the script.
  await page.inPage('(window.confirm = (t) => t.includes("anderswo geändert"), true)');
  await call('POST', 'prints', { name: 'Halter', items: [{ spool_id: s.id, grams: 100 }] });
  await page.inPage(`(document.querySelector('[data-act="empty"][data-id="${s.id}"]').click(), true)`);
  ok(await page.waitFor('document.querySelector("#toast.show .toast-undo")'), `${tag}: „Rückgängig“ wird angeboten`);
  await page.inPage('(document.querySelector("#toast .toast-undo").click(), true)');
  ok(await page.waitFor('/ückgängig gemacht/.test(document.querySelector("#toast").textContent)'), `${tag}: Meldung: ${await notice()}`);
  const now = await stored(s.id);
  ok(now.status === 'opened' && now.remaining_g === 324, `${tag}: der Druck vom anderen Gerät bleibt abgezogen (${now.status}, ${now.remaining_g} g)`);
  const again = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: `Blau ${tag}`, weight_g: 1000, status: 'new' });
  await show(again.id, 'opened');
  await page.inPage('(window.confirm = () => false, true)');
  await page.inPage(`(document.querySelector('[data-act="opened"][data-id="${again.id}"]').click(), true)`);
  await page.waitFor('document.querySelector("#toast.show .toast-undo") && document.querySelector("#toast").textContent.includes("Angebrochen")'); // a new badge has a button too
  await call('POST', 'prints', { name: 'Clip', items: [{ spool_id: again.id, grams: 40 }] });
  await page.inPage('(document.querySelector("#toast .toast-undo").click(), true)');
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("Nicht rückgängig gemacht")'), `${tag}: Grund wird genannt: ${await notice()}`);
  await page.check(tag, 'Meldung nach Rückgängig', width);
  await page.shot(`undo-stale-${tag.replace(/\W+/g, '-')}`);
  const kept = await stored(again.id);
  ok(kept.status === 'opened', `${tag}: die Rolle wird nicht wieder „neu“ (${kept.status})`);
}

await edgeSession('edge-undo-stale-', server, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, async ({ tag, width }) => { await stale(tag, width); });
});
process.exit(process.exitCode || 0);
