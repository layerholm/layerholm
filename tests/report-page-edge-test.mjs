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
}

try {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  for (const pair of String(call.jar.a).split('; ')) await edgeCookie(edge, pair, s.H);
  await eachScreen(edge, check);
  await setFeatures(call, { report_issue: false });
  await edgeOpen(edge, `${s.H}/#more`, "document.querySelector('#view .menu-tile')");
  ok(await edge.evalInPage("!document.querySelector('a[href=\"#report\"]')"), 'function off: no tile and no entry in the sidebar');
  await edge.evalInPage("location.hash = '#report'");
  ok(await until("document.getElementById('view').textContent.includes('Funktion')"), 'function off: the page names the function');
  ok(await edge.evalInPage(`${BUTTONS}.length === 0`), 'function off: no buttons');
} finally {
  await edgeStop(start);
  await s.stop();
}
