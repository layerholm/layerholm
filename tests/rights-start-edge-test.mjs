// Start buttons as each account sees them: queue, batch start, operator view, the send window; also the shop import button and the wish card.
// Narrow and light, wide and dark. Fake Moonraker printers on 127.0.0.1, no real printer. Run: node tests/rights-start-edge-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, client, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { edgeCookie } from './edge-cdp.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn } from './fake-moonraker.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);
await setFeatures(call, { queue: true, batch_start: true, operator_view: true, tablet: true, shop_orders: true, customers: true, wishes: true,
  projects: true, printer_lock: true });
for (const name of ['Clip', 'Box', 'Hook']) await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', 'application/octet-stream');
await waitQueueFit(call, 2);
await redSpoolOn(call, pA.id);
await redSpoolOn(call, pB.id);
ok(await waitUntil(async () => (await call('GET', 'queue/batch')).body.printers.length === 2, 30000, 300), 'both printers have a proposal');
await call('POST', 'wishes', { title: 'Teapot lid' });

/** Accounts: what they may, with their cookie. */
const ACCOUNTS = [
  { name: 'starts', role: 'view', areas: { printers: true, prints: true }, starts: true, shop: false },
  { name: 'no-printers', role: 'workshop', areas: { printers: false }, starts: false, shop: true },
  { name: 'no-prices', role: 'workshop', areas: { prices: false }, starts: true, shop: false },
  { name: 'answers', role: 'view', areas: { wishes: true }, starts: false, shop: false },
  { name: 'steers', role: 'view', areas: { printers: true }, starts: false, shop: false },
];
for (const a of ACCOUNTS) {
  await call('POST', 'users', { name: a.name, password: PW, role: a.role, areas: a.areas });
  const api = client(s.H);
  await api('POST', 'auth/login', { name: a.name, password: PW });
  a.cookie = api.jar.a;
}
/** Expression: the element can be seen and used. */
const usable = (selector) => `(() => { const e = document.querySelector('${selector}'); return !!e && e.checkVisibility() && !e.disabled; })()`;
/** Open a page as the signed-in account. */
async function show(page, route) {
  await page.open(`#${route}`, `typeof me === 'object' && !!me && document.querySelector('#view > *')`);
  await page.settled();
}
/** Is the button there exactly when it should be? An expected one is waited for. */
async function button(page, selector, wanted, what) {
  if (wanted) ok(await page.waitFor(usable(selector)), `${what}: there`);
  else ok(!await page.inPage(usable(selector)), `${what}: not there`);
}
/** The send window of an account that may start: its fields can be used, also on a page of no area. */
async function sendWindow(page, what) {
  await page.inPage(`document.querySelector('[data-op-start]').click()`);
  ok(await page.waitFor(usable('#modal [name=own_risk]')) && await page.waitFor(usable('#modal [type=submit]')), `${what}: the send window can be filled and sent`);
  await page.inPage(`document.querySelector('#modal [data-close]').click()`);
  await page.settled();
}
/** All pages for one account. */
async function walk(page, a, width) {
  const who = `${a.name} ${width}`;
  const steers = a.role === 'view' ? a.areas.printers === true : a.areas.printers !== false;
  await show(page, `printer?t=live&p=${pA.id}`);
  await page.inPage("document.querySelectorAll('#view details:not([open]) > summary').forEach((s) => s.click())"); // the lock is under „Verwalten“
  await button(page, '[data-plock-on]', steers, `${who}: lock the printer`);
  await show(page, `tablet?p=${pA.id}`);
  await page.waitFor(`/Clip|Box|Hook/.test(document.querySelector('#view').innerText)`);
  await button(page, '[data-op-start]', a.starts, `${who}: start in the operator view`);
  if (a.starts) await sendWindow(page, who);
  await page.shot(`operator-${a.name}-${width}`);
  await show(page, 'printer?t=queue');
  await button(page, '[data-qsend]', a.starts, `${who}: send in the queue`);
  await button(page, '[data-batch-open]', a.starts, `${who}: batch start`);
  await show(page, 'projects');
  await button(page, 'a[href="#shop-orders"]', a.shop, `${who}: shop import`);
  if (a.name === 'answers') {
    await show(page, 'wishes');
    const text = await page.inPage(`document.querySelector('#view').innerText`);
    ok(/Teapot lid/.test(text) && /von chef/.test(text), `${who}: the wish with title and name (${text.slice(0, 120)})`);
    await button(page, '[data-wplan]', true, `${who}: accept`);
  }
  await page.check(who, a.name, width);
}

await edgeSession('edge-rights-start-', s, call, async (page, edge) => {
  for (const [width, scheme] of [[375, 'light'], [1280, 'dark']]) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenSize(edge, width, 800);
    for (const a of ACCOUNTS) {
      await edgeCookie(edge, a.cookie, s.H);
      await walk(page, a, width);
    }
  }
});
for (const f of [A, B]) { f.srv.closeAllConnections?.(); f.srv.close(); }
