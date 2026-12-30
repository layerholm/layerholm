// Design findings of audit run 1 (gl1), measured in a real browser (Edge headless, 127.0.0.1 only), phone 375 and PC 1280.
// A1 equal tabs, A2 arrows, A4 month bars, A5 focus back, A7 44 px targets (A3 and A6 are unit tests). Without Edge: SKIPPED. EDGE_SHOTS=<folder> writes PNGs.
import { allFeatures, seed } from './every-button.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { ok } from './helpers.mjs';

requireEdge();
const h = await startWithApp('lh-design-');
const { call, app } = h;
const printer = await startFakeMoonraker('design');
let page, edge;

/** A page that has been drawn. @param {string} route @param {string} [ready] */
const shown = (route, ready = "!!document.querySelector('#view').children.length && !document.querySelector('#view .spinner')") =>
  page.open(route, `${APP_STARTED} && ${ready}`);

/** Widths, line starts and cut labels of the buttons of one tab bar. @param {string} bar selector */
const measureTabs = (bar) => page.inPage(`(() => {
  const all = [...document.querySelectorAll('${bar} button')].filter((b) => b.offsetParent);
  const widths = all.map((b) => b.getBoundingClientRect().width);
  return { n: all.length, rows: new Set(all.map((b) => Math.round(b.getBoundingClientRect().top))).size,
    spread: Math.max(...widths) - Math.min(...widths), low: Math.min(...all.map((b) => b.getBoundingClientRect().height)),
    cut: all.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent) };
})()`);

/** A1: the guest tabs share one row in equal columns, nothing is cut off. The bar below the title is one swiped row (phone-view-edge-test). */
async function equalTabs() {
  await screenSize(edge, 375, 900);
  for (const [route, bar] of [['#stock', '.subnav'], ['#products', '.subnav'], ['#calculator', '.subnav'], ['#analysis', '.subnav'],
    ['#guests', '.subnav'], ['#guests', '.guest-admin-tabs'], ['#maintenance', '.subnav'], ['#library', '.subnav']]) {
    ok(await shown(route, `!!document.querySelector('${bar} button')`), `${route} ${bar}: drawn`);
    const m = await measureTabs(bar);
    if (bar === '.subnav') ok(m.rows === 1, `${route} ${bar}: ${m.n} tabs in one line (${m.rows})`);
    else ok(m.rows === 1 && m.spread <= 1.5, `${route} ${bar}: ${m.n} tabs in ${m.rows} lines, all the same width (differ by ${m.spread})`);
    ok(!m.cut.length, `${route} ${bar}: no label cut off (${m.cut})`);
  }
}

/** A2: the arrow stands visibly to the right of the text it belongs to, on the waiting list and on the small parts. */
async function arrows() {
  await screenSize(edge, 375, 900);
  for (const [route, row] of [['#waiting', '.waiting-link'], ['#small-parts', '[data-ptedit]']]) {
    ok(await shown(route, `!!document.querySelector('.view ${row}')`), `${route}: drawn`);
    const bad = await page.inPage(`[...document.querySelectorAll('.view ${row}')].filter((r) => {
      const arrow = r.querySelector('.chev-r'), text = r.querySelector('.grow');
      return !arrow || !arrow.getClientRects().length || arrow.getBoundingClientRect().left < text.getBoundingClientRect().right - 1;
    }).length`);
    ok(bad === 0, `${route}: every tappable text has the arrow at its right (${bad} without)`);
  }
}

