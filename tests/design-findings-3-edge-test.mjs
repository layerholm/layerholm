// Design findings of audit run pr1, measured in a real browser (Edge headless, 127.0.0.1 only). Without Edge: SKIPPED. EDGE_SHOTS=<folder> writes PNGs.
import { seed } from './every-button.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge, edgeSession, screenShot, APP_STARTED } from './edge-page.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { ok, setFeatures } from './helpers.mjs';

requireEdge();
const h = await startWithApp('lh-design3-');
const { call, app } = h;
const printer = await startFakeMoonraker('design3');
let page, edge;
const STYLES = ['', 'compact', 'contrast', 'glass', 'layerholm', 'mac', 'material', 'night', 'paper', 'win', 'workshop'];
/** Every style, light and dark. */
const LOOKS = STYLES.flatMap((style) => [[style, false], [style, true]]);
const LONG_PROJECT = 'Pokalsockel Vereinsmeisterschaft Jugendabteilung';

/** A screen of this size. @param {number} width @param {number} [height] */
const screen = (width, height = 900) => edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
/** A page that has been drawn. @param {string} route @param {string} [ready] */
const shown = (route, ready = "!!document.querySelector('#view').children.length && !document.querySelector('#view .spinner')") =>
  page.open(route, `${APP_STARTED} && ${ready}`);
/** Light or dark, in a style. @param {string} style @param {boolean} dark */
const look = (style, dark) => page.inPage(`(() => { const r = document.documentElement; if ('${style}') r.dataset.style = '${style}'; else delete r.dataset.style;
  r.dataset.theme = '${dark ? 'dark' : 'light'}'; if (${dark}) r.dataset.dark = '1'; else delete r.dataset.dark; return 1; })()`);
/** Pictures of what is on screen, light and dark. @param {string} name */
async function pictures(name) {
  for (const dark of [false, true]) { await look('', dark); await screenShot(edge, `${name}-${dark ? 'd' : 'l'}`); }
  await look('', false);
}

/** Words of the matching elements that stand on more than one line. @param {string} selector @returns {Promise<string[]>} */
const brokenWords = (selector) => page.inPage(`(() => { const out = [];
  for (const el of document.querySelectorAll(${JSON.stringify(selector)})) { const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const m of node.data.matchAll(/[^ \\n-]+/g)) {
      const r = document.createRange(); r.setStart(node, m.index); r.setEnd(node, m.index + m[0].length);
      if (new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size > 1) out.push(m[0]); } }
  return out; })()`);

/** 1: the list of projects for a new invoice. */
async function invoicePick() {
  await screen(375);
  await shown('#invoices', "!!document.querySelector('#ledger-new')");
  await page.inPage("document.querySelector('#ledger-new').click()");
  ok(await page.waitFor("!!document.querySelector('#ledger-pick .item.pick .pill')"), '1: list drawn');
  const broken = await brokenWords('#ledger-pick .item.pick b');
  ok(!broken.length, `1: no name breaks inside a word (${broken})`);
  await pictures('01-invoice-pick-375');
}

/** 2: rolls in four compartments side by side. */
async function compartments() {
  for (const width of [375, 1280]) {
    await screen(width);
    const place = (await call('GET', 'locations')).body.find((l) => l.name === 'Regal');
    await shown(`#compartment?code=B${place.id}-1`, "!!document.querySelector('.bins-grid .bins-roll b')");
    const broken = await brokenWords('.bins-grid .bins-roll b');
    ok(!broken.filter((w) => w.length <= 11).length, `2/${width}: short words stay whole (${broken})`);
    const m = await page.inPage(`[...document.querySelectorAll('.bins-grid .bins-roll')].map((c) => { const b = c.querySelector('b'), s = getComputedStyle(b);
      return { lines: Math.round(b.getBoundingClientRect().height / parseFloat(s.lineHeight)) || 1, wrap: s.overflowWrap,
        named: c.title.includes(b.textContent) && c.getAttribute('aria-label').includes(b.textContent) }; })`);
    ok(m.every((x) => x.lines <= 2 && x.wrap !== 'anywhere' && x.named), `2/${width}: two lines at most, no break anywhere, full name in title and label (${JSON.stringify(m)})`);
    await page.inPage("document.querySelector('.bins-grid').scrollIntoView({ block: 'center' })");
    await pictures(`02-bins-${width}`);
  }
}

