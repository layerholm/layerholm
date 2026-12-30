// Content that arrives late must not move what a finger is about to hit, and an answer that comes after the page was left must go nowhere.
// The browser holds chosen requests back (window.__slow). Spool card and stock page: the buttons stand still from the first drawing on, when the
// extras come in time and when they come after the card opened. Settings and other pages: leaving before the answer causes no error and draws
// nothing into the next page. 375 and 1280 px. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { wait } from './edge-cdp.mjs';
import { jpeg, dataUrl } from './jpeg-fixture.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
/** Extras of the spool card */
const CARD_EXTRAS = 'calib|forecast|spoolusage|spoolphoto';
/** Longest answer time the test uses; the card waits 400 ms at most */
const SLOW_MS = 1500;
/** An answer time the windows wait for before they open */
const SHORT_MS = 150;
/** For a window that asks several times in a row before it opens */
const QUICK_MS = 30;
/** A saved project has its planned prints and its calculation */
const PROJECT_THERE = "document.querySelector('#modal #pj-plan .card') && document.querySelector('#modal #pj-quote-out').children.length";
/** The data sheet has its calibration values */
const CALIB_THERE = "!document.querySelector('#modal #sort-calib').textContent.includes('Lädt')";
/** Page script: where the filters and the search of the stock page stand. */
const FILTER_TOPS = `JSON.stringify([...document.querySelectorAll('#f-status [data-sf], #f-q')].map((e) => Math.round(e.getBoundingClientRect().top)))`;
/** Page script: note every short notice, a late error shows up as one and is gone again soon */
const TOASTS = `window.__toasts = []; window.__toast ||= window.toast;
  window.toast = (text, ...more) => { window.__toasts.push(String(text)); return window.__toast(text, ...more); };`;
/** Installed before the scripts of the app: answers of chosen requests are held back. */
const SLOW = `try { window.__slow = JSON.parse(sessionStorage.getItem('slow') || 'null'); } catch { window.__slow = null; } // about:blank has no storage
const send = window.fetch.bind(window);
window.fetch = async (url, options) => {
  const slow = window.__slow && new RegExp(window.__slow.match).test(String(url)) && window.__slow.ms;
  const answer = await send(url, options);
  if (slow) await new Promise((done) => setTimeout(done, slow));
  return answer;
};
// the filters of the stock page at the moment they are drawn first
new MutationObserver((_changes, watch) => {
  if (!document.querySelector('#f-status')) return;
  // one frame later: the styles the app sets from data-css are applied then
  requestAnimationFrame(() => { window.__drawn = ${FILTER_TOPS}; });
  watch.disconnect();
}).observe(document, { subtree: true, childList: true });`;
/** Page script: where the elements of a selector stand. */
const SPOTS = (/** @type {string} */ sel) => `JSON.stringify([...document.querySelectorAll('${sel}')].map((e) => {
  const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), e.textContent.trim().slice(0, 8)]; }))`;
let page, edge, spoolId, projectId;

/** A spool whose card has every extra, and two opened rolls of one variety for the merge hint. @returns {Promise<void>} */
async function seed() {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'settings', { usage_type: 'selling' });
  await setFeatures(call, {
    calibration: true, spool_photo: true, merge_partial: true, invoicing: true, customers: true, tablet: true, status_light: true, quotation: true, queue: true });
  /** Book one spool. @returns {Promise<any>} */
  const spool = () => call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', color_hex: '#c0392b', weight_g: 1000, price: 20 });
  spoolId = (await spool()).id;
  const other = (await spool()).id;
  await call('PUT', `spools/${spoolId}`, { status: 'opened', remaining_g: 300 });
  await call('PUT', `spools/${other}`, { status: 'opened', remaining_g: 200 });
  for (let n = 1; n <= 4; n += 1) await call('POST', 'prints', { name: `Vase ${n}`, items: [{ spool_id: spoolId, grams: 10 }] });
  await call('PUT', 'calib', { spool_id: spoolId, kind: 'spool', nozzle: '0.4', k: 0.02 });
  projectId = (await call('POST', 'projects', { name: 'Kette' })).id;
  await call('PUT', `spoolphoto/save?id=${spoolId}`, { image: dataUrl(jpeg({ w: 400, h: 300 })) });
}

/** Open the stock page with nothing held back, then hold back what matches. @param {string} match @param {number} ms @returns {Promise<void>} */
async function stockThenSlow(match, ms) {
  await page.inPage('window.__slow = null; try { sessionStorage.removeItem("slow"); } catch { /* about:blank */ }');
  await page.open('#stock', "document.querySelector('#add-single')");
  await page.settled();
  await page.inPage(`window.__slow = ${JSON.stringify({ match, ms })}`);
}

