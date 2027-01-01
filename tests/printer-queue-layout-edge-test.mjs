// The calm printer page and queue in Edge (headless, 127.0.0.1 only), at 375 and 1280 px: the time left stands above the drawing, rare things
// sit in folding bars, an entry of the queue shows two buttons with the recommended printer as the only send button, and what is folded is one
// tap away and stays open while the page draws itself again. Fake printers, nothing real is started. Without Edge: SKIPPED.
// Run: node tests/printer-queue-layout-edge-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { startTwoPrinterApp, waitQueueFit, redSpoolOn, testGcode } from './fake-moonraker.mjs';

requireEdge();
const { A, B, s: S, call, pA, pB } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
const QUEUE = '#printer?t=queue', LIVE = `#printer?t=live&p=${pA.id}`;

/** Is the element of a selector on the screen (not in a closed fold)? @param {any} page @param {string} selector @returns {Promise<boolean>} */
const seen = (page, selector) => page.inPage(`(() => { const e = document.querySelector('${selector}'); return !!e && e.checkVisibility(); })()`);
/** Top edge of an element. @param {any} page @param {string} selector @returns {Promise<number>} */
const top = (page, selector) => page.inPage(`document.querySelector('${selector}').getBoundingClientRect().top`);
/** Click like a person: only what can be seen. @param {any} page @param {string} selector */
async function tap(page, selector) {
  ok(await seen(page, selector), `tap target is visible: ${selector}`);
  await page.inPage(`document.querySelector('${selector}').click()`);
  await page.settled();
}

/** The queue: upload first, two buttons per entry, the other printer behind the bar. @param {any} page @param {string} tag @param {number} width */
async function queuePage(page, tag, width) {
  await page.open(QUEUE, "!!document.querySelector('.q-card [data-qsend]') && !!document.querySelector('.tl-card')");
  const card = JSON.parse(await page.inPage(`JSON.stringify((() => { const c = document.querySelector('.q-card');
    const shown = [...c.querySelectorAll('button')].filter((b) => b.checkVisibility());
    return { buttons: shown.map((b) => b.textContent.trim()), heights: shown.map((b) => b.offsetHeight),
      time: c.querySelector('.q-time').getClientRects().length, send: [...c.querySelectorAll('[data-qsend]')].filter((b) => b.checkVisibility()).length }; })())`));
  ok(card.buttons.length === 2 && /^An Voron . senden$/.test(card.buttons[0]) && card.buttons[1] === '✓ Gedruckt', `${tag}: two buttons (${card.buttons})`);
  ok(card.send === 1, `${tag}: only the recommended printer has a send button (${card.send})`);
  ok(width > 700 || card.heights.every((h) => h >= 44), `${tag}: 44 px to tap (${card.heights})`);
  ok(card.time === 1, `${tag}: the print time is one line`);
  ok(await top(page, '.q-upload') < await top(page, '.q-card') && await top(page, '.q-card') < await top(page, '.tl-card'), `${tag}: upload, entries, timeline`);
  ok((await page.inPage("document.querySelector('[data-qdue]').closest('.q-card').querySelector('[data-qdue]').textContent")) !== null, `${tag}: slot for the date`);
  await page.check(tag, 'queue', width);
  await page.shot(`layout-queue-${width}`);
}

