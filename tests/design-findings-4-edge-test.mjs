// Design findings of audit run pr2, measured in a real browser (Edge headless, 127.0.0.1 only). Without Edge: SKIPPED. EDGE_SHOTS=<folder> writes PNGs.
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenShot, runParts } from './edge-page.mjs';
import { designPage, STYLES } from './design-page.mjs';
import { ok } from './helpers.mjs';

const { app, call } = await freshEdgeApp();
let page, edge, screen, shown, look, pictures;

/** O1: the three quick buttons of the open card lie inside the window. @param {string} tag @param {string} style */
async function buttonsInside(tag, style) {
  await look(style, false);
  const m = await page.inPage(`(() => { const body = document.querySelector('#modal .m-body'), box = body.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('#modal .card-quick .btn')].map((b) => { const r = b.getBoundingClientRect();
      return r.left >= Math.max(0, box.left) && r.right <= Math.min(innerWidth, box.right) && b.scrollWidth <= b.clientWidth + 1; });
    return { n: buttons.length, inside: buttons.every(Boolean), slide: body.scrollWidth - body.clientWidth }; })()`);
  ok(m.n === 3 && m.inside && m.slide <= 0, `O1/${tag}/${style || 'standard'}: three buttons inside the window (${JSON.stringify(m)})`);
}

/** O1: the card of one roll on one width, in every style. @param {string} id @param {number} width @param {boolean} shoot */
async function cardAt(id, width, shoot) {
  await screen(width);
  await shown(`#spool?id=${id}`, "!!document.querySelector('#modal[open] .card-quick .btn') && !document.querySelector('#modal .spinner')");
  for (const style of STYLES) {
    await buttonsInside(String(width), style);
    if (shoot && ['', 'workshop', 'compact'].includes(style)) await pictures(`O1-card-${width}-${style || 'standard'}`, style);
  }
  await look('', false);
}

/** O1: a new and an opened roll, on phones and on the PC. */
async function quickButtons() {
  const ids = [];
  for (const color of ['Neu', 'Offen']) ids.push((await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color, weight_g: 1000 })).body.id);
  await call('PUT', `spools/${ids[1]}`, { status: 'opened', remaining_g: 800 });
  for (const width of [360, 375, 1280]) for (const id of ids) await cardAt(id, width, id === ids[0]);
}

/** O2: the links of „Was ist neu?“ are links. */
async function whatsNew() {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown('#status', "!!document.querySelector('#view .card')");
    await page.inPage('statusShowWhatsNew()');
    ok(await page.waitFor("!!document.querySelector('#modal[open] .m-body a')"), `O2/${width}: a link in the window`);
    const m = await page.inPage(`(() => { const a = document.querySelector('#modal .m-body a'), body = a.closest('.m-body');
      a.scrollIntoView({ block: 'center' });
      return { https: a.href.startsWith('https://'), target: a.target, rel: a.rel, raw: body.textContent.includes(']('), slide: body.scrollWidth - body.clientWidth }; })()`);
    ok(m.https && m.target === '_blank' && m.rel === 'noopener' && !m.raw && m.slide <= 0, `O2/${width}: ${JSON.stringify(m)}`);
    await pictures(`O2-news-${width}`);
  }
}

/** 40 printers as the server answers them, all with a profit. */
const FARM = { printers: Array.from({ length: 40 }, (_, i) => ({ name: `Drucker ${i + 1} Werkstatt`, active: i !== 2, prints: 120, unrated: i % 3, hours: 1234,
  cost_per_h: 0.42, cost_per_kg: 23.5, fail_pct: 4.5, util_30d_pct: 63, time_factor: 1.12, time_n: 40, wear_pct: 17, profit: 1234.56 })), sorts: [],
  profit_unassigned: 0 };

/** O3: the printers compared – profit in sight, a long list folded, only the table scrolls. */
async function printerComparison() {
  for (const width of [375, 700, 1024, 1280]) {
    await screen(width);
    await shown('#print-statistics?t=statistics', "!!document.querySelector('#print-stats-box .card')");
    await page.inPage(`(() => { sessionStorage.removeItem('foldKept'); const real = window.api;
      window.api = async (m, p, b) => (p === 'printplus/stats' ? ${JSON.stringify(FARM)} : real(m, p, b)); renderPrintTools(); })()`);
    ok(await page.waitFor("document.querySelectorAll('.pstat tr').length === 41"), `O3/${width}: 40 printers drawn`);
    const m = await page.inPage(`(() => { const card = document.querySelector('.pstat-card'), wrap = card.querySelector('.tbl-wrap');
      const visible = [...card.querySelectorAll('.pstat tr')].slice(1).filter((r) => r.getClientRects().length).length;
      const profit = card.querySelector('.pstat td[data-label="Gewinn"]').getBoundingClientRect(), note = card.querySelector('p').getBoundingClientRect();
      wrap.scrollLeft = 9999; const name = card.querySelector('.pstat td').getBoundingClientRect().left - wrap.getBoundingClientRect().left;
      const out = { visible, profit: profit.width > 0 && profit.right <= innerWidth, note: note.right <= innerWidth && !wrap.contains(card.querySelector('p')),
        name: Math.round(name), slide: card.scrollWidth - card.clientWidth, scrolls: wrap.scrollWidth - wrap.clientWidth };
      wrap.scrollLeft = 0; return out; })()`);
    ok(m.visible === 6 && m.note && m.slide <= 0 && Math.abs(m.name) <= 1, `O3/${width}: six rows, the rest folded, the name stays ${JSON.stringify(m)}`);
    ok(m.profit && m.scrolls <= 0, `O3/${width}: „Gewinn“ without scrolling ${JSON.stringify(m)}`);
    await pictures(`O3-printers-${width}`);
    await page.inPage("document.querySelector('.pstat-card summary').click()");
    ok(await page.waitFor("[...document.querySelectorAll('.pstat tr')].slice(1).every((r) => r.getClientRects().length)"), `O3/${width}: the fold shows all`);
  }
}

