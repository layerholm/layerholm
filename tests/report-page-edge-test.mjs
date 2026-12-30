// "Problem melden" is easy to reach: tile on the "Mehr" page, sidebar on the PC, search of the help, "Zur Seite" of the question. The page shows the
// three buttons without scrolling and each opens its text. Phone (375) and PC (1280), light and dark. With the function off nothing leads there.
// Without Edge: skipped. REPORT_SHOTS=<folder> writes screenshots.
import { ok, skip, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

if (!EDGE) { skip('report page: no Edge'); process.exit(0); }
const s = await startServer(), call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'report-page-1' });
const { edge, start } = await edgeBegin('edge-report-');
/** Wait until an expression in the page is true, at most 9 s. @param {string} expression @returns {Promise<boolean>} */
const until = (expression) => waitUntil(() => edge.evalInPage(`Boolean(${expression})`), 9000, 150);
const BUTTONS = "[...document.querySelectorAll('#view [data-report]')]";
const ON_PAGE = `location.hash === '#report' && ${BUTTONS}.length === 3`;
const TITLES = { bug: 'Fehler melden', diagnosis: 'Problem mit dem Drucker melden', wish: 'Wunsch äußern' };

/** Each button shows its text and closes again. @param {string} tag */
async function checkButtons(tag) {
  for (const [kind, title] of Object.entries(TITLES)) {
    await edge.evalInPage(`document.querySelector('#view [data-report="${kind}"]').click()`);
    const shown = `document.querySelector('dialog[open] #report-text')?.value.length > 50 && document.body.innerText.includes(${JSON.stringify(title)})`;
    ok(await until(shown), `${tag}: "${title}" shows its text`);
    await edge.evalInPage("[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Schließen').click()");
    ok(await until("!document.querySelector('dialog[open]')"), `${tag}: "${title}" closes`);
  }
}

/** The search of the help offers the page, "Zur Seite" of the question leads to the buttons. @param {string} tag */
async function checkHelp(tag) {
  for (const words of ['Problem melden', 'Fehler melden']) {
    await edgeOpen(edge, `${s.H}/#help?q=${encodeURIComponent(words)}`, "document.querySelector('#help-out .help-faq')");
    ok(await edge.evalInPage("Boolean(document.querySelector('#help-out .menu-tile[href=\"#report\"]'))"), `${tag}: help search "${words}" offers the page`);
    await edge.evalInPage(`[...document.querySelectorAll('#help-out .help-faq')].find((d) => d.textContent.includes('Wie melde ich einen Fehler'))
      .querySelector('.help-go a').click()`);
    ok(await until(ON_PAGE), `${tag}: "Zur Seite" after "${words}" leads to the buttons`);
  }
}

/** The bug button in the header: on every page beside the question mark, the page is filled in, what the person types is copied. @param {string} tag */
async function checkHeader(tag) {
  for (const [route, name] of [['stock', 'Lager'], ['printer', 'Drucker'], ['settings', 'Einstellungen']]) {
    await edgeOpen(edge, `${s.H}/#${route}`, "document.querySelector('#bug-btn') && document.querySelector('#view').children.length");
    const fits = `(() => { const all = [...document.querySelectorAll('.topbar h1, .topbar button:not([hidden])')].map((e) => e.getBoundingClientRect());
      return all.length >= 4 && all.every((r) => r.left >= 0 && r.right <= innerWidth) && all.every((r, i) => !i || r.left >= all[i - 1].right - 1); })()`;
    ok(await until(fits), `${tag} ${route}: heading and buttons beside each other, nothing overlaps`);
    if (route === 'printer') await edgeShot(edge, process.env.REPORT_SHOTS || '', `report-header-${tag.replace(/\W+/g, '-')}`);
    await edge.evalInPage("document.querySelector('#bug-btn').click()");
    ok(await until(`document.querySelector('dialog[open] #report-text')?.value.startsWith('Seite: ${name}')`), `${tag} ${route}: the page is filled in`);
    if (route === 'printer') await edgeShot(edge, process.env.REPORT_SHOTS || '', `report-window-${tag.replace(/\W+/g, '-')}`);
    await edge.evalInPage(`window.copiedText = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.copiedText = t; } } });
      document.querySelector('#report-text').value += 'Mein Fehler'; document.querySelector('dialog[open] [type=submit]').click()`);
    ok(await until("window.copiedText.endsWith('Mein Fehler')"), `${tag} ${route}: the typed text is copied too`);
    await edge.evalInPage("window.confirm = () => true; [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Schließen').click()");
    ok(await until("!document.querySelector('dialog[open]')"), `${tag} ${route}: closes`);
  }
}

