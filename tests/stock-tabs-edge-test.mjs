// The tab of the finished parts is on the screen of a 375 px phone when the stock page opens, with every other stock tab switched on.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await setFeatures(call, { product_stock: true, small_parts: true, nozzles: true, plates: true, empty_spools: true, accessories: true });
const TAB = `document.querySelector('#subnav [data-sn="products"]')`;

await edgeSession('edge-stock-tabs-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 667);
  await page.open('#stock', `${APP_STARTED} && !!${TAB}`);
  await page.settled();
  const box = await page.inPage(`(() => { const r = ${TAB}.getBoundingClientRect(); return [r.left, r.right]; })()`);
  ok(box[0] >= 0 && box[1] <= 375, `the tab is on the screen (${box.map(Math.round)})`);
});