/** Weakest contrast of the matching texts against what is painted behind them, opacity included. */
const CONTRAST = `(selector) => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  /** Any CSS colour as [r, g, b, alpha]. */
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  /** Paint one over the other. */
  const over = (top, under) => under.map((u, i) => (i < 3 ? top[i] * top[3] + u * (1 - top[3]) : 1));
  /** Relative luminance. */
  const lum = (c) => [0, 1, 2].reduce((n, i) => { const v = c[i] / 255; return n + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  return Math.min(...[...document.querySelectorAll(selector)].map((el) => { const chain = []; let dim = 1;
    for (let e = el; e; e = e.parentElement) { chain.unshift(getComputedStyle(e)); dim *= Number(getComputedStyle(e).opacity); }
    let bg = rgba(getComputedStyle(document.body).backgroundColor); if (!bg[3]) bg = rgba(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#fff');
    for (const s of chain) bg = over(rgba(s.backgroundColor), bg);
    const fg = rgba(getComputedStyle(el).color); fg[3] *= dim;
    const a = lum(over(fg, bg)), b = lum(bg);
    return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; })); }`;

/** Grey or dimmed text that stays readable, as the pages build it. */
const DIMMED = { 'priority title': '#probe .prio-title > span:first-child', 'certificate label': '#probe .mail-cert-data dt',
  'offline printer on the wall': '#probe .wall-off .muted', 'badge not earned yet': '#probe .bd-card > b' };
const PROBE = `<div id="probe"><div class="section-title prio-title p1"><span>★ Dringend</span></div>
  <div class="card card-pad"><dl class="mail-cert-data"><dt>Gültig bis</dt></dl></div>
  <div class="card card-pad wall-off"><span class="muted small">nicht verbunden</span></div><div class="card card-pad bd-card"><b>Erste Rolle</b></div></div>`;

/** O4: at least 4.5 : 1, light and dark – on the order page of a customer and on the dimmed texts of the app. */
async function contrast() {
  await screen(375);
  for (const scheme of ['light', 'dark']) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await page.open('order.html', "!!document.querySelector('.source-foot')");
    const foot = await page.inPage(`(${CONTRAST})('.source-foot')`);
    ok(foot >= 4.5, `O4/${scheme}: order page, source line ${foot}`);
    for (const width of [1280, 375]) { await screen(width); await screenShot(edge, `O4-order-${width}-${scheme[0]}`); }
  }
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [] });
  await shown('#more', "!!document.querySelector('#view').children.length");
  await page.inPage(`(document.querySelector('#view').innerHTML = ${JSON.stringify(PROBE)}, 1)`);
  for (const style of STYLES) for (const dark of [false, true]) await dimmedIn(style, dark);
  for (const width of [1280, 375]) { await screen(width); await pictures(`O4-app-${width}`); }
}

/** O4: the dimmed texts in one style. @param {string} style @param {boolean} dark */
async function dimmedIn(style, dark) {
  await look(style, dark);
  for (const [name, selector] of Object.entries(DIMMED)) {
    const ratio = await page.inPage(`(${CONTRAST})('${selector}')`);
    ok(ratio >= 4.5, `O4/${style || 'standard'}/${dark ? 'dark' : 'light'}: ${name} ${ratio}`);
  }
}

/** O5: the groups of the IBAN stay on one line at every width, and copying them gives a valid IBAN. */
async function ibanLine() {
  const from = { name: 'Werkstatt Muster', street: 'Lange Gasse 12', zip: '11111', city: 'Musterstadt', taxno: '123/456/78901',
    iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', bank: 'Musterbank Musterstadt' };
  await screen(1280);
  await shown('#more', "typeof invoiceReceiptFooterHtml === 'function'");
  await page.inPage(`(() => { const f = document.createElement('iframe'); f.id = 'paper'; f.style.cssText = 'position:fixed;left:0;top:0;z-index:99;background:#fff;height:200px';
    f.srcdoc = '<link rel="stylesheet" href="/print-receipt.css">' + invoiceReceiptFooterHtml(${JSON.stringify(from)}); document.body.append(f); })()`);
  const doc = "document.querySelector('#paper').contentDocument";
  ok(await page.waitFor(`${doc}.styleSheets.length && ${doc}.querySelector('.foot')`), 'O5: footer drawn');
  const m = await page.inPage(`(() => { const f = document.querySelector('#paper'), d = f.contentDocument, out = { broken: [], copied: '' };
    for (let width = 240; width <= 800; width += 7) { f.style.width = width + 'px';
      const text = d.querySelector('.foot'), walk = d.createTreeWalker(text, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const at = n.data.indexOf('DE89'); if (at < 0) continue;
        const r = d.createRange(); r.setStart(n, at); r.setEnd(n, at + 27);
        if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.broken.push(width);
        out.copied = r.toString(); } }
    f.style.width = '360px'; return out; })()`);
  ok(!m.broken.length, `O5: the IBAN never breaks (broken at ${m.broken.slice(0, 5)})`);
  ok(m.copied === 'DE89 3704 0044 0532 0130 00', `O5: copied text is the IBAN with plain spaces (${JSON.stringify(m.copied)})`);
  await screenShot(edge, 'O5-footer');
}

await edgeSession('edge-design4-', app, call, async (p, e) => {
  page = p; edge = e;
  ({ screen, shown, look, pictures } = designPage(p, e));
  await runParts([quickButtons, whatsNew, printerComparison, contrast, ibanLine]);
});
