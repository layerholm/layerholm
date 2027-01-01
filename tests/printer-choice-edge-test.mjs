// Several printers in the pages (headless Edge, skipped without it): recording by hand offers the printer used last and takes its rates in
// preview and saved print, the printer of a recorded print can be changed, spool lists name printer and place. Phone and PC, light and dark.
// Stand-ins only.
import { client, ok, startServer } from './helpers.mjs';
import { edgeSession, requireEdge, OPEN_ANALYSIS } from './edge-page.mjs';

requireEdge();

const server = await startServer();
const call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'printer-choice-edge-1' });
await call('PUT', 'settings', { power_price: 0.3, consumables_default_per_h: 0, failure_markup_pct: 0 });
const first = (await call('GET', 'printers')).body[0];
await call('PUT', `printers/${first.id}`, { name: 'Alter Drucker', price: 0, lifetime_hours: 3000, power_w: 100, active: true });
const second = (await call('POST', 'printers', { name: 'Neuer Drucker', price: 600, lifetime_hours: 3000, power_w: 200, active: true })).body;
const holder = (await call('POST', 'ams_units', { name: 'Spule am Drucker', type: 'Extern', slots: 1, printer_id: second.id })).body;
const spool = (await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, status: 'new' })).body;
await call('POST', 'ams/load', { unit_id: holder.id, slot: 1, spool_id: spool.id });
await call('POST', 'prints', { name: 'Zuletzt', printer_id: second.id, duration_s: 600, items: [{ spool_id: spool.id, grams: 5 }] });

const FORM = "document.querySelector('#pf-printer') && document.querySelector('#pf-cost table')";
const costText = "document.querySelector('#pf-cost').innerText";

/** The form on one width and colour scheme: printer choice, spool list, preview, overview. @returns {Promise<void>} */
async function checkRecording(page, edge, width, scheme) {
  const tag = `${width} ${scheme}`;
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await page.open('#printer?t=record', "!!document.querySelector('#pf-manual')");
  await page.inPage("document.querySelector('#pf-manual').click()");
  ok(await page.waitFor(FORM), `${tag}: form with printer choice`);
  ok(await page.inPage(`document.querySelector('#pf-printer').value === '${second.id}'`), `${tag}: the printer used last is preselected`);
  const label = await page.inPage(`document.querySelector('#pf-items option[value="${spool.id}"]').textContent`);
  ok(label === 'Acme PLA Rot · Rolle 1 · Neuer Drucker · Spule am Drucker · 995 g', `${tag}: spool list names number, printer, place and rest (${label})`);
  await page.inPage("document.querySelector('#pf-h').value = '1'; document.querySelector('#pf-h').dispatchEvent(new Event('input'))");
  ok(await page.waitFor(`${costText}.includes('1 h × 0,20')`), `${tag}: preview with the rates of the new printer`);
  await page.inPage(`const s = document.querySelector('#pf-printer'); s.value = '${first.id}'; s.dispatchEvent(new Event('change'))`);
  ok(await page.waitFor(`${costText}.includes('1 h × 0,00') && ${costText}.includes('100 W')`), `${tag}: another printer, other rates`);
  await page.shot(`form-${width}-${scheme}`);
  await page.check(tag, 'record form', width);
  await page.inPage(OPEN_ANALYSIS);
  await page.inPage("location.hash = '#analysis'");
  ok(await page.waitFor("document.querySelector('#view').innerText.includes('Neuer Drucker: Anteil Druckerpreis')"), `${tag}: overview names the rates of each printer`);
  await page.shot(`analysis-${width}-${scheme}`);
  await page.check(tag, 'overview', width);
}

/** Record by hand on the other printer and save. @returns {Promise<any>} the saved print */
async function saveByHand(page) {
  await page.open('#printer?t=record', "!!document.querySelector('#pf-manual')");
  await page.inPage("document.querySelector('#pf-manual').click()");
  await page.waitFor(FORM);
  await page.inPage(`const s = document.querySelector('#pf-printer'); s.value = '${first.id}'; s.dispatchEvent(new Event('change'));
    document.querySelector('#pf-name').value = 'Von Hand'; document.querySelector('#pf-items select').value = '${spool.id}';
    document.querySelector('#pf-items select').dispatchEvent(new Event('change'))`);
  await page.inPage("const g = document.querySelector('#pf-items [data-k=grams]'); g.value = '10'; g.dispatchEvent(new Event('input'))");
  await page.inPage("document.querySelector('#pf-save').click()");
  ok(await page.waitFor("document.querySelector('[data-pid]') && !document.querySelector('#pf-save')"), 'saved');
  const saved = (await call('GET', 'prints?limit=1')).body[0];
  ok(saved.name === 'Von Hand' && saved.printer_id === first.id, `saved on the chosen printer (${saved.name}, ${saved.printer_id})`);
  return saved;
}

/** Change the printer of the saved print in its window. @returns {Promise<void>} */
async function changeAfterwards(page, saved) {
  await page.inPage(`document.querySelector('[data-pid="${saved.id}"]').click()`);
  ok(await page.waitFor("document.querySelector('#modal select[name=printer_id]')"), 'print window with printer choice');
  await page.shot('dialog-1280');
  await page.inPage(`const p = document.querySelector('#modal select[name=printer_id]'); p.value = '${second.id}'; p.dispatchEvent(new Event('change'));
    document.querySelector('#modal form').requestSubmit()`);
  ok(await page.waitFor("!document.querySelector('#modal').open"), 'window closed');
  ok((await call('GET', `prints?id=${saved.id}`)).body[0].printer_id === second.id, 'the other printer is stored');
}

await edgeSession('edge-choice-', server, call, async (page, edge) => {
  for (const [width, scheme] of [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']]) await checkRecording(page, edge, width, scheme);
  await changeAfterwards(page, await saveByHand(page));
});
