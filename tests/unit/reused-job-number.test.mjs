// Unit test: a printer gives a job number out again (history cleared, printer set up anew or swapped), and what hangs on it: the message and
// the buttons after an unseen end, and a printer clock that is wrong. Real adapters, jobs module, booking and
// notification module; the printers and ntfy are stand-ins. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { PRINTER, running, app, booked, later, settle, quiet, HOUR_S } from './reported-job.helpers.mjs';

/** The interfaces whose numbers can come again (OctoPrint reports none, Creality's number is the start time). */
const REUSING = ['moonraker', 'prusalink', 'bambu'];
const first = { ...running, id: 1 };

/** A booked print with number 1 that finished while the app watched. @param {string} kind @param {object} [end] */
async function finished(kind, end = {}) {
  const a = await booked(kind, first);
  a.start()(await PRINTER[kind]({ ...first, state: 'FINISH', percent: 100, printed: 700, ...end }));
  await settle();
  return a;
}
/** One report of the printer arrives at a freshly started app. @param {any} a @param {string} kind @param {object} now */
async function report(a, kind, now) {
  a.start()(await PRINTER[kind]({ ...first, ...now }));
  await settle();
}
/** Name and state of every job. @param {any} a @returns {string[]} */
const list = (a) => a.jobs().map((j) => `${j.name} ${j.state}`);

for (const kind of REUSING) {
  for (const hours of [0, 1, 30, 24 * 10]) {
    test(`${kind}: number again for another file ${hours} h after the end → second job, second booking`, async () => {
      const a = await finished(kind);
      a.age(hours);
      await report(a, kind, { name: 'Deckel', percent: 5, printed: 100 });
      assert.deepEqual([list(a), a.prints().length], [['Halter FINISH', 'Deckel RUNNING'], 2]);
      await report(a, kind, { name: 'Deckel', percent: 40, printed: 700 });
      assert.deepEqual([a.jobs().length, a.prints().length], [2, 2], 'the next report belongs to the new job');
    });
    test(`${kind}: the same file again under the same number ${hours} h later → second booking`, async () => {
      const a = await finished(kind);
      a.age(hours);
      await report(a, kind, { percent: 5, printed: 100 });
      assert.deepEqual([a.jobs().length, a.prints().length], [2, 2]);
    });
    test(`${kind}: the same file again, start time not known yet, ${hours} h later → second booking`, async () => {
      const a = await finished(kind);
      a.age(hours);
      await report(a, kind, { percent: 0, printed: 0 });
      assert.deepEqual([a.jobs().length, a.prints().length], [2, 2]);
    });
  }
  test(`${kind}: the end was reported too early and the same print goes on → same job`, async () => {
    const a = await booked(kind, first);
    a.start()(await PRINTER[kind]({ ...first, state: 'FINISH', percent: 30, printed: 600 }));
    await settle();
    await report(a, kind, { percent: 35, printed: 640 });
    assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
  });
  test(`${kind}: the early end under the new number carries the old name → one job with the new name`, async () => {
    const a = app();
    await report(a, kind, { state: 'FINISH', percent: 100, printed: 700 });
    await report(a, kind, { name: 'Deckel', percent: 2, printed: 5 });
    assert.deepEqual([list(a), a.prints().length], [['Deckel RUNNING'], 1]);
  });
  test(`${kind}: the end of the print is reported again after a restart → nothing new`, async () => {
    const a = await finished(kind);
    a.age(1);
    await report(a, kind, { state: 'FINISH', percent: 100, printed: 700 + HOUR_S });
    assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
  });
  test(`${kind}: another file under the same number printed completely while the app was off → new job to book by hand`, async () => {
    const a = await finished(kind);
    a.age(5);
    await report(a, kind, { name: 'Deckel', state: 'FINISH', percent: 100, printed: 700 });
    assert.deepEqual([list(a), a.prints().length], [['Halter FINISH', 'Deckel FINISH'], 1]);
  });
  test(`${kind}: open job, app off, same number for another file → old one ends unseen, new one booked`, async () => {
    const a = await booked(kind, first);
    a.age(3);
    await report(a, kind, { name: 'Deckel', percent: 30, printed: 600 });
    assert.deepEqual([list(a), a.prints().length], [['Halter UNKNOWN', 'Deckel RUNNING'], 2]);
  });
  test(`${kind}: open job, app off, same number and file but progress fell → second booking`, async () => {
    const a = await booked(kind, first);
    a.age(3);
    await report(a, kind, { percent: 5, printed: 100 });
    assert.deepEqual([a.jobs().length, a.prints().length], [2, 2]);
  });
  test(`${kind}: open job, app off, same number and file, further along but started later → not booked, marked as doubt`, async () => {
    const a = await booked(kind, first);
    a.age(3);
    await report(a, kind, { percent: 80, printed: 900 });
    assert.deepEqual([a.jobs().length, a.prints().length, a.jobs()[1].doubt], [2, 1, 1]);
    assert.match(a.jobs()[1].book_reason, /same_print/);
  });
  test(`${kind}: job closed as unseen, the number comes again for another file → new job, the old one stays closed`, async () => {
    const a = await booked(kind, first);
    a.age(1);
    const r = a.start();
    quiet(r, await PRINTER[kind]({ ...first, state: 'IDLE', percent: 0, printed: 0 }));
    await report(a, kind, { name: 'Deckel', percent: 5, printed: 100 });
    assert.deepEqual([list(a), a.prints().length], [['Halter UNKNOWN', 'Deckel RUNNING'], 2]);
  });
  test(`${kind}: paused while the app was off, same number → same job`, async () => {
    const a = await booked(kind, first);
    await later(a, kind, { id: 1, state: 'PAUSE', percent: 30, printed: 600 + HOUR_S });
    assert.deepEqual([a.jobs().length, a.prints().length], [1, 1]);
  });
}