/** Behind the bar: the other printer can be chosen, the dialog asks as before, the bar stays open after a change. @param {any} page */
async function queueFold(page) {
  await page.open(QUEUE, "!!document.querySelector('.q-card [data-qsend]')");
  const main = await page.inPage("Number(document.querySelector('.q-main [data-qsend]').dataset.p)"), other = main === pA.id ? pB : pA;
  const button = `.q-card .q-printers [data-qsend][data-p="${other.id}"]`;
  ok(!(await seen(page, button)), 'the other printer is folded away');
  await tap(page, '.q-card > .sub-fold > summary');
  await tap(page, button);
  ok(await page.waitFor("!!document.querySelector('#modal [name=bed_clear]')"), 'the send dialog of the other printer opens');
  ok(await page.inPage("!document.querySelector('#modal [name=bed_clear]').checked && !document.querySelector('#modal [name=own_risk]').checked"),
    'nothing is confirmed beforehand');
  await page.inPage('formModal.close()');
  const second = await page.inPage("document.querySelectorAll('.q-card')[1].dataset.qitem");
  await page.inPage(`(() => { const s = document.querySelector('.q-card [data-qprio]'); s.value = '2'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok(await page.waitFor("!!document.querySelector('.q-head .q-prio-2')"), 'the priority shows on the card');
  ok(await page.inPage("document.querySelector('.q-card > .sub-fold').open"), 'the bar stays open after the redraw');
  ok(await page.inPage(`document.querySelectorAll('.q-card')[1].dataset.qitem`) === second, 'the other entry stays second');
}

/** A date that cannot be kept stands on the card; the list under the bars is one tap away. @param {any} page */
async function datesAndPlan(page) {
  await page.open(QUEUE, "!!document.querySelector('.tl-card') && !!document.querySelector('[data-qdue] .warn-txt')");
  ok(await seen(page, '[data-qdue] .warn-txt'), 'the late date is visible on the card');
  ok((await page.inPage("document.querySelector('[data-qdue] .warn-txt').textContent")).includes('Der Termin passt nicht mehr'), 'and says so');
  ok(!(await seen(page, '.tl-line')), 'the plan as list is folded');
  await tap(page, '.tl-card [data-fold="timeline"] > summary');
  ok(await seen(page, '.tl-line'), 'one tap shows it');
}

/** The printer page: time left above the drawing, the rare actions behind „Verwalten“, nozzles and plate behind their bar. */
async function printerPage(page, tag, width) {
  await page.open(LIVE, "!!document.querySelector('.pr-live .lv-gfx') && !!document.querySelector('[data-fold=\"printer-manage\"]')");
  ok(await seen(page, '.pr-left b'), `${tag}: the time left is shown`);
  if (width < 700) ok(await top(page, '.pr-left') < await top(page, '.pr-live .lv-gfx'), `${tag}: time left above the drawing`);
  if (width < 700) ok(await page.inPage("document.querySelector('.pr-live .lv-gfx > svg').clientHeight") <= 200, `${tag}: small drawing`);
  ok(await page.inPage("(() => { const due = document.querySelector('.pr-due'); return !!due && due.checkVisibility() && due.getAttribute('href') === '#maintenance'; })()"),
    `${tag}: the due maintenance is one visible line`);
  ok(await top(page, '.pr-bar') < await top(page, '.pr-due'), `${tag}: below the bar`);
  ok(!(await seen(page, '#pr-plate')) && !(await seen(page, '[data-psticker]')) && !(await seen(page, '[data-plock-on]')), `${tag}: rare things folded`);
  await tap(page, '[data-fold="printer-manage"] > summary');
  ok(await seen(page, '[data-psticker]') && await seen(page, '[data-plock-on]') && await seen(page, '[data-pnote-edit]'), `${tag}: one tap shows them`);
  await tap(page, '[data-pnote-edit]');
  ok(await page.waitFor("!!document.querySelector('#modal textarea[name=text]')"), `${tag}: the slip dialog opens`);
  await page.inPage('formModal.close()');
  await tap(page, '[data-fold="printer-tools"] > summary');
  ok(await seen(page, '#pr-plate'), `${tag}: the build plate is there`);
  await page.inPage('document.querySelector(\'[data-fold="printer-tools"] > summary\').focus(); window.oldBar = document.querySelector(".pr-bar")');
  ok(await page.waitFor('!window.oldBar.isConnected', 30000), `${tag}: the live box draws itself again`);
  ok(await page.inPage("document.querySelector('[data-fold=\"printer-tools\"]').open && !!document.activeElement.closest('[data-fold=\"printer-tools\"]')"),
    `${tag}: the bar stays open and keeps the keyboard`);
  ok(await seen(page, '.pr-due'), `${tag}: the maintenance line is still there`);
  await page.check(tag, 'printer page', width);
  await page.shot(`layout-printer-${width}`);
}

try {
  await setFeatures(call, { queue: true, queue_order: true, queue_schedule: true, printer_timeline: true, delivery_date: true, printer_lock: true,
    printer_memo: true, qr: true, maintenance: true });
  const project = (await call('POST', 'projects', { name: 'Regal', due_date: '2020-01-01' })).body.id;
  await call('POST', `planned/upload?name=Holder.gcode&project_id=${project}`, testGcode(0.4), 'a', 'application/octet-stream');
  await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream');
  const task = (await call('POST', 'maintenance', { printer_id: pA.id, title: 'Riemen prüfen', every_days: 1 })).body;
  await call('POST', `maintenance/${task.id}/done`, { date: '2020-01-01' });
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  await redSpoolOn(call, pB.id);
  /** The fit of the first entry. @param {(p: any) => boolean} test @param {(list: any[], f: (p: any) => boolean) => boolean} how */
  const fit = (how, test) => waitUntil(async () => how((await call('GET', 'queue/fit')).body[0].printers, test), 30000, 300);
  ok(await fit((list, f) => list.every(f), (p) => p.fits), 'both printers are free and have the filament');
  await edgeSession('edge-layout-', S, call, async (page, edge) => {
    await screenSize(edge, 375, 812);
    await datesAndPlan(page);
    await queueFold(page);
    A.progress = 0.4;
    ok(await fit((list, f) => list.some(f), (p) => p.running), 'one printer prints now');
    for (const width of [375, 1280]) {
      await screenSize(edge, width, 812);
      await page.open('#glance', 'true');
      await page.inPage('sessionStorage.clear()');
      await queuePage(page, `${width} px`, width);
      await printerPage(page, `${width} px`, width);
    }
    ok(A.got.length === 0 && B.got.length === 0, 'nothing was sent');
  });
} catch (err) {
  ok(false, `error: ${err.stack}`);
  await S.stop();
} finally { for (const fake of [A, B]) fake.srv.close(); }
