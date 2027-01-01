// What the run-11 UI fixes promise, measured in headless Edge against the real app and gateway (127.0.0.1 only; without Edge: skipped).
// Tap targets of at least 44 px, contrast of at least 4.5:1, text of at least 12 px, wrapping, and the clicks and pages behind them.
// Replaces the former checks that only read stylesheets and script text in d3fix-ui, d2fix-ui, l11r-ui, l11-ui and rest12.
// With UI_SHOTS=<folder> one PNG per page. Run: node tests/ui-measure-l11-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';
import { requireEdge, pageHelpers, edgeSession, APP_STARTED } from './edge-page.mjs';
import { edgeCookie, edgeShot, overflowOn, wait } from './edge-cdp.mjs';

requireEdge();
const SHOTS = process.env.UI_SHOTS || '';
const h = await startWithApp('lh-ui-measure-');
const { call, app, gateway, guest } = h;
let edge, anna;

/** Colour of a CSS colour string as [r, g, b, a] (runs in the page). */
const PAGE_TOOLS = `window.__rgb = (c) => { const x = document.createElement('canvas').getContext('2d'); x.canvas.width = x.canvas.height = 1;
  x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
window.__back = (e) => { const layers = []; for (let n = e; n; n = n.parentElement) { const c = window.__rgb(getComputedStyle(n).backgroundColor);
  if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
  return layers.reverse().reduce((u, c) => [0, 1, 2].map((i) => c[i] * c[3] + u[i] * (1 - c[3])), [255, 255, 255]); };
window.__lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
window.__ratio = (a, b) => (Math.max(window.__lum(a), window.__lum(b)) + 0.05) / (Math.min(window.__lum(a), window.__lum(b)) + 0.05);
window.__contrast = (sel) => [...document.querySelectorAll(sel)].map((e) => window.__ratio(window.__rgb(getComputedStyle(e).color), window.__back(e)));
window.__box = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length)
  .map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, text: (e.textContent || e.value || '').trim().slice(0, 30) }; });
window.__font = (sel) => [...document.querySelectorAll(sel)].map((e) => parseFloat(getComputedStyle(e).fontSize));`;

/** Run JavaScript in the page; a script error fails the run instead of giving undefined. @param {string} code @returns {Promise<any>} */
async function js(code) {
  const r = await edge.dispatch('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page script: ${r.exceptionDetails.exception?.description?.split('\n')[0]} in ${code.slice(0, 120)}`);
  return r.result.value;
}
/** Page helpers of the app. @returns {ReturnType<typeof pageHelpers>} */
const appPage = () => pageHelpers(edge, app.H);
/** Page helpers of the gateway. @returns {ReturnType<typeof pageHelpers>} */
const gatePage = () => pageHelpers(edge, gateway.G);
/** Wait until an expression is true. @param {string} ready @returns {Promise<boolean>} */
const until = (ready) => appPage().waitFor(ready);
/** Wait until the layout stands: finite animations and transitions are over and two frames are drawn. @returns {Promise<any>} */
const settled = () => js(`(async () => {
  await Promise.allSettled(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return true;
})()`);
/** Picture of the page. @param {string} name @returns {Promise<void>} */
const shot = (name) => edgeShot(edge, SHOTS, name);

/** Emulate width and colour scheme. @param {number} width @param {boolean} [dark] @returns {Promise<void>} */
async function screen(width, dark = false) {
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  await settled();
}

/** Every element of the selector is at least this big. @param {string} label @param {string} sel @param {number} [height] @param {number} [width] */
async function atLeast(label, sel, height = 44, width = 0) {
  const boxes = await js(`window.__box(${JSON.stringify(sel)})`);
  const small = boxes.filter((b) => b.h < height - 0.5 || b.w < width - 0.5).map((b) => `${b.text || sel} ${Math.round(b.w)}×${Math.round(b.h)}`);
  ok(boxes.length > 0 && !small.length, `${label}: ${boxes.length} × ${sel} at least ${width ? `${width} × ` : ''}${height} px ${small.slice(0, 4).join(', ')}`);
}

/** Every element of the selector has this text contrast. @param {string} label @param {string} sel @param {number} [min] */
async function readable(label, sel, min = 4.5) {
  const ratios = await js(`window.__contrast(${JSON.stringify(sel)})`);
  const worst = Math.min(...ratios);
  ok(ratios.length > 0 && worst >= min, `${label}: ${sel} contrast ${ratios.length ? worst.toFixed(2) : 'no element'} (min ${min})`);
}

/** Every element of the selector has at least this font size. @param {string} label @param {string} sel @param {number} [min] */
async function fontAtLeast(label, sel, min = 12) {
  const sizes = await js(`window.__font(${JSON.stringify(sel)})`);
  ok(sizes.length > 0 && Math.min(...sizes) >= min, `${label}: ${sel} font ${sizes.length ? Math.min(...sizes) : 'no element'} px (min ${min})`);
}

/** Put markup into an own box next to the page content (the app redraws #view on its own; the CSS under test is the app's).
 * @param {string} expression HTML as a page expression */
const show = (expression) => js(`(() => { let lab = document.querySelector('#lab'); if (!lab) { lab = document.createElement('div'); lab.id = 'lab';
  lab.className = document.querySelector('#view').className; document.querySelector('#view').after(lab); } lab.innerHTML = ${expression}; })()`);
/** Set the display style of the app. @param {string} style @param {boolean} dark */
const style = (style, dark) => js(`(() => { const r = document.documentElement; r.dataset.style = '${style}'; r.dataset.theme = '${dark ? 'dark' : 'light'}';
  if (${dark}) r.dataset.dark = '1'; else delete r.dataset.dark; })()`);
/** Back to the standard style. */
const standard = () => js("(() => { const d = document.documentElement.dataset; delete d.style; delete d.theme; delete d.dark; })()");

/** Accounts, features and one guest with a wish, one only invited. @returns {Promise<void>} */
async function prepare() {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { queue: true, calendar: true, ams: true, bottom_bar: true, guest_gateway_catalog: true, delivery_date: true, board: true });
  anna = await guestInvite(call, guest, 'Anna');
  await call('POST', 'gateway/guests', { name: 'Bert', permanent: false });
  const sent = await guest('POST', '/api/wishes', { title: 'Lampe', quantity: 2, colors: [], note: 'bitte' }, anna.cookie);
  ok(sent.status === 200, `guest sent a wish (${sent.status})`);
  ok(await h.waitUntil(async () => !!(await h.appWish('Lampe'))), 'the app has the wish');
}

