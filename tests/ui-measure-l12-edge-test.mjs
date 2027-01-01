// Interface claims of test run 12 and its correction rounds, measured and clicked in headless Edge (DevTools protocol, 127.0.0.1 only) against the app,
// a real gateway and the two booklet templates, at 375 and 1280 px. It replaces the checks that only read source and CSS (tests/unit/l12*.test.mjs).
// Without Edge: skipped.
// Usage: node tests/ui-measure-l12-edge-test.mjs
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ok, setFeatures, client, waitUntil, tempDir, TESTS } from './helpers.mjs';
import { bookBody } from '../tools/build-booklets.mjs';
import { guestInvite, startWithApp } from './gateway-helpers.mjs';
import { requireEdge, pageHelpers, waitInPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, ERROR_CATCHER, overflowOn } from './edge-cdp.mjs';

requireEdge();
const PASSWORD = 'ui12-admin-password';
/** Height of a finger target in px */
const TAP_MIN = 44;
/** WCAG contrast for normal text */
const CONTRAST_MIN = 4.5;
const h = await startWithApp('lh-ui12-');
const { call, app, gateway, guest } = h;
/** @type {any} */ let edge;
/** @type {any} */ let page;

/** Measuring helpers in every page: colors are painted on a canvas, so color-mix and alpha are composed by the browser itself. */
const MEASURE = `window.__paint = (colors) => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d', { willReadFrequently: true });
  for (const color of ['#ffffff', ...colors]) { x.fillStyle = color; x.fillRect(0, 0, 1, 1); } return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
window.__ratio = (a, b) => { const l = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0); const [x, y] = [l(a), l(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
window.__backs = (el) => { const list = []; for (let e = el; e; e = e.parentElement) list.unshift(getComputedStyle(e).backgroundColor); return list; };
window.__contrast = (el, color) => { const backs = __backs(el), s = getComputedStyle(el), back = __paint(backs), text = __paint([...backs, color || s.color]);
  return __ratio(text.map((v, i) => v * Number(s.opacity) + back[i] * (1 - Number(s.opacity))), back); };
window.__seen = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
window.__heights = (sel) => __seen(sel).map((e) => Math.round(e.getBoundingClientRect().height));`;

/** @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** @param {string} code JavaScript expression with a JSON result @returns {Promise<any>} */
const json = async (code) => JSON.parse(await inPage(`JSON.stringify(${code})`));
/** @param {number} width @param {boolean} [dark] @returns {Promise<void>} */
async function screen(width, dark = false) {
  await edge.dispatch('Emulation.setEmulatedMedia', { media: '', features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
}
/** Open an app route and report a failed wait. @param {string} route @param {string} ready @returns {Promise<void>} */
async function show(route, ready) {
  ok(await page.open(route, ready), `page ${route.replace(/^https?:\/\/[^/]+/, '')} is ready (${ready.slice(0, 60)})`);
}
/** Click the first element that matches. @param {string} sel @returns {Promise<void>} */
const click = (sel) => inPage(`document.querySelector('${sel}').click()`);
/** Every matching visible element is at least a finger high. @param {string} sel @param {string} what @returns {Promise<void>} */
async function tapTargets(sel, what) {
  const heights = await json(`__heights('${sel}')`);
  ok(heights.length > 0 && heights.every((v) => v >= TAP_MIN), `${what}: at least ${TAP_MIN} px high (${heights.join(', ')})`);
}
/** The placeholder of an input fits into the field. @param {string} id @returns {Promise<void>} */
async function placeholderFits(id) {
  const m = await json(`(() => { const e = document.getElementById('${id}'), s = getComputedStyle(e), x = document.createElement('canvas').getContext('2d');
    x.font = s.fontSize + ' ' + s.fontFamily; return { text: x.measureText(e.placeholder).width, room: e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
      }; })()`);
  ok(m.text > 0 && m.text <= m.room, `placeholder of #${id} fits on the phone (${Math.round(m.text)} of ${Math.round(m.room)} px)`);
}

/** With the gateway feature off: contact field label says voluntary; the button on the guests page switches gateway and wishes on. */
async function gatewayOff() {
  await screen(1280);
  await show('#settings?g=others&f=usage-contact', "document.querySelector('#usage-contact')");
  ok(await inPage("document.querySelector('#usage-contact').parentElement.textContent.includes('(freiwillig)')"), 'gateway off: the contact field is marked voluntary');
  await show('#guests', "document.querySelector('#guest-admin-on')");
  await click('#guest-admin-on');
  /** Stored feature switches. */
  const features = async () => ((await call('GET', 'settings')).body.ui || {}).features || {};
  ok(await waitUntil(async () => (await features()).guest_gateway === true && (await features()).wishes === true, 8000, 200),
    'the button „Gast-Zugang einschalten“ switches on the gateway and the print wishes');
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 8000, 200), 'the gateway is connected');
}

