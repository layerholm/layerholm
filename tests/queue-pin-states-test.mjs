// What happens to a fixed queue entry (POST planned/<id>/pin) when its printer is switched off, switched on again or no longer exists,
// with several copies in one entry and with a reprint. The person always sees why nothing is planned and can release it.
// Two fake Moonraker printers, no network. Run: node tests/queue-pin-states-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, addFakePrinter, redSpoolOn, printOnce, startFakeMoonraker, pinCalls } from './fake-moonraker.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);
const { row, pin: fix } = pinCalls(call);
/** Why the timeline leaves the entry out @returns {Promise<string|undefined>} */
const reason = async (id) => (await call('GET', 'queue/timeline')).body.unplanned.find((u) => u.entry_id === id)?.reason;
/** Fix or release an entry, whatever the warnings say */
const pin = (id, printer) => fix(id, printer, true);
/** What "next print" shows for printer A @returns {Promise<any>} */
const proposalA = async () => (await call('GET', 'queue/next')).body.printers.find((e) => e.printer_id === pA.id);

/** Nothing is planned for the entry, and both places say why. */
async function leftOut(id, step, why) {
  const q = await row(id);
  ok(q.pinned?.id === pB.id && q.plan.length === 0 && !q.best, `${step}: still fixed, not planned, nothing recommended (${JSON.stringify([q.pinned, q.plan, q.best])})`);
  ok(await reason(id) === why, `${step}: the timeline says why (${await reason(id)})`);
}

/** A has finished a print: it is offered nothing that is fixed elsewhere, and says so. */
async function notForA(id, step) {
  const next = await proposalA();
  ok(!next.suggestion && next.none === 'Alle Einträge sind anderen Druckern zugeordnet', `${step}: next print on A (${JSON.stringify(next)})`);
}

/** Switch printer B off or on. @param {boolean} active */
const switchB = (active) => call('PUT', `printers/${pB.id}`, { active });
/** Wait until the entry is planned on B. */
async function backOnB(id, step) {
  ok(await waitUntil(async () => (await row(id)).plan[0]?.printer_id === pB.id, 30000, 300), `${step}: planned on B again`);
}

/** Switched off and on again keeps the choice; while it is off, one tap releases it. */
async function switchedOff(id) {
  await switchB(false);
  await leftOut(id, 'switched off', 'Zugeordnet zu Voron B, der ist gerade nicht verfügbar');
  ok((await row(id)).pinned.active === false, 'switched off: the card knows');
  await notForA(id, 'switched off');
  ok((await pin(id, pB.id)).status === 400, 'switched off: nothing can be newly fixed to it');
  await switchB(true);
  await backOnB(id, 'switched on');
  await switchB(false);
  ok((await pin(id, null)).body.ok && (await proposalA()).suggestion?.id === id, 'switched off: release works, then A gets it');
  await switchB(true);
  ok(await waitUntil(async () => (await row(id)).printers.some((p) => p.id === pB.id && p.connected), 30000, 300), 'B is back');
  await pin(id, pB.id);
}

/** Several copies: all of them on the fixed printer. */
async function copies(id) {
  await call('PUT', `planned/${id}`, { qty: 3 });
  await pin(id, pB.id);
  const q = await row(id);
  ok(q.plan.length === 3 && q.plan.every((p) => p.printer_id === pB.id), `three copies, all on B (${JSON.stringify(q.plan.map((p) => p.printer_id))})`);
  await call('PUT', `planned/${id}`, { qty: 1 });
}

/**
 * Printers cannot be deleted in the app, only switched off; undoing an import or removing the demo data are the exceptions. Simulated in the
 * database: the entry stays fixed, is not planned, and a new printer does not take over its number.
 */
async function printerGone(id) {
  const refused = await call('DELETE', `printers/${pB.id}`);
  ok(refused.status === 400 && /nur deaktiviert/.test(refused.body.error), `a printer cannot be deleted (${refused.text})`);
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare('DELETE FROM printers WHERE id = ?').run(pB.id);
  db.close();
  const C = await startFakeMoonraker('C');
  const pC = await addFakePrinter(call, 'Voron C', C);
  ok(pC.id > pB.id, `the number is not given out again (${pC.id} after ${pB.id})`);
  await leftOut(id, 'gone', 'Der zugeordnete Drucker ist gelöscht');
  ok((await row(id)).pinned.gone === true, 'gone: the card knows');
  await notForA(id, 'gone');
  ok((await pin(id, null)).body.ok && (await row(id)).pinned === null, 'released');
  C.srv.close();
}

/** A reprint of a fixed entry stays fixed. */
async function reprint(id) {
  await pin(id, pB.id);
  const q = await row(id);
  await call('PUT', `planned/${id}`, { done: true });
  const printed = await call('POST', 'prints', { name: q.name, date: new Date().toISOString().slice(0, 10), items: [], result: 'failed' });
  const again = await call('POST', `reprints/${printed.body.id}`, { again: true });
  ok(again.body.entry_id === id, `the same entry is open again (${again.text})`);
  ok((await row(id))?.pinned?.id === pB.id, 'and still fixed to B');
}

try {
  await setFeatures(call, { queue: true, queue_schedule: true, printer_timeline: true, next_print: true, reprint_missing: true });
  const clip = (await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream')).body.ids[0];
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  ok(await waitUntil(async () => (await row(clip)).printers.find((p) => p.id === pA.id).fits, 30000, 300), 'the roll counts for A');
  ok(await printOnce(A, 'complete', proposalA), 'nothing proposed while A prints');
  ok(await waitUntil(async () => !!(await proposalA()), 30000, 300), 'A has finished a print');

  await copies(clip);
  await reprint(clip);
  await switchedOff(clip);
  await printerGone(clip);
  ok(B.got.length === 0 && A.got.length === 0, 'nothing was ever sent to a printer');
} finally {
  await s.stop();
  A.srv.close();
  B.srv.close();
}
