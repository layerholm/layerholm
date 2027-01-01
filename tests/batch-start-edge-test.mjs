// Click path of batch start and operator view in Edge (headless, 127.0.0.1 only) at 375, 768, 1024 and 1280 px, light and dark: nothing
// is ticked beforehand, only a ticked bed starts, the run is shown; the operator view from the printer sticker link, the steps, the
// roll check with right and wrong code (also as a USB scanner sends it) and the start through the send dialog. Fake Moonraker printers.
// EDGE_SHOTS=<folder> writes pictures. Without Edge: SKIPPED. Run: node tests/batch-start-edge-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { startTwoPrinterApp, waitQueueFit, testGcode, redSpoolOn, printOnce } from './fake-moonraker.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s: S, call, pA, pB } = await startTwoPrinterApp(PW);
const HEIGHT = 900;

/** Every width in light and dark */
const SCREENS = ['light', 'dark'].flatMap((look) => [375, 768, 1024, 1280].map((width) => ({ look, width })));
/** Draw a route on every screen, check it and take a picture. @param {any} page @param {any} edge @param {Record<string, any>} what */
async function screens(page, edge, { route, ready, name, before = async () => {} }) {
  for (const { look, width } of SCREENS) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }] });
    await screenSize(edge, width, HEIGHT);
    ok(await page.open(route, ready), `${width} px ${look}: ${name} drawn`);
    await before(page);
    await page.settled();
    await page.check(`${width} px ${look}`, name, width);
    await page.shot(`${name}-${width}-${look}`);
  }
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
}
/** Open the batch window from the queue. @param {any} page */
async function openDialog(page) {
  await page.waitFor("!!document.querySelector('[data-batch-open]')");
  await page.inPage("document.querySelector('[data-batch-open]').click()");
  ok(await page.waitFor("document.querySelectorAll('[data-batch-printer]').length === 2"), 'window with both printers');
}
/** Press the submit button of the window. @param {any} page */
const submit = (page) => page.inPage("document.querySelector('[name=own_risk]').closest('form').requestSubmit()");
/** Uploads that started a print. */
const starts = () => [A, B].map((f) => f.got.filter((g) => g.print).length).join();

/** The same window from the queue inside the workshop tablet. @param {any} page @param {any} edge */
async function tabletQueue(page, edge) {
  for (const width of [375, 1280]) {
    await screenSize(edge, width, HEIGHT);
    ok(await page.open('#tablet?t=queue', "!!document.querySelector('[data-batch-open]')"), `${width} px: "Mehrere starten" in the tablet`);
    await openDialog(page);
    await page.settled();
    await page.check(`${width} px`, 'tablet-queue-batch', width);
    await page.shot(`tablet-queue-batch-${width}`);
    await page.inPage('formModal.close()');
  }
}
/** What the window says about levelling and copies. @param {any} page */
async function windowTexts(page) {
  const text = await page.inPage("document.querySelector('[data-batch-printer]').closest('form').innerText");
  ok(text.includes('Die App startet mit Nivellierung und ohne Zeitraffer.'), 'levelling and time-lapse are named');
  ok(text.includes('1 von 5 Stück'), `one of five copies (${text})`);
  await page.inPage(`(document.querySelector('[name=bed_${pA.id}]').click(), document.querySelector('[name=own_risk]').click(), true)`);
}

/** Batch start by hand. @param {any} page @param {any} edge */
async function batch(page, edge) {
  await screens(page, edge, { route: '#printer?t=queue', ready: "!!document.querySelector('[data-batch-open]')", name: 'batch-dialog', before: openDialog });
  ok(await page.inPage("![...document.querySelectorAll('[data-batch-printer] input, [name=own_risk]')].some((e) => e.checked)"), 'nothing is ticked beforehand');
  await submit(page);
  await page.settled();
  ok(await page.inPage("!!document.querySelector('[data-batch-printer]')"), 'without a tick the window stays');
  ok(starts() === '0,0', 'and nothing is sent');
  await windowTexts(page);
  await submit(page);
  ok(await waitUntil(() => starts() === '1,0', 30000, 100), `only the ticked printer starts (${starts()})`);
  ok(await page.waitFor("document.querySelector('[data-batch-box]').innerText.includes('ist gestartet')"), 'the page shows the state');
  await screens(page, edge, { route: '#printer?t=queue', ready: "!!document.querySelector('[data-batch-box] .batch-row')", name: 'batch-run' });
}

const READY = "!!document.querySelector('.op-steps')";
/** The result line of the first roll step shows this. @param {any} page @param {string} text */
const verdict = (page, text) => page.waitFor(`document.querySelector('[data-op-result="0"]').innerText.includes('${text}')`);
/** Is the first roll step ticked? @param {any} page */
const ticked = (page) => page.inPage("document.querySelector('[data-op-tick=roll0]').checked");

