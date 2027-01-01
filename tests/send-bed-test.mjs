// A single start (send dialog, also from "next print", the operator view, archive and library) holds only for the bed as it was when the
// dialog opened: a print at the device, a lost connection or a call without the mark start nothing. Upload only stays as it was.
// Fake Moonraker printers on 127.0.0.1, no real printer. Run: node tests/send-bed-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn, printOnce, statePolls, bedMark } from './fake-moonraker.mjs';
import { closeWorld } from './batch-start-calls.mjs';

const { A, B, s, call, pA } = await startTwoPrinterApp(crypto.randomBytes(9).toString('hex'));
const sure = { printer_id: pA.id, start: true, bed_clear: true, own_risk: true };
/** Send an entry to printer A. @param {number} id @param {Record<string, unknown>} more */
const send = (id, more) => call('POST', `planned/${id}/send`, { ...sure, ...more });
/** Uploads that started a print. */
const starts = () => A.got.filter((g) => g.print).length;
/** Is printer A connected? @param {boolean} on */
const linked = (on) => waitUntil(async () => ((await call('GET', `printer/live?id=${pA.id}`)).body.status === 'connected') === on, 60000, 300);
/** Refused with the reason the dialog reacts to, and nothing sent. @param {any} r @param {RegExp} why @param {string} name */
const refused = (r, why, name) => ok(r.status === 409 && r.body.reason === 'bed' && why.test(r.body.error) && starts() === 0, `${name} (${r.status} ${r.body.error})`);

try {
  await setFeatures(call, { queue: true, api_keys: true });
  const entry = (await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream')).body.ids[0];
  await waitQueueFit(call, 2);
  await redSpoolOn(call, pA.id);
  refused(await send(entry, {}), /Diese Seite ist veraltet\. Lade sie neu/, 'a call without the mark');
  const upload = await send(entry, { start: false });
  ok(upload.status === 200 && upload.body.started === false && A.got.length === 1, `upload only needs no mark (${upload.status})`);

  let mark = await bedMark(call, entry, pA.id);
  ok(await printOnce(A, 'complete', async () => false), 'a short print at the device');
  await statePolls(A);
  refused(await send(entry, { bed: mark }), /Auf dem Drucker lief inzwischen ein anderer Druck\. Prüfe das Druckbett/, 'something ran since the dialog opened');

  mark = await bedMark(call, entry, pA.id);
  A.srv.closeAllConnections();
  await new Promise((r) => { A.srv.close(r); });
  ok(await linked(false), 'A is gone');
  await new Promise((r) => { A.srv.listen(A.port, '127.0.0.1', () => r(undefined)); });
  ok(await linked(true), 'A is back');
  refused(await send(entry, { bed: mark }), /Der Drucker war inzwischen nicht verbunden\. Prüfe das Druckbett/, 'the printer was away');

  const key = (await call('POST', 'interface/keys', { name: 'script', rights: 'write' })).body.key;
  const byKey = await fetch(`${s.H}/api/planned/${entry}/send`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...sure, bed: await bedMark(call, entry, pA.id) }) });
  ok(!!key && byKey.status === 403 && starts() === 0, `an API key (scripts, Home Assistant) may not send (${byKey.status})`);

  const good = await send(entry, { bed: await bedMark(call, entry, pA.id) });
  ok(good.status === 200 && good.body.started === true && starts() === 1, `with a fresh mark it starts (${good.status} ${good.body.error || ''})`);
} finally {
  await closeWorld(s, [A, B]);
}
console.log('send-bed: passed');