/** Guests page: state pills, button row, delete question, 44 px on phone and PC. @returns {Promise<void>} */
async function guestsPage() {
  for (const width of [375, 1280]) {
    await screen(width);
    ok(await appPage().open('#guests', "document.querySelectorAll('.guest-admin-buttons').length === 2"), `guests ${width}: two guests with buttons`);
    await atLeast(`guests ${width}`, '#guest-admin-content .btn');
    await atLeast(`guests ${width}`, '.guest-admin-tabs button');
    const row = await js(`(() => { const box = document.querySelector('.guest-admin-buttons'), s = getComputedStyle(box);
      return [s.display, s.flexWrap, parseFloat(s.columnGap), box.querySelector('[data-guest-admin-remove]').textContent.trim()]; })()`);
    ok(row[0] === 'flex' && row[1] === 'wrap' && row[2] >= 8 && row[3] === 'Löschen', `guests ${width}: buttons in a row with a gap, delete has a word (${row})`);
    await shot(`guests-${width}`);
  }
  await pills();
  await deleteQuestion();
}

/** "invited" and "active" look different and are readable, light and dark. @returns {Promise<void>} */
async function pills() {
  for (const dark of [false, true]) {
    await screen(375, dark);
    await appPage().open('#guests', "document.querySelectorAll('.guest-admin-buttons').length === 2");
    const colors = await js(`[...document.querySelectorAll('#guest-admin-content .item .pill')].map((p) => [p.textContent, getComputedStyle(p).backgroundColor])`);
    /** Background of the pill with this text. @param {string} name @returns {string|undefined} */
    const of = (name) => colors.find((c) => c[0] === name)?.[1];
    const [running, asked] = await js('[GUEST_ADMIN_STATE.active[0], GUEST_ADMIN_STATE.invited[0]]');
    ok(of(running) && of(asked) && of(running) !== of(asked), `pills dark=${dark}: invited differs from active (${JSON.stringify(colors)})`);
    await readable(`pills dark=${dark}`, '#guest-admin-content .item .pill');
  }
}

/** The delete button asks first, names what goes and what stays; "no" keeps the guest. @returns {Promise<void>} */
async function deleteQuestion() {
  await screen(1280);
  await appPage().open('#guests', "document.querySelectorAll('.guest-admin-buttons').length === 2");
  await js("window.__asked = ''; window.confirm = (t) => { window.__asked = t; return false; }; document.querySelector('[data-guest-admin-remove]').click()");
  const asked = await js('window.__asked');
  ok(/alle seine Wünsche, auch die angenommenen/.test(asked), 'delete question: accepted wishes go too');
  ok(/Projekte und gedruckte Teile im Druckarchiv bleiben/.test(asked) && /ohne den Namen des Gasts/.test(asked), 'delete question: what stays with the workshop');
  ok(!/„gelöschter Gast“/.test(asked), 'delete question: no wish stays as "gelöschter Gast"');
  ok((await call('GET', 'gateway/guests')).body.length !== 0 && await js("document.querySelectorAll('.guest-admin-buttons').length === 2"), 'answered no: both guests stay');
}

