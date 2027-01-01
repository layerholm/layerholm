// Leave out a failed part (feature "skip_objects", lib/printers/skip-objects.js): list, command and read-back against stand-ins, never all parts,
// only for the print that was shown, only with the area "Drucker steuern". No real printer.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startSkipWorld, partsFile, PARTS, CAN_SKIP } from './skip-world.mjs';
import { setFeatures, waitUntil } from './helpers.mjs';
import { bambuPlate, klipperPlate, bambuCanSkip, CANNOT } from '../layerholm/lib/printers/skip-objects.js';

test('a Bambu file offers parts only with labels and with every part in the pick picture', () => {
  const plate = bambuPlate(partsFile(), 1, new Set([632]));
  assert.deepEqual(plate.parts.map((p) => [p.key, p.name, p.done]), [['52', 'Disc', false], ['632', 'Ring', true], ['70000', 'Bracket', false]]);
  assert.deepEqual(plate.parts[2].box, [4, 24, 14, 34]);
  assert.match(bambuPlate(partsFile({ labelled: false }), 1, new Set()).refusal, /Objekte beschriften/);
  assert.match(bambuPlate(partsFile({ picked: PARTS.slice(0, 2) }), 1, new Set()).refusal, /rät nicht/);
  assert.match(bambuPlate(partsFile(), 2, new Set()).refusal, /./);
  assert.equal(bambuCanSkip(CAN_SKIP), true);
  assert.equal(bambuCanSkip('1FFFFFFFFFFFF'), false);
  assert.equal(bambuCanSkip(undefined), false);
});

test('Klipper parts need a place and a name that stands in a G-code line as it is', () => {
  const box = { polygon: [[0, 0], [10, 0], [10, 10]] };
  assert.equal(klipperPlate({ objects: [{ name: 'A', ...box }, { name: 'B', center: [30, 30] }] }).parts.length, 2);
  for (const name of ['B x', 'B;M112', 'B\nM112', '"B', 'B=1', '']) assert.match(klipperPlate({ objects: [{ name: 'A', ...box }, { name, ...box }] }).refusal, /rät nicht/);
  assert.match(klipperPlate({ objects: [{ name: 'A', ...box }, { name: 'B' }] }).refusal, /rät nicht/);
  assert.match(klipperPlate(undefined).refusal, /exclude_object/);
});

/** Klipper: every refusal sends nothing; one part goes and is confirmed; never the last ones. @param {any} W */
async function klipperCase(W) {
  const { call, ids, klipper } = W;
  const before = await W.state(ids.klipper);
  assert.deepEqual(before.parts.map((p) => p.name), ['DISC.STL_ID_0', 'RING.STL_ID_1', 'BRACKET.STL_ID_2']);
  const ask = { id: ids.klipper, job: before.job, parts: ['RING.STL_ID_1'], confirm: true };
  assert.equal((await call.plain('POST', 'printer/skip', { ...ask, confirm: false })).status, 400);
  assert.equal((await call.plain('POST', 'printer/skip', { ...ask, job: before.job + 99 })).status, 409);
  assert.equal((await call.plain('POST', 'printer/skip', { ...ask, parts: before.parts.map((p) => p.key) })).status, 400);
  assert.equal((await call.plain('POST', 'printer/skip', { ...ask, parts: ['NOPE'] })).status, 400);
  assert.deepEqual(klipper.scripts, []);
  const answer = await call('POST', 'printer/skip', ask);
  assert.deepEqual(answer.body, { done: ['RING.STL_ID_1'], open: [] });
  assert.deepEqual(klipper.scripts, ['EXCLUDE_OBJECT NAME=RING.STL_ID_1']);
  const job = (await call('GET', 'printer/jobs')).body.find((j) => j.printer_id === ids.klipper);
  assert.deepEqual([job.parts_count, job.parts_skipped], [3, 1]);
  assert.ok(job.auto_reasons.some((r) => r.code === 'skipped'), 'not booked by itself as good');
  const rest = before.parts.filter((p) => p.key !== 'RING.STL_ID_1').map((p) => p.key);
  assert.equal((await call.plain('POST', 'printer/skip', { ...ask, parts: rest })).status, 400, 'never the last ones');
}

/** A Klipper that does not confirm, and one without exclude_object. @param {any} W */
async function unsureCase(W) {
  const { call, ids, klipper } = W;
  klipper.deaf = true;
  const now = await W.state(ids.klipper);
  const answer = await call('POST', 'printer/skip', { id: ids.klipper, job: now.job, parts: ['DISC.STL_ID_0'], confirm: true });
  assert.deepEqual(answer.body, { done: [], open: ['DISC.STL_ID_0'] });
  klipper.exclude = undefined;
  assert.match((await W.state(ids.klipper)).refusal, /exclude_object/);
}

/** Bambu: the command takes the number from the file; a printer that cannot says so. @param {any} W */
async function bambuCase(W) {
  const { call, ids, printer, fake } = W;
  const before = await W.state(ids.bambu);
  assert.deepEqual(before.parts.map((p) => p.name), ['Disc', 'Ring', 'Bracket'], JSON.stringify(before));
  const answer = await call('POST', 'printer/skip', { id: ids.bambu, job: before.job, parts: ['632'], confirm: true });
  assert.deepEqual(answer.body, { done: ['Ring'], open: [] });
  assert.deepEqual(fake.requests.filter((r) => r.print?.command === 'skip_objects').map((r) => r.print.obj_list), [[632]]);
  assert.deepEqual((await W.state(ids.bambu)).parts.map((p) => p.done), [false, true, false]);
  printer.fun = '0';
  assert.ok(await waitUntil(async () => (await W.state(ids.bambu)).refusal === CANNOT, 10000, 300));
}

/** Without the area "Drucker steuern" nothing goes out. @param {any} W */
async function viewCase(W) {
  const { call, ids } = W;
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'visitor', password, role: 'view' });
  await call.plain('POST', 'auth/login', { name: 'visitor', password }, 'b');
  assert.equal((await call.plain('POST', 'printer/skip', { id: ids.klipper, confirm: true }, 'b')).status, 403);
}

test('leaving a part out: switched off, asked, only this print, never everything, confirmed by the printer', { timeout: 120000 }, async (t) => {
  const W = await startSkipWorld();
  t.after(() => W.stop());
  const { call, ids } = W;
  assert.equal((await call.plain('GET', `printer/skip?id=${ids.klipper}`)).status, 403);
  assert.equal((await call.plain('POST', 'printer/skip', { id: ids.klipper, confirm: true })).status, 403);
  await setFeatures(call, { skip_objects: true });
  assert.ok(await W.followed(), 'both prints followed');
  await t.test('Klipper', () => klipperCase(W));
  await t.test('Klipper that does not confirm, and one without exclude_object', () => unsureCase(W));
  await t.test('Bambu', () => bambuCase(W));
  await t.test('view only may not', () => viewCase(W));
});