/** Empty stock: no color filter, one way to the first spool; the shortcut card hides it and both buttons bring it back. */
async function emptyStock() {
  await setFeatures(call, { color_search: true });
  await screen(375);
  await show('#stock', "document.querySelector('#stock-first-block')");
  ok(await inPage("!document.querySelector('#f-col')"), 'empty stock: no color filter');
  const hidden = "document.querySelector('#stock-first-block').hidden";
  for (const button of ['shortcut-later', 'shortcut-role']) {
    await inPage("sessionStorage.setItem('shortcut', 'role'); location.reload()");
    ok(await waitInPage(edge, `document.querySelector('#${button}') && ${hidden}`), `${button}: the card hides the second way to the first spool`);
    await click(`#${button}`);
    ok(await inPage(`!${hidden}`), `${button}: the block of the empty stock is shown again`);
  }
}

/** Stocktaking: the first sentence names a way that exists on the page. */
async function stocktaking() {
  /** First sentence of the page. */
  const first = () => inPage("document.querySelector('#view p.small').textContent.trim().replace(/\\s+/g, ' ')");
  await show('#stocktaking', "document.querySelector('#i-scan-bin')");
  ok(/^Scanne die Rollen/.test(await first()), `stocktaking without spools and locations: no reference to a location (${await first()})`);
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#d32f2f', weight_g: 1000, price: 20 });
  await show('#stocktaking', "document.querySelector('#i-scan-bin') && document.querySelector('.notice.warn span')");
  ok((await first()).startsWith('Tippe oben auf „Rollen ohne Lagerort“'), `no location yet: the sentence points up, not to a list below (${await first()})`);
  const faded = await json(`(() => { const s = document.querySelector('.notice.warn span'); return { opacity: Number(getComputedStyle(s).opacity), ratio: __contrast(s) }; })()`);
  ok(faded.opacity >= 0.95 && faded.ratio >= CONTRAST_MIN, `addition in a notice box is not pale (opacity ${faded.opacity}, contrast ${faded.ratio.toFixed(2)})`);
  await call('POST', 'locations', { name: 'Regal', capacity: 8 });
  await show('#stocktaking', "document.querySelector('#i-scan-bin')");
  ok((await first()).startsWith('Tippe unten einen Lagerort an'), `with a location the sentence points to the list below (${await first()})`);
}

/** Every select of the list pages has a name of its own. */
async function selectNames() {
  await setFeatures(call, { projects: true, archive: true });
  for (const [route, ids] of [['#stock', ['f-sort']], ['#archive', ['arch-sort']], ['#projects', ['pj-closed']]]) {
    await show(route, `document.querySelector('#${ids[0]}')`);
    const names = await json(`${JSON.stringify(ids)}.map((id) => { const e = document.getElementById(id);
      return e.getAttribute('aria-label') || (e.labels[0] || {}).textContent || ''; })`);
    ok(names.every((n) => n.trim()), `${route}: ${ids.join(', ')} are labelled (${names.join(', ')})`);
  }
}

