// Every destination of a notification (Telegram or ntfy, Telegram group, additional email) is delivered on its own: a failing one does not keep the
// others back, only it waits and is repeated, nobody gets a message twice (also across restarts), and the app version from before a way back, which
// reads the table notify_queue and sends every row to phone and mail, finds nothing there that the phone already has.
// Real notification module and real senders; Telegram, ntfy and the mail server are stand-ins in this process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pauseOver } from '../pause-over.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { namesInLogDelete } from '../../layerholm/lib/guests/guest-workshop.js';
import { smtpFake } from './notify-smtp.mjs';

const OWN = '42', GROUP = '-100', MAIL = 'mail';
/** Destinations that received something, in order, and the ones that are away. */
const got = [], down = new Set();
/** Looked at while a request to the group is on its way. */
function idle() {}
let whileSending = idle;

const smtp = await smtpFake(() => { got.push(MAIL); }, () => down.has(MAIL));
const realFetch = globalThis.fetch;
/** @param {any} url @param {any} options @returns {Promise<Response>} Telegram (401 while "down") */
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('https://api.telegram.org/'), `no network in this test: ${url}`);
  const chat = String(JSON.parse(String(options.body)).chat_id);
  if (chat === GROUP) whileSending();
  if (down.has(chat)) return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 });
  got.push(chat);
  return Response.json({ ok: true, result: {} });
};
test.after(() => { globalThis.fetch = realFetch; smtp.close(); });
/** The failures of this file are expected: keep the console quiet. */
console.error = () => {};

/** A fresh module on an empty database. @param {DatabaseSync} [db] an existing one, for a restart */
function build(db) {
  const fresh = db ?? new DatabaseSync(':memory:');
  if (!db) fresh.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  const settings = { smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none', smtp_from: 'w@example.org', tg_token: '1:token',
    tg_chat: OWN, tg_group: GROUP, tg_group_types: ['print', 'wish'], notify_channel: 'telegram', notify_email_extra: true, ui: { features: { email: true } } };
  /** No webhooks, no job events. */
  const nothing = () => null;
  /** The settings of this module. */
  const getSettings = () => settings;
  /** Every feature is on. */
  const featOn = () => true;
  const b = createNotifications(/** @type {any} */ ({ db: fresh, getSettings, featOn, getInterface: nothing, eventFromNotify: nothing }));
  got.length = 0; down.clear();
  return { b, settings, db: fresh };
}
/** Rows an older version would send again (the table). @param {DatabaseSync} db */
const table = (db) => db.prepare('SELECT msg FROM notify_queue').all().map((r) => JSON.parse(String(r.msg)));
/** What waits outside the table. @param {DatabaseSync} db */
const side = (db) => db.prepare("SELECT value FROM alert_state WHERE key GLOB 'resend:*'").all().map((r) => JSON.parse(String(r.value)).msg);
/** The destinations owed, in both places. @param {DatabaseSync} db */
const owed = (db) => [...table(db), ...side(db)].map((m) => m.to ?? 'all');
const MESSAGE = { title: 'T', text: 'x' };

const ALL = [OWN, GROUP, MAIL];
const SUBSETS = [[OWN], [GROUP], [MAIL], [OWN, GROUP], [OWN, MAIL], [GROUP, MAIL], ALL];
const NAME = { [OWN]: 'main', [GROUP]: 'group', [MAIL]: 'mail' };
for (const broken of SUBSETS) {
  for (const key of [null, 'k']) {
    test(`down: ${broken.map((d) => NAME[d]).join('+')}${key ? ', with one-time key' : ''}: the others get it once, only the broken ones are repeated`, async () => {
      const { b, db } = build();
      broken.forEach((d) => down.add(d));
      assert.equal(await b.notify('print', key, MESSAGE), !broken.includes(OWN));
      const healthy = ALL.filter((d) => !broken.includes(d));
      assert.deepEqual(got, healthy);
      const stillOwed = broken.length === ALL.length ? ['all'] : [broken.map((d) => NAME[d])];
      assert.deepEqual(owed(db).map((to) => (to.length === ALL.length ? 'all' : to)), stillOwed);
      for (const d of broken) assert.match(String(b.lastError()), { [OWN]: /^Telegram: /, [GROUP]: /Telegram-Gruppe: /, [MAIL]: /E-Mail: / }[d]);
      assert.equal(table(db).length, broken.includes(OWN) ? 1 : 0, 'the table holds only what the phone does not have');
      await b.flushQuiet();
      assert.deepEqual(got, healthy, 'still away: nothing is sent again to the healthy ones');
      down.clear();
      const restarted = build(db).b; // the app starts again: what is owed is in the database
      pauseOver(db);
      await restarted.flushQuiet();
      await restarted.flushQuiet();
      assert.deepEqual(got.sort(), [...broken].sort(), 'each broken destination exactly once');
      assert.deepEqual(owed(db), []);
    });
  }
}