/** The buttons of the spool card, from the first drawing on and after everything has arrived. @param {number} width @param {number} ms @returns {Promise<void>} */
async function cardStandsStill(width, ms) {
  const tag = `${width} px, Antwort nach ${ms} ms`;
  await stockThenSlow(CARD_EXTRAS, ms);
  await page.inPage(`window.__first = null; new MutationObserver((_c, watch) => { if (!document.querySelector('#modal[open] [data-card]')) return;
    window.__first = ${SPOTS('#modal [data-card]')}; watch.disconnect(); }).observe(document.body, { subtree: true, childList: true, attributes: true });
    void cardShow(state.spools.find((s) => s.id === ${spoolId}))`);
  ok(await page.waitFor('window.__first'), `${tag}: Rollenkarte offen`);
  const complete = "document.querySelector('#modal #card-photo img')?.complete && document.querySelector('#modal #card-usage .item') "
    + "&& document.querySelector('#modal #card-calib .card')";
  ok(await page.waitFor(complete), `${tag}: Foto, letzte Drucke und Kalibrierung sind da`);
  await page.settled();
  const first = await page.inPage('window.__first'), last = await page.inPage(SPOTS('#modal [data-card]'));
  ok(first === last, `${tag}: kein Knopf der Rollenkarte springt (${first} → ${last})`);
  const above = await page.inPage(`Boolean(document.querySelector('#modal #card-usage').compareDocumentPosition(document.querySelector('#modal [data-card=edit]')) & 4)`);
  ok(above === ms < 400, `${tag}: ${ms < 400 ? 'Zusätze stehen wie gewohnt über den Knöpfen' : 'späte Zusätze stehen unter den Knöpfen'}`);
  ok(await page.inPage("!!document.querySelector('#modal #card-photo [data-sphoto=del]')"), `${tag}: Fotoknöpfe da`);
}

/** The filters of the stock page stay where the first drawing put them. @param {number} width @param {number} ms @returns {Promise<void>} */
async function stockStandsStill(width, ms) {
  const tag = `${width} px Lager, Hinweis nach ${ms} ms`;
  await page.inPage(`sessionStorage.setItem('slow', '${JSON.stringify({ match: 'partial-spools|shelfwarmers|safety', ms })}')`);
  await page.open('#stock', "document.querySelector('#f-status')");
  ok(await page.waitFor('window.__drawn'), `${tag}: Lager gezeichnet`);
  const first = await page.inPage('window.__drawn');
  ok(await page.waitFor("document.querySelector('#n-merge')"), `${tag}: Hinweis „Zusammenführen“ erscheint`);
  const last = await page.inPage(FILTER_TOPS);
  ok(first === last, `${tag}: Filter und Suche springen nicht (${first} → ${last})`);
  await page.inPage('sessionStorage.removeItem("slow")');
}

/**
 * The fields of a window stay where the first drawing put them although its content arrives late.
 * @param {string} route page with the button
 * @param {string} open button text
 * @param {string} field selector of the field
 * @param {string} late selector of what arrives late
 * @returns {Promise<void>}
 */
async function windowStandsStill(route, open, field, late) {
  await page.inPage('window.__slow = null');
  await page.open(route, `[...document.querySelectorAll('#view button')].some((b) => b.textContent.includes('${open}'))`);
  await page.settled();
  await page.inPage(`window.__slow = { match: '/api/', ms: ${SLOW_MS} };
    [...document.querySelectorAll('#view button')].find((b) => b.textContent.includes('${open}')).click()`);
  ok(await page.waitFor(`document.querySelector('#modal[open] ${field}')`), `${open}: Fenster offen`);
  await wait(100); // the first drawing has to be on the screen before its positions are read
  const spot = SPOTS(`#modal ${field}`), first = await page.inPage(spot);
  ok(await page.waitFor(`document.querySelector('#modal ${late}')`), `${open}: Nachgeladenes ist da`);
  const last = await page.inPage(spot);
  ok(first === last, `${open}: die Felder springen nicht (${first} → ${last})`);
  await page.inPage("window.__slow = null; document.querySelector('#modal').close()");
}

