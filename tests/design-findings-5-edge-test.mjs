// Design findings of audit run pr2, second part: tablet, styles, reviews. Edge headless, 127.0.0.1 only; without Edge: SKIPPED. EDGE_SHOTS=<folder> writes PNGs.
import fs from 'node:fs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, runParts } from './edge-page.mjs';
import { designPage, STYLES } from './design-page.mjs';
import { ok, setFeatures } from './helpers.mjs';

const { app, call } = await freshEdgeApp();
let page, edge, screen, shown, look, pictures;

/** O6: note and operator view of a printer stand inside the card of that printer, on tablet widths and on the PC. */
async function tabletCards() {
  await setFeatures(call, { tablet: true, queue: true, operator_view: true });
  ok((await call('POST', 'demo/seed', { mixed: true })).status < 300, 'O6: sample data');
  for (const width of [375, 768, 1024, 1280]) {
    await screen(width);
    await shown('#tablet', "document.querySelectorAll('.tab-ptile .op-btn').length > 1");
    for (const style of STYLES) await cardHolds(width, style);
    if (width !== 1024) await pictures(`O6-tablet-${width}`);
  }
}

/** O6: one width in one style. @param {number} width @param {string} style */
async function cardHolds(width, style) {
  await look(style, false);
  const m = await page.inPage(`(() => { const tiles = [...document.querySelectorAll('.tab-ptile')];
    /** Is it drawn inside the card. */
    const inside = (card, el) => { const a = card.getBoundingClientRect(), b = el.getBoundingClientRect(); return b.left > a.left && b.right < a.right && b.bottom < a.bottom; };
    return { card: tiles.every((t) => t.classList.contains('card') && parseFloat(getComputedStyle(t).paddingLeft) > 0),
      twice: tiles.flatMap((t) => [...t.querySelectorAll(':scope > .card')]).map(getComputedStyle)
        .filter((s) => parseFloat(s.paddingLeft) > 0 || s.boxShadow !== 'none').length,
      out: tiles.filter((t) => ![...t.querySelectorAll('.op-btn, [data-pnote-edit]')].every((b) => inside(t, b))).length,
      slide: document.documentElement.scrollWidth - innerWidth }; })()`);
  ok(m.card && !m.twice && !m.out && m.slide <= 0, `O6/${width}/${style || 'standard'}: buttons in the card of their printer ${JSON.stringify(m)}`);
  await look('', false);
}

/** Everything one taps, with its height on screen; the compact style may not make it smaller than 40 px for a finger. */
const TAPS = `(() => [...document.querySelectorAll('button, .btn, select, textarea, summary, a.item, .tabbar a, '
  + 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color])')].map((el) => { const r = el.getBoundingClientRect();
  return { name: el.tagName + '.' + el.className + ' ' + (el.textContent || el.id).trim().slice(0, 24), h: r.width ? Math.round(r.height) : 0 }; }))()`;
const TAP_ROUTES = ['#stock', '#printer', '#purchase', '#settings?g=printer', '#costs', '#calendar', '#more', '#tablet', '#print-statistics?t=overview'];

/** A finger or a mouse. @param {boolean} on */
const touch = (on) => edge.dispatch('Emulation.setTouchEmulationEnabled', on ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });

/** O7: the compact style on one page. @param {string} route @param {boolean} finger */
async function tapsOn(route, finger) {
  await shown(route, "document.querySelector('#view').children.length && !document.querySelector('#view .spinner')");
  await look('', false);
  const normal = await page.inPage(TAPS);
  await look('compact', false);
  const compact = await page.inPage(TAPS);
  const small = compact.filter((c, i) => c.h && c.h < 40 && c.h < normal[i]?.h);
  if (finger) ok(!small.length, `O7/touch ${route}: nothing below 40 px (${JSON.stringify(small.slice(0, 6))})`);
  else ok(small.length > 0, `O7/mouse ${route}: stays compact (${small.length} smaller than in the normal style)`);
  await look('', false);
}

