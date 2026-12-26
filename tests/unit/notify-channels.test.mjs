// Unit test: every kind of message reaches every channel that is on (Telegram, ntfy, email, the additional mail, the Telegram group), and a channel that
// does not take it says so in words, keeps the message and never counts it as sent. Real notification module, real senders and real mail client.
// Stand-ins and their sources:
//  - Telegram: {ok, result} or {ok:false, error_code, description, parameters}; the codes "are subject to change", so the app goes by the HTTP status.
//    https://core.telegram.org/bots/api#making-requests (the description texts themselves are not documented)
//  - ntfy: a publish is answered with the message as JSON, https://docs.ntfy.sh/subscribe/api/#json-message-format
//  - SMTP: reply codes of RFC 5321, https://www.rfc-editor.org/rfc/rfc5321
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pauseOver } from '../pause-over.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { smtpFake } from './notify-smtp.mjs';

const mails = [];
const smtp = await smtpFake((mail) => { mails.push(mail); });
const SMTP_PORT = smtp.port;

/** What went out by HTTP, and how the next calls are answered (null = accepted). */
const posts = [];
let failure = null;
const realFetch = globalThis.fetch;
/** @param {any} url @param {any} options @returns {Promise<Response>} Telegram and ntfy, nothing else */
globalThis.fetch = async (url, options) => {
  const telegram = String(url).startsWith('https://api.telegram.org/');
  assert.ok(telegram || String(url) === 'https://ntfy.example', `no network in this test: ${url}`);
  if (failure) return failure();
  const sent = JSON.parse(String(options.body));
  posts.push({ to: telegram ? String(sent.chat_id) : 'ntfy', title: telegram ? sent.text : sent.title });
  return Response.json(telegram ? { ok: true, result: { message_id: 1 } } : { id: 'abc', time: 1, event: 'message', topic: sent.topic });
};
test.after(() => { globalThis.fetch = realFetch; smtp.close(); });

/** The notification module on an empty database. @param {Record<string, any>} more settings @returns {{ b: any, settings: any, db: DatabaseSync }} */
function build(more) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  const settings = { smtp_host: '127.0.0.1', smtp_port: SMTP_PORT, smtp_secure: 'none', smtp_from: 'w@example.org', tg_token: '1:token', tg_chat: '42',
    ntfy_server: 'https://ntfy.example', ntfy_topic: 't', notify_channel: 'telegram', ui: { features: { email: true, tg_group: true } }, ...more };
  /** Error with the status the module expects. */
  const b = createNotifications(/** @type {any} */ ({ db, HttpError: class extends Error { constructor(code, text) { super(text); this.code = code; } },
    /** Events are not part of this test. */
    getSettings: () => settings, featOn: (k) => !!settings.ui.features[k], getInterface: () => null, eventFromNotify: () => {},
    reply: (res, code, body) => body }));
  return { b, settings, db };
}
/** Forget what went out and stop failing. */
const clear = () => { mails.length = 0; posts.length = 0; failure = null; };
/** The messages still waiting, in both places (lib/mail/notify-queue.js). */
const waiting = (db) => [...db.prepare('SELECT msg FROM notify_queue').all().map((r) => JSON.parse(String(r.msg))),
  ...db.prepare("SELECT value FROM alert_state WHERE key GLOB 'resend:*'").all().map((r) => JSON.parse(String(r.value)).msg)];
/** Run without the console lines of the failures. @param {() => Promise<any>} fn */
async function quietly(fn) {
  const old = console.error;
  /** Swallow the console line. */
  console.error = () => {};
  try { return await fn(); } finally { console.error = old; }
}

for (const [channel, more] of [['telegram', {}], ['telegram', { notify_email_extra: true }], ['ntfy', {}], ['ntfy', { notify_email_extra: true }],
  ['email', {}]]) {
  const extra = 'notify_email_extra' in more;
  test(`every kind reaches ${channel}${extra ? ' and the additional mail' : ''}`, async () => {
    const { b } = build({ notify_channel: channel, ...more });
    for (const kind of Object.keys(b.NOTIFY_TYPES)) {
      clear();
      assert.equal(await b.notify(kind, null, { title: `T ${kind}`, text: 'x' }), true, kind);
      const want = channel === 'email' ? [] : [channel === 'ntfy' ? 'ntfy' : '42'];
      assert.deepEqual(posts.map((p) => p.to), want, `${kind}: phone`);
      assert.ok(posts.every((p) => p.title.includes(`T ${kind}`)), kind);
      assert.equal(mails.length, channel === 'email' || extra ? 1 : 0, `${kind}: mail`);
      if (mails.length) assert.match(mails[0], new RegExp(`^Subject: T ${kind}$`, 'm'), kind);
    }
  });
}

