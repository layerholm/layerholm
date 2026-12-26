// Unit test: a print across a restart of the app (audit run 13, f13b-1 and f13b-2). The state comes from the real connections (adapter and
// poller of each interface), the jobs module and the booking read it. A "restart" is a new jobs module on the same database with an empty
// runtime; time that passed is simulated by moving the stored times back. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRINTER, running, app, booked, later, settle, quiet, HOUR_S } from './reported-job.helpers.mjs';

for (const kind of Object.keys(PRINTER)) {
  test(`${kind}: the app restarts during a print → one job, one print, then finished and ready to rate`, async () => {
    const id = kind === 'octoprint' || kind === 'moonraker' ? null : 7;
    const a = await booked(kind, { ...running, id });
    const { report } = await later(a, kind, { id });
    assert.equal(a.jobs().length, 1);
    assert.equal(a.prints().length, 1);
    report(await PRINTER[kind]({ ...running, state: 'FINISH', percent: 100, printed: 600 + HOUR_S, id }));
    await settle();
    if (kind !== 'octoprint') assert.equal(a.jobs()[0].state, 'FINISH');
    assert.equal(a.prints().length, 1);
  });
}
for (const kind of ['moonraker', 'octoprint', 'bambu', 'prusalink', 'creality', 'raise3d']) {
  test(`${kind} without job number: restart during a print books once`, async () => {
    const a = await booked(kind);
    await later(a, kind, {});
    assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
  });
}

for (const kind of ['moonraker', 'bambu']) {
  test(`${kind}: the same file is printed again while the app is off → second booking, the first ends unseen`, async () => {
    const a = await booked(kind);
    a.age(3);
    a.start()(await PRINTER[kind]({ ...running, percent: 5, printed: 100 }));
    await settle();
    assert.deepEqual([a.jobs().length, a.prints().length], [2, 2]);
    assert.deepEqual([a.jobs()[0].state, a.jobs()[0].end_unseen, a.prints()[0].review], ['UNKNOWN', 1, 1]);
    assert.match(a.prints()[0].notes, /Ende dieses Drucks nicht gesehen/);
    assert.ok(a.sent.some((m) => /Ende nicht gesehen/.test(m.title)), 'told about the unseen end');
  });
  test(`${kind}: the second print of the same file is further along than the first was → still a second booking`, async () => {
    const a = await booked(kind);
    a.age(3);
    a.start()(await PRINTER[kind]({ ...running, percent: 80, printed: 900 }));
    await settle();
    assert.deepEqual([a.jobs().length, a.prints().length], [2, 2]);
  });
}

test('octoprint cannot tell a long pause from a second print: not booked twice, but offered by hand with the reason', async () => {
  const a = await booked('octoprint');
  a.age(3);
  a.start()(await PRINTER.octoprint({ ...running, percent: 80, printed: 900 }));
  await settle();
  assert.deepEqual([a.jobs().length, a.prints().length], [2, 1]);
  assert.equal(a.jobs()[1].doubt, 1);
  assert.match(a.jobs()[1].book_reason, /same_print/);
  assert.ok(!a.sent.length, 'no message claiming the first one ended');
});

test('octoprint: paused since before the restart, progress unchanged → same print', async () => {
  const a = await booked('octoprint');
  a.age(5);
  a.start()(await PRINTER.octoprint({ ...running, state: 'PAUSE', percent: 30, printed: 600 }));
  await settle();
  assert.deepEqual([a.jobs().length, a.prints().length, a.jobs()[0].state], [1, 1, 'PAUSE']);
});

test('moonraker: paused while the app was off → same print, pause in the timeline', async () => {
  const a = await booked('moonraker');
  await later(a, 'moonraker', { state: 'PAUSE', percent: 40, printed: 600 + HOUR_S });
  assert.deepEqual([a.jobs().length, a.prints().length, a.jobs()[0].state], [1, 1, 'PAUSE']);
  assert.ok(a.db.prepare("SELECT 1 FROM job_events WHERE kind = 'pause'").get());
});

for (const [state, shown] of [['FINISH', 'FINISH'], ['FAILED', 'FAILED']]) {
  test(`moonraker: the print ends as ${state} while the app is off → same job, result kept, end time unknown`, async () => {
    const a = await booked('moonraker');
    await later(a, 'moonraker', { state, percent: state === 'FINISH' ? 100 : 0, printed: 900 });
    assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
    const job = a.jobs()[0];
    assert.deepEqual([job.state, job.end_unseen, a.prints()[0].review], [shown, 1, 1]);
    assert.equal(job.percent, state === 'FINISH' ? 100 : 30, 'a cancelled print keeps the progress seen');
    assert.equal(a.prints()[0].duration_s, 0, 'no duration made up from the gap');
  });
}

