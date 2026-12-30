// german-all: allow legacy names (the search finds a text by the word the app said before)
// The help search finds the places by the word the app says now and by the one it said before (review run 3).
import { ok, setFeatures } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenSize, screenShot } from './edge-page.mjs';

/** search text → parts of titles that must be among the hits (questions, topics, pages and direct buttons) */
const CASES = {
  Pforte: ['Gast-Zugang'],
  Abschreibung: ['Preise für die Berechnung', 'Drucke erfassen'],
  'Anteil Druckerpreis': ['Preise für die Berechnung'],
  'Anteil am Druckerpreis': ['Preise für die Berechnung'],
  Weggegeben: ['Fertige Teile'],
  Abgegeben: ['Fertige Teile'],
  Auftrag: ['Projekt'],
  'Aufträge': ['Projekt'],
  Issue: [''],
  Kostenrechner: ['Schnell rechnen'],
};

/** Every query finds what it should. @param {any} page @param {number} width */
async function searchCases(page, width) {
  for (const [query, wanted] of Object.entries(CASES)) {
    const titles = await page.inPage(`(() => { const r = helpSearch(${JSON.stringify(query)});
      const box = document.createElement('div'); box.innerHTML = helpTargetHitsHtml(r);
      return [...[...r.pages, ...r.faq, ...r.topics].map((x) => String(x.title || x.q)), ...[...box.querySelectorAll('b')].map((b) => b.textContent)]; })()`);
    ok(titles.length > 0 && wanted.every((w) => titles.some((t) => t.includes(w))), `${width} „${query}“: ${titles.join(' | ').slice(0, 260)}`);
  }
}

/** Screenshots of the search and of the jump note. @param {any} page @param {any} edge */
async function pictures(page, edge) {
  for (const [width, height] of [[375, 812], [1280, 800]]) {
    for (const scheme of ['light', 'dark']) {
      await screenSize(edge, width, height);
      await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await page.open('#help', "typeof helpSearch === 'function' && !!document.querySelector('#view input')");
      await page.inPage(`(() => { const i = document.querySelector('#view input'); i.value = 'Abschreibung'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await page.waitFor("!!document.querySelector('#view .menu-grid')");
      await screenShot(edge, `search-${width}-${scheme}`);
      await page.open('#more', "!!document.querySelector('#view .card')");
      await page.inPage(`jumpGo('#printer?t=live&f=printer-note'); true`);
      await page.waitFor("!!document.querySelector('[data-jump-reason=printer]')");
      await screenShot(edge, `jump-${width}-${scheme}`);
    }
  }
}

const { app, call } = await freshEdgeApp();
await setFeatures(call, { printer: true, product_stock: true, guest_gateway: true });
await edgeSession('edge-words-', app, call, async (page, edge) => {
  for (const width of [375, 1280]) {
    await screenSize(edge, width, 800);
    await page.open('#help', "typeof helpSearch === 'function' && !!document.querySelector('#view input')");
    const renamed = await page.inPage('SEARCH_RENAMED.map(([, old]) => old)');
    ok(renamed.every((w) => Object.keys(CASES).some((c) => c === w)), `every old word of search-words.js has a case here (${renamed.join(', ')})`);
    await searchCases(page, width);
  }
  if (process.env.EDGE_SHOTS) await pictures(page, edge);
});
