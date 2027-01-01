// Findings of the design check of 29.12.2026, measured in headless Edge with sample data, phone 375 and PC 1280, light and dark
// (without Edge: skipped). Arrow in the PC side bar, card padding, title row, frame of a plain notice, headings without „ß“ in capitals,
// dark filament colours, counts at the right, figure and unit on one line, a link on its own line, the drying pill, hits in the help,
// ticks in the project window, long names in the time line, the chosen printer, glass tabs, days of another month, „Später erinnern“ and the figures of the status page.
// Run: node tests/layout-findings-edge-test.mjs
import { allFeatures } from './every-button.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';
import { ok } from './helpers.mjs';

requireEdge();
const { S, call } = await ownerServer();
await call('POST', 'demo/seed', { mixed: true });
await allFeatures({ call });
await call('POST', 'wishes', { title: 'Vasenhalter für die Fensterbank im Treppenhaus' });
let page, edge;

/** Functions for the page: colour, ground below an element, relative luminance, contrast, box. */
const TOOLS = `
  /** Parts of a CSS colour. */
  window.rgb = (s) => {
    const n = s.match(/[\\d.]+/g).map(Number);
    return s.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [...n, 1].slice(0, 4);
  };
  /** Colour behind an element. */
  window.ground = (e) => {
    const chain = [];
    for (let x = e; x; x = x.parentElement) {
      const c = rgb(getComputedStyle(x).backgroundColor);
      if (c[3] > 0) chain.push(c);
      if (c[3] >= 1) break;
    }
    return chain.reverse().reduce((under, c) => [0, 1, 2].map((i) => c[i] * c[3] + under[i] * (1 - c[3])), [255, 255, 255]);
  };
  /** Relative luminance. */
  window.lum = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => {
    const v = c[i] / 255;
    return sum + w * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
  /** Contrast of two colours. */
  window.contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  /** Box of the first element. */
  window.box = (s) => document.querySelector(s).getBoundingClientRect();`;

/** A page that has been drawn, with the tools. @param {string} route @param {string} ready selector that has to be there */
async function shown(route, ready) {
  ok(await page.open(route, `${APP_STARTED} && !!document.querySelector('${ready}')`), `${route}: drawn (${ready})`);
  await page.settled();
  await page.inPage(`(() => { ${TOOLS} })()`);
}

/** Emulate phone or PC, light or dark. @param {number} width @param {boolean} [dark] */
async function screen(width, dark = false) {
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await screenSize(edge, width, 900);
}

/** Put markup of the app into the page and read an expression. @param {string} html expression that builds the markup @param {string} read */
const drawn = (html, read) => page.inPage(`(() => { document.querySelector('#view').innerHTML = ${html}; return ${read}; })()`);

/** Arrow of „Selten gebraucht“, frame and button of the hint, on a PC. @param {string} tag */
async function overheadPc(tag) {
  await shown('#overhead', '#overhead-hint');
  const m = await page.inPage(`(() => { const s = document.querySelector('.side-rare > summary'), hint = document.querySelector('#overhead-hint');
    const text = document.createRange(); text.selectNodeContents(hint.firstChild);
    return { arrow: contrast(rgb(getComputedStyle(s, '::before').color), ground(s)), frame: getComputedStyle(hint).borderTopColor !== getComputedStyle(hint).color,
      gap: box('#overhead-hint-remove').top - text.getBoundingClientRect().bottom }; })()`);
  ok(m.arrow >= 3, `${tag}: the arrow of „Selten gebraucht“ is visible (${m.arrow.toFixed(2)})`);
  ok(m.frame && m.gap >= 6, `${tag}: the plain notice has a quiet frame and its button keeps a distance (${m.gap})`);
}

/** On a phone the buttons stay beside a long title. */
async function titleRow() {
  for (const route of ['#overhead', '#monthreview']) {
    await shown(route, '#help-btn');
    const m = await page.inPage("({ buttons: box('.top-actions').top, title: box('.topbar h1').bottom })");
    ok(m.buttons < m.title, `375: ${route}: the buttons stand beside the title (${m.buttons} < ${m.title})`);
  }
}

/** Dark: days of another month lie behind the days of the month, black filament stays visible. */
async function darkColours() {
  await shown('#calendar', '.calendar-day.other');
  const days = await page.inPage(`({ other: lum(ground(document.querySelector('.calendar-day.other'))),
    own: lum(ground(document.querySelector('.calendar-day:not(.other):not(.full)'))) })`);
  ok(days.other < days.own, `dark: a day of another month is darker than the month (${days.other.toFixed(4)} < ${days.own.toFixed(4)})`);
  const bar = await drawn("yearReviewColorsHtml({ colors: [{ color: 'Schwarz', color_hex: '#000000', g: 10 }] })",
    "contrast(rgb(getComputedStyle(document.querySelector('.ledger-row .bar i')).boxShadow), ground(document.querySelector('.card')))");
  ok(bar >= 3, `dark: the bar of a black filament has a visible edge (${bar.toFixed(2)})`);
}