/** Gap between the caption line and the input of every field in the spool form. */
async function formFields() {
  await screen(1280);
  await show('#stock', "document.querySelector('#add-single')");
  await click('#add-single');
  ok(await waitInPage(edge, "document.querySelector('#modal[open] .form-grid .field-name')"), 'spool form is open');
  const fields = await json(`__seen('#modal .form-grid > .field').filter((f) => f.querySelector('.field-name')).map((f) => { const n = f.querySelector('.field-name'),
    i = n.nextElementSibling.getBoundingClientRect(); return { text: n.textContent, gap: Math.round(i.top - n.getBoundingClientRect().bottom),
    loose: [...f.childNodes].filter((c) => c !== n && /[*(]/.test(c.nodeType === 3 ? c.textContent : (c.matches('small.muted') ? c.textContent : ''))).length }; })`);
  const far = fields.filter((f) => f.gap < 0 || f.gap > 12 || f.loose);
  ok(fields.length > 3 && !far.length, `${fields.length} fields: the input follows its caption, star and hint sit in that line (${JSON.stringify(far)})`);
  ok(fields.some((f) => /\*/.test(f.text)) && fields.some((f) => /\(/.test(f.text)), 'the measured form has a required star and a hint');
  await inPage("document.querySelector('#modal').close()");
}

/**
 * Opens step 3 of the setup wizard with a fixed answer to GET ui/addresses: what the step shows depends on whether a phone can reach
 * the app, and the test server listens on this PC only (a machine with a network card and one without answered differently).
 */
async function wizardStep3(onlyThisPc) {
  await inPage(`window.__api ||= api; window.api = (m, u, b) => (u === 'ui/addresses'
    ? Promise.resolve({ ips: ${onlyThisPc ? '[]' : "['http://192.0.2.10']"}, host: 'pc', only_this_pc: ${onlyThisPc} }) : window.__api(m, u, b)); authWizardStep(3)`);
}

/** Setup wizard step 3 names the limit of a plain http address; without an address for the phone it shows neither code nor hint. */
async function wizardPhone() {
  await screen(375);
  await show('#stock', "typeof authWizardStep === 'function' && document.querySelector('#add-single')");
  await wizardStep3(false);
  ok(await waitInPage(edge, "document.querySelector('#wz-url')?.textContent.includes('192.0.2.10')"), 'wizard step 3 shows the address for the phone');
  ok(await inPage("document.querySelector('#modal').innerText.includes('Beginnt die Adresse mit „http“ statt „https“, legt das Handy nur ein Lesezeichen an.')"),
    'step 3 says that http only gives a bookmark');
  await inPage("document.querySelector('#modal').close()");
  await wizardStep3(true);
  ok(await waitInPage(edge, "document.querySelector('#wz-url')?.textContent.includes('nur auf diesem PC')"), 'only this PC: step 3 says so');
  ok(await inPage("document.querySelector('#wz-qr').hidden && !document.querySelector('#modal').innerText.includes('Lesezeichen')"), 'only this PC: no code and no phone hints');
  ok(await inPage("getComputedStyle(document.querySelector('#wz-url')).textAlign === 'left'"), 'only this PC: the sentence starts at the left like in the other steps');
  await inPage("document.querySelector('#modal').close(); window.api = window.__api");
}

/** Guests page with the gateway on: access choice, hint box with a field, note about files, link to the contact field. */
async function guestsPage() {
  await setFeatures(call, { guest_gateway_files: true });
  await screen(375);
  await show('#guests', "document.querySelector('.check.radio-row input') && document.querySelector('#guest-admin-address-hint')");
  const rows = await json(`__seen('.check.radio-row').map((l) => { const i = l.querySelector('input').getBoundingClientRect(), t = l.querySelector('input').nextElementSibling;
    const r = t.getBoundingClientRect(); return { side: r.left - i.right, top: i.top - r.top, lines: r.height }; })`);
  ok(rows.length === 3 && rows.every((r) => r.side >= 0 && r.top >= -4 && r.top <= 10 && r.lines > 30),
    `access choice: circle top left of a two line text (${JSON.stringify(rows)})`);
  const gap = await inPage(`(() => { const f = document.querySelector('.notice .field'), r = document.createRange(); r.setStart(f.parentElement, 0); r.setEndBefore(f);
    return Math.round(f.getBoundingClientRect().top - r.getBoundingClientRect().bottom); })()`);
  ok(gap >= 6, `field in the hint box keeps a distance (${gap} px)`);
  ok(await inPage("document.querySelector('#view').innerText.includes('Dateien sind im Gast-Zugang noch aus')"), 'the page shows that the gateway takes no files yet');
  await show('#guests', "document.querySelector('a[href*=\"usage-contact\"]')");
  await click('a[href*="usage-contact"]');
  ok(await waitInPage(edge, `(() => { const e = document.querySelector('#usage-contact'), r = e.getBoundingClientRect(); return document.activeElement === e && r.top > 0
    && r.bottom < innerHeight; })()`),
    'the contact hint opens the settings at the contact field');
  ok(await inPage("!document.querySelector('#usage-contact').parentElement.textContent.includes('(freiwillig)')"), 'gateway on: the contact field is not marked voluntary');
}

/** Status page: gateway row, old addresses, head box on the phone, a long path. */
async function statusPage() {
  // an old address: taken from the alias table of the app, not written out
  const aliases = fs.readFileSync(new URL('../layerholm/lib/http/api-aliases.tsv', import.meta.url), 'utf8').split('\n').map((line) => line.split('\t'));
  const [old, , parts] = aliases.find((row) => row[1] === 'migration') || [];
  await call('GET', `${old}/${parts.split(';').find((part) => part.endsWith('=list')).split('=')[0]}`);
  await screen(375);
  await show('#status', "document.querySelector('.st-head') && document.querySelector('#view').innerText.includes('Gast-Zugang')");
  const text = await inPage("document.querySelector('#view').textContent");
  ok(/Gast-Zugang[\s\S]*an, verbunden/.test(text), 'admin: the status page has a row for the guest gateway');
  // source guard: false hit. The text of the page running in Edge is checked; only the old address comes from the alias table
  ok(new RegExp(`/api/${old}[\\s\\S]*/api/migration`).test(text), 'the status page shows the old address that was called');
  const head = await json(`(() => { const b = document.querySelector('.st-head-btns'), c = document.querySelector('.st-head');
    return { below: b.getBoundingClientRect().top - c.firstElementChild.getBoundingClientRect().top,
    right: Math.max(...[...b.children].map((e) => e.getBoundingClientRect().right)), edge: c.getBoundingClientRect().right }; })()`);
  ok(head.below > 0 && head.right <= head.edge + 1, `head box wraps its buttons on the phone (${JSON.stringify(head)})`);
  await inPage(`document.querySelector('#view').insertAdjacentHTML('afterbegin',
    statusDriveRowHtml({ free: 1, total: 2, state: 'ok', used_by: ['data'], path: '/srv/' + 'x'.repeat(120) }))`);
  ok(!await overflowOn(edge, 375), `a long path breaks inside the path (${await overflowOn(edge, 375)})`);
  const breaks = await json("__seen('#view code').map((c) => getComputedStyle(c).wordBreak)");
  ok(breaks.length && !breaks.includes('break-all'), `paths do not break in the middle of every word (${breaks.join(', ')})`);
}

/** A view-only account gets no gateway row in Status. */
async function statusViewer() {
  await call('POST', 'users', { name: 'viewer', password: PASSWORD, role: 'view' });
  const viewer = client(app.H);
  await viewer('POST', 'auth/login', { name: 'viewer', password: PASSWORD });
  await edgeCookie(edge, viewer.jar.a, app.H);
  await show('#status', "document.querySelector('.st-head') && document.querySelector('.st-row')");
  ok(!await inPage("document.querySelector('#view').textContent.includes('Gast-Zugang')"), 'view only: no row for the guest gateway');
  await edgeCookie(edge, call.jar.a, app.H);
}

/** More page: one row per target over the whole width, long words stay inside; search placeholders of help and settings. */
async function menuAndSearch() {
  await setFeatures(call, { customers: true, invoicing: true });
  await screen(375);
  await show('#more', "document.querySelector('.menu-grid')");
  const grid = await json(`__seen('.menu-grid').map((g) => ({ cols: getComputedStyle(g).gridTemplateColumns.split(' ').map(parseFloat), hyphens: getComputedStyle(g).hyphens,
    cut: [...g.querySelectorAll('*')].filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 30)) }))`);
  ok(grid.every((g) => g.cols.length === 1 && g.cols[0] > 300), `tiles: one column over the whole width (${grid[0].cols.join(', ')})`);
  ok(grid.every((g) => g.hyphens === 'auto' && !g.cut.length), `tiles: words may hyphenate and nothing is cut off (${JSON.stringify(grid.flatMap((g) => g.cut))})`);
  ok(await inPage("!!document.querySelector('#view .menu-tile[href$=invoices]')?.checkVisibility()"
    + " && helpBuildIndex().pages.some((p) => p.go === '#invoices' && p.s.includes('rechnungsbuch'))"),
    'the invoice row is there and the search knows „Rechnungsbuch“');
  await show('#help', "document.querySelector('#help-q') && document.querySelector('.foot-links a')");
  await placeholderFits('help-q');
  await tapTargets('.foot-links a', 'help: license line');
  await inPage("document.querySelectorAll('#view details').forEach((d) => { d.open = true; })");
  await tapTargets('.help-go a', 'help: „Zur Seite“');
  await show('#settings', "document.querySelector('#set-search') && document.querySelector('.foot-links a')");
  await placeholderFits('set-search');
  await tapTargets('.foot-links a', 'settings: license line');
  await show('#settings?g=features', "document.querySelector('.feat-set a')");
  await inPage("document.querySelectorAll('#view details').forEach((d) => { d.open = true; })");
  await tapTargets('.feat-set a', 'settings: „einstellen“');
}

/** Contrast: grey and warning color of the style „layerholm“ on the board column, the active menu entry on the PC. */
async function contrasts() {
  await setFeatures(call, { board: true });
  await screen(1280);
  await show('#board', "document.querySelector('.board-col')");
  const column = await json(`(() => { document.documentElement.dataset.style = 'layerholm'; const c = document.querySelector('.board-col');
    return ['--muted', '--warn'].map((n) => __contrast(c, getComputedStyle(c).getPropertyValue(n).trim())); })()`);
  ok(column.every((v) => v >= CONTRAST_MIN), `style „layerholm“: grey and warning on the board column (${column.map((v) => v.toFixed(2)).join(', ')})`);
  const active = await json(`(() => { delete document.documentElement.dataset.style; document.documentElement.dataset.device = 'pc';
    return __seen('.tabbar a.active').map((a) => __contrast(a)); })()`);
  ok(active.length === 1 && active[0] >= CONTRAST_MIN, `active menu entry on the PC (${active.map((v) => v.toFixed(2)).join(', ')})`);
}

/** Printer without access data: the sentence about them stands once. */
async function printerWithoutData() {
  const printer = (await call('POST', 'printers', { name: 'Dummy' })).body;
  await call('PUT', 'printer/config', { id: printer.id, enabled: true, iface: 'bambu', ip: '', serial: '', model: 'P1S' });
  await show('#ams', "document.querySelector('.ams-live')");
  const text = await inPage("document.querySelector('#view').innerText");
  ok(text.includes('Trag die Angaben unter'), 'printer without access data: the page says where to enter them');
  ok((text.match(/Es fehlen noch: IP-Adresse, Seriennummer und Zugangscode/g) || []).length === 1, 'the sentence with the missing fields stands once');
}

/** A printed guest wish: the pickup fields and the message kind are labelled. */
async function pickupFields(cookie) {
  await setFeatures(call, { guest_gateway_pickup: true });
  await guest('POST', '/api/wishes', { title: 'Vase' }, cookie);
  ok(await h.waitUntil(async () => h.appWish('Vase')), 'the wish of the guest reaches the app');
  const printed = await call('PUT', `wishes/${(await h.appWish('Vase')).id}`, { status: 'printed' });
  await screen(375);
  await show('#wishes', "document.querySelector('.wish-head')");
  await click('.wish-head');
  ok(await waitInPage(edge, "document.querySelector('[data-pickup-day]')"), 'the opened wish shows the pickup fields');
  const names = await json(`['[data-pickup-day]', '[data-pickup-time]', '[data-pickup-hint]', '[id^="wish-kind-"]'].map((s) => { const e = document.querySelector(s);
    return e ? e.getAttribute('aria-label') || (e.labels[0] || {}).textContent || '' : 'missing'; })`);
  ok(JSON.stringify(names) === JSON.stringify(['Tag der Abholung', 'Uhrzeit', 'Hinweis für den Gast', 'Art der Nachricht']),
    `pickup and message fields are labelled (${names.join(' | ')})`);
  ok(await inPage("document.querySelector('.pickup-box .pickup-title').textContent.startsWith('Abholung')"), 'the pickup box has a title');
}

/** Pages of the gateway link an icon that the gateway serves. @param {string[]} routes */
async function favicons(routes) {
  const own = fs.readFileSync(path.join(TESTS, '..', 'layerholm', 'public', 'layerholm-favicon.svg'));
  for (const route of routes) {
    const html = (await guest('GET', route)).text;
    const href = /<link rel="icon" href="([^"]+)" type="image\/svg\+xml">/.exec(html)?.[1] || '';
    const icon = href ? await guest('GET', href) : null;
    // source guard: false hit. Page and icon are fetched from the running gateway; the bytes are compared with the app's icon file
    ok(icon?.status === 200 && icon.head.get('content-type') === 'image/svg+xml' && icon.bytes.equals(own), `gateway ${route}: links the icon of the app, served as SVG`);
  }
}

