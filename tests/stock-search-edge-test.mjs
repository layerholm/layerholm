// Stock page search (public/stock-list.js): a search that hits only part of a sort says "1 von 4", and a spool number finds that spool,
// on top. Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
const spools = [];
for (const [color, location] of [['Rot', 'Kiste 01'], ['Rot', 'Kiste 02'], ['Rot', 'Kiste 03'], ['Rot', 'Kiste 04'], ['Blau', 'Kiste 01']]) {
  spools.push(await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color, weight_g: 1000, status: 'new', location }));
}
const counts = "[...document.querySelectorAll('#stock-list .count-wrap')].map((c) => c.innerText.replace(/\\s+/g, ' ').trim()).join('|')";
const rows = "[...document.querySelectorAll('#stock-list [data-act=\"card\"].spool-open')].map((b) => Number(b.dataset.id))";

/** Type into the search field of the stock page. @param {any} page @param {string} text */
const search = (page, text) => page.inPage(`(() => { const f = document.querySelector('#f-q'); f.value = ${JSON.stringify(text)};
  f.dispatchEvent(new Event('input', { bubbles: true })); })()`);

await edgeSession('edge-stock-search-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 812);
  await page.open('#stock', "!!document.querySelector('#stock-list .group-head')");
  ok(await page.inPage(counts) === '1|4', `ohne Suche nur die Zahl: ${await page.inPage(counts)}`);
  await search(page, 'Kiste 03');
  ok(await page.inPage(counts) === '1 von 4', `Textsuche sagt „1 von 4“: ${await page.inPage(counts)}`);
  // the label prints "Rolle <number>"; the spool with exactly that number stands on top, also next to text hits
  const third = spools[2].id;
  await call('PUT', `spools/${spools[0].id}`, { notes: `Regal ${third}` });
  await page.open('#stock', "!!document.querySelector('#stock-list .group-head')");
  for (const text of [String(third), `Rolle ${third}`, `#${third}`]) {
    await search(page, text);
    ok(await page.inPage(`${rows}[0]`) === third, `„${text}“: Rolle ${third} steht oben: ${await page.inPage(`JSON.stringify(${rows})`)}`);
  }
  await search(page, String(third));
  ok(await page.inPage(counts) === '2 von 4', `Treffer nach Nummer und nach Text zählen beide: ${await page.inPage(counts)}`);
  await search(page, `Rolle ${third}`);
  ok(/Sunlu PLA Rot/.test(await page.inPage(`document.querySelector('#stock-list').innerText`)), 'mit Sorte davor');
  await search(page, 'Rolle 99999');
  ok(/Nichts gefunden/.test(await page.inPage(`document.querySelector('#stock-list').innerText`)), 'unbekannte Nummer: nichts gefunden');
  await page.check('375 px', 'Lagersuche', 375);
});
