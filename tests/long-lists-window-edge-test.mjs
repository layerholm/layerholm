// Two windows with much in them, in Edge at 375 and 1280 px, light and dark: the hints at startup show the 20 cheapest price hints and the rest
// behind "Alle N ansehen"; a very long hotend name in the print window breaks instead of scrolling the window sideways.
// With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'probe-password-1' });
let inPage, open, shot, check, waitFor;

/** 45 offers (dearest first) and 5 back in stock, as GET alerts answers them */
const OPEN_HINTS = `(() => {
  /** One price hint. @param {number} id @param {number} price */
  const hint = (id, price) => ({ id, kind: 'other', name: 'Angebot ' + id, effective_price: price, url: 'https://shop.example/' + id });
  const alerts = { deals: Array.from({ length: 45 }, (_, i) => hint(i + 1, 100 - i)), back_in_stock: Array.from({ length: 5 }, (_, i) => hint(90 + i, 5)), warranties: [] };
  formOpenModal({ title: 'Hinweise', body: moreStartupAlertsHtml(alerts), submitLabel: 'Schließen', onSubmit() {} });
  moreAlertsAllWire();
})()`;
const SHOWN = "[...document.querySelectorAll('#modal .alert-item')].filter((e) => e.offsetParent).map((e) => Number(e.dataset.aid))";

/** The window with the hints at startup. @param {string} tag @param {number} width */
async function hintWindow(tag, width) {
  await inPage(OPEN_HINTS);
  const before = await inPage(`(${SHOWN}).join()`), ids = String(before).split(',').map(Number);
  ok(ids.length === 20 && ids[0] === 45 && ids[19] === 26, `${tag}: erst die 20 günstigsten Hinweise (${ids.length}: ${before})`);
  ok(await inPage("document.querySelector('[data-alerts-all]').textContent") === 'Alle 50 ansehen', `${tag}: Knopf nennt die Gesamtzahl`);
  await check(tag, 'Hinweise', width);
  await shot(`hints-${tag.replace(/\W+/g, '-')}`);
  await inPage("document.querySelector('[data-alerts-all]').click()");
  ok((await inPage(`(${SHOWN}).length`)) === 50, `${tag}: nach dem Knopf alle 50`);
  ok(await inPage("!document.querySelector('[data-alerts-all]').offsetParent"), `${tag}: Knopf verschwindet`);
  await inPage('formModal.close()');
}
/** The hotends of the print window with a name of 200 characters. @param {string} tag @param {number} width */
async function hotendWindow(tag, width) {
  const name = 'Gehärtete Düse für abrasive Filamente '.repeat(5);
  const hotend = JSON.stringify({ id: 1, name, status: 'stored', size: 0.4, flow: 'standard' });
  await inPage(`formOpenModal({ title: 'Druck', body: printsPrintDetailHotendsHtml({ hotend_ids: [1] }, [${hotend}]), onSubmit() {} });`);
  ok(await waitFor("document.querySelector('#pd-hotends .chip')"), `${tag}: Fenster zum Druck offen`);
  const wide = await inPage(`(() => { const box = document.querySelector('#pd-hotends'), chip = box.querySelector('.chip');
    return [chip.getBoundingClientRect().width - box.clientWidth, document.querySelector('#modal').scrollWidth - document.querySelector('#modal').clientWidth].join(); })()`);
  const [chipOver, modalOver] = String(wide).split(',').map(Number);
  ok(chipOver <= 1 && modalOver <= 1, `${tag}: langer Hotend-Name bricht um, nichts läuft seitlich (${wide})`);
  await check(tag, 'Druckfenster', width);
  await shot(`hotend-${tag.replace(/\W+/g, '-')}`);
  await inPage('formModal.close()');
}

await edgeSession('edge-longlists-', S, call, async (page, edge) => {
  ({ inPage, open, shot, check, waitFor } = page);
  await eachScreen(edge, async ({ tag, width }) => {
    await open('#more', "typeof moreStartupAlertsHtml === 'function' && typeof printsPrintDetailHotendsHtml === 'function' && document.querySelector('#app')");
    await hintWindow(tag, width);
    await hotendWindow(tag, width);
  });
});