/** Wish page: card on the phone, tap targets, pills of every state. @returns {Promise<void>} */
async function wishPage() {
  for (const width of [375, 1280]) {
    await screen(width);
    ok(await appPage().open('#wishes', "!!document.querySelector('.wish-card')"), `wishes ${width}: a card`);
    await atLeast(`wishes ${width}`, '.wish-card .btn');
    await atLeast(`wishes ${width}`, '.wish-head');
    await shot(`wishes-${width}`);
  }
  await screen(375);
  const card = await js(`(() => { const c = document.querySelector('.wish-card'), e = c.querySelector('.wish-emoji'), g = c.querySelector(':scope > .grow');
    return [!!e, e && getComputedStyle(e).display, g.getBoundingClientRect().width / c.getBoundingClientRect().width, getComputedStyle(c).flexWrap]; })()`);
  ok(card[0] && card[1] === 'none' && card[2] > 0.85 && card[3] === 'wrap', `wishes 375: no emoji column, the text has the full width (${card})`);
  await wishPills();
}

/** The status pill of each wish state is readable (the app's own card function). @returns {Promise<void>} */
async function wishPills() {
  const wish = JSON.stringify((await h.appWish('Lampe')));
  for (const dark of [false, true]) {
    await screen(375, dark);
    await appPage().open('#wishes', "!!document.querySelector('.wish-card')");
    const states = await js('Object.keys(WISH_COLORS)');
    await show(`Object.keys(WISH_COLORS).map((status) => wishCard({ ...${wish}, status }, true)).join('')`);
    const found = await js("document.querySelectorAll('#lab .wish-head-text .pill').length");
    ok(found >= states.length, `wish pills dark=${dark}: a pill for each of ${states.length} states (${found})`);
    await settled();
    await readable(`wish pills dark=${dark}`, '#lab .wish-head-text .pill');
  }
}

/** Bottom bar editor and settings: check boxes, wrapping, chevrons. @returns {Promise<void>} */
async function settingsPage() {
  for (const width of [375, 1280]) {
    await screen(width);
    await appPage().open('#settings', "!!document.querySelector('.set-grp')");
    await show('toolbarSettingHtml()');
    await atLeast(`bottom bar ${width}`, '.bar-choice input[type=checkbox]', 44, 44);
    await atLeast(`bottom bar ${width}`, '.bar-choice');
  }
  await screen(375);
  await appPage().open('#settings?g=display', "!!document.querySelector('.set-grp[open] .seg')");
  await js("document.querySelectorAll('#view details').forEach((d) => { d.open = true; })");
  await settled();
  const spill = await js("[...document.querySelectorAll('#view .seg')].filter((s) => s.getClientRects().length && s.scrollWidth > s.clientWidth + 1).length");
  ok(spill === 0, `settings 375: no segment row runs sideways (${spill})`);
  const chevrons = await js(`window.__box('.sub-fold > summary .chev')`);
  ok(chevrons.every((c) => Math.abs(c.w - c.h) < 1), `settings 375: the fold arrows are squares (${chevrons.length})`);
  const chips = await js(`[...document.querySelectorAll('#view .chips.wrap')].map((c) => [c.scrollWidth <= c.clientWidth + 1, getComputedStyle(c).flexWrap])`);
  ok(chips.length > 0 && chips.every((c) => c[0] && c[1] === 'wrap'), `settings 375: the jump chips wrap (${JSON.stringify(chips)})`);
  ok(!(await overflowOn(edge, 375)), 'settings 375: no sideways overflow');
  await shot('settings-375');
}

/** Markup that the app's pages produce for small tap targets; measured with the app's stylesheet. */
const TAPS = `'<button class="btn sm">x</button> <button class="btn">y</button>'
  + '<label class="check"><input type="checkbox">Schalter</label><button class="linkbtn">Verknüpfung</button><details><summary>Mehr</summary>.</details>'
  + '<div class="emoji-grid"><button>🙂</button></div><input type="color">' + purchasePrioSel('data-prio', 3)
  + '<div class="section-title"><span>Titel</span><a class="small" href="#x">›</a></div>'
  + chartsRows({ values: [1, 2], labels: ['a', 'b'], hrefs: ['#a', '#b'], format: String })`;

/** Tap targets of the shared building blocks, phone and PC. @returns {Promise<void>} */
async function tapTargets() {
  for (const width of [375, 1280]) {
    await screen(width);
    await appPage().open('#settings', "typeof chartsLoad === 'function' && !!document.querySelector('.set-grp')");
    await js('chartsLoad()');
    await show(TAPS);
    await atLeast(`taps ${width}`, '#lab .btn.sm', 44, 44);
    await atLeast(`taps ${width}`, '#lab .btn', 44, 44);
    for (const sel of ['.check', '.linkbtn', 'summary', '.emoji-grid button', '.prio-sel', 'a.bar-row']) await atLeast(`taps ${width}`, `#lab ${sel}`);
    await atLeast(`taps ${width}`, '#lab input[type=color]', 44, 44);
    await atLeast(`taps ${width}`, '#lab .section-title a', 44, 44);
    await js("(() => { routerSetTopinfo('1 Fehler'); statusTopinfoLink({ errors: 1, warnings: 0 }); })()");
    await atLeast(`taps ${width}`, '#topinfo.topinfo-link');
  }
}

