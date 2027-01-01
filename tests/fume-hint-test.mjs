// The reminder to air the room: in the notes before a start and in the operator view (also for the running print), gone with the switch.
// Fake Moonraker printers on 127.0.0.1, no real printer. Run: node tests/fume-hint-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn, bedMark } from './fake-moonraker.mjs';
import { closeWorld } from './batch-start-calls.mjs';

const { A, B, s, call, pA } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
const HINT = 'Dämpfe (ABS): Raum lüften oder Filter einschalten';
/** Put a sliced file for ABS into the queue. @param {string} name @returns {Promise<number>} */
const queued = async (name) => (await call('POST', `planned/upload?name=${name}`, testGcode(0.4).replace('filament_type = PLA', 'filament_type = ABS'), 'a',
  'application/octet-stream')).body.ids[0];
/** Notes before a start and the operator view. @param {number} id */
const seen = async (id) => [(await call('GET', `planned/${id}/notes?printer_id=${pA.id}`)).body, (await call('GET', `queue/operator?printer_id=${pA.id}`)).body];

try {
  await setFeatures(call, { queue: true, operator_view: true, tablet: true });
  const entry = await queued('Holder.gcode');
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  let [notes, view] = await seen(entry);
  ok(notes.fumes === HINT, `before the start (${notes.fumes})`);
  ok(view.next?.fumes === HINT && !view.next.warnings.includes(HINT), `operator view, next print (${view.next?.fumes})`);
  const sent = await call('POST', `planned/${entry}/send`, { printer_id: pA.id, start: true, bed_clear: true, own_risk: true, bed: await bedMark(call, entry, pA.id) });
  ok(sent.body.started === true, `started (${sent.status} ${sent.body.error || ''})`);
  A.progress = 0.4; // the fake printer prints the file it got
  ok(await waitUntil(async () => (await seen(entry))[1].current?.fumes === HINT, 30000, 500), 'operator view, running print');
  await setFeatures(call, { fume_hint: false });
  [notes, view] = await seen(entry);
  ok(notes.fumes === null && !view.current?.fumes && !view.next?.fumes, 'switched off: nothing');
} finally {
  await closeWorld(s, [A, B]);
}
