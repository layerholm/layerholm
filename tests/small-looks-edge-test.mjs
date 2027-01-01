// Small looks the owner decided on 2027-01-01, in Edge (headless, 127.0.0.1 only): the running stage on the customer page says "jetzt", the
// notice about contributions is bold in its first sentence only, a narrow planned bar of the timeline shows its number alone, the variety page
// without a variety leads to the stock. EDGE_SHOTS=<folder> writes the pictures. Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, shotOf, APP_STARTED } from './edge-page.mjs';
import { eachScreen, edgeOpen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await setFeatures(call, { expense_share: true, sales: true });
await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
const project = await call('POST', 'projects', { name: 'Vereinsschild' });
const { token } = await call('POST', `sales/link/${project.id}`);

/** The stages as the customer reads them: mark, text and class. @param {any} page @param {any} edge @param {string} stage */
async function stagesAt(page, edge, stage) {
  await call('PUT', `projects/${project.id}`, { name: 'Vereinsschild', stage });
  await edgeOpen(edge, `${S.H}/a/${token}`, "document.querySelectorAll('ol li').length === 5");
  return page.inPage("[...document.querySelectorAll('ol li')].map((l) => l.textContent.trim() + '|' + l.className)");
}

/** The customer page: done, now, open; the last stage is done as soon as it is reached. @param {any} page @param {any} edge */
async function customerPage(page, edge) {
  await eachScreen(edge, async ({ tag }) => {
    const seen = await stagesAt(page, edge, 'printing');
    ok(seen.join() === '✓Anfrage|done,✓Angebot|done,●In Druck (jetzt)|now,Fertig|,Abgeholt / verschickt|', `${tag}: ${seen}`);
    await shotOf(edge, `looks-order-${tag.replaceAll(' ', '-')}`);
  });
  const last = await stagesAt(page, edge, 'delivered');
  ok(last.at(-1) === '✓Abgeholt / verschickt|done' && !last.join().includes('●'), `handed over: every stage done (${last})`);
}

/** The notice on the contributions page. @param {any} page @param {any} edge */
async function contributions(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#overhead', `${APP_STARTED} && !!document.querySelector('#overhead-hint')`);
    const m = await page.inPage(`(() => { const b = document.querySelector('#overhead-hint b'), s = document.querySelector('#overhead-hint span');
      return b && s ? [Number(getComputedStyle(b).fontWeight) - Number(getComputedStyle(s).fontWeight), b.textContent.endsWith('Tätigkeit.')] : null; })()`);
    ok(m && m[0] >= 100 && m[1], `${tag}: only the first sentence is bold (${m})`);
    await page.check(tag, 'contributions', width);
    await page.shot(`looks-overhead-${tag.replaceAll(' ', '-')}`);
  });
}

/** Bars of several widths: a planned name only where it can be read, the running one always. @param {any} page @param {any} edge */
async function bars(page, edge) {
  await eachScreen(edge, async ({ tag }) => {
    await page.open('#stock', `${APP_STARTED} && typeof timelineBarHtml === 'function'`);
    const names = await page.inPage(`(() => { const box = document.createElement('div'), out = []; document.body.append(box);
      for (const css of ['plan', 'run']) for (const width of [70, 90, 220]) {
        box.innerHTML = '<div class="tl-track">' + timelineBarHtml({ from: 0, to: 100 }, { start: 0, end: 100, css, mark: '2', name: 'Pflanztopf', id: null }) + '</div>';
        box.firstChild.style.width = width + 'px'; const s = box.querySelector('.tl-seg'); s.style.left = '0'; s.style.width = '100%';
        const seen = (q) => s.querySelector(q).getBoundingClientRect().width > 0;
        out.push([css, width, seen('.tl-mark'), seen('.tl-label')].join(' ')); }
      box.remove(); return out; })()`);
    ok(names.join() === 'plan 70 true false,plan 90 true false,plan 220 true true,run 70 true true,run 90 true true,run 220 true true', `${tag}: ${names}`);
  });
}

/** The variety page opened without a variety. @param {any} page */
async function noVariety(page) {
  await page.open('#variety', `${APP_STARTED} && !!document.querySelector('#view .empty')`);
  const seen = await page.inPage("[document.querySelector('#view').innerText.trim(), document.querySelector('#view .empty a')?.getAttribute('href')]");
  ok(seen[0].startsWith('Keine Sorte gewählt.') && seen[1] === '#stock', `no variety: a way to the stock (${seen})`);
  await page.shot('looks-variety');
}

await edgeSession('edge-looks-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 900);
  await contributions(page, edge); await bars(page, edge); await noVariety(page); await customerPage(page, edge);
});