/** Calendar: the day number is the tap target of the day head. @returns {Promise<void>} */
async function calendarPage() {
  for (const width of [375, 1280]) {
    await screen(width);
    ok(await appPage().open('#calendar', "!!document.querySelector('.calendar-dh .calendar-num')"), `calendar ${width}: open`);
    await atLeast(`calendar ${width}`, '.calendar-dh');
    await atLeast(`calendar ${width}`, '.calendar-num');
    await shot(`calendar-${width}`);
  }
}

/** Material advice (guests page): number fields and labels. @returns {Promise<void>} */
async function catalogPage() {
  for (const width of [375, 1280]) {
    await screen(width);
    ok(await appPage().open('#guests?t=material', "!!document.querySelector('.catalog-answer')"), `material advice ${width}: open`);
    await js("document.querySelectorAll('#view details').forEach((d) => { d.open = true; })");
    await settled();
    await atLeast(`material advice ${width}`, '.catalog-answer input[type=number]');
    await atLeast(`material advice ${width}`, '.catalog-answer label.small');
  }
}

/** Text in status colours on every surface it stands on, per theme. @param {string} theme @returns {Promise<void>} */
async function themeColors(theme) {
  await js(`document.documentElement.dataset.theme = '${theme}'`);
  await show(`['ok', 'warn', 'danger'].flatMap((t) => ['bg', 'surface', 'surface-2', t + '-soft']
    .map((g) => '<div data-css="background:var(--' + g + ')"><span class="tc" data-css="color:var(--' + t + ')">x</span></div>')).join('')`);
  ok(await js("document.querySelectorAll('.tc').length === 12"), `${theme}: twelve pairs`);
  await readable(`${theme}: status colours on surfaces`, '.tc');
  await show(`['ok-txt:ok', 'warn-txt:warn', 'bad-txt:danger', 'good-txt:ok', 'mt-check:warn'].map((p) => p.split(':'))
    .map(([c, v]) => '<span class="' + c + '" data-v="' + v + '">x</span>').join('')`);
  const off = await js(`[...document.querySelectorAll('#lab [data-v]')].filter((e) => { const ref = document.createElement('i');
    ref.style.color = 'var(--' + e.dataset.v + ')'; e.parentElement.append(ref); return getComputedStyle(ref).color !== getComputedStyle(e).color; }).map((e) => e.className)`);
  ok(off.length === 0, `${theme}: status classes take the theme colour ${off.join(' ')}`);
  await show(`'<i class="seg-badge info">1</i><div class="tabbar"><a><i class="badge info">1</i></a></div>'
    + '<div class="seg"><button class="on">a<i class="seg-badge info">2</i></button></div>'`);
  await readable(`${theme}: number badges on the accent`, '#lab .seg-badge.info, #lab .badge.info');
  await js('delete document.documentElement.dataset.style'); // the standard style has its own dark info colour
  await show(`'<div class="notice info">Hinweis</div>'`);
  await readable(`${theme}: info notice bar`, '#lab .notice.info');
}

/** Theme colours, counters and traffic lights. @returns {Promise<void>} */
async function colors() {
  await screen(375);
  await appPage().open('#settings', "!!document.querySelector('.set-grp')");
  for (const theme of ['light', 'dark']) await themeColors(theme);
  await standard();
  await js("document.documentElement.dataset.theme = 'light'");
  await show(`'<div class="card"><span class="count amp-ok">3</span><b class="amp-green">1 €</b><b class="amp-yellow">2 €</b><b class="amp-red">3 €</b>'
    + Object.values(STATUS_LOG_LV).map((l) => '<i class="st-ic ' + l[2] + '">' + l[0] + '</i>').join('') + '</div>'`);
  await readable('light: counter and price lights', '#lab .count, #lab .amp-green, #lab .amp-yellow, #lab .amp-red');
  await readable('light: status symbols', '#lab .st-ic');
  await statusStyles();
}

/** Status symbols in the styles contrast and night (grey, check mark, warning) stay readable. @returns {Promise<void>} */
async function statusStyles() {
  for (const [name, dark] of [['contrast', false], ['contrast', true], ['night', false], ['night', true]]) {
    await style(name, dark);
    await show(`Object.values(STATUS_LOG_LV).map((l) => '<i class="st-ic ' + l[2] + '">' + l[0] + '</i>').join('') + '<i class="st-ic st-ok">✓</i>'`);
    await readable(`${name} dark=${dark}: status symbols`, '#lab .st-ic');
  }
  await standard();
}

