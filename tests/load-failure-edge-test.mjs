// A page that cannot load its data says so. It never answers with "nothing to do", "everything in stock" or an empty list.
import './offline.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { wall_display: true, tablet: true, next_print: true, queue: true, printer_link: true, invoicing: true, overview: true });
await call('PUT', 'printers/1', { name: 'Drucker', type: 'bambu', ip: '127.0.0.9', serial: '0948AB000000001' });
const project = await call('POST', 'projects', { name: 'Vase' });
const part = await call('POST', 'parts', { name: 'Magnet', qty: 50 });
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
const entry = db.prepare("INSERT INTO planned_prints (name, qty, created_at) VALUES ('Vase', 1, '2026-12-01')").run().lastInsertRowid;
db.close();
await call('PUT', `planned/${entry}/parts`, { items: [{ part_id: part.id, qty: 2 }] });

/** Make every request whose address matches fail from now on (kept in the page until the next reload). @param {any} page @param {string} paths pattern */
const cut = (page, paths) => page.inPage(`(window.__real = window.__real || window.fetch,
  window.fetch = (url, opts) => (new RegExp(${JSON.stringify(paths)}).test(String(url)) ? Promise.reject(new TypeError('offline')) : window.__real(url, opts)), true)`);

/** Open a page, cut the requests, draw it again. The text must say the failure and no reassurance. */
async function failing(page, edge, width, tag, { route, ready, paths, redraw, says, never }) {
  await page.open(`#${route}`, ready);
  await page.settled();
  await cut(page, paths);
  await page.inPage(redraw);
  ok(await page.waitFor(`document.body.innerText.includes(${JSON.stringify(says)})`), `${tag}: ${route}: says „${says}“`);
  ok(!(await page.inPage(`document.body.innerText`)).includes(never), `${tag}: ${route}: no „${never}“`);
  await edgeClean(edge, ok, `${tag}: ${route} after a failed load`, width);
  await page.shot(`load-failure-${route.replace(/\W/g, '-')}-${tag.replaceAll(' ', '-')}`);
}

/** The pages and what each one said before. */
const CASES = [
  { route: 'print', ready: `document.querySelector('[data-pfreload]')`, paths: 'printer/jobs', redraw: `document.querySelector('[data-pfreload]').click()`,
    says: 'Die Drucke vom Drucker konnten nicht geladen werden.', never: 'Nichts zu erfassen' },
  { route: 'queue', ready: `document.querySelector('#q-up')`, paths: 'api/planned(/parts-needs)?$', redraw: 'queueRender(view)',
    says: 'Der Materialbedarf konnte nicht geladen werden.', never: 'alles im Lager' },
  { route: 'wall', ready: `document.querySelector('.wall-tile, #wall-grid > *:not(.wall-empty)')`, paths: 'printer/list', redraw: `wallDraw(document.querySelector('#wall-grid'))`,
    says: 'Die Drucker konnten nicht geladen werden.', never: 'Keine Drucker eingerichtet' },
  { route: 'tablet', ready: `document.querySelector('.tab-pgrid')`, paths: 'printer/list', redraw: `tabletPrinters(document.querySelector('#tab-body'))`,
    says: 'Die Drucker konnten nicht geladen werden.', never: 'Keine Drucker eingerichtet' },
  { route: 'tablet?t=ams', ready: `document.querySelector('#tab-body > *')`, paths: 'spools', redraw: `tabletAms(document.querySelector('#tab-body'))`,
    says: 'Die Rollen konnten nicht geladen werden.', never: 'Keine Rollen' },
];

/** Glance tile „Nächster Druck“ and the documents of a project. @param {any} page @param {string} tag */
async function smallBoxes(page, tag) {
  await page.open('#glance', `document.querySelector('[data-np-box] > *')`);
  await cut(page, 'queue/next');
  await page.inPage(`nextPrintDraw(document.querySelector('[data-np-box]'), { tile: true })`);
  ok(await page.waitFor(`document.querySelector('[data-np-box]').innerText.includes('Der Vorschlag konnte nicht geladen werden.')`), `${tag}: next print tile says so`);
  ok(await page.inPage(`!document.querySelector('[data-np-box]').innerText.includes('nichts vorzuschlagen')`), `${tag}: next print tile gives no all-clear`);
  await page.open('#projects', APP_READY);
  await cut(page, 'invoices/project');
  const html = await page.inPage(`invoiceProjectDocsHtml({ id: ${project.id}, name: 'Vase' })`);
  ok(html.includes('Die Belege konnten nicht geladen werden.'), `${tag}: project dialog says that the documents are missing`);
  await page.open('#status', `document.querySelector('#st-again')`);
  await cut(page, 'gateway/status');
  await page.inPage('statusReload()');
  ok(await page.waitFor(`document.body.innerText.includes('Der Stand konnte nicht geladen werden.')`), `${tag}: status page names the gateway state as not loaded`);
}
/** Queue entry without a check of the rest, and the AMS page without its list of printers. @param {any} page @param {string} tag */
async function unchecked(page, tag) {
  await page.open('#queue', `document.querySelector('#q-up')`);
  for (const draw of ['queueShortHtml', 'queueUnknownRestHtml']) {
    ok((await page.inPage(`${draw}({ rest_unchecked: true })`)).includes('Die App konnte nicht prüfen, ob der Rest reicht.'), `${tag}: ${draw} says that nothing was checked`);
  }
  await page.open('#ams', `typeof amsLoadPage === 'function' && document.querySelector('#view > *')`);
  await cut(page, 'printer/list');
  ok(await page.inPage(`amsLoadPage('live').then(() => false, () => true)`), `${tag}: AMS page: a list of printers that fails is an error, not an installation without printers`);
}
/** The app has its settings and the project dialog's script. */
const APP_READY = `typeof invoiceProjectDocsHtml === 'function' && Object.keys(state.settings).length > 0`;

await edgeSession('edge-load-failure-', S, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width }) => {
    for (const one of CASES) await failing(page, edge, width, tag, one);
    await smallBoxes(page, tag);
    await unchecked(page, tag);
  });
});
