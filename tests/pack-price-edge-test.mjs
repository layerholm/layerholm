// Set vs single spools in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: the note shows "Set mit 4 Rollen" and the price per kilo,
// the dialog has the fields "Rollen im Set" (link 1, link 2 and each further shop). Without Edge: skipped.
import { ok, startServer, client } from './helpers.mjs';
import { seedSet } from './pack-price-seed.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const OPEN_DIALOG = '(async () => { const list = await api("GET", "shopping"); entryEdit(list[0]); })()';

/** Note and dialog at one screen size. @param {any} page @param {string} tag @param {number} width @returns {Promise<void>} */
async function look(page, tag, width) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#purchase', 'document.body.textContent.includes("Set mit 4 Rollen")'), `${tag}: Zettel zeigt das Set`);
  ok(await page.inPage('document.body.textContent.includes("12,50")'), `${tag}: Preis je Rolle steht da`);
  await page.check(tag, 'Zettel mit Set', width);
  await page.shot(`set-zettel-${file}`);
  await page.inPage(OPEN_DIALOG);
  ok(await page.waitFor('document.querySelectorAll("#modal [name=pack_qty], #modal [name=pack_qty2], #modal [data-xpack]").length === 3'), `${tag}: drei Felder „Rollen im Set“`);
  await page.check(tag, 'Dialog mit Set-Feldern', width);
  await page.shot(`set-dialog-${file}`);
  await page.inPage('document.querySelector("#modal .modal-close, #modal [data-close]")?.click()');
}
try {
  const seeded = await seedSet(S, call);
  await call('PUT', `shopping/${seeded.id}`, { pack_qty2: 4 });
  await edgeSession('edge-pack-', S, call, async (page, edge) => {
    await eachScreen(edge, async ({ tag, width }) => { await look(page, tag, width); });
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
