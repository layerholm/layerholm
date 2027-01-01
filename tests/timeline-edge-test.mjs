// Feature "printer_timeline" in the real app with two fake printers, in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark:
// the running print and the planned entries per printer, no sideways scroll of the page, a tap (mouse or keyboard) opens the card of the entry,
// the picture follows the live data, a printer that goes away shows its last state. Switched off (the default) there is nothing.
// EDGE_SHOTS=<folder> writes the pictures. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startTwoPrinterApp, waitQueueFit, testGcode } from './fake-moonraker.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s: S, call, pA, pB } = await startTwoPrinterApp(PW);
/** The timeline as the server gives it. @returns {Promise<any>} */
const view = async () => (await call('GET', 'queue/timeline')).body;
/** Line of one printer. @returns {Promise<any>} */
const lane = async (id) => (await view()).printers.find((p) => p.id === id);
/** Put a file into the queue (with `project` as part of it). @returns {Promise<number>} */
const queue = async (name, project = '') => (await call('POST', `planned/upload?name=${name}.gcode&project_id=${project}`, testGcode(0.4), 'a',
  'application/octet-stream')).body.ids[0];

/** @typedef {{ holder: number, clip: number, box: number }} Entries the three entries of the queue */
/** The plan: the first entry runs on A, the others are planned once, the date comes from the project. @param {Entries} entries */
async function planShown({ holder, clip, box }) {
  A.progress = 0.4;
  ok(await waitUntil(async () => (await lane(pA.id)).running?.entry_id === holder, 30000, 300), 'the print of A is the first entry, with its remaining time');
  const running = (await lane(pA.id)).running;
  ok(Date.parse(running.end) > Date.now() && running.percent === 40, `end from the printer (${running.end}, ${running.percent} %)`);
  const planned = (await view()).printers.flatMap((p) => p.items.map((i) => i.entry_id)).sort();
  ok(planned.join() === [clip, box].sort().join(), `the other two are planned once (${planned})`);
  const fit = (await call('GET', 'queue/fit')).body;
  ok(fit.every((r) => r.plan.length === (r.id === holder ? 0 : 1)), 'the same plan as in the queue');
  const due = (await view()).printers.flatMap((p) => p.items).find((i) => i.entry_id === box).due;
  ok(due?.date === '2020-01-01' && due.word === 'Fertig bis' && due.state === 'late', `the date of the project (${JSON.stringify(due)})`);
}
/** Drawn on every screen, no sideways scroll. @param {any} page @param {any} edge */
async function drawnEverywhere(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('.tl-card .tl-seg')"), `${tag}: timeline drawn`);
    const text = await page.inPage("document.querySelector('.tl-card').innerText");
    ok(/Voron A[\s\S]*▶\sHolder[\s\S]*vorgeschlagen/.test(text) && text.includes('Voron B'), `${tag}: a line per printer (${text.slice(0, 300)})`);
    await page.check(tag, 'queue with timeline', width);
    await page.shot(`timeline-${tag.replace(/ /g, '-')}`);
  });
}
/** A tap or the keyboard opens the entry, nothing else can be done. @param {any} page @param {Entries} entries */
async function tapsOpen(page, { clip, box }) {
  /** Id of the entry whose card has the focus. @returns {Promise<number>} */
  const focused = () => page.inPage("Number(document.activeElement?.dataset.qitem || 0)");
  await page.inPage(`document.querySelector('.tl-seg[data-tl-open="${box}"]').click()`);
  ok(await focused() === box, 'a tap on a bar opens the entry');
  await page.inPage(`document.querySelector('button.tl-line[data-tl-open="${clip}"]').click()`);
  ok(await focused() === clip, 'a tap on a line opens the entry');
  ok(await page.inPage(`document.querySelector('button.tl-line').tabIndex === 0 && !document.querySelector('.tl-card .tl-seg[tabindex]')
    && !!document.querySelector('.tl-scroll[tabindex="0"][aria-label]')`), 'keyboard: the lines and the scroll area, not the bars');
  ok(await page.inPage("!document.querySelector('.tl-card button:not([data-tl-open]), .tl-card input, .tl-card [draggable]')"), 'only showing: nothing starts or moves');
}
/** The open page follows the printer; a printer that goes away shows its last state. @param {any} page */
async function followsLive(page) {
  await page.inPage(`document.querySelector('[data-fold="timeline"] > summary').click()`); // the plan as list stands behind its folding bar
  A.progress = 0.9;
  ok(await waitUntil(() => page.inPage("document.querySelector('.tl-card').innerText.includes('90 %')"), 60000, 500), 'the open page follows the live data');
  A.srv.close(); A.srv.closeAllConnections();
  ok(await waitUntil(async () => !!(await lane(pA.id)).offline, 90000, 1000), 'A is gone');
  const gone = await lane(pA.id);
  ok(gone.offline.seen && gone.free_at === null && !gone.running && !gone.items.length, `last state with its age, no plan on it (${JSON.stringify(gone)})`);
  ok((await lane(pB.id)).items.length > 0, 'the entries moved to B');
  ok(await waitUntil(() => page.inPage("document.querySelector('.tl-card').innerText.includes('Letzter Stand vor')"), 60000, 500), 'and the page says so');
  await page.shot('timeline-offline');
}
/** Who sees it, and what it needs. */
async function viewerAndNeeds() {
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  const viewer = client(S.H);
  await viewer('POST', 'auth/login', { name: 'viewer', password: PW });
  ok((await viewer('GET', 'queue/timeline')).body.enabled === true, '"view only" may see it');
  await setFeatures(call, { queue_schedule: false });
  ok((await view()).enabled === false, 'without the schedule it is off');
}

try {
  await setFeatures(call, { queue: true, queue_order: true, delivery_date: true });
  const project = (await call('POST', 'projects', { name: 'Regal', due_date: '2020-01-01' })).body.id;
  const holder = await queue('Holder'), clip = await queue('Clip'), box = await queue('Box', project);
  await waitQueueFit(call, 2);
  ok((await view()).enabled === false, 'off by default');
  await edgeSession('edge-timeline-', S, call, async (page, edge) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('.q-printers')"), 'queue drawn');
    ok(!(await page.inPage("!!document.querySelector('.tl-card')")), 'off: no timeline on the page');

    await setFeatures(call, { printer_timeline: true });
    await planShown({ holder, clip, box });
    await drawnEverywhere(page, edge);
    await tapsOpen(page, { clip, box });
    await followsLive(page);
    await viewerAndNeeds();
  });
} catch (err) {
  ok(false, `error: ${err.message}`);
  await S.stop();
} finally { A.srv.close(); B.srv.close(); }