test('printer idle after the restart: the job ends as unknown, the print can be rated', async () => {
  const a = await booked('moonraker');
  a.age(2);
  const report = a.start();
  const idle = await PRINTER.moonraker({ ...running, state: 'IDLE', percent: 0, printed: 0 });
  report(idle);
  assert.equal(a.jobs()[0].ended_at, null, 'one idle report proves nothing');
  quiet(report, idle);
  await settle();
  const job = a.jobs()[0];
  assert.deepEqual([job.state, job.end_unseen, a.prints()[0].review, a.prints().length], ['UNKNOWN', 1, 1, 1]);
  assert.equal(job.ended_at, job.seen_at, 'end = last time seen');
  assert.ok(a.sent.some((m) => /nicht gesehen/.test(m.text)));
});

test('printer off or not reachable at the start: nothing is closed', async () => {
  const a = await booked('octoprint');
  a.age(2);
  const report = a.start();
  const offline = await PRINTER.octoprint({ ...running, state: 'OFFLINE' });
  assert.match(offline._error, /nicht mit dem Drucker verbunden/);
  quiet(report, offline);
  assert.equal(a.jobs()[0].ended_at, null);
});

for (const kind of ['raise3d', 'octoprint', 'prusalink']) {
  test(`${kind}: the print breaks off with an error of the printer while the app is off → the job does not stay open`, async () => {
    const a = await booked(kind);
    a.age(1);
    const report = a.start(), broken = await PRINTER[kind]({ ...running, state: 'ERROR' });
    report(broken);
    quiet(report, broken);
    await settle();
    assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
    assert.ok(a.jobs()[0].ended_at, `the job is over (${a.jobs()[0].state})`);
  });
}

test('two printers with the same file name: each keeps its own job', async () => {
  const a = await booked('moonraker');
  a.start(2)(await PRINTER.moonraker(running));
  await settle();
  a.age(1);
  for (const pid of [1, 2]) a.start(pid)(await PRINTER.moonraker({ ...running, percent: 60, printed: 600 + HOUR_S }));
  await settle();
  assert.deepEqual(a.jobs().map((j) => [j.printer_id, j.ended_at]), [[1, null], [2, null]]);
  assert.equal(a.prints().length, 2);
});

test('moonraker: no job number first, one later → still one job, now under the number', async () => {
  const a = await booked('moonraker');
  await later(a, 'moonraker', { id: 12 });
  assert.deepEqual([a.jobs().length, a.prints().length, a.jobs()[0].task_key], [1, 1, 'tk12']);
});

test('moonraker: a number first, none after the restart → still one job', async () => {
  const a = await booked('moonraker', { ...running, id: 12 });
  await later(a, 'moonraker', {});
  assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
});

test('a renamed file is another print; the old job ends unseen', async () => {
  const a = await booked('moonraker');
  await later(a, 'moonraker', { name: 'Halter_v2' });
  assert.deepEqual(a.jobs().map((j) => [j.name, j.state]), [['Halter', 'UNKNOWN'], ['Halter_v2', 'RUNNING']]);
});

test('jobs of older versions, open for weeks: closed silently, never taken for the current print', async () => {
  const a = await booked('moonraker');
  a.db.prepare('UPDATE printer_jobs SET seen_at = NULL').run();
  a.age(24 * 30);
  a.sent.length = 0;
  a.start()(await PRINTER.moonraker({ ...running, percent: 60 }));
  await settle();
  assert.deepEqual(a.jobs().map((j) => j.state), ['UNKNOWN', 'RUNNING']);
  assert.equal(a.prints()[0].review, 1);
  assert.equal(a.prints().length, 2);
  assert.ok(!a.sent.some((m) => /nicht gesehen/.test(m.title)), 'no message about an old leftover');
});

test('a job of an older version (without last-seen time) that is still printing is found by its start time', async () => {
  const a = await booked('bambu');
  a.db.prepare('UPDATE printer_jobs SET seen_at = NULL').run();
  await later(a, 'bambu', {});
  assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
});

test('a job closed as unseen that runs after all opens again, no second booking', async () => {
  const a = await booked('moonraker');
  a.age(1);
  const report = a.start();
  quiet(report, await PRINTER.moonraker({ ...running, state: 'IDLE', percent: 0, printed: 0 }));
  await settle();
  report(await PRINTER.moonraker({ ...running, percent: 60, printed: 600 + HOUR_S }));
  await settle();
  assert.deepEqual([a.jobs().length, a.prints().length, a.jobs()[0].state, a.jobs()[0].end_unseen, a.prints()[0].review], [1, 1, 'RUNNING', 0, 2]);
});