/** Cards with padding, the drying pill, hits of the search, headings and icons, on a phone. */
async function parts() {
  await shown('#scaling', '#scaling-axes');
  const sharp = await page.inPage("[...document.querySelectorAll('.section-title')].filter((e) => /ß/.test(e.textContent)).length");
  ok(sharp === 0, `no heading in capitals holds „ß“ (${sharp})`);
  const light = await drawn("slightHtml({ host: '', shown: '', error: '', ports: [80] })", "parseFloat(getComputedStyle(document.querySelector('#slight-form')).paddingLeft)");
  ok(light >= 10, `the card of the status light has padding (${light})`);
  const sample = await page.inPage(`(() => { catalogState.catalog = { questions: [] }; catalogState.data = { catalog: { version: 1 } };
    document.querySelector('#view').innerHTML = catalogHtml();
    return parseFloat(getComputedStyle(document.querySelector('[data-catalog-try]').closest('.card')).paddingLeft); })()`);
  ok(sample >= 10, `the card „Ausprobieren“ has padding (${sample})`);
  const pill = await drawn(`'<div class="card card-pad"><button class="pill wet">trocknen</button></div>'`,
    "((b) => ({ high: b.getBoundingClientRect().height, read: contrast(rgb(getComputedStyle(b).color), ground(b)) }))(document.querySelector('.pill.wet'))");
  ok(pill.high >= 32 && pill.read >= 4.5, `the drying pill is big enough and readable (${pill.high} px, ${pill.read.toFixed(2)})`);
  const mark = await drawn(`'<div id="help-out" class="card card-pad"><p class="muted small"><mark>Treffer</mark></p></div>'`,
    "((m) => contrast(rgb(getComputedStyle(m).color), ground(m)))(document.querySelector('mark'))");
  ok(mark >= 4.5, `a hit of the search in small grey text is readable (${mark.toFixed(2)})`);
  ok(await page.inPage("iconHtml(helpTargetSwitch({ key: 'labels', title: 'x' }).icon).startsWith('<svg')"), 'the switch in the search has a drawing, not a text sign');
}

/** Year review: the counts stand at the right, a time keeps figure and unit together. */
async function yearReview() {
  await shown('#year-review', '.ledger-row b');
  const loose = await page.inPage(`[...document.querySelectorAll('.ledger-row > .grow + b')].filter((b) => Math.abs(b.getBoundingClientRect().right
    - b.parentElement.getBoundingClientRect().right) > 1).length`);
  ok(loose === 0, `every count of the most printed models stands at the right (${loose} not)`);
  const lines = await drawn(`'<div>' + pagesFmtHours(55.04) + '</div>'`, `(() => {
    const figure = document.querySelector('#view div'), text = figure.firstChild;
    figure.style.width = '170px'; // a year tile; the whole time has no place to break figure.style.fontSize = '27px';
    /** Top of one character. */
    const top = (i) => {
      const r = document.createRange();
      r.setStart(text, i);
      r.setEnd(text, i + 1);
      return r.getClientRects()[0].top;
    };
    return { hours: top(1) - top(3), minutes: top(5) - top(8) }; })()`);
  ok(lines.hours === 0 && lines.minutes === 0, `figure and unit of a time stay on one line (${JSON.stringify(lines)})`);
}

/** Links with a full tap height stand on a line of their own. */
async function ownLines() {
  for (const [route, link] of [['#calendar', '#calendar-lim'], ['#power', '.view .empty a']]) {
    await shown(route, link);
    const m = await page.inPage(`(() => { const a = document.querySelector('${link}'), before = document.createRange();
      before.setStart(a.parentElement, 0); before.setEndBefore(a);
      const after = document.createRange(); after.setStartAfter(a); after.setEnd(a.parentElement, a.parentElement.childNodes.length);
      const own = a.getBoundingClientRect();
      /** The boxes of the text in a range. */
      const lines = (r) => [...r.getClientRects()].filter((x) => x.width > 1);
      return { above: lines(before).every((r) => r.bottom <= own.top + 2), below: lines(after).every((r) => r.top >= own.bottom - 2) }; })()`);
    ok(m.above && m.below, `${route}: the link does not stand inside a sentence (${JSON.stringify(m)})`);
  }
}