test('the Telegram group gets every kind it is set to, without the own chat losing it', async () => {
  const { b } = build({ tg_group: '-100', tg_group_types: undefined });
  const chosen = b.notifyConfig().tg_group_types;
  for (const kind of Object.keys(b.NOTIFY_TYPES)) {
    clear();
    await b.notify(kind, null, { title: `T ${kind}`, text: 'x' });
    assert.deepEqual(posts.map((p) => p.to), chosen.includes(kind) || kind === 'safety' ? ['42', '-100'] : ['42'], kind); // safety messages always reach the group
  }
  assert.ok(chosen.every((k) => k in b.NOTIFY_TYPES), 'the default choice names only kinds that exist');
});

test('the additional mail fails: it alone waits and goes out later, the phone gets no second message', async () => {
  clear();
  const { b, settings, db } = build({ notify_email_extra: true, smtp_port: 1 });
  await quietly(async () => { assert.equal(await b.notify('print', 'k', { title: 'T', text: 'x' }), true); });
  assert.deepEqual(waiting(db).map((m) => [m.title, m.to, m.queue_key]), [['T', ['mail'], undefined]]);
  await quietly(() => b.flushQuiet());
  assert.equal(waiting(db).length, 1, 'mail server still away: nothing is dropped');
  settings.smtp_port = SMTP_PORT;
  pauseOver(db);
  await b.flushQuiet();
  assert.equal(mails.length, 1);
  assert.equal(posts.length, 1, 'Telegram once');
  assert.equal(waiting(db).length, 0);
  assert.equal(b.lastError(), null);
});

test('a waiting message whose mail fails on the second try keeps only the mail', async () => {
  clear();
  const { b, settings, db } = build({ notify_email_extra: true, smtp_port: 1 });
  failure = () => Promise.reject(new TypeError('fetch failed'));
  await quietly(() => b.notify('print', 'k', { title: 'T', text: 'x' }));
  clear();
  pauseOver(db);
  await quietly(() => b.flushQuiet());
  assert.equal(posts.length, 1);
  assert.deepEqual(waiting(db).map((m) => m.to), [['mail']]);
  settings.notify_email_extra = false;
  await b.flushQuiet();
  assert.equal(waiting(db).length, 0, 'mail switched off: the waiting mail is dropped');
  assert.equal(posts.length, 1);
});

/** How a service can fail → what the owner must be able to read. */
const FAILURES = [
  ['unreachable', () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), /nicht erreichbar/],
  ['timeout', () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), /keine Antwort/],
  ['login', () => Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 }), /Token ist falsch|verlangt eine Anmeldung/],
  ['rate limit', () => Response.json({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 30 } }, { status: 429 }),
    /Zu viele Nachrichten/],
  ['garbled 200', () => new Response('<html>Anmelden im WLAN</html>'), /unverständliche Antwort/],
  ['server error', () => new Response('Bad Gateway', { status: 502 }), /502/],
];
for (const channel of ['telegram', 'ntfy']) {
  for (const [name, answer, words] of FAILURES) {
    test(`${channel}, ${name}: not counted as sent, message waits, the owner reads why`, async () => {
      clear();
      const { b, db } = build({ notify_channel: channel });
      failure = answer;
      await quietly(async () => { assert.equal(await b.notify('hms', null, { title: 'T', text: 'x' }), false); });
      assert.match(String(b.lastError()), words);
      assert.doesNotMatch(String(b.lastError()), /fetch failed|aborted/);
      assert.equal(waiting(db).length, 1);
      await assert.rejects(() => b.notifyRoutes({ req: {}, res: {}, url: new URL('http://x/'), method: 'POST', action: 'test' }), words, 'test button');
      failure = null;
      pauseOver(db);
      await b.flushQuiet();
      assert.equal(posts.length, 1);
      assert.equal(waiting(db).length, 0);
    });
  }
}

test('Telegram: unknown chat and "find chat" say what to do', async () => {
  clear();
  const { b } = build({});
  failure = () => Response.json({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }, { status: 400 });
  await quietly(() => b.notify('print', null, { title: 'T', text: 'x' }));
  assert.match(String(b.lastError()), /Chat ist unbekannt/);
  failure = FAILURES[0][1];
  await assert.rejects(() => b.notifyRoutes({ req: {}, res: {}, url: new URL('http://x/'), method: 'POST', action: 'tg-find' }), /nicht erreichbar/);
});
