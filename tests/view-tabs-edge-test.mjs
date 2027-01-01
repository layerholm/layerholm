// Audit run 18 (p18g M1), real clicks in Edge: "Nur ansehen" has every tab, filter and view switch the workshop has. On every page
// the controls of both roles are compared; what only the workshop has must write, and is named in WRITES. Without Edge: skipped.
import { allFeatures, seed } from './every-button.mjs';
import { allRoutes, edgeBegin, edgeCookie, edgeStop, ERROR_CATCHER } from './edge-cdp.mjs';
import { requireEdge, shotOf, waitInPage } from './edge-page.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';
import { ok, waitUntil } from './helpers.mjs';
import { localDay } from './local-day.mjs';

requireEdge();

/** Controls (first data attribute, or #id) that write and therefore are not there for "Nur ansehen". */
const WRITES = new Set(`#accessories-add #add-exp #add-hotend-single #add-single #b-caps #b-emergency-stop #b-sel #em-add #glance-what-costs #i-scan-bin #label-caps #label-manage
  #lib-newfolder #lib-selmode #m-add #m-sugg #nfc-read #pf-manual #pj-add #pl-add #pr-assign #prod-add #pt-add #rep-add #s-add-group #s-add-other #s-add-spool #s-suggest
  #s-to-receipt #salesboard-add #w-new data-ctrl data-eed data-emout data-emv data-from data-invite-project data-invite-what-costs data-loc data-plock-on data-ppow data-ptmv
  data-pnote-done data-pnote-edit data-ptshop data-repmeld data-sdel data-sdone data-sedit data-sfind data-smove data-wdel data-wplan data-wsnooze #waste-scan
  data-np-open data-np-other data-np-today data-prodedit data-prodbook data-batch-open data-qmove data-qdel data-qpin data-qsend data-qopen data-qparts data-qhints data-qdone
  #sw-make #shimp-pick #mkt-add data-wclear data-wstop`.split(/\s+/));
/**
 * Not writing, still not there: the payment filters need prices and dates,
 * the history of a product carries free text of the bookings, the piece texts what buyers wrote, the report buttons of the help are off on purpose.
 */
const HELD_BACK = new Set(['data-boardfilter', 'data-report', 'data-pfreload', 'data-prodlog', 'data-pieces']); // data-pfreload: only on the record tab
/** Pages "Nur ansehen" does not get at all (FEAT_VIEWER_OFF in feature-switches.js). */
const NOT_FOR_VIEWERS = new Set(['customers', 'invoices', 'calculation', 'calculator', 'dunnings', 'goods-receipt', 'order-mail', 'mailjob']);

/** Every visible button of the page as "#id" or its first data attribute. */
const CONTROLS = `[...new Set([...document.querySelectorAll('#view button, #view label.btn')]
  .filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden')
  .map((b) => (b.id ? '#' + b.id : [...b.attributes].map((a) => a.name).find((n) => n.startsWith('data-') && n !== 'data-css'))).filter(Boolean))]`;

const h = await startWithApp('lh-view-tabs-');
const printer = await startFakeMoonraker('view-tabs');
let edge, start;

/** Show a page at this width, fresh. @param {string} hash @param {number} width */
async function open(hash, width) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url: `${h.app.H}/${hash}` });
  // a short wait: a page without text of its own (the scanner) must not cost a minute each time
  const ready = "document.querySelector('#view')?.innerText.trim().length > 0 && !document.querySelector('#view .spinner')";
  const drawn = await waitUntil(() => edge.evalInPage(ready), 8000, 200);
  if (!drawn) console.log(`slow: ${hash} at ${width} px`);
  await new Promise((done) => setTimeout(done, 400)); // counts and chips arrive after the first text
}

/** The controls of every page for one account. @param {'v'|'w'} who @returns {Promise<Map<string, { at: string, controls: string[] }>>} */
async function walk(who) {
  await edgeCookie(edge, h.call.jar[who], h.app.H);
  const pages = new Map();
  for (const route of [...allRoutes().filter((r) => r !== 'settings' && !NOT_FOR_VIEWERS.has(r)), 'printer?t=history', 'printer?t=queue']) {
    await open(`#${route}`, 1280);
    pages.set(route, { at: await edge.evalInPage('location.hash'), controls: await edge.evalInPage(CONTROLS) });
  }
  return pages;
}

