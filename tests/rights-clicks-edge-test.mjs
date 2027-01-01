// Every area by clicking, as the account itself: it signs in through the form and uses the page, once with the area allowed (an account that is
// "view only" otherwise) and once with it removed (workshop). Narrow and light, then wide and dark. Call: node tests/rights-clicks-edge-test.mjs
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, userActions, screenSize } from './edge-page.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const S = await startServer(), call = client(S.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'inhaber', password: PW });
const reader = client(S.H);
reader.jar.a = call.jar.a;
await setFeatures(call, { wishes: true, customers: true, invoicing: true, costs: true, shopping: true, small_parts: true, printer_lock: true });
await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, price: 25 });
await call('POST', 'expenses', { date: '2026-12-01', category: 'Werkzeug', description: 'Zange', price: 5557 });
for (const title of ['Vase', 'Haken', 'Dose', 'Knauf']) await call('POST', 'wishes', { title });

await call('POST', 'parts', { name: 'Magnet', stock: 0, min: 5 });

/** Number of entries the admin reads under an address. */
const entries = async (url, pick = (body) => body) => pick((await reader('GET', url)).body).length;
/** Per area: the page, the button on it, and what the button adds. `needs` is another area whose page must stay closed to the allowed account. */
const AREAS = [
  { area: 'printers', route: 'printer', button: '[data-plock-on]', count: () => entries('printer/list', (b) => (b.printers || b).filter((p) => p.locked)) },
  { area: 'prints', route: 'projects', button: '#pj-add', count: () => entries('projects') },
  { area: 'stock', route: 'small-parts', button: '#pt-add', count: () => entries('parts', (b) => b.items || b) },
  { area: 'buying', route: 'purchase', button: '#s-add-other', count: () => entries('shopping', (b) => b.items || b) },
  { area: 'customers', route: 'customers', button: '#customer-add', count: () => entries('customers', (b) => b.items || b) },
  { area: 'wishes', route: 'wishes', button: '[data-wplan]', count: () => entries('planned', (b) => b.items || b) },
];
/** A button the allowed account must not get: of another area than the granted one. */
const elsewhere = (area) => (area === 'stock' ? { route: 'projects', button: '#pj-add' } : { route: 'small-parts', button: '#pt-add' });
/** Expression: the element can be seen and used. */
const usable = (selector) => `(() => { const e = document.querySelector('${selector}'); return !!e && e.offsetParent !== null && !e.disabled; })()`;
/** Fill what the open window requires, then press its button. */
const FILL = `(() => { const form = document.querySelector('dialog[open] form'); if (!form) return false;
  for (const e of form.elements) { if (!e.required || e.value) continue;
    if (e.tagName === 'SELECT') e.selectedIndex = 1; else e.value = e.inputMode === 'decimal' || e.type === 'number' ? '1' : 'Testding ' + Date.now();
    for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, { bubbles: true })); }
  for (const name of ['name', 'reason']) { const e = form.querySelector('[name="' + name + '"]'); if (e && !e.value) e.value = 'Testding ' + Date.now(); }
  form.querySelector('[type="submit"]').click(); return true; })()`;