test('moonraker: finished more than a week ago, still reported as finished → cannot be told apart: a job marked as doubt, nothing booked', async () => {
  const a = await finished('moonraker');
  a.age(24 * 8);
  await report(a, 'moonraker', { state: 'FINISH', percent: 100, printed: 700 });
  assert.deepEqual([a.jobs().length, a.prints().length, a.jobs()[1].doubt], [2, 1, 1]);
  await report(a, 'moonraker', { state: 'FINISH', percent: 100, printed: 700 });
  assert.equal(a.jobs().length, 2, 'said once');
});

test('moonraker: the app stays on while the printer shows the finished print for weeks → nothing new', async () => {
  const a = await finished('moonraker');
  const r = a.start();
  const done = await PRINTER.moonraker({ ...first, state: 'FINISH', percent: 100, printed: 700 });
  r(done);
  a.age(24 * 20);
  r(done);
  await settle();
  assert.equal(a.jobs().length, 1);
});

// ---------- printer clock ----------
/** A Bambu report whose start time is the given one (seconds). @param {number} startS @param {object} [more] */
async function clocked(startS, more = {}) {
  const raw = await PRINTER.bambu({ ...running, ...more });
  raw.print.gcode_start_time = String(startS);
  return raw;
}
/** Now in seconds since 1970. */
const NOW_S = () => Math.floor(Date.now() / 1000);
for (const [label, startS] of [['years behind', () => Date.parse('2020-01-01T00:00:00Z') / 1000], ['two days ahead', () => NOW_S() + 48 * HOUR_S]]) {
  test(`a printer clock ${label}: the app's time counts, one job, booked today`, async () => {
    const a = app();
    const start = startS();
    const r = a.start();
    for (const percent of [30, 31]) r(await clocked(start, { percent }));
    await settle();
    assert.equal(a.jobs().length, 1);
    assert.ok(Math.abs(Date.parse(a.jobs()[0].started_at) - Date.now()) < 60000, a.jobs()[0].started_at);
    assert.equal(a.jobs()[0].start_exact, 0);
  });
}
test('a printer clock that is right keeps the printer start time', async () => {
  const a = app();
  const start = NOW_S() - 48 * HOUR_S;
  a.start()(await clocked(start));
  assert.deepEqual([Date.parse(a.jobs()[0].started_at), a.jobs()[0].start_exact], [start * 1000, 1]);
});