/** Invitation page: the password rules have a hanging indent. */
async function invitationRules() {
  const invited = await call('POST', 'gateway/guests', { name: 'Ben', permanent: true });
  await screen(375);
  await show(`${gateway.G}/e/${invited.body.path.slice(3)}`, "document.querySelector('.rules li')");
  const li = await json(`(() => { const l = document.querySelector('.rules li'); l.parentElement.style.width = '150px'; const t = [...l.childNodes].find((n) => n.nodeType === 3
    || n.tagName);
    const r = document.createRange(); r.selectNodeContents(t); const lines = [...r.getClientRects()].map((x) => Math.round(x.left));
    return { lines, indent: lines[0] - l.getBoundingClientRect().left }; })()`);
  ok(li.lines.length > 1 && li.lines.every((x) => Math.abs(x - li.lines[0]) <= 1) && li.indent > 8,
    `password rule: the second line starts under the first (${JSON.stringify(li)})`);
}

/** The gateway learns the name of the workshop with the next exchange; until then its head has no word mark beside it. */
async function gatewayShowsName() {
  /** Does the head of the gateway carry the name yet? @returns {Promise<boolean>} */
  const named = async () => (await page.open(`${gateway.G}/guest`, "document.querySelector('.privacy-short')"))
    && inPage("document.body.innerText.includes('Testwerkstatt')");
  ok(await waitUntil(named, 60000), 'the gateway shows the name of the workshop');
}