/** Windows whose content is asked for on opening: the control stays put. @param {number} width @returns {Promise<void>} */
async function loadedWindowsStay(width) {
  const windows = [['Steckbrief', `varietyEdit(state.spools.find((s) => s.id === ${spoolId}))`, '#sort-calib-btn', CALIB_THERE, SLOW_MS],
    ['Projekt bearbeiten', `projectOpen(${projectId})`, '#pj-sales + *', "document.querySelector('#modal #pj-sales .card')", QUICK_MS],
    ['Projekt, Kalkulation', `projectOpen(${projectId})`, '#pj-quote input, #pj-quote select', PROJECT_THERE, QUICK_MS]];
  for (const [title, call_, control, there, ms] of width < 700 ? windows : [windows[0], windows[2]]) { // the sales part alone moves columns on a PC
    await page.open('#stock', "document.querySelector('#add-single')");
    await page.inPage(`window.__slow = { match: '/api/', ms: ${ms} }; window.__first = null; new MutationObserver((_c, watch) => {
      if (!document.querySelector('#modal[open] ${control}')) return; watch.disconnect(); requestAnimationFrame(() => { window.__first = ${SPOTS(`#modal ${control}`)}; });
    }).observe(document.body, { subtree: true, childList: true, attributes: true }); void ${call_}`);
    ok(await page.waitFor(`window.__first && (${there})`), `${title}: Nachgeladenes ist da`);
    await page.settled();
    const first = await page.inPage('window.__first'), last = await page.inPage(SPOTS(`#modal ${control}`));
    ok(first === last, `${title}: ${control} springt nicht (${first} → ${last})`);
    await page.inPage("window.__slow = null; document.querySelector('#modal').close()");
  }
}

/** The preview of the lid window holds its place while its picture is not there yet. @returns {Promise<void>} */
async function previewReserved() {
  await page.open('#stock', "document.querySelector('#add-single')");
  await page.inPage('void qrPrintCaps()');
  ok(await page.waitFor("document.querySelector('#modal[open] #lid-prev')?.complete"), 'QR-Fenster offen, Vorschau geladen');
  await page.settled();
  const height = "document.querySelector('#modal .qr-prev').offsetHeight";
  const loaded = await page.inPage(height);
  await page.inPage("document.querySelector('#lid-prev').removeAttribute('src')");
  const empty = await page.inPage(height);
  ok(loaded === empty, `die Vorschau hält ihren Platz frei (ohne Bild ${empty} px, mit Bild ${loaded} px)`);
  await page.inPage("document.querySelector('#modal').close()");
}

/** Leave a page before its answers are there: no error, nothing drawn into the next page. @param {string} route @param {number} after @returns {Promise<void>} */
async function leftEarly(route, after) {
  await stockThenSlow('/api/', 500);
  await page.inPage(TOASTS);
  await page.inPage(`window.__errors.length = 0; location.hash = '${route}'`);
  await wait(after);
  await page.inPage("location.hash = '#more'");
  await wait(SLOW_MS);
  await page.settled();
  const errors = await page.inPage(`JSON.stringify([...window.__errors, ...window.__toasts.filter((t) => /Cannot|null/.test(t))])`);
  ok(errors === '[]', `${route}, verlassen nach ${after} ms: keine Fehler (${errors.slice(0, 300)})`);
}

/** What redraws by itself, each drawing into a given box */
const REDRAWS = {
  queue: 'queueRender(box)', 'Tablet, Drucker': 'tabletPrinters(box)', 'Tablet, AMS': 'tabletAms(box)',
  'AMS-Livebild': "amsRefreshLiveBox(box, 0, () => '<b>neu</b>', () => {}, [])", 'Druck erfassen': "printerPrintStart('record', { auto: true })",
};

