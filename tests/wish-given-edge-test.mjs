// What a person sees: a wish with nothing printed says so and offers both ways on; the pages that list printers
// show the old record "Drucker" as the printer in use, because a print was recorded with it and there is no other.
// Run: node tests/wish-given-edge-test.mjs
import './offline.mjs';
import { ok, setFeatures, printersAsBefore } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { queue: true, reprint_missing: true, wishes: true, projects: true, printing: true });
await call('POST', 'wishes', { title: 'Schlüsselanhänger', qty: 1 });
const wish = (await call('GET', 'wishes')).items[0].id;
await call('POST', `wishes/${wish}/plan`);
for (const e of (await call('GET', 'planned')).items) await call('PUT', `planned/${e.id}`, { done: true });
await call('GET', 'wishes');
const print = await call('POST', 'prints', { name: 'Schlüsselanhänger', date: new Date().toISOString().slice(0, 10), items: [], result: 'partial', parts_ok: 0,
  parts_total: 1 });
await call('POST', `reprints/${print.id}`, { again: false });
await printersAsBefore(S.data); // the helper's printer stands for the old record

/** One page: loaded, without errors and overflow, with a picture. @param {any} page @param {any} edge @param {{ tag: string, width: number }} screen */
async function look(page, edge, { tag, width }, route, ready) {
  await page.open(`#${route}`, ready);
  await page.settled();
  await edgeClean(edge, ok, `${tag}: ${route}`, width);
  await page.shot(`wish-given-${route}-${tag.replaceAll(' ', '-')}`);
  return page.inPage(`document.querySelector('#view').innerText`);
}

await edgeSession('edge-wish-given-', S, call, async (page, edge) => {
  await eachScreen(edge, async (screen) => {
    await page.open('#wishes', `document.querySelector('[data-wexpand]')`);
    await page.inPage(`document.querySelector('[data-wexpand][aria-expanded="false"]')?.click()`);
    const card = await look(page, edge, screen, 'wishes', `document.querySelector('.wm-parts')`);
    ok(/Nichts ist gedruckt\. Plane den Wunsch neu ein oder lehne ihn ab\./.test(card) && /Neu einplanen/.test(card) && /Ablehnen/.test(card),
      `${screen.tag}: the card says it and offers both ways`);
    for (const route of ['ams', 'printer', 'maintenance', 'glance']) {
      const text = await look(page, edge, screen, route, `document.querySelector('#view > *')`);
      ok(!/Noch kein Drucker eingerichtet/.test(text), `${screen.tag}: ${route} knows the printer in use`);
    }
  });
  await page.open('#wishes', `document.querySelector('[data-wplan]')`);
  await page.inPage(`document.querySelector('[data-wplan]').click()`);
  ok(await page.waitFor(`!document.querySelector('.wm-parts .notice') && !/Nichts ist gedruckt/.test(document.querySelector('#view').innerText)`), 'planned again');
});