/** Start page of the signed in guest: heading, short privacy text, head colors. @param {number[][]} side side bar color of the app, light and dark */
async function guestHome(side) {
  await call('PUT', 'settings', { biz_name: 'Testwerkstatt' });
  await gatewayShowsName();
  for (const dark of [false, true]) {
    await screen(375, dark);
    await show(`${gateway.G}/guest`, "document.querySelector('.privacy-short') && document.querySelector('.head-name')");
    await head(side, dark);
  }
  const home = await json(`({ h2: [...document.querySelectorAll('h2')].map((e) => e.textContent), short: document.querySelector('.privacy-short').textContent,
    more: !!document.querySelector('.privacy-short').parentElement.querySelector('details .privacy-full') })`);
  ok(home.h2.includes('Was darf es sein?') && !home.h2.includes('Meine Wünsche'), 'the start page asks „Was darf es sein?“');
  ok(home.short.split(/(?<=\.)\s+/).length === 3 && home.more, 'privacy: three sentences, the long version folds out below');
  await inPage("document.querySelector('.privacy-short').parentElement.querySelector('details').open = true");
  await tapTargets('.privacy-full', 'gateway: link to the full privacy notice');
}

/** Head of the gateway page: color of the app, orange band, readable text. @param {number[][]} side light and dark @param {boolean} dark */
async function head(side, dark) {
  const m = await json(`(() => { const e = document.querySelector('.head'), s = getComputedStyle(e);
    return { back: __paint([s.backgroundColor]), band: parseFloat(s.borderBottomWidth),
    stripe: __paint([s.borderBottomColor]), text: [...e.querySelectorAll('*')].filter((x) => [...x.childNodes].some((n) => n.nodeType === 3
      && n.textContent.trim())).map((x) => __contrast(x)) }; })()`);
  const tag = dark ? 'dark' : 'light';
  const wanted = JSON.stringify(side[dark ? 1 : 0]);
  ok(JSON.stringify(m.back) === wanted, `gateway head ${tag}: colour of the app's side bar in the style a new installation starts with (${m.back} / ${wanted})`);
  ok(m.band === 8 && m.stripe[0] > 180 && m.stripe[2] < 100, `gateway head ${tag}: orange band (${m.band} px, ${m.stripe})`);
  ok(m.text.length >= 2 && m.text.every((v) => v >= CONTRAST_MIN), `gateway head ${tag}: text and word mark readable (${m.text.map((v) => v.toFixed(2)).join(', ')})`);
}

