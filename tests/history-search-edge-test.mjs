// History of prints (public/prints.js): a search by name and project over all prints, not only the loaded page. A short history looks as
// before. Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
const spool = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'new' });
/** Record one print. @param {string} name @param {string} date */
const record = (name, date) => call('POST', 'prints', { name, date, duration_s: 600, result: 'good', items: [{ spool_id: spool.id, grams: 1 }] });
await record('Zähnrad alt', '2026-01-02');
const rows = "[...document.querySelectorAll('#d-list [data-pid] b')].map((b) => b.textContent).join('|')";
const ready = "!!document.querySelector('#d-list')";

/** Type into the search and wait until the list answers. @param {any} page @param {string} word @param {string} expected */
async function search(page, word, expected) {
  await page.inPage(`(() => { const f = document.querySelector('#d-q'); f.focus(); f.value = ${JSON.stringify(word)};
    f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  ok(await page.waitFor(`${rows} === ${JSON.stringify(expected)}`), `„${word}“: ${await page.inPage(rows)}`);
}

/** The long history: more prints than one page loads. @param {any} page */
async function long(page) {
  await page.open('#printer?t=history', ready);
  ok(!(await page.inPage(rows)).includes('Zähnrad alt'), 'der alte Druck ist nicht geladen');
  await search(page, 'zähnrad', 'Zähnrad alt');
  ok(await page.inPage("document.activeElement?.id === 'd-q' && document.activeElement.value === 'zähnrad'"), 'Wort und Cursor bleiben');
  ok(await page.inPage("document.querySelector('.stats-row b').textContent") === '1', 'die Zahlen oben gelten für die Treffer');
  await page.open('#printer?t=history', ready);
  ok(await page.inPage(rows) === 'Zähnrad alt', 'nach dem Neuladen noch gesucht');
  await search(page, 'gibt es nicht', '');
  await page.inPage("document.querySelector('[data-resetfilter]').click()");
  ok(await page.waitFor("document.querySelector('#d-q').value === '' && document.querySelectorAll('#d-list [data-pid]').length === 100"), 'Filter zurücksetzen');
}

await edgeSession('edge-history-search-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 812);
  await page.open('#printer?t=history', ready);
  ok(await page.inPage("!document.querySelector('#d-q')"), 'ein Druck: keine Suche');
  for (let i = 0; i < 105; i++) await record(`Halter ${i}`, '2026-06-01');
  await long(page);
  await page.check('375 px', 'Verlauf', 375);
});