/** A4: on a phone a day of the month shows a bar with the number, big enough to tap, and the tap shows the orders; on a PC the names stay. */
async function monthBars() {
  const today = new Date().toLocaleDateString('sv-SE');
  for (const name of ['Vereinsschild für den Schützenverein', 'Vase']) await call('POST', 'projects', { name, due_date: today });
  await screenSize(edge, 375, 900);
  await shown('#calendar', "!!document.querySelector('.calendar-month')");
  const phone = await page.inPage(`(() => {
    const bars = [...document.querySelectorAll('.calendar-count')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect());
    return { bars: bars.length, small: bars.filter((r) => r.width < 44 || r.height < 44).length,
      names: [...document.querySelectorAll('.calendar-month .calendar-it')].filter((b) => b.offsetParent).length };
  })()`);
  ok(phone.bars > 0 && !phone.small && !phone.names, `375 px: bars of 44 px instead of cut names (${JSON.stringify(phone)})`);
  const count = await page.inPage(`Number(document.querySelector('.calendar-day.today .calendar-count').textContent.replace(/\\D/g, ''))`);
  await page.inPage("document.querySelector('.calendar-day.today .calendar-count').click()");
  ok(await page.waitFor(`document.querySelectorAll('.view .item[data-kp]').length === ${count}`), `375 px: tapping the bar lists the ${count} orders of the day`);
  await page.inPage("calendarUi.view = 'month'; true");
  await screenSize(edge, 1280, 900);
  await shown('#calendar', "!!document.querySelector('.calendar-month')");
  ok(await page.inPage(`[...document.querySelectorAll('.calendar-it')].some((e) => e.offsetParent)
    && ![...document.querySelectorAll('.calendar-count')].some((e) => e.offsetParent)`), '1280 px: names, no bars');
}

/** A5: after the report window closes, the keyboard focus is back on the button that opened it (its action asks the server first). */
async function focusBack() {
  await screenSize(edge, 1280, 900);
  await shown('#stock', "!!document.querySelector('#bug-btn:not([hidden])')");
  await page.inPage("document.querySelector('#bug-btn').focus(); document.querySelector('#bug-btn').click()");
  ok(await page.waitFor("!!document.querySelector('#modal[open] #report-text')"), 'the report window opens');
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'Esc closes it');
  ok(await page.waitFor("document.activeElement?.id === 'bug-btn'"), 'the focus is back on the bug button');
}

/** A5, same kind: a tool from „Werkzeuge“ is hidden again when its window opens, so the focus goes back to „Werkzeuge“. */
async function focusAfterTool() {
  await shown('#stock', "!!document.querySelector('#b-tools')");
  await page.inPage("document.querySelector('#b-tools').click(); document.querySelector('#b-space').focus(); document.querySelector('#b-space').click()");
  ok(await page.waitFor("!!document.querySelector('#modal[open]')"), 'the window „Platz“ opens');
  await page.inPage("document.querySelector('#modal').close()");
  ok(await page.waitFor("document.activeElement?.id === 'b-tools'"), 'the focus is on „Werkzeuge“');
}

/** A7: the three targets that were a few pixels short are 44 px: the weight chip „1 kg“, a small part, a date on the overview. */
async function targets() {
  await screenSize(edge, 375, 812);
  /** The smallest width and height of the matches. @param {string} sel */
  const smallest = (sel) => page.inPage(`(() => { const r = [...document.querySelectorAll('${sel}')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect());
    return { n: r.length, w: Math.floor(Math.min(...r.map((x) => x.width))), h: Math.ceil(Math.min(...r.map((x) => x.height))) }; })()`);
  await shown('#small-parts', "!!document.querySelector('[data-ptedit]')");
  const part = await smallest('[data-ptedit]');
  ok(part.n && part.h >= 44, `375 px: a small part is 44 px high (${JSON.stringify(part)})`);
  await shown('#glance', "!!document.querySelector('.glance-tile a.item')");
  const date = await smallest('.glance-tile a.item');
  ok(date.n && date.h >= 44, `375 px: a date on the overview is 44 px high (${JSON.stringify(date)})`);
  await shown('#stock', "!!document.querySelector('#add-single')");
  await page.inPage("document.querySelector('#add-single').click()");
  ok(await page.waitFor("!!document.querySelector('#modal[open] .wchips .chip')"), 'the form of a new roll opens');
  const chip = await smallest('#modal .wchips .chip');
  ok(chip.n && chip.w >= 44 && chip.h >= 44, `375 px: a weight chip is 44 px wide and high (${JSON.stringify(chip)})`);
  await page.inPage("document.querySelector('#modal').close()");
}

try {
  await seed(h, printer);
  await allFeatures(h);
  await edgeSession('edge-design-', app, call, async (helpers, connection) => {
    page = helpers;
    edge = connection;
    await equalTabs();
    await arrows();
    await monthBars();
    await focusBack();
    await focusAfterTool();
    await targets();
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await h.gateway.stop();
  printer.srv.close();
}