/** Report of the guest: the invitation counts as first login, words are German, every sentence once. @param {string} cookie */
async function guestReport(cookie) {
  const info = (await guest('GET', '/api/auth/data-access', undefined, cookie)).data;
  ok(/"last_login":\s*["\d]/.test(JSON.stringify(info)), `redeeming the invitation counts as the first login (${JSON.stringify(info).slice(0, 300)})`);
  const words = await json("[guestReportValue('confirmed', 'state'), guestReportValue('guest', 'sender'), guestReportValue('workshop', 'sender')]");
  ok(JSON.stringify(words) === JSON.stringify(['bestätigt', 'Du', 'Die Werkstatt']), `report words (${words.join(', ')})`);
  const notes = await json("guestReportSections({ note: 'A ist so. B ist so.', gateway: { notice: 'B ist so. C ist so.' } }).at(-1)");
  ok(notes[1] === 'A ist so. B ist so. C ist so.', `every sentence of the notice only once (${notes[1]})`);
}

/** Views of the wish form and the wish: photo note, change button, closed and finished wishes. */
async function guestForms() {
  await click('section.card button:not(.wish)');
  ok(await waitInPage(edge, "document.querySelector('#guest-title')"), 'new wish: step 1');
  await inPage("guestOpt.files = null; guestOpt.images = null");
  /** Text of step 1 with this upload setting. @param {string} files */
  const note = (files) => json(`(() => { guestOpt.files = ${files}; const c = document.createElement('div'); guestStep1(c); return c.textContent; })()`);
  ok((await note('null')).includes('Fotos lassen sich hier noch nicht schicken'), 'without uploads step 1 says that photos cannot be sent yet');
  const withFiles = await note('{ enabled: true, max_mb: 50 }');
  ok(!withFiles.includes('Fotos lassen sich hier noch nicht schicken') && withFiles.includes('Fotos lassen sich noch nicht schicken; beschreibe'),
    'with model upload only the file card says it');
  const button = await json(`(() => { guestE.direct = true; const dl = document.createElement('dl'); dl.style.width = '220px'; guestApp.append(dl);
    guestSummaryRow(dl, 'Farben', 'Ein sehr langer Farbname, der die Zeile füllt', 2); const b = dl.querySelector('.change-row button');
    const r = document.createRange(); r.selectNodeContents(b);
      return { lines: r.getClientRects().length, right: b.getBoundingClientRect().right - dl.getBoundingClientRect().right }; })()`);
  ok(button.lines === 1 && button.right <= 1, `„Ändern“ stays on one line (${JSON.stringify(button)})`);
}

/** Closed wishes offer no sending, finished ones no withdrawing. */
async function wishStates() {
  const offers = await json(`['received', 'finished', 'ready_for_pickup', 'collected', 'rejected',
    'withdrawn'].map((state) => { const w = { ref: 'x', state, can_write: true, changeable: false,
    colors: [], messages: [] }; const form = guestMessageForm(w), actions = guestActions(w, document.createElement('div'));
    return [state, [...form.querySelectorAll('button')].some((b) => b.textContent === 'Senden'), !!actions && actions.textContent.includes('Wunsch zurückziehen')]; })`);
  const wanted = [['received', true, true], ['finished', true, false], ['ready_for_pickup', true, false], ['collected', false, false], ['rejected', false, false], ['withdrawn',
    false, false]];
  ok(JSON.stringify(offers) === JSON.stringify(wanted), `send and withdraw per state (${JSON.stringify(offers)})`);
}

/** Wish button titles and the page for unknown addresses. */
async function guestTiles() {
  await show(`${gateway.G}/guest`, "document.querySelector('button.wish strong')");
  const weight = await json(`({ title: Number(getComputedStyle(document.querySelector('button.wish strong')).fontWeight),
    head: Number(getComputedStyle(document.querySelector('h2')).fontWeight) })`);
  ok(weight.title <= weight.head, `wish title is not heavier than the heading (${weight.title} / ${weight.head})`);
  await edge.dispatch('Page.navigate', { url: `${gateway.G}/nothing-here` });
  ok(await waitInPage(edge, "document.querySelector('a.button-link[href=\"/guest\"]')"), 'unknown address: link to the sign-in');
  await tapTargets('a.button-link', 'gateway: „Zur Anmeldung“');
}

/** Open a booklet template from the disk, filled with its guide text. @param {string} name template below booklets/ @param {string} source file below docs/ */
async function openBooklet(name, source) {
  const root = path.join(TESTS, '..'), file = path.join(tempDir('lh-ui12-booklet-'), name);
  const body = bookBody(fs.readFileSync(path.join(root, 'docs', source), 'utf8').replace(/\r\n/g, '\n'));
  const template = fs.readFileSync(path.join(root, 'booklets', name), 'utf8').replace('<head>', `<head><base href="${pathToFileURL(path.join(root, 'booklets'))}/">`);
  fs.writeFileSync(file, template.replace('{{BODY}}', () => body));
  await edge.dispatch('Page.navigate', { url: pathToFileURL(file).href });
  ok(await waitInPage(edge, `location.href.endsWith('${name}') && document.readyState === 'complete' && document.body.children.length`), `${name} is open`);
}

/** A booklet at phone width and in print. @param {string} name template below booklets/ @param {string} source file below docs/ */
async function booklet(name, source) {
  await screen(375);
  await openBooklet(name, source);
  const phone = await json("({ view: innerWidth, wide: document.documentElement.scrollWidth })");
  const inner = await json(`({ clipped: __seen('.page').filter((p) => p.scrollHeight > p.clientHeight + 1).length,
    columns: __seen('.cols-2').map((c) => getComputedStyle(c).gridTemplateColumns.split(' ').length), pages: __seen('.page').length })`);
  if (name === 'template-introduction.html') {
    ok(inner.pages > 3 && !inner.clipped && inner.columns.length > 0 && inner.columns.every((c) => c === 1),
      `${name}: one flow, one column, nothing clipped (${JSON.stringify(inner)})`);
  }
  ok(phone.view === 375 && phone.wide <= 375, `${name}: viewport of the phone, nothing wider than the screen (${JSON.stringify(phone)})`);
  const pdf = Buffer.from((await edge.dispatch('Page.printToPDF', { preferCSSPageSize: true })).data, 'base64').toString('latin1');
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(pdf);
  ok(box && Math.abs(box[1] - 595) < 2 && Math.abs(box[2] - 842) < 2, `${name}: print stays A4 (${box?.slice(1).join(' x ')} pt)`);
  if (name === 'template-booklet.html') await headingsStayWithText(name);
}

/**
 * ad12-2, ad12d2-3: in print the table head repeats on every page and a small heading is kept with the text below it
 * (the styles that win in the browser, not the lines of the template).
 * @param {string} name page
 * @returns {Promise<void>}
 */
async function headingsStayWithText(name) {
  await edge.dispatch('Emulation.setEmulatedMedia', { media: 'print' });
  const probe = '<table class="t"><thead><tr><th>A</th></tr></thead></table><h4>Probe</h4><p>Text</p>';
  const kept = await json(`(() => { const host = document.querySelector('section.kap'); host.insertAdjacentHTML('beforeend', ${JSON.stringify(probe)});
    const head = getComputedStyle(host.lastElementChild.previousElementSibling.previousElementSibling.tHead).display;
    const h4 = getComputedStyle(host.lastElementChild.previousElementSibling), p = getComputedStyle(host.lastElementChild);
    return { head, after: h4.breakAfter, inside: h4.breakInside, reserve: parseFloat(h4.paddingBottom), before: p.breakBefore }; })()`);
  await edge.dispatch('Emulation.setEmulatedMedia', { media: '' });
  ok(kept.head === 'table-header-group', `${name}: print repeats the table head (${kept.head})`);
  ok(kept.after === 'avoid' && kept.inside === 'avoid' && kept.reserve > 0 && kept.before === 'avoid', `${name}: h4 stays with its text (${JSON.stringify(kept)})`);
}

/** Colors of the introduction: orange text on paper, status line and bold text on the teal cover. */
async function introductionColors() {
  await screen(1280);
  await openBooklet('template-introduction.html', 'introduction.md');
  const found = await json(`['.kicker', '.areas h3', '.areas p', '.problem', '.steps .z', '.cover .status', '.with b']
    .map((s) => [s, Math.min(...__seen(s).map((e) => __contrast(e)))])`);
  ok(found.every(([, v]) => v >= CONTRAST_MIN && v < 30), `introduction: readable colors (${found.map(([s, v]) => `${s} ${v.toFixed(2)}`).join(', ')})`);
}

/** App checks of the admin. */
async function appChecks() {
  await gatewayOff();
  await emptyStock();
  await stocktaking();
  await selectNames();
  await formFields();
  await wizardPhone();
  await guestsPage();
  await statusPage();
  await statusViewer();
  await menuAndSearch();
  await contrasts();
  await printerWithoutData();
}

/** Gateway checks: a guest signs in in the browser. */
async function gatewayChecks() {
  await show('#glance', "document.querySelector('#view')");
  const side = await json(`[false, true].map((dark) => { const d = document.documentElement.dataset;
    d.style = 'layerholm'; if (dark) d.dark = ''; else delete d.dark;
    return __paint([getComputedStyle(document.documentElement).getPropertyValue('--lh-side').trim()]); })`);
  const anna = await guestInvite(call, guest, 'Anna');
  await pickupFields(anna.cookie);
  await edgeCookie(edge, anna.cookie, gateway.G);
  await invitationRules();
  await guestHome(side);
  await guestReport(anna.cookie);
  await guestForms();
  await show(`${gateway.G}/guest`, "document.querySelector('button.wish')");
  await wishStates();
  await guestTiles();
  await favicons(['/guest', '/e/x', '/privacy', '/imprint']);
  await call('POST', 'gateway/emergency', { locked: true, confirmed: true });
  ok(await waitUntil(async () => (await guest('GET', '/guest')).status === 503, 8000, 150), 'the gateway is locked');
  await favicons(['/guest']); // now the page „closed“
}

let start;
try {
  ({ start, edge } = await edgeBegin('edge-ui12-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER + MEASURE });
  await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  await edgeCookie(edge, call.jar.a, app.H);
  page = pageHelpers(edge, app.H);
  await appChecks();
  await gatewayChecks();
  await booklet('template-booklet.html', 'handbook.md');
  await booklet('template-introduction.html', 'introduction.md');
  await introductionColors();
} catch (err) {
  ok(false, `error: ${err.stack || err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
