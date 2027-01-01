// Three findings on app pages, in headless Edge: the purchase tabs keep the gaps between icon, word and counter; a spool without a
// price shows "ohne Preis" and counts in no average, never 0,00 €; the calendar dialog shows the limits when hours above 24 are refused.
import { client, ok, setFeatures, startServer } from './helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const app = await startServer();
const call = client(app.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { wishlist: true });
const spool = { manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000 };
await call('POST', 'spools', { ...spool, price: 0, purchase_date: '2026-12-01' });
await call('POST', 'spools', { ...spool, color: 'Blau', price: 20, purchase_date: '2026-11-01' });
await call('POST', 'shopping', { kind: 'spool', manufacturer: 'Acme', material: 'PLA', color: 'Rot', qty: 1 });
await call('POST', 'shopping', { kind: 'spool', manufacturer: 'Other', material: 'PETG', color: 'Grau', qty: 1 });

/** Smallest visible gap between the parts of a tab (icon span, word, counter), in px; 99 if the tab has one part only. */
const SMALLEST_GAP = `(() => Math.min(99, ...[...document.querySelectorAll('.purchase-tabs button')].flatMap((b) => {
  const boxes = [...b.childNodes].map((n) => { const range = document.createRange(); range.selectNodeContents(n);
    return (n.nodeType === 1 ? n : range).getBoundingClientRect(); }).filter((r) => r.width > 0);
  return boxes.slice(1).map((r, i) => r.left - boxes[i].right);
})))()`;

/** Purchase page: tabs and the price line of the shopping list. */
async function purchasePage(page, tag, width) {
  await page.open('#purchase', "document.querySelector('.purchase-tabs') && document.body.innerText.includes('Acme')");
  const gap = await page.inPage(SMALLEST_GAP);
  ok(gap >= 2, `${tag}: purchase tabs keep a gap between their parts (${gap} px)`);
  const text = await page.inPage('document.querySelector("#view, main").innerText');
  ok(!/(?<![\d.,])0,00\s€/.test(text), `${tag}: no 0,00 € on the shopping list`);
  ok(/Zuletzt\s20,00\s€/.test(text), `${tag}: the last purchase with a price counts`);
  await edgeClean(page.edge, ok, `${tag}: purchase`, width);
  await page.shot(`purchase-${tag.replaceAll(' ', '-')}`);
}

/** Stock list and analysis: the unpriced spool. */
async function priceDisplays(page, tag, width) {
  await page.open('#analysis', "document.querySelector('#view').textContent.includes('Filament nach Material')");
  await page.inPage("document.querySelectorAll('.fold-kept').forEach((d) => { d.open = true; })");
  const rows = await page.inPage(`[...document.querySelectorAll('table.tbl tr')].map((r) => r.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
  ok(/PLA 2 2 20,00 € 20,00 € 20,00 €/.test(rows), `${tag}: averages leave the unpriced spool out (${rows.slice(0, 160)})`);
  await edgeClean(page.edge, ok, `${tag}: analysis`, width);
  await page.shot(`analysis-${tag.replaceAll(' ', '-')}`);
}

/** Calendar limits: 30 hours are refused with the limits, nothing is stored. */
async function calendarLimits(page) {
  await page.open('#calendar', "document.querySelector('#calendar-lim')");
  await page.inPage("document.querySelector('#calendar-lim').click()");
  ok(await page.waitFor("document.querySelector('input[name=cal_hours]')"), 'the limits dialog opens');
  await page.inPage(`(() => { const f = document.querySelector('input[name=cal_hours]'); f.value = '30'; f.form.querySelector('button[type=submit]').click(); })()`);
  await page.settled();
  ok(await page.waitFor("document.body.innerText.includes('Gib eine ganze Zahl von 1 bis 24 ein')"), 'the message names the limits');
  ok(await page.inPage("!!document.querySelector('input[name=cal_hours]')"), 'the dialog stays open');
  ok((await call('GET', 'settings')).body.cal_hours !== 30 && (await call('GET', 'settings')).body.cal_hours !== 24, 'nothing was stored');
}

await edgeSession('edge-gaps-', app, call, async (page, edge) => {
  page.edge = edge;
  await eachScreen(edge, async ({ tag, width }) => {
    await purchasePage(page, tag, width);
    await priceDisplays(page, tag, width);
  });
  await calendarLimits(page);
});