/** The bug button in the header goes with the report buttons of the help: there for the workshop, not for "Nur ansehen", also on the settings. */
async function bugButton() {
  for (const [who, hash, hidden] of [['w', '#stock', false], ['v', '#stock', true], ['v', '#settings', true]]) {
    await edgeCookie(edge, h.call.jar[who], h.app.H);
    await open(hash, 375);
    ok(await edge.evalInPage("document.querySelector('#bug-btn').hidden") === hidden, `${who} ${hash}: bug button ${hidden ? 'hidden' : 'shown'}`);
  }
}

/** "Werkzeuge" above the roll list: "Nur ansehen" opens it and keeps the tools that only read. */
async function stockTools() {
  await edgeCookie(edge, h.call.jar.v, h.app.H);
  await open('#stock', 375);
  await edge.evalInPage("document.querySelector('#b-tools').click()");
  const shown = await edge.evalInPage(CONTROLS);
  ok(shown.includes('#b-tools') && shown.includes('#b-space'), `view only: the tools open and „Platz“ is there: ${shown.join(' ')}`);
  ok(!shown.includes('#b-sel') && !shown.includes('#b-caps'), 'view only: nothing that writes among the tools');
}

/** The order window on the phone: "Nur ansehen" gets a way to open it and no empty window. */
async function board() {
  await edgeCookie(edge, h.call.jar.v, h.app.H);
  await open('#board', 375);
  await edge.evalInPage("document.querySelector('#view [data-tp]').click()");
  await waitInPage(edge, "document.querySelector('#modal[open]')");
  const shown = await edge.evalInPage(`[...document.querySelectorAll('#modal button, #modal .small')]
    .filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).join(' | ')`);
  ok(shown.includes('Projekt öffnen'), `board menu: „Projekt öffnen“ is there: ${shown}`);
  ok(!shown.includes('Verschieben'), `board menu: nothing about moving: ${shown}`);
  await shotOf(edge, 'view-board-menu-375');
}

/** The project window (N4): nothing locked and empty, no hint at a button that is not there. */
async function project() {
  await edgeCookie(edge, h.call.jar.v, h.app.H);
  await open('#projects', 1280);
  await edge.evalInPage("document.querySelector('#view [data-pj]').click()");
  await waitInPage(edge, "document.querySelector('#modal[open] #pj-plan') && !document.querySelector('#pj-plan').textContent.includes('lädt')");
  const seen = await edge.evalInPage(`({ fields: ['margin_pct', 'notes'].filter((n) => document.querySelector('#modal [name="' + n + '"]')),
    text: document.querySelector('#modal').innerText })`);
  ok(!seen.fields.length, `project window: no locked margin or note field (${seen.fields.join()})`);
  ok(!seen.text.includes('+ Datei'), 'project window: no hint at „+ Datei“');
}

try {
  await seed(h, printer);
  for (const day of [localDay(), `${Number(localDay().slice(0, 4)) - 1}-06-01`]) { // two years: only then the yearly review has its year buttons
    await h.call('POST', 'spools', { manufacturer: 'Testa', material: 'PLA', color: 'Rot', weight_g: 1000, purchase_date: day });
  }
  await loginTestAccounts(h.call, 'password-role-1234');
  await allFeatures(h);
  ({ start, edge } = await edgeBegin('edge-view-tabs-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  const staff = await walk('w'), viewer = await walk('v');
  const missing = [];
  for (const [route, w] of staff) {
    const v = viewer.get(route);
    if (v.at !== w.at) continue; // a page "Nur ansehen" does not get at all: the router shows another one
    for (const c of w.controls) if (!v.controls.includes(c) && !WRITES.has(c) && !HELD_BACK.has(c)) missing.push(`#${route} ${c}`);
  }
  ok(!missing.length, `every tab and filter of the workshop is there for "Nur ansehen": ${missing.join(', ')}`);
  await bugButton();
  await stockTools();
  await board();
  await project();
} catch (err) {
  ok(false, `error: ${/** @type {Error} */ (err).stack}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
  printer.srv.close();
}
process.exit(process.exitCode || 0);