/** Contrast of the text of each match against what is painted behind it. */
const CONTRAST = `(selector) => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  /** Any CSS colour as [r, g, b, alpha]. */
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255]; };
  /** Paint one over the other. */
  const over = (top, under) => under.map((u, i) => (i < 3 ? top[i] * top[3] + u * (1 - top[3]) : 1));
  /** Relative luminance. */
  const lum = (c) => [0, 1, 2].reduce((n, i) => { const v = c[i] / 255; return n + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  return [...document.querySelectorAll(selector)].map((el) => { const chain = []; let dim = 1;
    for (let e = el; e; e = e.parentElement) { chain.unshift(getComputedStyle(e)); dim *= Number(getComputedStyle(e).opacity); }
    let bg = rgba(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
    for (const s of chain) { const img = /gradient\\((?:[^,]*deg, )?((?:rgb|color)\\([^)]*\\))/.exec(s.backgroundImage);
      bg = over(rgba(s.backgroundColor), bg); if (img && el.matches('.btn.primary')) bg = over(rgba(img[1]), bg); }
    const fg = rgba(getComputedStyle(el).color); fg[3] *= dim;
    const a = lum(over(fg, bg)), b = lum(bg);
    return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; }); }`;

/** The things whose colours the audit found too faint, as the pages build them. */
const PROBES = `<div id="probe"><div class="card card-pad"><button class="btn danger">Löschen</button>
  <button class="btn">Fach scannen <span class="muted small">(Hinweis)</span></button>
  <span class="item"><span class="grow"><span class="pill waiting">eingeladen</span> <button class="pill wet">überfällig</button></span></span>
  <p class="muted small"><a href="#x">Verweis</a></p><button class="linkbtn">ändern</button><div class="calendar-load full">voll</div></div>
  <p class="small muted"><a href="#x">Verweis</a></p><button class="btn danger">Löschen</button><span class="pill waiting">eingeladen</span><button class="pill wet">offen</button>
  <div class="bd-card card card-pad"><b>Erster Druck</b></div></div>`;

/** The probes of one style that stay under 4.5:1. @param {string} style @param {boolean} dark @returns {Promise<string[]>} */
async function faint(style, dark) {
  await look(style, dark);
  await page.inPage("document.querySelectorAll('*').forEach((e) => { e.style.transition = 'none'; })");
  const probed = '#probe :is(.btn.danger, .btn .muted, .pill, a, .linkbtn, .calendar-load, b), .tabbar a.active > span';
  const found = await page.inPage(`(${CONTRAST})('${probed}')`);
  return found.map((r, i) => (r < 4.5 ? `${style || 'standard'} ${dark ? 'dark' : 'light'} #${i}: ${r}` : '')).filter(Boolean);
}

/** 3 and 9: every style, light and dark, with the same elements. */
async function contrasts() {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown('#stock', "!!document.querySelector('.tabbar a.active')");
    await page.inPage(`document.querySelector('#view').insertAdjacentHTML('afterbegin', ${JSON.stringify(PROBES)}); 1`);
    const bad = [];
    for (const [style, dark] of LOOKS) bad.push(...await faint(style, dark));
    ok(!bad.length, `3+9/${width}: every text at least 4.5:1 (${bad.join(' | ')})`);
    for (const [style, dark] of LOOKS.filter(([s]) => ['night', 'mac', 'material', 'win'].includes(s))) {
      await look(style, dark);
      await screenShot(edge, `09-${style}-${width}-${dark ? 'd' : 'l'}`);
    }
    await look('', false);
  }
}