/** Links without a class carry the accent colour; small texts never drop below 12 px. @returns {Promise<void>} */
async function textRules() {
  await appPage().open('#settings', "!!document.querySelector('.set-grp')");
  await show(`'<p><a href="#x" id="plain">Link</a><i id="accent" data-css="color:var(--accent)">.</i></p>'
    + '<div data-css="font-size:.75rem"><small id="s1">klein</small></div><label class="field">x<small id="s2">Hilfe</small></label>'
    + '<div class="field">x<small id="s3">Hilfe</small></div><small class="muted" id="s4">Hilfe</small><button class="chip">Alle<small id="s5">3</small></button>'
    + '<svg><text class="lv-muted" y="20">a</text><text class="lv-hot" y="40">b</text><text class="lv-hottxt" y="60">c</text></svg>'`);
  const same = "getComputedStyle(document.querySelector('#plain')).color === getComputedStyle(document.querySelector('#accent')).color";
  ok(await js(same), 'a link without class has the accent colour');
  await fontAtLeast('small text', '#s1, #s2, #s3, #s4, #s5');
  await fontAtLeast('live view labels', '#lab .lv-muted, #lab .lv-hot, #lab .lv-hottxt');
}

/** Chip rows wrap on the phone, the tab row below the title is swiped; the header line and the tables stay narrow. @returns {Promise<void>} */
async function wrapping() {
  await screen(375);
  await appPage().open('#settings', "!!document.querySelector('.set-grp')");
  await show(`'<div class="chips" id="w1">' + '<button class="chip">Ein langer Name</button>'.repeat(8) + '</div><div class="subnav"><div class="seg" id="w2">'
    + '<button>Reiter mit Namen</button>'.repeat(6) + '</div></div><div class="card card-pad"><table class="tbl"><tr><td id="td">x</td></tr></table></div>'
    + '<div class="subnav"><div class="seg more-right" id="w3"><button>a</button></div></div>'`);
  /** Fits without scrolling, and how many lines. @param {string} id */
  const rows = (id) => js(`(() => { const e = document.querySelector('#${id}'), tops = new Set([...e.children].map((c) => c.offsetTop));
    return [e.scrollWidth <= e.clientWidth + 1, tops.size]; })()`);
  const chips = await rows('w1'), tabs = await rows('w2');
  ok(chips[0] && chips[1] > 1, `375: chips wrap instead of scrolling sideways (${chips})`);
  ok(!tabs[0] && tabs[1] === 1, `375: the tabs stay in one row that is swiped (${tabs})`);
  ok(await js("getComputedStyle(document.querySelector('#td')).paddingLeft") === '3px', '375: tables in cards are set tighter');
  ok(await js("getComputedStyle(document.querySelector('#w3')).maskImage.startsWith('linear-gradient')"), '375: a tab row with more to the right fades out at the edge');
  await js("(() => { routerSetTitle('Ein sehr langer Titel der Seite mit vielen Wörtern'); routerSetTopinfo('1 neu'); })()");
  const info = await js(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#topinfo')); return [r.getClientRects().length,
    getComputedStyle(document.querySelector('#topinfo')).whiteSpace]; })()`);
  ok(info[0] === 1 && info[1] === 'nowrap', `375: "1 neu" stays on one line (${info})`);
  await screen(1280);
  ok(await js("getComputedStyle(document.querySelector('#td')).paddingLeft") !== '3px', '1280: tables keep the wide padding');
}

/** AMS page title and the tablet tab follow the printers. @returns {Promise<void>} */
async function compartments() {
  await screen(1280);
  ok(await appPage().open('#ams', "document.querySelector('#view').children.length > 0"), 'compartments page open');
  await js("(() => { state.printers = [{ id: 1, model: 'H2C' }, { id: 2, model: 'K2' }]; state.settings.multicolor_name = 'auto'; renderAms(); })()");
  ok(await until("document.querySelector('#title').textContent === 'AMS/CFS'"), 'title "AMS/CFS" without blanks, as in the bar');
  await appPage().open('#tablet', "typeof renderTablet === 'function' && document.querySelector('#view').children.length > 0");
  await js("(() => { state.printers = [{ id: 1, model: 'K2', name: 'K' }]; state.settings.multicolor_name = 'auto'; renderTablet(new URLSearchParams()); })()");
  ok(await until("[...document.querySelectorAll('button, a')].some((e) => e.textContent.includes('CFS'))"), 'tablet tab is named after the printer (CFS)');
}

/** The wishes page names the page Guests as the way to invite, only where invitations are possible; "More" no longer speaks of them. @returns {Promise<void>} */
async function morePage() {
  await setFeatures(call, { guest_gateway: true });
  for (const width of [375, 1280]) {
    await screen(width);
    await appPage().open('#more', "document.body.innerText.includes('Druckwünsche')");
    ok(!/Einladungen für Freunde/.test(await js('document.querySelector("#view").innerText')), `more ${width}: no other way to invite is named`);
    await appPage().open('#wishes', "!!document.querySelector('#w-list a[href$=guests]')");
    const text = await js('document.querySelector("#w-list").innerText');
    ok(/Gäste lädst du auf der Seite Gäste ein/.test(text), `wishes ${width}: invite way is the page "Gäste"`);
  }
  const others = await js("(() => { const admin = me.role; me.role = 'workshop'; const said = wishWishesPageHtml([], []); me.role = admin; return said; })()");
  ok(!/lädst|#guests/.test(others), `an account that may not invite gets no way there (${others})`);
}

/** Long settings lists show the newest 5 and "Alle anzeigen (n)". @returns {Promise<void>} */
async function shortLists() {
  await appPage().open('#settings', "!!document.querySelector('.set-grp')");
  await show("'<span id=\"prof-n\"></span><div id=\"p\"></div><div id=\"s\"></div><div id=\"b\"></div>'");
  await js(`(async () => { const rows = Array.from({ length: 8 }, (_, i) => ({ id: i, name: 'p' + i, grams: i, ts: '2026-12-0' + (i + 1) + 'T10:00:00Z',
    imported_at: '2026-12-01', mtime: '2026-12-01T10:00:00Z', file: 'b' + i, size: 1 }));
    profSettingsDraw(document.querySelector('#p'), rows);
    const real = api; api = async () => rows; await scaleLoadLog(document.querySelector('#s')); api = real;
    document.querySelector('#b').innerHTML = settingsBackupListHtml(rows, []); })()`);
  for (const [id, name] of [['p', 'profile'], ['s', 'scale'], ['b', 'backup']]) {
    const r = await js(`(() => { const a = document.querySelector('#${id} a[href="#settings-list?l=${name}"]'); return a && a.textContent.trim(); })()`);
    ok(/Alle anzeigen \(8\)/.test(r || ''), `${name}: 8 entries lead to the full list (${r})`);
  }
}

/** Setup assistant: gateway step, shortcut to the first role, hint about skipping the backup password. @returns {Promise<void>} */
async function wizard() {
  await appPage().open('#settings', `${APP_STARTED} && typeof authWizardStepsTable === 'function'`);
  const bodies = await js('Object.values(authWizardStepsTable("http://x")).map((s) => String(s.body)).join(" ")');
  await show(JSON.stringify(bodies));
  ok(await js("document.querySelectorAll('input[name=wz-gateway-reach]').length === 2 && !!document.querySelector('#wz-gateway-address')"),
    'setup assistant: reach and address of the gateway are asked');
  const backup = await js("[...document.querySelectorAll('#lab p')].map((p) => p.textContent).join(' ')");
  ok(/Assistent beenden speichert kein Passwort und lässt die übrigen Schritte aus\./.test(backup), 'setup assistant: closing it saves no password');
  await js("authShortcutSet('role')");
  await appPage().open('#stock', "!!document.querySelector('#add-single')");
  ok(await until("!!document.querySelector('#shortcut-role')"), 'setup shortcut: button for the first role');
  await js("document.querySelector('#shortcut-role').click()");
  ok(await until("!!document.querySelector('#modal[open] .shortcut, #modal .shortcut')"), 'setup shortcut: the button opens the spool form with the hint');
}

/** The first account form explains name and password. @returns {Promise<void>} */
async function setupForm() {
  await appPage().open('#settings', "typeof authLoginFormHtml === 'function'");
  await show('authLoginFormHtml(true)');
  const text = await js('document.querySelector("#lab").innerText');
  ok(/Zum Beispiel dein Vorname\. Mit diesem Namen meldest du dich an\./.test(text) && /Mindestens \d+ Zeichen\. Schreib es dir auf\./.test(text),
    'first account: name and password are explained');
}

/** Sidebar on the PC: account name readable on the dark bar (style layerholm), buttons 44 px. @returns {Promise<void>} */
async function sidebar() {
  await screen(1280);
  for (const dark of [false, true]) {
    await appPage().open('#settings', "!!document.querySelector('.set-grp')");
    await style('layerholm', dark);
    await js("(() => { document.documentElement.dataset.device = 'pc'; deviceBuildSidebar(); })()");
    ok(await until("!!document.querySelector('.tabbar .side-logout small')"), `sidebar dark=${dark}: account name shown`);
    await readable(`sidebar layerholm dark=${dark}`, '.tabbar .side-logout small');
    await atLeast(`sidebar dark=${dark}`, '.tabbar .side-logout');
    await shot(`sidebar-dark-${dark}`);
  }
  await standard();
}

/** Click the button with this text on a gateway page. @param {string} text @returns {Promise<unknown>} */
const click = (text) => js(`[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
/** Is there a button with this text? @param {string} text @returns {string} expression */
const hasButton = (text) => `[...document.querySelectorAll('button')].some((b) => b.textContent === ${JSON.stringify(text)})`;
/** Visible text of the page. @returns {Promise<string>} */
const body = () => js('document.body.innerText');
/** Open the start page of the signed-in guest. @returns {Promise<boolean>} */
const guestHome = () => gatePage().open(`${gateway.G}/`, hasButton('Neuer Wunsch'));

/** The draft stays: "Später weitermachen", later "Neu anfangen"; after sending a plain confirmation. @returns {Promise<void>} */
async function draft() {
  await guestHome();
  await click('Neuer Wunsch');
  await until("!!document.querySelector('#guest-title')");
  await js("document.querySelector('#guest-title').value = 'Haken'");
  await click('Weiter');
  await until("!!document.querySelector('#guest-quantity')");
  ok(await js(hasButton('Später weitermachen')) || await js(hasButton('Zurück')), 'wish form: step 2 has a way out');
  await guestHome();
  await click('Neuer Wunsch');
  ok(await until("document.body.innerText.includes('Du hattest diesen Wunsch schon angefangen')"), 'wish form: the draft is announced');
  ok(await js(hasButton('Neu anfangen')) && await js(hasButton('Später weitermachen')), 'wish form: "Neu anfangen" and "Später weitermachen"');
  await click('Neu anfangen');
  ok(await until("document.querySelector('#guest-title')?.value === ''"), 'wish form: "Neu anfangen" empties the form');
  await sendWish();
}

/** Send a wish without optional entries, then change it: empty entries keep their row. @returns {Promise<void>} */
async function sendWish() {
  await js("document.querySelector('#guest-title').value = 'Knopf'");
  for (let n = 0; n < 6 && !(await js(hasButton('Wunsch absenden'))); n += 1) {
    const step = await js("document.body.innerText");
    await click('Weiter');
    await until(`document.body.innerText !== ${JSON.stringify(step)}`);
  }
  await click('Wunsch absenden');
  ok(await until("document.body.innerText.includes('Dein Wunsch ist angekommen')"), 'after sending: "Dein Wunsch ist angekommen"');
  ok(await until(hasButton('Wunsch ändern')), 'the open wish can be changed');
  await click('Wunsch ändern');
  ok(await until("!!document.querySelector('dl.details .change-row')"), 'change: summary with change buttons');
  const empty = await js(`[...document.querySelectorAll('dd.change-row')].filter((d) => d.textContent.startsWith('nicht angegeben') && d.querySelector('button')).length`);
  ok(empty >= 1, `change: an empty entry has its row with "Ändern" (${empty})`);
}

/** An accepted wish says why it cannot be changed; file button, fold markers, appointment out of range. @returns {Promise<void>} */
async function acceptedWish() {
  const wish = await h.appWish('Lampe');
  ok((await call('POST', `wishes/${wish.id}/project`)).status === 201, 'the workshop accepts the wish');
  const ref = (await guest('GET', '/api/wishes', undefined, anna.cookie)).data.wishes.find((w) => w.title === 'Lampe').ref;
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).state === 'accepted'), 'the gateway has the new state');
  await guestHome();
  await js(`guestDetail(${JSON.stringify(ref)})`);
  ok(await until("document.body.innerText.includes('Ändern geht nur, solange die Werkstatt den Wunsch nicht angenommen hat')"), 'accepted: why "Wunsch ändern" is missing');
  await farAppointment(ref);
  await withdrawQuestion();
}