test('the errors are per destination and go away one by one', async () => {
  const { b, db } = build();
  down.add(GROUP); down.add(MAIL);
  await b.notify('print', null, MESSAGE);
  assert.match(String(b.lastError()), /^Telegram-Gruppe: .* · E-Mail: /);
  down.delete(GROUP);
  pauseOver(db);
  await b.flushQuiet();
  assert.match(String(b.lastError()), /^E-Mail: /);
});

test('a lasting wrong login ends after the deadline per destination; the key is free again only if the phone never had it', async () => {
  for (const broken of [OWN, GROUP]) {
    const { b, db } = build();
    down.add(broken);
    await b.notify('print', 'k', MESSAGE);
    const old = new Date(Date.now() - 4 * 86400000).toISOString();
    db.prepare('UPDATE notify_queue SET ts = ?').run(old);
    db.prepare("UPDATE alert_state SET value = json_set(value, '$.ts', ?) WHERE key GLOB 'resend:*'").run(old);
    await b.flushQuiet();
    assert.deepEqual(owed(db), [], NAME[broken]);
    assert.match(String(b.lastError()), /verworfen/);
    assert.equal(!!db.prepare("SELECT 1 FROM alert_state WHERE key = 'n:k'").get(), broken !== OWN, NAME[broken]);
  }
});

test('a destination switched off meanwhile is dropped, not sent elsewhere', async () => {
  const { b, settings, db } = build();
  down.add(GROUP);
  await b.notify('print', null, MESSAGE);
  down.clear(); got.length = 0;
  settings.tg_group = '';
  await b.flushQuiet();
  assert.deepEqual(got, []);
  assert.deepEqual(owed(db), []);
  assert.equal(b.lastError(), null);
});

test('deleting a guest also removes what only the group still waits for', async () => {
  const { b, db } = build();
  down.add(GROUP);
  await b.notify('wish', null, { title: 'Neuer Druckwunsch', text: 'Max: Vase' });
  await b.notify('wish', null, { title: 'Neuer Druckwunsch', text: 'Erika: Vase' });
  assert.equal(side(db).length, 2);
  namesInLogDelete(db, ['Max']);
  assert.deepEqual(side(db).map((m) => m.text), ['Erika: Vase']);
});

test('the same message failing again at the mail alone waits only once', async () => {
  const { b, db } = build();
  down.add(MAIL);
  await b.notify('print', null, MESSAGE);
  await b.notify('print', null, MESSAGE);
  assert.equal(side(db).length, 1);
});

test('a row left by a killed process that owes only the group does not free the key at the deadline', async () => {
  const { b, db } = build();
  down.add(GROUP);
  db.prepare("INSERT INTO alert_state (key, value) VALUES ('n:k', 'x')").run();
  db.prepare('INSERT INTO notify_queue (ts, type, msg) VALUES (?, ?, ?)')
    .run(new Date(Date.now() - 4 * 86400000).toISOString(), 'print', JSON.stringify({ ...MESSAGE, queue_key: 'k', to: ['group'] }));
  await b.flushQuiet();
  assert.equal(table(db).length, 0);
  assert.ok(db.prepare("SELECT 1 FROM alert_state WHERE key = 'n:k'").get());
});

test('what has arrived is noted at once: a process killed in the middle of a sending does not send it again', async () => {
  const { b, db } = build();
  const seen = [];
  /** The stored row while the second destination is still on its way. */
  whileSending = () => { seen.push(owed(db)); };
  await b.notify('print', 'k', MESSAGE);
  /** Stop looking. */
  whileSending = idle;
  assert.deepEqual(seen, [[['group', 'mail']]]);
});

test('a message taken back waits nowhere any more: not for the phone, not for the group, not for the mail', async () => {
  for (const broken of SUBSETS) {
    const { b, db } = build();
    broken.forEach((d) => down.add(d));
    await b.notify('print', 'job:1', MESSAGE);
    await b.notify('print', 'job:2', { title: 'other', text: 'y' });
    b.withdraw('job:1');
    assert.equal([...table(db), ...side(db)].filter((m) => m.title === 'T').length, 0, broken.map((d) => NAME[d]).join('+'));
    assert.ok([...table(db), ...side(db)].length >= 1, 'the other message stays');
    assert.equal(db.prepare("SELECT 1 FROM alert_state WHERE key = 'n:job:1'").get(), undefined, 'the key is free');
  }
});

test('a message taken back while it waits for its turn is not sent', async () => {
  const { b } = build();
  const sent = [];
  /** Take the second one back while the first is on its way. */
  whileSending = () => { b.withdraw('job:2'); };
  try {
    const first = b.notify('print', 'job:1', MESSAGE);
    const second = b.notify('print', 'job:2', MESSAGE).then((arrived) => sent.push(arrived));
    await Promise.all([first, second]);
  } finally { whileSending = idle; }
  assert.deepEqual([sent, got.filter((d) => d === OWN).length], [[false], 1]);
});