/** 4: the chosen printer is readable in the narrow window. */
async function companion() {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown('#companion', "!!document.querySelector('#companion-printer option')");
    const m = await page.inPage(`(() => { const s = document.querySelector('#companion-printer'), c = document.createElement('canvas').getContext('2d');
      const css = getComputedStyle(s); c.font = css.fontSize + ' ' + css.fontFamily;
      return [c.measureText(s.selectedOptions[0].textContent).width + 30, s.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) + 10]; })()`);
    ok(m[0] <= m[1], `4/${width}: the printer name fits (${m.map(Math.round)})`);
    await pictures(`04-companion-${width}`);
  }
}

/** 5: the search of „Mehr“. */
async function moreSearch() {
  for (const [width, style] of [[375, ''], [375, 'workshop'], [1280, ''], [1280, 'workshop']]) {
    await screen(width);
    await shown('#more', "!!document.querySelector('#more-q input')");
    await look(style, false);
    await page.inPage("document.documentElement.dataset.device = 'pc'");
    const m = await page.inPage(`(() => { const i = document.querySelector('#more-q input'), c = document.createElement('canvas').getContext('2d');
      const css = getComputedStyle(i); c.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily;
      return { text: Math.ceil(c.measureText(i.placeholder).width), room: i.clientWidth, hint: !!document.querySelector('#more-q .quick-hint')?.checkVisibility() }; })()`);
    ok(m.text <= m.room, `5/${width} ${style}: the placeholder fits (${JSON.stringify(m)})`);
    ok(m.hint === (width === 1280), `5/${width} ${style}: the key hint only on a wide screen (${m.hint})`);
    await screenShot(edge, `05-more-${width}-${style || 'standard'}`);
  }
  await look('', false);
}

/** 6: a figure and its unit never part. */
async function units() {
  await shown('#glance', "!!document.querySelector('.view')");
  const texts = await page.inPage('[glanceMinutes(125), glanceMinutes(5), wallDuration(125), fmtPct(42), lvDryTimeLeft(125), lvDryTimeLeft(5)]');
  ok(texts.every((t) => !/ /.test(t)) && texts[3] === '42\u00a0%', `6: only protected spaces (${JSON.stringify(texts)})`);
  for (const width of [375, 1280]) { await screen(width); await shown('#glance', "!!document.querySelector('.view .card')"); await pictures(`06-glance-${width}`); }
}

/** 6: the longest time a tile shows (below 100 h) stays in one line inside its tile, in every style. */
async function tileTime() {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown('#year-review', "!!document.querySelector('.ledger-big')");
    const bad = await page.inPage(`(() => { const tile = document.querySelector('.ledger-tile'), big = tile.querySelector('.ledger-big'), out = [];
      big.textContent = pagesFmtHours(99.98, true);
      for (const style of ${JSON.stringify(STYLES)}) { document.documentElement.dataset.style = style;
        const r = document.createRange(); r.selectNodeContents(big); const a = r.getBoundingClientRect(), b = tile.getBoundingClientRect();
        if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1 || a.right > b.right - 2)
          out.push(style + ' ' + Math.round(a.width) + '/' + Math.round(b.width)); }
      delete document.documentElement.dataset.style; return out; })()`);
    ok(!bad.length, `6/${width}: „99 h 59 min“ in one line in its tile (${bad.join(' | ')})`);
  }
}

/** 7: − stock + stand in one column, with and without the cart. */
async function smallParts() {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown('#small-parts', "document.querySelectorAll('[data-ptmv]').length >= 4");
    const x = await page.inPage("[...document.querySelectorAll('[data-ptmv]')].map((b) => b.dataset.d + ':' + Math.round(b.getBoundingClientRect().x))");
    ok(new Set(x).size === 2, `7/${width}: one column each for − and + (${x})`);
    await pictures(`07-parts-${width}`);
  }
}