/** The question before withdrawing sits below the fold: it is scrolled into view. @returns {Promise<void>} */
async function withdrawQuestion() {
  await js("window.__seen = 0; Element.prototype.scrollIntoView = function () { window.__seen += 1; };");
  await click('Wunsch zurückziehen');
  ok(await until(hasButton('Ja, zurückziehen')) && await js('window.__seen') > 0, 'withdraw: the question is scrolled into view');
}

/** A refused appointment names the possible days with date. @param {string} ref @returns {Promise<void>} */
async function farAppointment(ref) {
  await js(`(() => { const real = guestSend; guestSend = async () => ({ status: 400, data: { error: 'Der Termin muss zwischen heute und in 60 Tagen liegen.' } });
    const error = document.createElement('p'); error.id = 'far';
    document.querySelector('main').append(guestAppointmentSuggestion({ ref: ${JSON.stringify(ref)} }, error), error); })()`);
  await click('Termin vorschlagen');
  ok(await until("/Möglich ist ein Tag vom .*\\d{4} bis zum .*\\d{4}\\./.test(document.querySelector('#far').textContent)"), 'refused appointment names the days');
}

/** Gateway page: fold markers, file button, readable colours, 44 px; light and dark, phone and PC. @returns {Promise<void>} */
async function gatewayLooks() {
  for (const dark of [false, true]) {
    for (const width of [375, 1280]) {
      await screen(width, dark);
      await guestHome();
      await readable(`gateway ${width} dark=${dark}: head`, '.head-name, .head-mark');
      await readable(`gateway ${width} dark=${dark}: main button`, 'button:not(.secondary):not(.danger)');
      ok(!(await overflowOn(edge, width)), `gateway ${width} dark=${dark}: no sideways overflow`);
      await shot(`gateway-${width}-dark-${dark}`);
    }
  }
  await screen(375);
  await privacyTexts();
  await fileButton();
  const marks = await js(`[...document.querySelectorAll('.card summary')].map((s) => { const d = s.parentElement, of = () => getComputedStyle(s, '::before').content;
    d.open = false; const shut = of(); d.open = true; return shut + of(); })`);
  ok(marks.length > 0 && marks.every((m) => m === '"▸""▾"'), `gateway: fold rows show that they open (${marks.join(' ')})`);
  await atLeast('gateway', '.card summary');
}

