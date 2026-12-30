// What a printer shows around a start, in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark:
// the question about the build plate in the send dialog with "don't ask again". Fake printers, no network. Without Edge: SKIPPED.
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startFakeMoonraker, addFakePrinter, waitQueueFit } from './fake-moonraker.mjs';
import { zipBuild } from './zip-build.mjs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

requireEdge();
const fakes = [await startFakeMoonraker('A')];
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page;
const QUEUE = '#printer?t=queue';
const SLICE = '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" color="#FF0000" used_g="4"/></plate></config>';
const FILE = zipBuild([['Metadata/slice_info.config', SLICE], ['Metadata/plate_1.json', '{"bed_type":"textured_plate"}']]);

/** Open the send dialog of the entry for the printer, as the button does. @param {number} id @param {number} pid */
async function openDialog(id, pid) {
  ok(await page.open(QUEUE, "typeof queueSendDialog === 'function' && !!document.querySelector('.q-printers')"), 'queue page stands');
  const item = `{ id: ${id}, file: 'Clip.gcode.3mf', duration_s: 60, filaments: [] }`;
  await page.inPage(`queueSendDialog(${item}, { id: ${pid}, name: 'Voron A', missing: [], iface: 'moonraker', nozzle: { ok: true } })`);
  ok(await page.waitFor("!!document.querySelector('#modal [name=bed_clear]')"), 'send dialog stands');
}
/** Question, submit without the tick, tick. @param {string} tag @param {number} width @param {number} id @param {number} pid */
async function plateQuestion(tag, width, id, pid) {
  await openDialog(id, pid);
  const text = await page.inPage("document.querySelector('#snote-bed').innerText");
  ok(text.includes('für die Textured PEI Plate gemacht. Liegt die drauf?') && text.includes('Smooth PEI'), `${tag}: question and entered plate (${text})`);
  await page.check(tag, 'question about the plate', width);
  await page.shot(`plate-${tag.replace(/ /g, '-')}`);
  await page.inPage("['bed_clear', 'own_risk'].forEach((n) => { document.querySelector(`#modal [name=${n}]`).checked = true; });"
    + "document.querySelector('#modal form').requestSubmit()");
  ok(await page.waitFor("document.body.innerText.includes('Bestätige, dass die passende Druckplatte drauf liegt')"), `${tag}: no send without the answer`);
}
/** Due maintenance below the printer card, on the tablet tile and in the dashboard. @param {string} tag @param {number} width @param {number} pid */
async function maintenanceHint(tag, width, pid) {
  const file = tag.replace(/ /g, '-');
  for (const [route, what] of [[`#printer?t=live&p=${pid}`, 'printer page'], ['#tablet', 'workshop tablet'], ['#glance', 'dashboard']]) {
    ok(await page.open(route, "document.body.innerText.includes('Wartung fällig: Riemen prüfen')"), `${tag}: ${what} names the due task`);
    await page.check(tag, what, width);
    await page.shot(`${what.replace(/ /g, '-')}-${file}`);
  }
}
/**
 * Write a slip on the printer page, see it on tile, dashboard and in the dialog, tick it off there.
 * @param {string} tag
 * @param {number} width
 * @param {number} pid printer
 * @param {number} id queue entry
 */
async function slip(tag, width, pid, id) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open(`#printer?t=live&p=${pid}`, `!!document.querySelector('[data-pnote-edit="${pid}"]')`), `${tag}: button for the slip`);
  await page.inPage(`document.querySelector('[data-pnote-edit="${pid}"]').click()`);
  await page.waitFor("!!document.querySelector('#modal [name=text]')");
  await page.inPage("document.querySelector('#modal [name=text]').value = 'Linke Düse tauschen'; document.querySelector('#modal form').requestSubmit()");
  ok(await page.waitFor("document.querySelector('.pnote-memo')?.innerText.includes('Linke Düse tauschen')"), `${tag}: slip on the printer page`);
  ok((await page.inPage("document.querySelector('.pnote-memo').innerText")).includes('inhaber'), `${tag}: with the name`);
  await page.check(tag, 'printer page with slip', width);
  await page.shot(`slip-printer-${file}`);
  ok(await page.open('#tablet', "document.querySelector('.tab-ptile .pnote-memo')?.innerText.includes('Linke Düse')"), `${tag}: slip on the tablet tile`);
  await page.check(tag, 'tablet with slip', width);
  ok(await page.open('#glance', "document.body.innerText.includes('Linke Düse tauschen')"), `${tag}: slip in the dashboard`);
  await openDialog(id, pid);
  ok(await page.inPage("document.querySelector('#modal .pnote-memo').innerText.includes('Linke Düse tauschen')"), `${tag}: slip before the start`);
  await page.shot(`slip-dialog-${file}`);
  await page.inPage(`document.querySelector('#modal [data-pnote-done="${pid}"]').click()`);
  ok(await page.waitFor("!document.querySelector('#modal .pnote-memo')"), `${tag}: ticked off in the dialog`);
  ok(await waitUntil(async () => (await call('GET', 'printer/list')).find((p) => p.id === pid).memo === null), `${tag}: and on the server`);
}
/**
 * A found and a new address on the printer page, both answered with a tap (stand-in values in the database, no search).
 * @param {string} tag
 * @param {number} width
 * @param {number} pid printer
 */
