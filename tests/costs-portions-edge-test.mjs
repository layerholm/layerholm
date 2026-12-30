// Costs page (public/costs.js): a long list comes in portions, the totals and the search count everything. Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** Add one expense of 2 euros. @param {string} description @param {string} date */
const cost = (description, date) => call('POST', 'expenses', { description, date, price: 2, category: 'Zubehör' });
for (let i = 0; i < 3; i++) await cost(`Kleber ${i}`, '2026-05-01');
const rows = "document.querySelectorAll('#exp-list [data-entrykey]').length";
const heads = "[...document.querySelectorAll('#exp-list .section-title')].map((h) => h.innerText.replace(/\\s+/g, ' ')).join('|')";
const ready = "!!document.querySelector('#exp-list [data-entrykey]')";

/** 123 items over two years. @param {any} page */
async function long(page) {
  await page.open('#costs', ready);
  ok(await page.inPage(rows) === 100, `erst 100 Posten: ${await page.inPage(rows)}`);
  ok(/2026 103 POSTEN · 206,00/i.test(await page.inPage(heads)), `die Summe gilt für alle: ${await page.inPage(heads)}`);
  ok(await page.inPage("document.querySelector('#k-more').textContent") === 'Weitere Posten laden (100 von 123)', 'sagt, wie viele');
  await page.inPage("document.querySelector('#k-more').click()");
  ok(await page.waitFor(`${rows} === 123 && !document.querySelector('#k-more')`), `dann alle: ${await page.inPage(rows)}`);
  ok(/2025 20 POSTEN · 40,00/i.test(await page.inPage(heads)), await page.inPage(heads));
  await page.inPage("(() => { const f = document.querySelector('#k-q'); f.value = 'altteil'; f.dispatchEvent(new Event('input', { bubbles: true })); })()");
  ok(await page.inPage(rows) === 20, `die Suche findet auch die hinteren: ${await page.inPage(rows)}`);
  await page.inPage("(() => { const f = document.querySelector('#k-q'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()");
  ok(await page.inPage(rows) === 100, 'ohne Suche wieder die erste Portion');
}

await edgeSession('edge-costs-portions-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 812);
  await page.open('#costs', ready);
  ok(await page.inPage(`${rows} === 3 && !document.querySelector('#k-more')`), 'wenige Posten: wie vorher');
  for (let i = 0; i < 100; i++) await cost(`Schraube ${i}`, '2026-04-01');
  for (let i = 0; i < 20; i++) await cost(`Altteil ${i}`, '2025-04-01');
  await long(page);
  await page.check('375 px', 'Ausgaben', 375);
});
