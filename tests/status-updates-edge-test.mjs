// Status page in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: "Updates" stands at the top, and a button on the page
// leaves the reader where they are instead of jumping to the top. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const READY = "!!document.querySelector('#st-update-toggle')";
let page;

/** Scroll down, click a button and wait until the page is drawn again. @param {string} selector @returns {Promise<{ before: number, after: number, emptied: boolean }>} */
async function clickBelow(selector) {
  const before = await page.inPage(`(() => { window.scrollTo(0, 260); window.stEmptied = false; const old = document.querySelector('.st-head'); old.dataset.old = '1';
    window.stWatch?.disconnect(); window.stWatch = new MutationObserver(() => { if (!document.querySelector('.st-head')) window.stEmptied = true; });
    window.stWatch.observe(document.querySelector('#view'), { childList: true }); document.querySelector('${selector}').click(); return window.scrollY; })()`);
  ok(await waitUntil(() => page.inPage("!!document.querySelector('.st-head:not([data-old])')"), 15000, 100), `${selector}: Seite ist neu gezeichnet`);
  return { before, ...await page.inPage('({ after: window.scrollY, emptied: window.stEmptied })') };
}

/** Place of the section and behaviour of the buttons on one screen. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  ok(await page.open('#status', READY), `${tag}: Statusseite steht`);
  const titles = await page.inPage("[...document.querySelectorAll('#view .section-title')].map((e) => e.textContent.trim())");
  ok(titles[0] === 'Updates' && titles.length > 2, `${tag}: Updates steht als erster Abschnitt (${titles.join(', ')})`);
  await page.check(tag, 'Status', width);
  await page.shot(`status-updates-${tag.replace(/ /g, '-')}`);
  for (const selector of ['#st-update-toggle', '#st-update-toggle', '#st-again']) {
    const { before, after, emptied } = await clickBelow(selector);
    ok(before > 100 && Math.abs(after - before) <= 2, `${tag}: ${selector} lässt die Seite stehen (${before} → ${after})`);
    ok(!emptied, `${tag}: ${selector} räumt die Seite zwischendurch nicht leer`);
  }
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await edgeSession('edge-status-updates-', S, call, async (p, edge) => { page = p; await eachScreen(edge, checkScreen); });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
