// Next print (feature "next_print"): after a print the app proposes the queue entry that fits the printer. It never starts
// by itself: without the confirmation "bed clear" and "own risk" no upload reaches the (fake) printer, a stale proposal is
// refused and no second device starts the same printer. Fake Moonraker printers and a local ntfy fake, no network.
// Run: node tests/next-print-test.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil, client } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, statePolls } from './fake-moonraker.mjs';
import { spoolCreate } from './mqtt-stub.mjs';

const messages = [];
const ntfy = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => { messages.push(JSON.parse(body)); res.end('{}'); });
});
await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA } = await startTwoPrinterApp(PW);

/** Proposal of printer A as the page gets it (undefined = nothing shown) @returns {Promise<any>} */
const proposal = async () => (await call('GET', 'queue/next')).body.printers.find((e) => e.printer_id === pA.id);
/** Wait until the page of printer A shows what `test` accepts @returns {Promise<any>} */
async function shows(test) {
  let entry;
  ok(await waitUntil(async () => { entry = await proposal(); return !!entry && test(entry); }, 30000, 300), `page shows it (${JSON.stringify(entry)})`);
  return entry;
}
/** Let printer A print once and end in `state` ("complete" or "cancelled") */
async function printOnce(state) {
  A.state = ''; A.progress = 0.4;
  ok(await waitUntil(async () => !(await proposal()), 30000, 300), 'while printing nothing is proposed');
  await statePolls(A);
  A.progress = null; A.state = state;
}
/** Start an entry on printer A as the send dialog does @returns {Promise<any>} */
const send = (id, extra, who) => call('POST', `planned/${id}/send`, { printer_id: pA.id, start: true, ...extra }, who);
const sure = { bed_clear: true, own_risk: true };
/** Messages of the kind "next" that arrived @returns {any[]} */
const messagesNext = () => messages.filter((m) => m.title.startsWith('⏭ Nächster Druck: '));