/** The privacy texts: the short one names the copies, an older longer number of days for addresses shows as 7. @returns {Promise<void>} */
async function privacyTexts() {
  const lasting = await js('privacyDuration({ ip_days: 30, delete_days: 30 }).map((e) => e.textContent).join(" ")');
  ok(/Internetadressen: 7 Tage/.test(lasting), 'privacy: an older, longer number of days is shown as 7');
  const short = await js('privacyShort({ ip_days: 30, delete_days: 30 }).textContent');
  ok(/Wie lange und wo Kopien liegen[\s\S]*Löschliste/.test(short), 'privacy: the short text names retention, copies and the deletion list');
  await gatePage().open(`${gateway.G}/privacy`, "document.body.innerText.includes('Löschliste')");
  ok(/Internetadressen: \d Tage/.test(await body()), 'privacy page: the full text is delivered with the retention list');
  await guestHome();
}

/** The file choice is an own button, 44 px, with a visible focus. @returns {Promise<void>} */
async function fileButton() {
  await js("(() => { guestOpt = { files: { enabled: true, max_mb: 5 } }; guestE = { ref: '', file: null }; document.querySelector('main').append(guestFileCard()); })()");
  ok(await until("!!document.querySelector('.file-pick')"), 'gateway: the file card has its own button');
  await atLeast('gateway file button', '.file-pick');
  const hidden = await js(`(() => { const i = document.querySelector('.file-card input[type=file]'), r = i.getBoundingClientRect();
    return r.width <= 2 || getComputedStyle(i).opacity === '0'; })()`);
  ok(hidden, 'gateway: the system file field is not shown');
  await js("document.querySelector('.file-card input[type=file]').focus({ focusVisible: true })");
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft' });
  ok(await js("getComputedStyle(document.querySelector('.file-pick')).outlineStyle === 'solid'"), 'gateway: keyboard focus is visible on the file button');
}