/** O7: compact style – 40 px for a finger, small with a mouse. */
async function compactTaps() {
  await touch(true);
  for (const width of [375, 1280]) {
    await screen(width);
    ok(await page.inPage("matchMedia('(pointer: coarse)').matches"), `O7/${width}: the browser reports a finger`);
    for (const route of TAP_ROUTES) await tapsOn(route, true);
    await shown('#stock', "document.querySelector('#view').children.length");
    await pictures(`O7-compact-touch-${width}`, 'compact');
  }
  await touch(false);
  await screen(1280);
  ok(await page.inPage("matchMedia('(pointer: fine)').matches"), 'O7: the browser reports a mouse again');
  for (const route of ['#stock', '#settings?g=printer']) await tapsOn(route, false);
  await pictures('O7-compact-mouse-1280', 'compact');
}

/** Run a drawing and collect every text with its place: asked width (maxWidth) against the width it needs. */
const WRITTEN = `(draw) => { const out = [], proto = CanvasRenderingContext2D.prototype, plain = proto.fillText;
  proto.fillText = function (text, x, y, max) { out.push({ text, x, y, need: this.measureText(text).width, max: max ?? null }); return plain.call(this, text, x, y, max); };
  try { draw(); } finally { proto.fillText = plain; } return out; }`;

/** O8: the picture to share says the same time as the tile, and a long time fits without being squeezed. */
async function reviewTime() {
  for (const [route, api, tile] of [['#year-review', 'review', '.ledger-tile'], ['#monthreview', 'monthreview', '[data-mropen="hours"]']]) {
    for (const width of [375, 1280]) {
      await screen(width);
      await shown(route, "document.querySelector('[data-sum]')?.width === 600");
      const m = await page.inPage(`(async () => { const r = await window.api('GET', '${api}'), time = pagesFmtHours(r.hours, true);
        const texts = (${WRITTEN})(() => reviewPictureDraw(document.createElement('canvas'), r, 'x')).map((t) => t.text);
        return { time, picture: texts.includes(time), tile: [...document.querySelectorAll('${tile}')].some((t) => t.textContent.includes(time)) }; })()`);
      ok(m.picture && m.tile, `O8/${width} ${route}: picture and tile say the same time ${JSON.stringify(m)}`);
      await pictures(`O8-${api}-${width}`);
    }
  }
  await longFigures();
}

/** O8: three long figures side by side, as a busy year has them. */
async function longFigures() {
  const seen = await page.inPage(`(() => { const canvas = document.querySelector('[data-sum]'), g = canvas.getContext('2d');
    reviewPictureDraw(canvas, { kg: 1234.5, prints: 98765, hours: 0, colors: [], lengths: [] }, 'Jahr 2026');
    g.fillStyle = monthReviewTheme().bg; g.fillRect(10, 460, 580, 90);
    return (${WRITTEN})(() => reviewPictureFigures(g, [['98.765', 'Drucke'], ['12.345\\u00a0h 59\\u00a0min', 'Druckzeit'], ['413,9 km', 'Strecke (ca.)']],
      monthReviewTheme())); })()`);
  for (const y of [508, 536]) {
    const row = seen.filter((t) => t.y === y);
    const free = row.every((t, i) => t.need <= (t.max ?? 600) + 0.5 && t.x + t.need <= (row[i + 1]?.x ?? 556.5));
    ok(row.length === 3 && free, `O8: row ${y} fits without squeezing or overlap ${JSON.stringify(row)}`);
  }
  ok(seen.some((t) => /12\.345\sh\s59\smin/.test(t.text)), 'O8: the long time stands there');
  const png = await page.inPage("document.querySelector('[data-sum]').toDataURL()");
  if (process.env.EDGE_SHOTS) fs.writeFileSync(`${process.env.EDGE_SHOTS}/O8-long.png`, png.split(',')[1], 'base64');
}

await edgeSession('edge-design5-', app, call, async (p, e) => {
  page = p; edge = e;
  ({ screen, shown, look, pictures } = designPage(p, e));
  await runParts([tabletCards, compactTaps, reviewTime]);
});