try {
  await setFeatures(call, { queue: true, queue_order: true, next_print: true, overview: true });
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'next_test' });
  /** Put a file into the queue @returns {Promise<number>} */
  const queue = async (name) => (await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', 'application/octet-stream')).body.ids[0];
  const clip = await queue('Clip'), box = await queue('Box'), hook = await queue('Hook');
  await waitQueueFit(call, 2);
  // one red PLA roll on the holder of printer A, none on B
  const holder = (await call('GET', 'ams_units')).body.find((u) => u.printer_id === pA.id);
  const spool = await spoolCreate(async (...a) => call(...a), { manufacturer: 'Acme' });
  await call('POST', 'ams/load', { unit_id: holder.id, slot: 1, spool_id: spool.id });
  ok(!(await proposal()), 'no print yet: nothing proposed');

  // ---- after a finished print ----
  await printOnce('complete');
  const first = await shows((e) => e.suggestion);
  ok(first.suggestion.id === clip && /Filament geladen.*bester passender Eintrag/.test(first.suggestion.why), `first entry with reason (${first.suggestion.why})`);
  ok(first.suggestion.others === true && first.suggestion.printer.iface === 'moonraker', 'others exist; the fit of the printer comes along');
  ok(await waitUntil(() => messagesNext().length === 1, 20000), `one message of its own (${JSON.stringify(messages)})`);
  const [sent] = messagesNext();
  ok(sent.actions.every((a) => a.action === 'view' && a.url.endsWith(`#printer?p=${pA.id}`)), `only the link into the app, no start button (${JSON.stringify(sent.actions)})`);
  ok(!messages.some((m) => m.title.startsWith('📋 Nächster Druck')), 'the old list message is replaced');
  const tiles = (await call('GET', 'glance')).body;
  ok(tiles.available.includes('next_print') && tiles.tiles.next_print, 'the dashboard offers the tile');

  // ---- never without confirmation ----
  ok((await send(clip, { suggested_job: first.suggestion.job })).status === 400, 'no "bed clear": refused');
  ok((await send(clip, { suggested_job: first.suggestion.job, bed_clear: true })).status === 400, 'no "own risk": refused');
  await statePolls(A);
  ok(A.got.length === 0 && B.got.length === 0, 'without confirmation nothing reaches a printer');

  // ---- "another one", order, priority ----
  await call('POST', 'queue/next', { printer_id: pA.id, action: 'other' });
  ok((await proposal()).suggestion.id === box, '"Anderen vorschlagen": the next one');
  ok((await proposal()).suggestion.why.includes('nächstbester Eintrag'), 'and says that it is not the best');
  await call('POST', 'queue/next', { printer_id: pA.id, action: 'other' });
  await call('POST', 'queue/next', { printer_id: pA.id, action: 'other' });
  ok((await proposal()).suggestion.id === clip, 'after the last one it starts again');
  await call('PUT', `planned/${hook}`, { priority: 2 });
  const urgent = (await proposal()).suggestion;
  ok(urgent.id === hook && urgent.why.includes('eilig'), 'an urgent entry comes first');
  ok((await call('POST', 'queue/next', { printer_id: pA.id, action: 'start' })).status === 400, 'there is no start action');

  // ---- roles ----
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  const viewer = client(s.H);
  await viewer('POST', 'auth/login', { name: 'viewer', password: PW });
  ok((await viewer('GET', 'queue/next')).status === 200, '"view only" may read the proposal');
  ok((await viewer('POST', 'queue/next', { printer_id: pA.id, action: 'today' })).status === 403, '"view only" may not change it');
  ok((await viewer('POST', `planned/${hook}/send`, { printer_id: pA.id, start: true, ...sure })).status === 403, '"view only" may not start');

  // ---- what changed in between is refused ----
  const job = urgent.job;
  const oldJob = await send(hook, { suggested_job: job - 1, ...sure });
  ok(oldJob.status === 409 && /anderer Druck/.test(oldJob.body.error), `proposal of an earlier print (${oldJob.body.error})`);
  await call('PUT', `planned/${hook}`, { done: true });
  const gone = await send(hook, { suggested_job: job, ...sure });
  ok(gone.status === 409 && /passt nicht mehr/.test(gone.body.error), `entry gone (${gone.body.error})`);
  await call('PUT', `planned/${hook}`, { done: false });
  await call('POST', 'ams/unload', { unit_id: holder.id, slot: 1, action: 'stock', location: null });
  /** Does the queue call the entry fitting for printer A? @returns {Promise<boolean>} */
  const fitsA = async () => (await call('GET', 'queue/fit')).body.find((r) => r.id === hook).printers.find((p) => p.id === pA.id).fits;
  ok(await waitUntil(async () => !(await fitsA()), 20000, 300), 'the queue sees the empty holder');
  const empty = await send(hook, { suggested_job: job, ...sure });
  ok(empty.status === 409 && /passt nicht mehr/.test(empty.body.error), `roll taken out in between (${empty.body.error})`);
  ok(/Filament fehlt \(PLA [A-ZÄÖÜ][a-zäöüß]+\)/.test((await proposal()).none), 'and the page says which filament is missing, with its colour');
  await call('POST', 'ams/load', { unit_id: holder.id, slot: 1, spool_id: spool.id });
  ok(await waitUntil(fitsA, 20000, 300), 'roll back in the holder');
  await setFeatures(call, { printer_lock: true });
  await call('POST', 'printer/lock', { id: pA.id, reason: 'Umbau' });
  ok((await send(hook, { suggested_job: job, ...sure })).status === 409, 'printer locked in between: refused');
  ok(/gesperrt: Umbau/.test((await proposal()).none), 'and the page says why nothing is proposed');
  await call('DELETE', `printer/lock?id=${pA.id}`);
  ok(A.got.length === 0, 'still nothing at the printer');
  ok((await call('POST', `planned/${hook}/send`, { printer_id: pA.id, start: false })).status === 200 && (await proposal()).suggestion, 'upload without start leaves the proposal');

  // ---- confirmed: exactly one start, also from two devices ----
  const both = await Promise.all([send(hook, { suggested_job: job, ...sure }), send(hook, { suggested_job: job, ...sure })]);
  ok(both.map((r) => r.status).sort().join() === '200,409', `two confirmations at once: one start (${both.map((r) => r.status)})`);
  ok((await send(hook, { suggested_job: job, ...sure })).status === 409, 'a later second confirmation is refused');
  ok(A.got.filter((g) => g.print).length === 1, `exactly one start command (${JSON.stringify(A.got)})`);
  ok(!(await proposal()), 'the printer is taken although it does not report the print yet');

  // ---- a failed print blocks until it is rated ----
  await printOnce('cancelled');
  const blocked = await shows((e) => e.none);
  ok(/Bewerte oder verwirf ihn erst/.test(blocked.none) && !blocked.suggestion, 'failed print: no proposal');
  // the message about the failed print: the proposal is checked right after it
  ok(await waitUntil(() => messages.filter((m) => !m.title.startsWith('⏭') && m.title.endsWith('Voron A')).length >= 2, 30000), 'the print message arrived');
  await statePolls(A);
  const count = messagesNext().length;
  const failed = (await call('GET', `printer/jobs?printer_id=${pA.id}`)).body;
  const open = (Array.isArray(failed) ? failed : failed.jobs || []).find((j) => j.state === 'FAILED');
  ok(!!open, `the failed job is listed (${JSON.stringify(failed).slice(0, 200)})`);
  ok(messagesNext().length === count, 'and no proposal is sent');
  await call('DELETE', `printer/jobs/${open.id}`);
  await shows((e) => e.suggestion);

  // ---- nothing fits: said on the page, no message ----
  const before = messagesNext().length;
  B.progress = 0.4;
  await statePolls(B);
  B.progress = null; B.state = 'complete';
  /** What printer B shows. @returns {Promise<any>} */
  const noSpool = async () => (await call('GET', 'queue/next')).body.printers.find((e) => e.printer_id !== pA.id);
  ok(await waitUntil(async () => /Filament fehlt/.test((await noSpool())?.none || ''), 30000, 300), 'printer B has no roll: the page says so');
  await statePolls(B);
  ok(messagesNext().length === before, 'and no message');

  // ---- not today ----
  await call('POST', 'queue/next', { printer_id: pA.id, action: 'today' });
  ok(!(await proposal()), '"Heute nicht mehr": hidden');
  await printOnce('complete');
  await statePolls(A, 3);
  ok(!(await proposal()) && messagesNext().length === count, 'also after the next print: no card, no message');

  // ---- switched off ----
  await setFeatures(call, { next_print: false });
  ok((await call('GET', 'queue/next')).body.enabled === false, 'off: nothing');
  ok((await call('POST', 'queue/next', { printer_id: pA.id, action: 'other' })).status === 403, 'off: no buttons');
  ok(!(await call('GET', 'glance')).body.available.includes('next_print'), 'off: no tile');
} finally {
  await s.stop();
  for (const x of [A, B]) x.srv.close();
  ntfy.close();
}