/** 8: titles of costs with and without arrow start at the same place. */
async function costTitles() {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown('#costs', "!!document.querySelector('[data-entrykey] .chev') && document.querySelectorAll('[data-entrykey]').length > 1");
    const x = await page.inPage("[...document.querySelectorAll('[data-entrykey] .line1')].map((b) => Math.round(b.getBoundingClientRect().x))");
    ok(new Set(x).size === 1, `8/${width}: all titles at one place (${x})`);
    await pictures(`08-costs-${width}`);
  }
}

/** 11: the card of a roll and the title of the shop orders. */
async function cardAndTitle(spoolId) {
  for (const width of [375, 1280]) {
    await screen(width);
    await shown(`#spool?id=${spoolId}`, "!!document.querySelector('#modal[open] #card-chart :is(svg, .hist-none)')");
    const m = await page.inPage(`({ text: document.querySelector('#modal .m-body').textContent,
      ticks: [...document.querySelectorAll('#modal .card-chart .ch-lbl')].map((t) => t.textContent) })`);
    ok(/Notiz:\s*Bitte trocken lagern/.test(m.text), `11/${width}: the note is called a note`);
    ok(m.ticks.some((t) => /^1\skg$/.test(t)) && !m.ticks.some((t) => /\sk$/.test(t)), `11/${width}: the axis says kg (${m.ticks})`);
    await pictures(`11-card-${width}`);
    await shown('#shop-orders', "!!document.querySelector('#shimp-file')");
    const title = await page.inPage("document.querySelector('.topbar h1').textContent");
    ok(title === (width === 375 ? 'Shop-Bestellungen' : 'Shop-Bestellungen einlesen'), `11/${width}: title ${title}`);
    await pictures(`11-shop-${width}`);
  }
}

/** Data for the pages of this test. @returns {Promise<number>} id of the roll with note and history */
async function prepare() {
  await seed(h, printer);
  await setFeatures(call, { small_parts: true, bins: true, companion: true, shop_orders: true, quick_search: true, spool_enough: true });
  const customer = (await call('GET', 'customers')).body[0];
  for (const invoiced of [true, false]) {
    const p = await call('POST', 'projects', { name: LONG_PROJECT });
    await call('PUT', `projects/${p.body.id}`, { name: LONG_PROJECT, customer_id: customer.id, price_agreed: 1234.5, stage: 'delivered' });
    if (invoiced) await call('POST', `invoices/project/${p.body.id}`, {});
  }
  await call('POST', 'locations', { name: 'Regal', bins: 8, bin_columns: 4 });
  for (const [bin, color] of ['Seidenmatt Silber', 'Signalgelb', 'Tannengrün', 'Verkehrsorange'].entries()) {
    await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color, location: 'Regal', bin: bin + 1 });
  }
  await call('POST', 'parts', { name: 'Magnet 6x3', stock: 1, min: 5 });
  await call('POST', 'parts', { name: 'Schraube M3', stock: 120 });
  await call('POST', 'costs', { date: '2026-12-01', description: 'Werkzeugsatz', category: 'Werkzeug', amount: 25 });
  const spool = await call('POST', 'spools', { manufacturer: 'Demo', material: 'PETG', color: 'Grau', weight_g: 1000, notes: 'Bitte trocken lagern' });
  await call('PUT', `spools/${spool.body.id}`, { remaining_g: 800 });
  return spool.body.id;
}

try {
  const spoolId = await prepare();
  await edgeSession('edge-design3-', app, call, async (p, e) => {
    page = p; edge = e;
    for (const check of [invoicePick, compartments, contrasts, companion, moreSearch, units, tileTime, smallParts, costTitles, () => cardAndTitle(spoolId)]) {
      try { await check(); } catch (err) { ok(false, `${check.name}: ${err.message}`); }
    }
  });
} catch (err) { ok(false, `Fehler: ${err.message}`); } finally { await h.gateway.stop(); printer.srv.close(); }
