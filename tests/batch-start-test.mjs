// Batch start (feature "batch_start") and the data of the operator view (feature "operator_view"): a person confirms several printers,
// the app starts them one after the other through the single-start path, checks everything again before each start and starts every
// entry exactly once (double click, second device, restart of the server, printer or roll gone during the run). Fake Moonraker
// printers on 127.0.0.1, no real printer.
// Run: node tests/batch-start-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil, client } from './helpers.mjs';
import { batchCalls, closeWorld, rowOf } from './batch-start-calls.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, statePolls, redSpoolOn, printOnce, bedMark } from './fake-moonraker.mjs';

const PW = crypto.randomBytes(9).toString('hex');
let { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);

const { view, ticked, body } = batchCalls(() => call);
/** Start. @param {object} b */
const post = (b, who) => call('POST', 'queue/batch', b, who);
/** Wait until no row of the run waits or is being sent. @returns {Promise<any>} the run */
async function settled() {
  let run;
  ok(await waitUntil(async () => { run = (await view()).run; return !!run && !run.active && !run.rows.some((r) => r.state === 'sending'); }, 30000, 200), 'the run ends');
  return run;
}
/** Wait until the first row has started. */
const firstStarted = async () => ok(await waitUntil(async () => (await view()).run.rows[0].state === 'started', 30000, 200), 'first printer started');
/** Uploads that started a print, per fake. */
const starts = () => [A, B].map((f) => f.got.filter((g) => g.print).length);
/** Let both fakes print what they got and finish, so they are free again. */
async function finishBoth() {
  for (const f of [A, B]) ok(await printOnce(f, 'complete', async () => false), `${f.label} printed`);
  ok(await waitUntil(async () => (await view()).printers.length === 2, 30000, 300), `both free again (${JSON.stringify((await view()).left_out)})`);
}