// ---------- message and buttons after an unseen end ----------
/** ntfy stand-in and the real notification module on the database of the app. @param {any} a @param {object} [extra] settings */
async function phone(a, extra = {}) {
  const got = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { got.push(`${req.headers.title || ''} ${body}`); res.writeHead(200); res.end('{}'); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const settings = { notify_channel: 'ntfy', ntfy_server: `http://127.0.0.1:${server.address().port}`, ntfy_topic: 't', ...extra };
  /** No webhooks, no job events. */
  const nothing = () => null;
  const notifications = createNotifications(/** @type {any} */ ({ db: a.db, getSettings: () => settings, featOn: () => false, getInterface: nothing, eventFromNotify: nothing }));
  /** Close the stand-in. */
  const close = () => { server.closeAllConnections(); server.close(); };
  return { got, notifications, close };
}
/** Print running, app off, printer briefly idle: "end not seen"; then it prints on. @param {any} a @param {any} n notifications */
async function unseenThenRunning(a, n) {
  a.age(1);
  const r = a.start(1, n);
  quiet(r, await PRINTER.moonraker({ ...first, state: 'IDLE', percent: 0, printed: 0 }));
  await new Promise((resolve) => setTimeout(resolve, 100)); // nothing is to be sent: only the time shows that
  r(await PRINTER.moonraker({ ...first, percent: 60, printed: 600 + HOUR_S }));
  return r;
}
const UNSEEN = /nicht gesehen/;

test('after "end not seen" the real end still sends the done message', async () => {
  const a = await booked('moonraker', first);
  const p = await phone(a);
  try {
    const r = await unseenThenRunning(a, p.notifications);
    assert.equal(p.got.filter((m) => UNSEEN.test(m)).length, 1);
    p.got.length = 0;
    r(await PRINTER.moonraker({ ...first, state: 'FINISH', percent: 100, printed: 700 + HOUR_S }));
    await new Promise((resolve) => setTimeout(resolve, 200)); // the local stand-in gets every destination within this time
    assert.equal(p.got.length, 1, 'the done message');
    assert.match(p.got[0], /Halter/);
  } finally { p.close(); }
});

test('an "end not seen" that still waits (quiet hours) is taken back when the print goes on', async () => {
  const a = await booked('moonraker', first);
  const hour = Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' }).format(new Date()).slice(0, 2));
  const p = await phone(a, { notify_quiet_from: hour, notify_quiet_to: (hour + 2) % 24 });
  try {
    await unseenThenRunning(a, p.notifications);
    assert.deepEqual(a.db.prepare('SELECT msg FROM notify_queue').all().filter((row) => UNSEEN.test(row.msg)), []);
  } finally { p.close(); }
});

test('buttons of an older message cannot rate a print that is running', async () => {
  const a = await booked('moonraker', first);
  const { ratePrint } = a.booking;
  const id = a.prints()[0].id;
  assert.equal(ratePrint(id, 'failed'), 'Der Druck läuft noch.');
  a.db.prepare('UPDATE prints SET review = 0').run(); // rated in the app while the end was unseen, then the print went on
  assert.equal(ratePrint(id, 'failed'), 'Der Druck läuft noch.');
  a.db.prepare("UPDATE printer_jobs SET ended_at = 'x'").run(); // ended, not finished off yet: still running for the buttons
  a.db.prepare('UPDATE prints SET review = 2').run();
  assert.equal(ratePrint(id, 'failed'), 'Der Druck läuft noch.');
});
