// The evaluations show what a stocktaking could not find as its own line "Fehlbestand", and no line without a shortfall.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, OPEN_ANALYSIS } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({});
const today = new Date().toLocaleDateString('sv');
const spool = { manufacturer: 'Lost Ltd', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, purchase_date: today };
const used = await call('POST', 'spools', spool), lost = await call('POST', 'spools', { ...spool, status: 'opened', remaining_g: 400 });
await call('POST', 'prints', { name: 'Haken', date: today, items: [{ spool_id: used.id, grams: 100 }], duration_s: 600, result: 'good' });
/** Text of the page. @param {any} page @returns {Promise<string>} */
const text = (page) => page.inPage(`document.querySelector('#view').innerText`);

await edgeSession('edge-shortfall-', S, call, async (page, edge) => {
  await page.open('#analysis', `document.querySelector('#view .card')`);
  await page.settled();
  ok(!/Fehlbestand/.test(await text(page)), 'no line without a shortfall');
  await page.inPage(OPEN_ANALYSIS);
  await call('PUT', `spools/${lost.id}`, { status: 'empty', missing_at: today, missing_prev: 'opened|400' });
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#stock', `document.querySelector('#view > *')`);
    await page.open('#analysis', `/Fehlbestand/.test(document.querySelector('#view').innerText)`);
    await page.settled();
    const line = (await text(page)).replace(/\s+/g, ' ');
    ok(/Fehlbestand 1 Rolle bei der Inventur nicht gefunden \(gesamt\) 400 g · 8,00 €/.test(line), `${tag}: ${/Fehlbestand.{0,90}/.exec(line)?.[0]}`);
    await edgeClean(edge, ok, `${tag}: evaluations with a shortfall`, width);
    await page.shot(`shortfall-${tag.replaceAll(' ', '-')}`);
  });
});