async function newAddress(tag, width, pid) {
  const file = tag.replace(/ /g, '-');
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { db.prepare("UPDATE printers SET ip_found = '192.168.1.60', ip_found_why = 'unproven' WHERE id = ?").run(pid); } finally { db.close(); }
  ok(await page.open(`#printer?t=live&p=${pid}`, "!!document.querySelector('.pnote-moved')"), `${tag}: the found address is offered`);
  ok((await page.inPage("document.querySelector('.pnote-moved').innerText")).includes('übernehmen?'), `${tag}: with a question`);
  await page.check(tag, 'printer page with found address', width);
  await page.shot(`moved-${file}`);
  await page.inPage("document.querySelector('.pnote-moved [data-action=ignore]').click()");
  ok(await page.waitFor("!document.querySelector('.pnote-moved')"), `${tag}: "no" takes it away`);
}
/**
 * The sticker window on the printer page, and the sticker's address leading back to this printer.
 * @param {string} tag
 * @param {number} width
 * @param {number} pid printer
 */
async function sticker(tag, width, pid) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open(`#printer?t=live&p=${pid}`, `!!document.querySelector('[data-psticker="${pid}"]')`), `${tag}: button for the sticker`);
  await page.inPage(`document.querySelector('[data-psticker="${pid}"]').click()`);
  ok(await page.waitFor("document.querySelector('#psticker-img')?.naturalWidth > 0"), `${tag}: the sticker is drawn`);
  ok((await page.inPage("document.querySelector('#modal').innerText")).toUpperCase().includes(`/G${pid}`), `${tag}: with its address`);
  await page.check(tag, 'sticker window', width);
  await page.shot(`sticker-${file}`);
  ok(await page.open('#stock', '!location.hash.includes("printer")'), `${tag}: away from the printer`);
  await page.inPage(`formModal.close(); scanOpenScanned(location.origin + '/G${pid}')`);
  ok(await page.waitFor(`!!document.querySelector('[data-psticker="${pid}"]')`), `${tag}: scanning the code in the app opens the printer`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: 'admin-password-1234' });
  await setFeatures(call, { direct_send: true, queue: true, maintenance: true, overview: true, tablet: true });
  const printer = await addFakePrinter(call, 'Voron A', fakes[0]);
  await call('POST', 'plates', { name: 'Bambu Smooth PEI Plate', type: 'PEI, glatt', printer_id: printer.id, is_default: true });
  const entry = (await call('POST', 'planned/upload?name=Clip.gcode.3mf', FILE, 'a', 'application/octet-stream')).ids[0];
  await waitQueueFit(call, 1);
  const task = await call('POST', 'maintenance', { printer_id: printer.id, title: 'Riemen prüfen', every_days: 90 });
  await call('POST', `maintenance/${task.id}/done`, { date: '2020-01-01' });
  await setFeatures(call, { printer_relocate: true, nfc: true });
  await edgeSession('edge-notes-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => {
      await plateQuestion(tag, width, entry, printer.id);
      await maintenanceHint(tag, width, printer.id);
      await slip(tag, width, printer.id, entry);
      await newAddress(tag, width, printer.id);
      await sticker(tag, width, printer.id);
    });
    await openDialog(entry, printer.id);
    ok(await page.inPage("document.querySelector('#modal .pnote-due').innerText.includes('Du kannst trotzdem starten.')"), 'the dialog names it and blocks nothing');
    await openDialog(entry, printer.id);
    await page.inPage("document.querySelector('#snote-bed-off').click()");
    ok(await page.waitFor("!document.querySelector('#snote-bed')"), '"don\'t ask again" removes the question');
    ok(await waitUntil(async () => (await call('GET', 'settings')).ui.features.plate_question === false), 'and switches the function off');
    await openDialog(entry, printer.id);
    ok(await page.inPage("!document.querySelector('#snote-bed')"), 'function off: no question');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
} finally { fakes.forEach((f) => f.srv.close()); }
