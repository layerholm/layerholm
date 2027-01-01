// Areas per account by clicking in Edge: the admin sets them in the user window; for every area one account that may and one that may not.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, userActions, screenSize } from './edge-page.mjs';
import { edgeCookie } from './edge-cdp.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const S = await startServer(), call = client(S.H, { strictMode: true }), raw = client(S.H);
await call('POST', 'auth/setup', { name: 'inhaber', password: PW });
await setFeatures(call, { wishes: true, customers: true, invoicing: true, quotes: true, costs: true, shopping: true });
await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, price: 7771 });
await call('POST', 'customers', { name: 'Kundin Muster' });
await call('POST', 'projects', { name: 'Vase', price_agreed: 4443 });

/** For each area a write that the workshop may make, as address and body. */
const WRITES = { printers: ['POST', 'printer/control', {}], prints: ['POST', 'projects', { name: 'Neu' }],
  stock: ['POST', 'spools', { manufacturer: 'x', material: 'PLA', color: 'Blau', weight_g: 1 }],
  buying: ['POST', 'shopping', { name: 'Klebestift' }], customers: ['POST', 'customers', { name: 'Zweite' }], wishes: ['PUT', 'wishes/999', { seen: true }] };
/** Did the rights refuse this request of an account? (A switched off feature answers 403 too, with its own words.) */
const refused = async (who, [method, url, body]) => {
  const answer = await raw(method, url, body, who);
  return answer.status === 403 && /Berechtigung|Nur ansehen|Nur für Admins/.test(answer.body.error);
};

/** Create the account in the user window and set one area there. */
async function createByClicking(page, act, name, userRole, area, choice) {
  await page.open('#settings?g=account', `document.querySelector('[data-uedit2]')`);
  await page.settled();
  await act.click('#usr-add');
  await page.waitFor(`document.querySelector('dialog[open] #usr-rights')`);
  await act.type('dialog input[name="name"]', name);
  await act.type('dialog input[name="password"]', PW);
  await act.type('dialog select[name="role"]', userRole);
  await act.run(`document.querySelector('dialog #usr-rights').open = true`);
  await act.type(`dialog select[name="right_${area}"]`, choice);
  await act.click('dialog[open] button[type="submit"]');
}

/** For one area: a view account that may and a workshop account that may not, both created by clicking. */
async function createBoth(page, act, area) {
  for (const [name, userRole, choice] of [[`${area}-may`, 'view', 'yes'], [`${area}-not`, 'workshop', 'no']]) {
    await createByClicking(page, act, name, userRole, area, choice);
    await raw('POST', 'auth/login', { name, password: PW }, name);
    const me = (await raw('GET', 'auth/me', undefined, name)).body;
    ok(me.role === userRole && me.areas?.[area] === (choice === 'yes'), `${name}: stored by clicking (${JSON.stringify(me.areas)})`);
  }
}
/** Per area: the granted account may, the other may not. */
async function writesByArea(page, act) {
  for (const area of ['printers', 'prints', 'stock', 'buying', 'customers', 'prices', 'wishes']) {
    await createBoth(page, act, area);
    if (area === 'prices') continue;
    ok(!await refused(`${area}-may`, WRITES[area]), `${area}: granted may`);
    ok(await refused(`${area}-not`, WRITES[area]), `${area}: removed may not`);
  }
}
/** Amounts and customer names by area. */
async function readsByArea() {
  /** An answer as text. */
  const text = async (who, url) => JSON.stringify((await raw('GET', url, undefined, who)).body);
  ok(/7771/.test(await text('prices-may', 'spools')) && /4443/.test(await text('prices-may', 'projects')), 'prices granted: amounts are there');
  ok(!/7771|4443/.test(await text('prices-not', 'spools') + await text('prices-not', 'projects')), 'prices removed: no amounts');
  ok(/Kundin Muster/.test(await text('customers-may', 'customers')), 'customers granted: names are there');
  ok(await refused('customers-not', ['GET', 'customers']), 'customers removed: closed');

}
/** Some pages of the signed-in account in both widths. */
async function lookAs(page, edge, who, routes) {
  for (const [width, scheme] of [[375, 'light'], [1280, 'dark']]) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenSize(edge, width, 800);
    for (const route of routes) {
      await page.open(`#${route}`, `typeof me === 'object' && me && me.name === '${who}' && document.querySelector('#view > *')`);
      await page.settled();
      await page.check(`${who} ${width}`, route, width);
      await page.shot(`rights-${who}-${route}-${width}`);
    }
  }
}
/** The pages of restricted accounts, narrow and wide, light and dark. */
async function lookAtPages(page, edge) {
  // what the pages look like, signed in as such an account
  for (const [who, routes] of [['prices-not', ['spools', 'projects', 'analysis', 'shopping', 'printer']], ['customers-not', ['projects', 'spools']],
    ['stock-may', ['spools']], ['customers-may', ['customers']]]) {
    await edgeCookie(edge, raw.jar[who], S.H);
    await lookAs(page, edge, who, routes);
  }
}
/** Nothing on screen leads to what was removed. */
async function seesNothingRemoved(page, edge) {
  await edgeCookie(edge, raw.jar['prices-not'], S.H);
  await page.open('#spools', `document.querySelector('#view > *')`);
  ok(!await page.inPage(`/7771|7\\.771/.test(document.body.innerText)`), 'prices removed: the stock page shows no price');
  await page.open('#customers', `document.querySelector('#view > *')`);
  await edgeCookie(edge, raw.jar['customers-not'], S.H);
  await page.open('#spools', `typeof me === 'object' && me?.name === 'customers-not' && document.querySelector('#view > *')`);
  const link = `Boolean([...document.querySelectorAll('a[href="#customers"]')].find((a) => a.offsetParent))`;
  ok(!await page.inPage(link), 'customers removed: no way to the customer page');

}
/** The user window with its areas. */
async function lookAtWindow(page, edge, act) {
  // the user window, as the admin sees it
  await edgeCookie(edge, call.jar.a, S.H);
  for (const [width, scheme] of [[375, 'light'], [1280, 'dark']]) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenSize(edge, width, 900);
    await page.open('#settings?g=account', `document.querySelector('[data-uedit2]')`);
    await act.run(`[...document.querySelectorAll('[data-uedit2]')].find((b) => /prices-not/.test(b.closest('.item').textContent)).click()`);
    await page.check(`admin ${width}`, 'user window with areas', width);
    await page.shot(`rights-dialog-${width}`);
    await act.click('dialog[open] [data-close]');
  }
}

await edgeSession('edge-rights-', S, call, async (page, edge) => {
  const act = userActions(() => page);
  await screenSize(edge, 375, 800);
  await writesByArea(page, act);
  await readsByArea();
  await lookAtPages(page, edge);
  await seesNothingRemoved(page, edge);
  await lookAtWindow(page, edge, act);
});
