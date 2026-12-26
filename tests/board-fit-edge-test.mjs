// The board in the browser at phone, tablet and PC widths with long names: each name is shown whole, nothing reaches out of a card, the sum of a
// column stays in the column and the page does not get wider. At 1280 px five columns are 184 px wide: names were cut off and dates stuck out.
// Run: node tests/board-fit-edge-test.mjs (EDGE_SHOTS=folder takes pictures)
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { requireEdge, waitInPage, shotOf } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';

const WIDTHS = [375, 1024, 1280, 1440];
const CUSTOMER = 'Modelleisenbahnfreunde Untertupfingen-Hinterwald e. V.';
const ORDERS = [['Modelleisenbahnanlagenbeleuchtungssockelhalterung', 'request'], ['Ersatzteile für die Spülmaschine im Vereinsheim samt Halterungen', 'printing'],
  ['Weihnachtsmarktstandbeschilderung', 'quote'], ['Namensschilder', 'ready'], ['Vase', 'delivered']];

/** Page script: what is cut off or reaches out. */
const MEASURE = `(() => { const cards = [...document.querySelectorAll('.board-card')];
  /** Is the text of this box cut off? */
  const cut = (e) => e.scrollWidth > e.clientWidth + 1;
  /** Does one of the parts reach past the box? */
  const out = (parts, box) => parts.some((e) => e.getBoundingClientRect().right > box.getBoundingClientRect().right - 1);
  return { cards: cards.length, cut: cards.filter((c) => [...c.querySelectorAll('.salesboard-title, .salesboard-k')].some(cut)).length,
    out: cards.filter((c) => out([...c.querySelectorAll('.salesboard-r > *, .salesboard-r .salesboard-pill')], c)).length,
    heads: [...document.querySelectorAll('.board-col')].filter((c) => out([...c.querySelectorAll('.board-head > *')], c)).length,
    wider: document.documentElement.scrollWidth - innerWidth }; })()`;

/** Customer and one order per column with long names and a large amount. @param {any} call */
async function orders(call) {
  const customer = await call('POST', 'customers', { name: CUSTOMER, street: 'A 1', zip: '11111', city: 'Ort' });
  for (const [name, stage] of ORDERS) {
    const p = await call('POST', 'projects', { name });
    const put = await call('PUT', `projects/${p.body.id}`, { name, customer_id: customer.body.id, price_agreed: 12345.5, stage, due_date: '2026-09-30', on_board: true });
    ok(put.status === 200, `order in column ${stage} (${put.status})`);
  }
}

/** Measure the board at one width. @param {any} edge @param {string} base @param {number} width */
async function measure(edge, base, width) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url: `${base}/#board` });
  ok(await waitInPage(edge, "!!document.querySelector('.board-card')"), `${width} px: the board is there`);
  await settled(edge);
  await shotOf(edge, `board-${width}`);
  const seen = await edge.evalInPage(MEASURE);
  ok(seen.cards === ORDERS.length && !seen.cut && !seen.out && !seen.heads && seen.wider <= 0, `${width} px: names whole, nothing reaches out (${JSON.stringify(seen)})`);
}

requireEdge();
const h = await startWithApp('lh-board-');
let edge, start;
try {
  await h.call('POST', 'auth/setup', { name: 'chef', password: 'Lila-Pinguin-Tanzt-77!' });
  await setFeatures(h.call, { board: true, customers: true });
  await orders(h.call);
  ({ edge, start } = await edgeBegin('edge-board-'));
  await edgeCookie(edge, h.call.jar.a, h.app.H);
  for (const width of WIDTHS) await measure(edge, h.app.H, width);
} catch (err) {
  ok(false, `error: ${err.stack || err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