/** „Später erinnern“ leaves the sentence its width; on a phone the two ticks of a saved project stand in one column. */
async function narrow() {
  for (const [route, width] of [['#waiting', 375], ['#glance', 1280]]) {
    await screen(width);
    await shown(route, '.waiting-row .btn');
    const share = await page.inPage(`Math.min(...[...document.querySelectorAll('.waiting-row')].filter((r) => r.querySelector('.btn')).map((r) =>
      r.querySelector('.grow').getBoundingClientRect().width / r.getBoundingClientRect().width))`);
    ok(share > 0.7, `${width}: ${route}: the sentence keeps its width beside „Später erinnern“ (${share.toFixed(2)})`);
  }
  await screen(375);
  await shown('#projects', '#pj-add');
  await page.inPage("(projectEdit({ id: 1, name: 'Test', closed: 0, show_board: 1 }, []), true)");
  ok(await page.waitFor("!!document.querySelector('#modal [name=show_board]')"), 'the window of a project is open');
  const lefts = await page.inPage("['closed', 'show_board'].map((n) => document.querySelector('#modal [name=' + n + ']').closest('label').getBoundingClientRect().left)");
  ok(Math.abs(lefts[0] - lefts[1]) < 1, `375: the two ticks stand in one column (${lefts})`);
}

/** Time line: a long name ends with dots in its bar, and in the list it does not leave its number alone on a line. */
async function timelineNames() {
  await shown('#scaling', '#scaling-axes');
  const long = 'Ein_sehr_langer_Dateiname_ohne_Leerzeichen_zum_Testen';
  const dots = await drawn(`'<div class="tl-track"><span class="tl-seg">${long}</span></div>'`, "getComputedStyle(document.querySelector('.tl-seg')).textOverflow");
  ok(dots === 'ellipsis', `a name that does not fit its bar ends with dots (${dots})`);
  const rows = await drawn(`'<div class="tl-card"><ul>' + timelineItemHtml({ entry_id: 1, name: '${long}', start: Date.now(), end: Date.now() }, 0, 1) + '</ul></div>'`,
    "document.querySelector('.tl-line b').getClientRects().length + '|' + document.querySelector('.tl-line b').textContent.charCodeAt(2)");
  ok(rows.endsWith('|160'), `the number stays with the name (${rows})`);
}

/** The state dot of the chosen printer stands out from its chip; in the glass style a tab grid of several rows is no oval. */
async function chosenAndGlass() {
  await shown('#stock', '.subnav .seg');
  const dot = await drawn(`'<button type="button" class="chip on"><i class="pr-state run"></i>x</button>'`, `(() => {
    const chip = document.querySelector('#view .chip'), under = ground(chip), ring = rgb(getComputedStyle(chip.firstChild).boxShadow.match(/rgba?\\([^)]*\\)/)[0]);
    return contrast([0, 1, 2].map((i) => ring[i] * ring[3] + under[i] * (1 - ring[3])), under); })()`);
  ok(dot >= 3, `the state dot of the chosen printer is visible (${dot.toFixed(2)})`);
  const round = await page.inPage("(document.documentElement.dataset.style = 'glass', parseFloat(getComputedStyle(document.querySelector('.subnav .seg')).borderTopLeftRadius))");
  ok(round <= 30, `glass: the tab grid has corners that cut nothing off (${round})`);
  await page.inPage("delete document.documentElement.dataset.style");
}

/** Status page: the figure at the top and in the card agree, the buttons of the rows stand at the right. */
async function status() {
  await screen(1280);
  await shown('#status', '.st-row .btn');
  const m = await page.inPage(`({ top: document.querySelector('#topinfo').textContent, head: document.querySelector('.st-head b').textContent,
    loose: [...document.querySelectorAll('.st-row > .btn')].filter((b) => b.parentElement.getBoundingClientRect().right - b.getBoundingClientRect().right > 16).length })`);
  const count = /^(\d+) zum Prüfen$/.exec(m.top)?.[1];
  ok(count && m.head.includes(`${count} Punkt`), `the two figures say the same (${m.top} / ${m.head})`);
  ok(m.loose === 0, `1280: the buttons of the status rows stand at the right (${m.loose} not)`);
}

await edgeSession('edge-layout-findings-', S, call, async (p, e) => {
  [page, edge] = [p, e];
  for (const dark of [false, true]) { await screen(1280, dark); await overheadPc(dark ? '1280 dark' : '1280 light'); }
  await screen(375, true);
  await darkColours();
  await screen(375);
  await titleRow();
  await parts();
  await yearReview();
  await ownLines();
  await narrow();
  await timelineNames();
  await chosenAndGlass();
  await status();
});