/** Every page of the router has a German name in the report, none leaks its route id. @returns {Promise<void>} */
async function checkPageNames() {
  // the last four only lead on to another page, nobody can stand on them
  const unnamed = await edge.evalInPage(`JSON.stringify(Object.keys(ROUTES).filter((r) => !['report', 'print', 'prints', 'queue', 'print-tools'].includes(r)
    && !/^[A-ZÄÖÜ]/.test(helpPageName('#' + r))))`);
  ok(unnamed === '[]', `pages without a name in the report: ${unnamed}`);
  ok(await edge.evalInPage("helpPageName('#spool/12') === 'Rolle' && helpPageName('#settings?g=printer') === 'Einstellungen'"), 'detail pages and tabs are named');
}

/** With the NFC button the header holds four buttons: no word of a long title is torn apart and nothing overlaps. @param {string} tag */
async function checkLongTitles(tag) {
  const bad = await edge.evalInPage(`(() => { document.querySelector('#nfc-btn').hidden = false; document.querySelector('#bug-btn').hidden = false;
    const title = document.querySelector('#title'), before = title.textContent;
    /** Boxes of title and buttons. */
    const boxes = () => [...document.querySelectorAll('.topbar h1, .topbar button:not([hidden])')].map((e) => e.getBoundingClientRect());
    /** Do two boxes keep clear of each other? */
    const apart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
    const found = ['Einstellungen', 'Unkostenbeiträge', 'Monatsrückblick', 'Projekte: Tafel & Kalender'].filter((t) => {
      title.textContent = t; title.style.overflowWrap = 'normal';
      const torn = title.scrollWidth > title.clientWidth + 1; title.style.overflowWrap = '';
      const all = boxes();
      return torn || all.some((r, i) => r.right > innerWidth || all.some((o, j) => j > i && !apart(r, o))); });
    title.textContent = before; document.querySelector('#nfc-btn').hidden = true; return found.join(); })()`);
  ok(bad === '', `${tag}: long titles beside four buttons: ${bad}`);
}

/** One width and look: the way over "Mehr", the page, the buttons, the help. @param {{ tag: string, width: number, dark: boolean }} screen */
async function check({ tag, width, dark }) {
  await edgeOpen(edge, `${s.H}/#more`, "document.querySelector('#view .menu-tile')");
  await edge.evalInPage("document.querySelector('#view .menu-tile[href=\"#report\"]').click()");
  ok(await until(ON_PAGE), `${tag}: tile on the "Mehr" page opens the page`);
  const seen = `${BUTTONS}.every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })`;
  ok(await until(seen), `${tag}: all buttons visible without scrolling`);
  ok(!(width > 900) || await edge.evalInPage("Boolean([...document.querySelectorAll('a[href=\"#report\"]')].find((a) => !a.closest('#view') && a.offsetWidth))"),
    `${tag}: on the PC the sidebar has the page`);
  await edgeShot(edge, process.env.REPORT_SHOTS || '', `report-${width}-${dark ? 'dark' : 'light'}`);
  await edgeClean(edge, ok, tag, width);
  await checkButtons(tag);
  await checkHelp(tag);
  await checkHeader(tag);
  await checkLongTitles(tag);
}

try {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  for (const pair of String(call.jar.a).split('; ')) await edgeCookie(edge, pair, s.H);
  await eachScreen(edge, check);
  await checkPageNames();
  await setFeatures(call, { report_issue: false });
  await edgeOpen(edge, `${s.H}/#more`, "document.querySelector('#view .menu-tile')");
  ok(await edge.evalInPage("!document.querySelector('a[href=\"#report\"]')"), 'function off: no tile and no entry in the sidebar');
  ok(await edge.evalInPage("document.querySelector('#bug-btn').hidden"), 'function off: no button in the header');
  await edge.evalInPage("location.hash = '#report'");
  ok(await until("document.getElementById('view').textContent.includes('Funktion')"), 'function off: the page names the function');
  ok(await edge.evalInPage(`${BUTTONS}.length === 0`), 'function off: no buttons');
} finally {
  await edgeStop(start);
  await s.stop();
}