try {
  // ---- off by default ----
  ok((await view()).enabled === false, 'off by default');
  ok((await post({ rows: [], rev: 0, own_risk: true })).status === 403, 'off: nothing can be started');
  await setFeatures(call, { queue: true, queue_order: true, batch_start: true });
  /** @returns {Promise<number>} */
  const queue = async (name) => (await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', 'application/octet-stream')).body.ids[0];
  for (const name of ['Clip', 'Box', 'Hook', 'Knob', 'Cap', 'Pin', 'Lid', 'Rod', 'Peg', 'Tab', 'Cup', 'Jig']) await queue(name);
  await waitQueueFit(call, 2);
  const loadA = await redSpoolOn(call, pA.id);
  const loadB = await redSpoolOn(call, pB.id);
  ok(await waitUntil(async () => (await view()).printers.length === 2, 30000, 300), `both printers get a proposal (${JSON.stringify(await view())})`);

  // ---- the proposal: one entry and one roll per printer ----
  let v = await view();
  const [a, b] = v.printers;
  ok(a.entry.id !== b.entry.id, 'never the same entry on two printers');
  ok(a.spools[0].spool_id === loadA.spool_id && b.spools[0].spool_id === loadB.spool_id && a.spools[0].rest_g > 0, 'every printer with its own roll and its rest');
  ok(a.entry.file.endsWith('.gcode') && a.entry.duration_s > 0 && 'question' in a.plate, 'file, duration and plate');

  // ---- refused: nothing reaches a printer ----
  ok((await post(body(v, { rows: [] }))).status === 400, 'no printer ticked');
  ok((await post(body(v, { own_risk: false }))).status === 400, 'no "own risk"');
  ok((await post(body(v, { rows: [{ ...ticked(a), bed_clear: false }] }))).status === 400, 'one bed not confirmed');
  ok((await post(body(v, { rows: [ticked(a), { ...ticked(b), entry_id: a.entry.id }] }))).status === 409, 'the same entry for two printers');
  ok((await post(body(v, { rows: [ticked(a), { ...ticked(b), spools: a.spools_key }] }))).status === 409, 'the same roll for two printers');
  ok((await post(body(v, { rev: v.rev + 1 }))).status === 409, 'a window of another state');
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  const viewer = client(s.H);
  await viewer('POST', 'auth/login', { name: 'viewer', password: PW });
  ok((await viewer('POST', 'queue/batch', body(v))).status === 403, '"view only" may not start');
  ok((await viewer('POST', 'queue/batch', { stop: true })).status === 403, '"view only" may not cancel');
  const seen = (await viewer('GET', 'queue/batch')).body;
  ok(seen.enabled && seen.printers.length === 0, '"view only" sees the state, no proposal');
  await setFeatures(call, { api_keys: true });
  const key = (await call('POST', 'interface/keys', { name: 'script', rights: 'write' })).body.key;
  const byKey = await fetch(`${s.H}/api/queue/batch`, { method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body(v)) });
  ok(!!key && byKey.status === 403, `an API key may not start (${byKey.status})`);
  await statePolls(A);
  ok(starts().join() === '0,0', 'nothing reached a printer');

  // ---- double click and two devices: each printer starts once ----
  const other = client(s.H);
  await other('POST', 'auth/login', { name: 'chef', password: PW });
  const both = await Promise.all([post(body(v)), post(body(v)), other('POST', 'queue/batch', body(v))]);
  ok(both.filter((r) => r.status === 200).length <= 1, `only one of three clicks starts (${both.map((r) => r.status)})`);
  let run = await settled();
  ok(run.rows.every((r) => r.state === 'started'), `both started (${JSON.stringify(run.rows)})`);
  ok((await view()).run.by === 'chef' && (await viewer('GET', 'queue/batch')).body.run.by === null, 'who started: the admin sees it, "view only" does not');
  ok(starts().join() === '1,1', `exactly one start per printer (${starts()})`);
  ok((await post(body(v))).status === 409 && starts().join() === '1,1', 'the old window sent again starts nothing');
  v = await view();
  ok(v.printers.length === 0, 'started but not yet reported: the printers are not offered again');
  const log = (await call('GET', 'log/download')).body;
  ok(/Sammelstart/.test(String(log)) && /ist gestartet/.test(String(log)), 'every start is in the log');

  // ---- cancel the rest ----
  await finishBoth();
  v = await view();
  ok((await post(body(v, { gap_s: 3600 }))).status === 200, 'second run');
  await firstStarted();
  ok((await post(body(v, { gap_s: 0 }))).status === 409, 'while a run goes on there is no second one');
  ok((await post({ stop: true })).body.run.active === false, 'cancelled');
  run = await settled();
  ok(run.rows[0].state === 'started' && run.rows[1].state === 'cancelled' && starts().join() === '2,1', `the second printer got nothing (${starts()})`);

  // ---- restart in the middle of a run: nothing goes on by itself ----
  ok(await printOnce(A, 'complete', async () => false), 'A printed');
  ok(await waitUntil(async () => (await view()).printers.length === 2, 30000, 300), 'both free');
  v = await view();
  const waiting = v.printers[1].printer_id;
  ok((await post(body(v, { gap_s: 3600 }))).status === 200, 'third run');
  await firstStarted();
  const before = starts().join();
  s = await s.restartServer();
  call = client(s.H);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  await waitQueueFit(call, 2);
  run = (await view()).run;
  ok(run.rows[1].state === 'stopped' && /neu/.test(run.rows[1].note) && run.active === false, `the open row is shown (${JSON.stringify(run.rows)})`);
  await statePolls(A);
  await statePolls(B);
  ok(starts().join() === before, 'the restart starts nothing');
  ok(!(await view()).printers.some((p) => p.printer_id === v.printers[0].printer_id), 'the printer started before the restart stays taken');
  ok((await view()).printers.some((p) => p.printer_id === waiting), 'the other one is free');

  // ---- roll taken out during the run ----
  for (const f of [A, B]) ok(await printOnce(f, 'complete', async () => false), 'printed');
  ok(await waitUntil(async () => (await view()).printers.length === 2, 30000, 300), 'both free');
  v = await view();
  const [first, second] = v.printers.map((p) => (p.printer_id === pA.id ? { p: pA, load: loadA } : { p: pB, load: loadB }));
  const counted = starts().join();
  ok((await post(body(v, { gap_s: 8 }))).status === 200, 'fourth run');
  await firstStarted();
  await call('POST', 'ams/unload', { unit_id: second.load.unit_id, slot: 1, action: 'stock', location: null });
  run = await settled();
  ok(rowOf(run, first.p).state === 'started' && rowOf(run, second.p).state === 'refused', `the other one runs (${JSON.stringify(run.rows)})`);
  ok(/Filament|Rolle/.test(rowOf(run, second.p).note) && starts().join() !== counted, `and says why (${rowOf(run, second.p).note})`);
  ok(starts().reduce((x, y) => x + y) === counted.split(',').map(Number).reduce((x, y) => x + y) + 1, 'one start only');
  await call('POST', 'ams/load', second.load);

  // ---- operator view ----
  ok((await call('GET', `queue/operator?printer_id=${pA.id}`)).status === 403, 'operator view off by default');
  await setFeatures(call, { operator_view: true });
  ok((await call('GET', `queue/operator?printer_id=${pA.id}`)).status === 403, 'without the workshop tablet there is no view');
  await setFeatures(call, { tablet: true });
  for (const f of [A, B]) ok(await printOnce(f, 'complete', async () => false), 'printed');
  /** @returns {Promise<any>} */
  const operator = async (p) => (await call('GET', `queue/operator?printer_id=${p.id}`)).body;
  ok(await waitUntil(async () => (await operator(pA)).next?.fits, 30000, 300), 'a fitting next print');
  const o = await operator(pA);
  ok(o.state === 'free' && o.done?.name && o.next.spools[0].loaded && o.next.spools[0].spool_id === loadA.spool_id, `steps (${JSON.stringify(o.next.spools)})`);
  ok(!/price|cost|customer|buyer|project|kunde|preis/i.test(JSON.stringify(o)), `no prices and no customers (${JSON.stringify(o)})`);
  await call('POST', 'ams/unload', { unit_id: loadA.unit_id, slot: 1, action: 'stock', location: null });
  ok(await waitUntil(async () => (await operator(pA)).next?.fits === false, 30000, 300), 'the roll is missing now');
  const empty = (await operator(pA)).next.spools[0];
  ok(empty.loaded === false && empty.spool_id === loadA.spool_id && 'place' in empty, `which roll goes where (${JSON.stringify(empty)})`);
  // the app may not send: the next print stays, only the start is left out
  await setFeatures(call, { direct_send: false });
  const unsent = (await operator(pA)).next;
  ok(unsent?.name && unsent.sendable === false, `without sending the next print is still shown (${JSON.stringify(unsent)})`);
  await setFeatures(call, { direct_send: true });
  ok((await operator(pA)).next?.sendable === true, 'with sending the start is offered again');

  // ---- a single start counts too, before the printer has reported it ----
  await call('POST', 'ams/load', loadA);
  await finishBoth();
  const single = (await view()).printers.find((p) => p.printer_id === pA.id);
  ok((await call('POST', `planned/${single.entry.id}/send`, { printer_id: pA.id, start: true, bed_clear: true, own_risk: true,
    bed: await bedMark(call, single.entry.id, pA.id) })).status === 200, 'single start');
  const then = (await view()).printers;
  ok(!then.some((p) => p.printer_id === pA.id || p.entry.id === single.entry.id), `neither that printer nor that entry is offered (${then.map((p) => p.printer)})`);

  // ---- a printer goes away during the run ----
  await finishBoth();
  v = await view();
  const gone = v.printers[1].printer_id === pA.id ? { p: pA, fake: A } : { p: pB, fake: B };
  const had = gone.fake.got.length;
  ok((await post(body(v, { gap_s: 20 }))).status === 200, 'fifth run');
  await firstStarted();
  gone.fake.srv.closeAllConnections();
  gone.fake.srv.close();
  run = await (async () => { ok(await waitUntil(async () => !(await view()).run.active, 80000, 500), 'ends'); return (await view()).run; })();
  ok(['refused', 'unknown'].includes(rowOf(run, gone.p).state) && gone.fake.got.length === had, `the lost printer is not started (${JSON.stringify(run.rows)})`);
} finally {
  await closeWorld(s, [A, B]);
}
console.log('batch-start: passed');