/** On a phone the name of the printer stands above the buttons of the tablet, on a wide screen below them. @param {any} page @param {any} edge */
async function phoneOrder(page, edge) {
  const above = "document.querySelector('.op-name').getBoundingClientRect().top < document.querySelector('.tab-top').getBoundingClientRect().top";
  for (const [width, phone] of [[375, true], [1280, false]]) {
    await screenSize(edge, width, HEIGHT);
    ok(await page.open(`#tablet?p=${pA.id}`, READY), 'operator view');
    ok(await page.inPage(above) === phone, `${width} px: order of name and buttons`);
  }
}

/** From the printer sticker to the view, drawn at every size, also after a wrong scan. @param {any} page @param {any} edge */
async function operatorScreens(page, edge) {
  ok(await printOnce(A, 'complete', async () => false), 'A printed');
  await screenSize(edge, 375, HEIGHT);
  ok(await page.open(`#printer?t=live&at=device&p=${pA.id}`, READY), 'the printer sticker opens the operator view');
  ok(await page.inPage(`location.hash === '#tablet?p=${pA.id}'`), 'inside the workshop tablet');
  const spool = await page.inPage('operatorNow.data.next.spools[0].spool_id');
  const other = (await call('POST', 'spools', { manufacturer: 'Other', material: 'PETG', color: 'Blau', color_hex: '#0000ff', weight_g: 1000 })).body.id;
  await screens(page, edge, { route: `#tablet?p=${pA.id}`, ready: READY, name: 'operator' });
  await screens(page, edge, { route: `#tablet?p=${pA.id}`, ready: READY, name: 'operator-wrong-roll',
    before: (/** @type {any} */ p) => p.inPage(`operatorScan('http://app/S${other}')`) });
  await phoneOrder(page, edge);
  return { spool, other };
}

/** The roll check as a USB scanner sends it, and the ticks. @param {any} page @param {any} edge @param {{ spool: number, other: number }} rolls */
async function scanning(page, edge, { spool, other }) {
  await screenSize(edge, 375, HEIGHT);
  ok(await page.open(`#tablet?p=${pA.id}`, READY), 'operator view');
  await page.inPage(`usbscanHandle('http://app/S${other}')`);
  ok(await verdict(page, 'Falsche Rolle. Erwartet'), 'USB scanner: the wrong roll is named');
  ok(!(await ticked(page)) && await page.inPage("location.hash.startsWith('#tablet')"), 'not ticked, still here');
  await page.inPage("document.querySelector('[data-op-anyway]').click()");
  ok(await ticked(page), 'going on needs a deliberate tap');
  await page.inPage("document.querySelector('[data-op-tick=roll0]').click()");
  await page.inPage(`usbscanHandle('http://app/S${spool}')`);
  ok(await verdict(page, 'Richtige Rolle'), 'the right roll');
  ok(await ticked(page), 'and its step is ticked');
  ok(await page.open(`#tablet?p=${pA.id}`, READY), 'reload');
  ok(await ticked(page), 'the tick stays after a reload');
  const small = await page.inPage("[...document.querySelectorAll('.op-btn, .op-step label')].filter((e) => e.getBoundingClientRect().height < 48).length");
  ok(small === 0, `every target is at least 48 px high (${small} smaller)`);
}

/** Start from the view, and the two other ways into it. @param {any} page @param {any} edge */
async function startAndLinks(page, edge) {
  const before = starts();
  await page.inPage("document.querySelector('[data-op-start]').click()");
  ok(await page.waitFor("!!document.querySelector('[name=bed_clear]')"), '"Starten" opens the send dialog of the queue');
  ok(starts() === before, 'which still asks before anything is sent');
  await page.shot('operator-start-dialog-375');
  await screenSize(edge, 1280, HEIGHT);
  ok(await page.open('#tablet?t=printer', "!!document.querySelector('.op-btn')"), 'the tablet tiles lead there');
  await page.shot('tablet-printers-1280');
  ok(await page.open(`#printer?t=live&p=${pB.id}`, "[...document.querySelectorAll('a')].some((a) => a.textContent === 'Bediener-Ansicht')"), 'and the printer page');
}

try {
  await setFeatures(call, { queue: true, batch_start: true, operator_view: true, tablet: true, qr: true, usb_scanner: true });
  for (const name of ['Clip', 'Box', 'Hook']) {
    const added = await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', 'application/octet-stream');
    if (name === 'Clip') await call('PUT', `planned/${added.body.ids[0]}`, { qty: 5 });
  }
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  await redSpoolOn(call, pB.id);
  ok(await waitUntil(async () => (await call('GET', 'queue/batch')).body.printers.length === 2, 30000, 300), 'two proposals');
  await edgeSession('edge-batch-', S, call, async (page, edge) => {
    await tabletQueue(page, edge);
    await batch(page, edge);
    await scanning(page, edge, await operatorScreens(page, edge));
    await startAndLinks(page, edge);
  });
} catch (err) {
  ok(false, `error: ${err.message}`);
  await S.stop();
} finally {
  fs.rmSync(S.data, { recursive: true, force: true, maxRetries: 5 });
  A.srv.close();
  B.srv.close();
}