/** Sign in through the form of the app. */
async function signIn(page, edge, name) {
  await edge.dispatch('Network.clearBrowserCookies');
  await page.open('#stock', `document.querySelector('#auth-name')`);
  await page.inPage(`(() => { const f = document.querySelector('#auth-name').form; f.querySelector('[name="name"]').value = '${name}';
    f.querySelector('[name="password"]').value = '${PW}'; f.querySelector('[type="submit"]').click(); })()`);
  ok(await page.waitFor(`typeof me === 'object' && me?.name === '${name}' && document.querySelector('#view > *')`), `${name}: signed in through the form`);
  await page.settled();
}
/** Open a page of the app and wait for it. */
async function show(page, route) {
  await page.open(`#${route}`, `typeof me === 'object' && !!me && document.querySelector('#view > *')`);
  await page.settled();
}
/** Allowed: the button is there, the click and the window work, the entry exists. */
async function may(page, act, spec, who, width) {
  await show(page, spec.route);
  const before = await spec.count();
  await page.inPage(`document.querySelector('.shop-add:not(.open) > .filt-btn')?.click()`); // folded on the phone
  const there = await page.waitFor(usable(spec.button));
  ok(there, `${who} ${width}: the button is there`);
  if (!there) return;
  await act.run(`window.confirm = () => true`);
  await act.click(spec.button);
  await page.inPage(FILL);
  await page.settled();
  const toast = await page.inPage(`document.querySelector('.toast')?.innerText || ''`);
  await page.shot(`may-${spec.area}-${width}`);
  ok(await spec.count() === before + 1, `${who} ${width}: the click added one (${toast})`);
  ok(!/Berechtigung|Nur ansehen/.test(toast), `${who} ${width}: no refusal (${toast})`);
  const other = elsewhere(spec.area);
  await show(page, other.route);
  ok(!await page.inPage(usable(other.button)), `${who} ${width}: and no button of another area`);
}
/** Removed: no button on the page, and a page that goes with the area says so. */
async function mayNot(page, spec, who, width) {
  await show(page, spec.route);
  ok(!await page.inPage(usable(spec.button)), `${who} ${width}: no button`);
  const text = await page.inPage(`document.querySelector('#view').innerText`);
  if (spec.area === 'customers') ok(/Dafür hat dieses Konto keine Berechtigung/.test(text), `${who} ${width}: the page says why (${text.slice(0, 120)})`);
  if (spec.area === 'prints') {
    await show(page, 'printer');
    ok(!await page.inPage(`/Druck erfassen/.test(document.querySelector('#view').innerText)`), `${who} ${width}: no tab to record a print`);
    await show(page, spec.route);
  }
  if (spec.area === 'buying') {
    await show(page, 'small-parts');
    ok(!await page.inPage(usable('[data-ptshop]')), `${who} ${width}: no button onto the shopping list on another page`);
    ok(await page.inPage(usable('#pt-add')), `${who} ${width}: that page itself stays`);
    await show(page, spec.route);
  }
  await page.check(`${who} ${width}`, spec.route, width);
  await page.shot(`not-${spec.area}-${width}`);
  const other = elsewhere(spec.area);
  await show(page, other.route);
  ok(await page.inPage(usable(other.button)), `${who} ${width}: the rest of the workshop stays`);
}
/** Amounts have no button: the expense of the owner is read on the page of expenses. */
async function prices(page, width) {
  for (const [who, seen] of [['prices-may', true], ['prices-not', false]]) {
    await signIn(page, page.edge, who);
    await show(page, 'costs');
    const text = await page.inPage(`document.querySelector('#view').innerText`);
    if (seen) ok(/Zange/.test(text) && /5\.557/.test(text), `${who} ${width}: the expense with its amount`);
    else ok(/Dafür hat dieses Konto keine Berechtigung/.test(text) && !/5\.557/.test(text), `${who} ${width}: the page says why (${text.slice(0, 120)})`);
    await show(page, 'analysis');
    const sums = await page.inPage(`document.querySelector('#view').innerText`);
    ok(/–\s€/.test(sums) !== seen && /\d,\d\d\s€/.test(sums) === seen, `${who} ${width}: analysis shows ${seen ? 'amounts' : 'dashes'} (${sums.slice(0, 160)})`);
    await page.shot(`${seen ? 'may' : 'not'}-prices-${width}`);
  }
}

for (const area of [...AREAS.map((a) => a.area), 'prices']) {
  await call('POST', 'users', { name: `${area}-may`, password: PW, role: 'view', areas: { [area]: true } });
  await call('POST', 'users', { name: `${area}-not`, password: PW, role: 'workshop', areas: { [area]: false } });
}
const only = process.env.ONLY_AREA;
await edgeSession('edge-rights-clicks-', S, call, async (page, edge) => {
  const act = userActions(() => page);
  page.edge = edge;
  for (const [width, scheme] of [[375, 'light'], [1280, 'dark']]) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenSize(edge, width, 800);
    for (const spec of AREAS.filter((a) => !only || a.area === only)) {
      await signIn(page, edge, `${spec.area}-may`);
      await may(page, act, spec, `${spec.area}-may`, width);
      await call('DELETE', 'printer/lock?id=1');
      await signIn(page, edge, `${spec.area}-not`);
      await mayNot(page, spec, `${spec.area}-not`, width);
    }
    if (!only || only === 'prices') await prices(page, width);
  }
});
