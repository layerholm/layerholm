// Fix a queue entry to a printer (POST planned/<id>/pin): the recommendation, the plan, the timeline and "next print" follow it.
// A printer that does not fit is stored only after the person saw why; nothing is ever sent. Two fake Moonraker printers, no network.
// Run: node tests/queue-pin-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil, client } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn, printOnce, pinCalls } from './fake-moonraker.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);

const { row, pin } = pinCalls(call);
/** Printers the plan of an entry uses @returns {Promise<number[]>} */
const planned = async (id) => (await row(id)).plan.map((p) => p.printer_id);
/** Put a file into the queue @returns {Promise<number>} */
const queue = async (name, data) => (await call('POST', `planned/upload?name=${name}`, data, 'a', 'application/octet-stream')).body.ids[0];

/** A fitting printer is fixed with one call and released again */
async function fixAndRelease(clip) {
  ok((await row(clip)).pinned === null, 'free by default');
  ok((await row(clip)).best.id === pA.id, 'recommended: the printer with the roll');
  const r = (await pin(clip, pA.id)).body;
  ok(r.ok && !r.warnings.length, `fits: stored at once (${JSON.stringify(r)})`);
  const q = await row(clip);
  ok(q.pinned?.id === pA.id && q.best.why === 'nur dort eingeplant', `the queue says it (${JSON.stringify(q.best)})`);
  ok((await pin(clip, null)).body.ok && (await row(clip)).pinned === null, 'released');
}

/** A printer without the filament: the reasons first, stored only with "anyway", then plan and recommendation follow */
async function warnsThenFollows(clip) {
  const first = (await pin(clip, pB.id)).body;
  ok(!first.ok && first.warnings.some((w) => /Für diesen Drucker|Filament fehlt/.test(w)), `says why (${JSON.stringify(first.warnings)})`);
  ok((await row(clip)).pinned === null, 'nothing stored yet');
  ok((await pin(clip, pB.id, true)).body.ok, 'stored after "anyway"');
  ok((await planned(clip)).join() === String(pB.id), `planned on B only (${await planned(clip)})`);
  const q = await row(clip);
  ok(q.best.id === pB.id && !q.best.ready, `B leads and is not called ready (${JSON.stringify(q.best)})`);
  const lanes = (await call('GET', 'queue/timeline')).body.printers;
  ok(lanes.find((l) => l.id === pB.id).items.some((i) => i.entry_id === clip), 'the timeline shows it on B');
  ok(!lanes.find((l) => l.id === pA.id).items.some((i) => i.entry_id === clip), 'and not on A');
}

/** Nozzle, lock and another Bambu model are named; a locked printer gets no plan, the timeline says why */
async function otherReasons(big) {
  await call('POST', 'hotends', { name: 'Standard', size: 0.4, status: 'installed', printer_id: pA.id });
  const nozzle = (await pin(big, pA.id)).body;
  ok(!nozzle.ok && nozzle.warnings.some((w) => w.startsWith('Die Düse passt nicht: Datei 0,6 mm')), `nozzle (${JSON.stringify(nozzle.warnings)})`);
  await setFeatures(call, { printer_lock: true });
  ok((await call('POST', 'printer/lock', { id: pB.id, reason: 'Düse verstopft' })).status === 200, 'B locked');
  const locked = (await pin(big, pB.id)).body;
  ok(!locked.ok && locked.warnings.includes('Der Drucker ist gesperrt: Düse verstopft'), `lock (${JSON.stringify(locked.warnings)})`);
  await pin(big, pB.id, true);
  ok((await planned(big)).length === 0, 'no plan on a locked printer, and none elsewhere');
  const out = (await call('GET', 'queue/timeline')).body.unplanned.find((u) => u.entry_id === big);
  ok(out?.reason === 'Zugeordnet zu Voron B, der ist gerade nicht verfügbar', `the timeline says why (${JSON.stringify(out)})`);
  await call('DELETE', `printer/lock?id=${pB.id}`);
  await pin(big, null);
}

/** A 3MF sliced for another Bambu model than the printer */
async function otherModel() {
  const slice = '<config><plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="C12"/>'
    + '<metadata key="prediction" value="600"/><filament id="1" type="PLA" color="#FF0000" used_g="4"/></plate></config>';
  const id = await queue('P1S.gcode.3mf', zipFiles([['Metadata/slice_info.config', slice]]));
  await call('PUT', 'printer/config', { id: pA.id, model: 'A1' });
  await waitQueueFit(call, 2);
  const r = (await pin(id, pA.id)).body;
  ok(!r.ok && r.warnings.some((w) => w.includes('für das Modell P1S geslict, dieser Drucker ist ein A1')), `model (${JSON.stringify(r.warnings)})`);
  await pin(id, pA.id, true);
  ok((await row(id)).pinned.note.includes('Modell P1S'), 'the card keeps saying it');
  await call('DELETE', `planned/${id}`);
}

/** "Next print" proposes an entry only on the printer it is fixed to */
async function nextPrintRespects(clip, big) {
  /** Proposal of printer A @returns {Promise<any>} */
  const proposal = async () => (await call('GET', 'queue/next')).body.printers.find((e) => e.printer_id === pA.id);
  await pin(clip, pB.id, true);
  await pin(big, pB.id, true);
  ok(await printOnce(A, 'complete', proposal), 'printing: nothing proposed');
  let entry;
  ok(await waitUntil(async () => !!(entry = await proposal()), 30000, 300), 'after the print A shows something');
  ok(!entry.suggestion && entry.none === 'Alle Einträge sind anderen Druckern zugeordnet', `nothing for A (${JSON.stringify(entry)})`);
  await pin(clip, null);
  ok((await proposal()).suggestion?.id === clip, 'released: proposed again');
}

try {
  await setFeatures(call, { queue: true, queue_schedule: true, printer_timeline: true, next_print: true });
  const clip = await queue('Clip.gcode', testGcode(0.4)), big = await queue('Big.gcode', testGcode(0.6));
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  ok(await waitUntil(async () => (await row(clip)).printers.find((p) => p.id === pA.id).fits, 30000, 300), 'the roll counts for A');

  ok((await pin(clip, 999)).status === 400, 'unknown printer: refused');
  ok((await pin(9999, pA.id)).status === 404, 'unknown entry: refused');
  await call('POST', 'users', { name: 'look', password: PW, role: 'view' });
  const viewer = client(s.H);
  await viewer('POST', 'auth/login', { name: 'look', password: PW });
  ok((await viewer('POST', `planned/${clip}/pin`, { printer_id: pA.id })).status === 403, 'view only: refused');

  await fixAndRelease(clip);
  await warnsThenFollows(clip);
  await pin(clip, null);
  await otherReasons(big);
  await otherModel();
  await nextPrintRespects(clip, big);
  ok(A.got.length === 0 && B.got.length === 0, 'nothing was ever sent to a printer');
} finally {
  await s.stop();
  A.srv.close();
  B.srv.close();
}