/** "Meine Daten", delete section scrolls into view, the page after deleting has no login promise. @returns {Promise<void>} */
async function account() {
  const dora = await guestInvite(call, guest, 'Dora');
  await edgeCookie(edge, dora.cookie, gateway.G);
  await guestHome();
  ok(await js(hasButton('Meine Daten (Auskunft)')), 'account: button "Meine Daten (Auskunft)"');
  await click('Meine Daten (Auskunft)');
  ok(await until(hasButton('Als Datei speichern')), 'the data page shows the stored data');
  await guestHome();
  await js("window.__scrolled = 0; Element.prototype.scrollIntoView = function () { window.__scrolled += 1; };");
  await js("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
  await click('Konto löschen …');
  ok(await js('window.__scrolled') > 0, 'account: the delete confirmation scrolls into view');
  await deleteAccount();
}

/** Confirm the deletion with the password and check the page after it. @returns {Promise<void>} */
async function deleteAccount() {
  await js("document.querySelectorAll('input[type=password]').forEach((i) => { i.value = 'Lila-Pinguin-Tanzt-77!'; })");
  await js("document.querySelectorAll('input[type=checkbox]').forEach((i) => { if (!i.checked) i.click(); })");
  const name = await js("[...document.querySelectorAll('button.danger')].map((b) => b.textContent).pop()");
  await click(name);
  ok(await until(hasButton('Zur Startseite')), 'deleted: "Zur Startseite"');
  ok(/Mit diesem Konto kannst du dich nicht mehr anmelden/.test(await body()), 'deleted: the page promises no login');
}

/** All checks of the app pages. @returns {Promise<void>} */
async function appChecks() {
  for (const check of [guestsPage, wishPage, settingsPage, tapTargets, calendarPage, catalogPage, colors, textRules, wrapping, compartments, morePage, shortLists,
    wizard, setupForm, sidebar]) await check();
}

/** All checks of the gateway pages. @returns {Promise<void>} */
async function gatewayChecks() {
  await edgeCookie(edge, anna.cookie, gateway.G);
  for (const check of [draft, acceptedWish, gatewayLooks, account]) await check();
}

await prepare().catch(async (err) => { ok(false, `prepare: ${err.message}`); await h.stopServers(); process.exit(1); });
await edgeSession('edge-uimeasure-', { H: app.H, stop: h.stopServers }, call, async (_page, connection) => {
  edge = connection;
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_TOOLS });
  await appChecks();
  await gatewayChecks();
});
