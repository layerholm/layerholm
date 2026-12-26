// Header line (round 11, G1): title and counter (e.g. "AMS" / "14 von 15 Fächern belegt" (14 of 15 slots occupied)) must not overlap at 375 and 1280 px.
// Measures in Edge (headless, DevTools protocol, screen size via emulation): the title text (range rectangles) lies in the box of the title
// and does not cut the counter's rectangle; the page does not overflow sideways. Without Edge: reports skipped.
// Control check: with the old style.css (without the block "Kopfzeile (Runde 11, G1)") this test is red.
// Run: node tests/header-line-test.mjs
import crypto from 'node:crypto';
import { waitUntil, ok, skip, startServer, client } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

/** Measurement in the browser: overlaps in the header line. @returns {string} Expression */
const MEASURE = `(() => {
  const h = document.querySelector('#title'), i = document.querySelector('#topinfo');
  const range = document.createRange();
  range.selectNodeContents(h);
  const text = [...range.getClientRects()].filter((q) => q.width > 0);
  const hb = h.getBoundingClientRect(), ib = i.getBoundingClientRect();
  const sichtbar = getComputedStyle(i).display !== 'none' && ib.right > ib.left;
  return {
    ragtAus: text.some((q) => q.right - hb.right > 1 || hb.left - q.left > 1),
    ueberInfo: sichtbar && text.some((q) => Math.min(ib.right, q.right) - Math.max(ib.left, q.left) > 1 &&
    Math.min(ib.bottom, q.bottom) - Math.max(ib.top, q.top) > 1),
    seitlich: document.documentElement.scrollWidth > innerWidth, titel: h.textContent, info: i.textContent };
})()`;

const s = await startServer();
const call = client(s.H);
let edge, start;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  ({ start, edge } = await edgeBegin('edge-head-'));
  await edgeCookie(edge, call.jar.a, s.H);
  /** Cases: [title, counter]; the first three come from the finding of 11.12. (phone), the others are stress cases with long texts. */
  const cases = [['AMS', '14 von 15 Fächern belegt'], ['Wunschzettel', '18 Posten'], ['Modell-Bibliothek', '0 Modelle · 0 KB'], ['Einkaufszettel', '1 Posten'],
    ['Hotends & Düsen für den Werkstattdrucker', '128 von 150 Düsen nutzbar'], ['Unkostenbeiträge', ''], ['Donaudampfschifffahrtsgesellschaft', '99 Posten · 12 knapp']];
  for (const width of [375, 1280]) {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
    await edge.dispatch('Page.navigate', { url: `${s.H}/#stock` });
    const ready = "document.readyState === 'complete' && typeof routerSetTitle === 'function' && !!document.querySelector('#title')";
    await waitUntil(() => edge.evalInPage(ready), 30000, 200);
    for (const [title, info] of cases) {
      await edge.evalInPage(`routerSetTitle(${JSON.stringify(title)}); routerSetTopinfo(${JSON.stringify(info)})`);
      const m = await edge.evalInPage(MEASURE);
      const gut = m && !m.overhangs && !m.overInfo && !m.sideways;
      ok(gut, `${width} px: „${title}“ / „${info}“ ohne Überlagerung${gut ? '' : ` ${JSON.stringify(m)}`}`);
    }
  }
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await s.stop();
}
