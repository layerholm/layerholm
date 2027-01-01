// One build plate for two printers, in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: tick it in the plate window,
// choose it at the second printer (it moves), take that back, capture a print, and the window with 40 printers. Fake printers.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';

requireEdge();
const fakes = [await startFakeMoonraker('A'), await startFakeMoonraker('B')];
const S = await startServer({ noPrinter: true });
const call = client(S.H, { strictMode: true });
let page;
/** All plates on the server. */
const plates = () => call('GET', 'plates');
/** The plate of this name. @param {string} name */
const plate = async (name) => (await plates()).find((p) => p.name === name);

/** Create a plate in the window: owner A, ticked for B, lying in A. @param {string} tag @param {number} width @param {any} a @param {any} b */
async function form(tag, width, a, b) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#plates', "!!document.querySelector('#pl-add')"), `${tag}: plate page`);
  await page.inPage("document.querySelector('#pl-add').click()");
  ok(await page.waitFor("!!document.querySelector('#pl-share')"), `${tag}: the list of further printers is there`);
  await page.inPage(`(() => { const m = document.querySelector('#modal'); m.querySelector('[name=name]').value = 'PEI glatt'; m.querySelector('[name=price]').value = '10';
    const o = m.querySelector('[name=printer_id]'); o.value = '${a.id}'; o.dispatchEvent(new Event('change', { bubbles: true }));
    m.querySelector('#pl-share').open = true; m.querySelector('[name=op_${b.id}]').click(); m.querySelector('[name=is_default]').checked = true; })()`);
  ok(await page.inPage(`document.querySelector('#modal [data-share="${a.id}"]').hidden`), `${tag}: the own printer is not offered`);
  ok((await page.inPage("document.querySelector('#pl-share').innerText")).includes('gleichmäßig'), `${tag}: says that the price is shared`);
  await page.check(tag, 'plate window', width);
  await page.shot(`form-${file}`);
  await page.inPage("document.querySelector('#modal form').requestSubmit()");
  ok(await waitUntil(async () => (await plate('PEI glatt'))?.other_printers === `[${b.id}]`), `${tag}: saved for both`);
  ok(await page.waitFor("document.querySelector('#view').innerText.includes('Voron A, Voron B · liegt in Voron A')"), `${tag}: the list names both`);
  await page.shot(`list-${file}`);
}
/** Choose it at B, check the notice, take it back. @param {string} tag @param {number} width @param {any} a @param {any} b */
async function choose(tag, width, a, b) {
  const file = tag.replace(/ /g, '-');
  const pei = await plate('PEI glatt');
  const select = "document.querySelector('#pr-plate')";
  ok(await page.open(`#printer?t=live&p=${b.id}`, `!!${select}`), `${tag}: printer page of B`);
  await page.inPage(`${select}.closest("details").open = true, ${select}.scrollIntoView({ block: "center" })`);
  ok((await page.inPage(`${select}.innerText`)).includes('PEI glatt · liegt in Voron A'), `${tag}: offered at B with where it lies`);
  await page.check(tag, 'printer page', width);
  await page.shot(`printer-${file}`);
  await page.inPage(`(() => { const s = ${select}; s.value = '${pei.id}'; s.dispatchEvent(new Event('change')); })()`);
  ok(await page.waitFor("!!document.querySelector('#toast.show .toast-undo')"), `${tag}: notice with undo`);
  ok((await page.inPage("document.querySelector('#toast').innerText")).includes('In Voron A ist keine Platte mehr gewählt'), `${tag}: says what happened`);
  const moved = await plate('PEI glatt');
  ok(moved.printer_id === b.id && moved.is_default === 1 && moved.other_printers === `[${a.id}]`, `${tag}: moved to B`);
  await page.shot(`moved-${file}`);
  await page.inPage("document.querySelector('#toast .toast-undo').click()");
  ok(await waitUntil(async () => (await plate('PEI glatt')).printer_id === a.id && (await plate('Alt B')).is_default === 1), `${tag}: taken back`);
}
/** A prints and the plate lies there: "no" leaves it, "yes" moves it, afterwards it goes back. @param {any} a @param {any} b */
async function whilePrinting(a, b) {
  const pei = await plate('PEI glatt'), db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  fakes[0].progress = 0.4;
  const running = db.prepare('SELECT 1 FROM printer_jobs WHERE printer_id = ? AND ended_at IS NULL');
  ok(await waitUntil(() => !!running.get(a.id), 60000), 'the app sees the print in A');
  for (const answer of [false, true]) {
    await page.open(`#printer?t=live&p=${b.id}`, "!!document.querySelector('#pr-plate')");
    await page.inPage(`(window.asked = '', window.confirm = (t) => (window.asked = t, ${answer}), true)`);
    await page.inPage(`(() => { const s = document.querySelector('#pr-plate'); s.value = '${pei.id}'; s.dispatchEvent(new Event('change')); })()`);
    ok(await page.waitFor("window.asked.includes('Auf „Voron A“ läuft gerade ein Druck')"), 'printing: the app asks first');
    if (answer) ok(await waitUntil(async () => (await plate('PEI glatt')).printer_id === b.id), 'yes: the plate moves');
    else {
      ok(await page.waitFor(`document.querySelector('#pr-plate').value !== '${pei.id}'`), 'no: the choice jumps back');
      ok((await plate('PEI glatt')).printer_id === a.id, 'no: the plate stays');
    }
  }
  db.close();
}
/** A print for B is prefilled with the plate in B, the shared one says where it lies. @param {string} tag @param {number} width @param {any} b */
async function capture(tag, width, b) {
  ok(await page.open('#prints', "typeof pfPrintForm === 'function'"), `${tag}: prints page`);
  await page.settled();
  await page.inPage("pfPrintForm('save', null)");
  await page.settled();
  ok(await page.waitFor("!!document.querySelector('#pf-printer') && !!document.querySelector('#pf-plate')"), `${tag}: capture window`);
  await page.inPage(`(() => { const s = document.querySelector('#pf-printer'); s.value = '${b.id}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const chosen = await page.inPage("document.querySelector('#pf-plate').selectedOptions[0].textContent");
  ok(chosen === 'Alt B', `${tag}: the plate lying in B is prefilled (${chosen})`);
  ok((await page.inPage("document.querySelector('#pf-plate').innerText")).includes('PEI glatt · liegt in Voron A'), `${tag}: the shared plate can be chosen`);
  await page.inPage("document.querySelector('#pf-plate').scrollIntoView({ block: 'center' })");
  await page.check(tag, 'capture window', width);
  await page.shot(`capture-${tag.replace(/ /g, '-')}`);
}
/** With 40 printers the list scrolls and can be searched. @param {string} tag @param {number} width */
async function many(tag, width) {
  ok(await page.open('#plates', "!!document.querySelector('[data-pl]')"), `${tag}: plate page with many printers`);
  await page.inPage("[...document.querySelectorAll('[data-pl]')].find((x) => x.innerText.includes('PEI glatt')).click()");
  ok(await page.waitFor("!!document.querySelector('#pl-share-q')"), `${tag}: search field`);
  await page.inPage(`(() => { const q = document.querySelector('#pl-share-q'); q.value = 'Drucker 3'; q.dispatchEvent(new Event('input', { bubbles: true }));
    q.scrollIntoView({ block: 'start' }); })()`);
  const shown = await page.inPage("[...document.querySelectorAll('#pl-share [data-share]')].filter((x) => !x.hidden).length");
  ok(shown > 0 && shown < 15, `${tag}: the search narrows the list (${shown})`);
  await page.check(tag, 'plate window with 40 printers', width);
  await page.shot(`many-${tag.replace(/ /g, '-')}`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: 'admin-password-1234' });
  await setFeatures(call, { direct_send: true });
  const a = await addFakePrinter(call, 'Voron A', fakes[0]), b = await addFakePrinter(call, 'Voron B', fakes[1]);
  await call('POST', 'plates', { name: 'Alt B', printer_id: b.id, is_default: true });
  await waitUntil(async () => (await call('GET', `printer/live?id=${b.id}`)).enabled, 20000, 500);
  await edgeSession('edge-plates-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => {
      const old = await plate('PEI glatt');
      if (old) await call('DELETE', `plates/${old.id}`);
      await form(tag, width, a, b);
      await choose(tag, width, a, b);
      await capture(tag, width, b);
    });
    await whilePrinting(a, b);
    for (let i = 3; i <= 40; i++) await call('POST', 'printers', { name: `Drucker ${i}`, active: true });
    await eachScreen(edge, async ({ tag, width }) => many(tag, width));
  });
} catch (e) { ok(false, e.stack); await S.stop(); } finally { for (const f of fakes) f.srv.close(); }
