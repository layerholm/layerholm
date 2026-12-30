// With many storage places the choice has a search button; and the X of a window asks before input is lost, „Abbrechen“ does not.
// Run: node tests/place-search-edge-test.mjs
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
for (let i = 1; i <= 12; i++) await call('POST', 'locations', { name: `Regal ${String(i).padStart(2, '0')}` });
const cellar = (await call('POST', 'locations', { name: 'Cellar' })).id;
await call('POST', 'locations', { name: 'Box', parent_id: cellar });
const spool = await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, location: 'Regal 01' });


/** The edit window of the spool, opened anew. @param {any} page */
async function edit(page) {
  await page.inPage(`document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    formEditRecord('spools', state.spools.find((s) => s.id === ${spool.id}), stockRefresh)`);
  await page.waitFor("document.querySelector('#modal[open] [name=location]')");
}
/** The places the search window lists. @param {any} page */
const names = (page) => page.inPage("[...document.querySelectorAll('#loc-pick-list [data-pick-value]')].map((b) => b.dataset.pickValue).join('|')");
/** Type into the search field. @param {any} page @param {string} text */
const search = (page, text) => page.inPage(`(() => { const q = document.querySelector('#loc-pick-q'); q.value = ${JSON.stringify(text)};
  q.dispatchEvent(new Event('input', { bubbles: true })); })()`);

/** Find a place on one screen. @param {any} page @param {any} edge @param {{ tag: string, width: number }} screen */
async function findPlace(page, edge, { tag, width }) {
  await page.open('#stock', `${APP_STARTED} && state.spools.length > 0`);
  await edit(page);
  await edgeClean(edge, ok, `${tag}: window with the search button`, width);
  await page.shot(`place-search-form-${tag.replaceAll(' ', '-')}`);
  await page.inPage("document.querySelector('#modal [data-loc-pick]').click()");
  ok(await page.waitFor("document.querySelector('#loc-pick-dlg[open]')"), `${tag}: the search opens`);
  ok(!(await names(page)).includes('__new'), `${tag}: only places are offered`);
  await search(page, 'cellar');
  ok(await names(page) === 'Cellar|Box', `${tag}: a place is found by the name above it too (${await names(page)})`);
  await page.shot(`place-search-list-${tag.replaceAll(' ', '-')}`);
  await edgeClean(edge, ok, `${tag}: search window`, width);
  await page.inPage("document.querySelector('#loc-pick-list [data-pick-value=\"Box\"]').click()");
  ok(await page.waitFor("!document.querySelector('#loc-pick-dlg') && document.querySelector('#modal [name=location]').value === 'Box'"),
    `${tag}: the place stands in the form`);
}

/** Tap a button with this answer to the question. @param {any} page @param {string} selector @param {boolean} answer @returns {Promise<string>} how often asked, state */
const tap = (page, selector, answer) => page.inPage(`(() => { let asked = 0; window.confirm = () => { asked++; return ${answer}; };
  document.querySelector('${selector}').click(); return asked + (document.querySelector('#modal').open ? ' open' : ' closed'); })()`);

/** Open the window and type like a person: the first touch notes the values. @param {any} page */
async function editAndType(page) {
  await edit(page);
  await page.inPage(`(() => { const f = document.querySelector('#modal [name=color]');
    f.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); f.value = 'Blau'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}

await edgeSession('edge-place-search-', S, call, async (page, edge) => {
  await eachScreen(edge, (screen) => findPlace(page, edge, screen));
  const cross = '#modal .m-head [data-close]';
  await edit(page);
  ok(await tap(page, cross, true) === '0 closed', 'nothing typed: the X closes at once');
  await editAndType(page);
  ok(await tap(page, cross, false) === '1 open', 'typed: the X asks, no keeps the window');
  ok(await tap(page, cross, true) === '1 closed', 'yes closes it');
  await editAndType(page);
  ok(await tap(page, '#modal .m-foot [data-close]', false) === '0 closed', '„Abbrechen“ closes at once');
});
