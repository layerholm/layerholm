// Finished parts on a phone in Edge (headless, DevTools protocol, 127.0.0.1 only): free pieces large with „Buchen“ beside them, zeros left out,
// cost and history closed but reachable and still open after a redraw; the wide table stays. 375, 768 and 1280 px, light and dark.
// All data made up. EDGE_SHOTS=<folder> writes PNGs. Run: node tests/products-phone-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';
import { eachScreen, edgeCookie } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { product_stock: true });
const made = await call('POST', 'products', { name: 'Aufbewahrungsdose mit einem sehr langen Namen für das Regal',
  variants: [{ name: 'Rot', color_hex: '#ff0000', min_stock: 3 }, { name: 'Blau', color_hex: '#0000ff' }] });
const variants = (await call('GET', 'products')).products[0].variants;
await call('POST', `products/${made.id}/moves`, { variant_id: variants[0].id, kind: 'opening', qty: 12 });
let page;

const READY = `${APP_STARTED} && !!document.querySelector('[data-prodid]')`;
/** The card of the first variant on a phone: what shows, where „Buchen“ stands, the fold. */
const LOOK = `(() => { const v = document.querySelector('.prod-phone .prod-variant'), free = v.querySelector('.prod-free'), book = v.querySelector('[data-prodbook]');
  const fold = v.querySelector('.fold-kept'), b = book.getBoundingClientRect(), f = free.getBoundingClientRect();
  return { free: free.textContent.replace(/\\s+/g, ' ').trim(), size: parseFloat(getComputedStyle(free.querySelector('b')).fontSize),
    beside: b.left > f.right && b.top < f.bottom && b.bottom > f.top, h: b.height, numbers: v.querySelector('.prod-nums')?.textContent.trim() || '',
    title: fold.querySelector('summary').textContent.trim(), open: fold.open, log: fold.querySelector('[data-prodlog]').checkVisibility(),
    second: document.querySelectorAll('.prod-phone .prod-variant')[1].querySelector('.prod-nums')?.textContent || '' }; })()`;

/** A phone: the look, the fold opens and keeps open, „Verlauf“ and „Buchen“ open their windows. @param {string} tag */
async function phone(tag) {
  const look = await page.inPage(LOOK);
  ok(look.free === '12frei' || look.free === '12 frei', `${tag}: große Zahl „frei“ (${look.free})`);
  ok(look.size >= 32 && look.beside && look.h >= 44, `${tag}: „Buchen“ rechts neben der Zahl (${JSON.stringify(look)})`);
  ok(/Lagernd 12/.test(look.numbers) && !/ 0/.test(look.numbers) && look.second === '', `${tag}: Nullen weg („${look.numbers}“, „${look.second}“)`);
  ok(/Verlauf$/.test(look.title) && !look.open && !look.log, `${tag}: Verlauf zugeklappt („${look.title}“)`);
  await page.inPage(`document.querySelector('.prod-phone .fold-kept > summary').click()`);
  ok((await page.inPage(LOOK)).log, `${tag}: aufklappen zeigt „Verlauf“`);
  await page.shot(`teile-auf-${tag.replace(/ /g, '-')}`);
  await page.inPage('prodsRender().then(() => true)');
  ok((await page.inPage(LOOK)).open, `${tag}: beim Auffrischen bleibt es offen`);
  for (const button of ['data-prodlog', 'data-prodbook']) {
    await page.inPage(`document.querySelector('.prod-phone [${button}]').click()`);
    ok(await page.waitFor("!!document.querySelector('#modal[open]')"), `${tag}: ${button} öffnet sein Fenster`);
    await page.inPage(`(document.querySelector('#modal').close(), true)`);
  }
  await page.inPage(`(document.querySelector('.prod-phone .fold-kept > summary').click(), sessionStorage.clear(), true)`);
}

/** Many variants below their minimum: the hint names three and folds the rest, nothing is lost. */
async function manyLow(edge) {
  for (let i = 1; i <= 5; i++) await call('POST', 'products', { name: `Teil ${i}`, variants: [{ name: 'Rot', min_stock: 2 }] });
  await screenSize(edge, 375, 812);
  await page.open('#products', READY);
  await page.settled();
  const hint = await page.inPage(`(() => { const n = document.querySelector('.notice.info'), f = n.querySelector('details');
    const closed = n.innerText; f.querySelector('summary').click(); return { closed, open: n.innerText, more: f.querySelector('summary').textContent }; })()`);
  ok(/Teil 1 /.test(hint.closed) && !/Teil 5/.test(hint.closed) && /Teil 5 /.test(hint.open) && /Noch \d+ weitere/.test(hint.more),
    `Nachdrucken: drei genannt, der Rest aufklappbar (${JSON.stringify(hint)})`);
  await page.shot('parts-many-low');
}

/** One screen. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  await page.open('#products', READY);
  await page.settled();
  await page.check(tag, 'Fertige Teile', width);
  await page.shot(`teile-${tag.replace(/ /g, '-')}`);
  if (width < 720) return phone(tag);
  ok(await page.inPage(`document.querySelector('.prod-wide').checkVisibility() && !document.querySelector('.prod-phone').checkVisibility()
    && !!document.querySelector('.prod-wide [data-prodlog]')`), `${tag}: am PC bleibt die Tabelle`);
}

/** „Nur ansehen“ on a phone: no button inside, so no fold that names one; with a cost line the fold names the cost only. */
async function viewerPhone(edge) {
  await call('POST', 'users', { name: 'view', password: 'Password-for-the-test-9', role: 'view' });
  await call('POST', 'auth/login', { name: 'view', password: 'Password-for-the-test-9' }, 'v');
  await edgeCookie(edge, call.jar.v, S.H);
  await screenSize(edge, 375, 812);
  await page.open('#products', READY);
  await page.settled();
  const folds = await page.inPage(`[...document.querySelectorAll('.prod-phone .fold-kept')].map((f) => { f.open = true;
    return { title: f.querySelector('summary').textContent.trim(), buttons: [...f.querySelectorAll('button')].filter((b) => b.checkVisibility()).length,
      text: f.textContent.replace(f.querySelector('summary').textContent, '').trim().length }; })`);
  ok(folds.every((f) => !/Verlauf|Umlagern/.test(f.title) && (f.buttons > 0 || f.text > 0)), `Nur ansehen: keine leere Klappleiste (${JSON.stringify(folds)})`);
  await page.shot('parts-view-only');
  await edgeCookie(edge, call.jar.a, S.H);
}

await edgeSession('edge-products-phone-', S, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, onScreen);
  await screenSize(edge, 768, 1024);
  await onScreen({ tag: '768 px light', width: 768 });
  await viewerPhone(edge);
  await manyLow(edge);
});