/** A button that is held down while its part of the page draws itself anew still gets its click. @returns {Promise<void>} */
async function pressedButtonClicks() {
  for (const [name, redraw] of Object.entries(REDRAWS)) {
    await stockThenSlow('nothing', 0);
    const spot = JSON.parse(await page.inPage(`const box = document.createElement('div'); document.querySelector('#view').prepend(box);
      box.innerHTML = '<button type="button" class="btn" data-pfreload>halten</button>'; window.__clicks = 0; window.__box = box;
      box.firstChild.addEventListener('click', () => { window.__clicks += 1; }); window.scrollTo(0, 0);
      const r = box.firstChild.getBoundingClientRect(); JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 })`));
    const press = { ...spot, button: 'left', clickCount: 1 };
    await edge.dispatch('Input.dispatchMouseEvent', { type: 'mousePressed', ...press });
    await page.inPage(`{ const box = window.__box; void ${redraw}; }`);
    await wait(SHORT_MS * 4);
    await edge.dispatch('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press });
    await wait(SHORT_MS * 2);
    ok(await page.inPage('window.__clicks === 1'), `${name}: Klick kommt an, obwohl währenddessen neu gezeichnet wird`);
  }
}

/** On a phone the tabs below the title stay put when the counter of a page arrives. @returns {Promise<void>} */
async function tabsKeepPlace() {
  for (const route of ['#colors', '#nozzles', '#badges', '#maintenance', '#library', '#small-parts', '#log', '#accessories']) {
    await stockThenSlow('/api/', SHORT_MS * 4);
    await page.inPage(`location.hash = '${route}'`);
    await wait(SHORT_MS);
    const spot = SPOTS('#subnav a, #subnav button'), first = await page.inPage(spot);
    await wait(SHORT_MS * 8);
    await page.settled();
    const last = await page.inPage(spot);
    ok(first === last && first !== '[]', `${route}: die Reiter springen nicht (${first} → ${last})`);
  }
}

/** The clock of the workshop tablet is there with the header: nothing moves down afterwards. @returns {Promise<void>} */
async function tabletKeepsPlace() {
  await stockThenSlow('/api/', SHORT_MS * 4);
  await page.inPage(`new MutationObserver((_c, watch) => { if (!document.querySelector('[data-tt]')) return; watch.disconnect();
    window.__clock = document.querySelector('#tab-clock').textContent;
    requestAnimationFrame(() => { window.__tabs = ${SPOTS('[data-tt]')}; }); }).observe(document.querySelector('#view'), { childList: true });
    window.__tabs = null; location.hash = '#tablet'`);
  ok(await page.waitFor('window.__tabs'), 'Werkstatt-Tablet ist gezeichnet');
  ok(await page.inPage('window.__clock !== ""'), 'Werkstatt-Tablet: die Uhrzeit steht gleich mit der Kopfzeile da und schiebt nichts nach');
  await wait(SHORT_MS * 8);
  const first = await page.inPage('window.__tabs'), last = await page.inPage(SPOTS('[data-tt]'));
  ok(first === last, `Werkstatt-Tablet: die Reiter springen nicht (${first} → ${last})`);
}

/** The version line of the settings must not turn up under another page. @returns {Promise<void>} */
async function noForeignLine() {
  await stockThenSlow('/api/version', SLOW_MS);
  await page.inPage("location.hash = '#settings'");
  ok(await waitUntil(() => page.inPage("!!document.querySelector('#view .set-grp')"), 30000, 100), 'Einstellungen sind gezeichnet');
  await page.inPage("location.hash = '#more'");
  await wait(SLOW_MS + 500);
  await page.settled();
  ok(!await page.inPage("/Layerholm \\d+\\.\\d+/.test(document.querySelector('#view').innerText)"), 'keine Versionszeile der Einstellungen auf „Mehr“');
}

/** Card, stock page and windows at one width. @param {number} width @returns {Promise<void>} */
async function atWidth(width) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
  for (const ms of [100, SLOW_MS]) {
    await cardStandsStill(width, ms);
    await page.check(`${width} px`, 'Rollenkarte', width);
    await page.shot(`late-card-${width}-${ms}`);
    await page.inPage("document.querySelector('#modal .m-body').scrollTop = 9999");
    await page.shot(`late-card-end-${width}-${ms}`);
    await stockStandsStill(width, ms);
  }
  await windowStandsStill('#projects', 'Projekt anlegen', '[name=name]', '#pj-sales .card');
  await windowStandsStill('#invoices', 'Neue Rechnung', '[name=ledger_pick_q]', '#ledger-new-order');
  await previewReserved();
  await loadedWindowsStay(width);
}

/** The scale answers while the window waits: the buttons of the window stay where they are. @returns {Promise<void>} */
async function scaleResultKeepsButtons() {
  await page.open('#stock', "document.querySelector('#add-single')");
  await page.inPage(`formOpenModal({ title: 'Mit Waage wiegen', body: scaleRemainingHtml(state.spools.find((s) => s.id === ${spoolId}), 'Waage'), onSubmit() {} });
    scaleRemainingShow({ nr: null }, { state: 'waiting', rest_s: 100 })`);
  await page.settled();
  const first = await page.inPage(SPOTS('#modal .m-foot button'));
  await page.inPage(`scaleRemainingShow({ nr: null }, { state: 'ready', result: { grams: 640, tare: 200, net: 440, pct: 44, target_label: 'Rolle', bookable: true, nr: 1 } })`);
  ok(await page.inPage(SPOTS('#modal .m-foot button')) === first, 'Waage: das Ergebnis verschiebt die Fensterknöpfe nicht');
  await page.inPage('formModal.close()');
}

await seed();
await edgeSession('edge-late-', S, call, async (p, e) => {
  page = p;
  edge = e;
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: SLOW });
  for (const width of [375, 1280]) await atWidth(width);
  for (const route of ['#settings', '#settings?g=pv', '#labels', '#nfc', '#stock-tools?t=prices']) {
    for (const after of [100, 900, 1800]) await leftEarly(route, after);
  }
  await noForeignLine();
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await tabsKeepPlace();
  await tabletKeepsPlace();
  await pressedButtonClicks();
  await scaleResultKeepsButtons();
});
