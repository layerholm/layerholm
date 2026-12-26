// A receiver that refuses one message for its content (webhook 400/413/415/422, Telegram „message is too long“, ntfy 413) must not hold
// the ones behind it: it waits aside, is given up after five attempts with a log line and a note, and everything else (login, unknown
// address, rate limit, server or network trouble) still holds the queue. Real webhook and notification modules, the receivers are local
// servers or a replaced fetch in the shape of the Bot API (https://core.telegram.org/bots/api#making-requests). The clock is moved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInterface } from '../../layerholm/lib/core/interface.js';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { sendTelegram, sendNtfy } from '../../layerholm/lib/mail/notify.js';
import { paceOf, retryAfterMs } from '../../layerholm/lib/mail/retry-pace.js';
import { waitUntil } from '../helpers.mjs';
import { smtpFake } from './notify-smtp.mjs';
import { clock, logOf, receiver, database, WEB } from '../send-harness.mjs';

/** The webhooks on a database (a second call on the same one is a restart), with the admin routes. @param {import('node:sqlite').DatabaseSync} db */
function hooks(db) {
  const answer = { body: /** @type {any} */ (null) };
  /** Keep the answer of a route. */
  const send = (_res, _status, body) => { answer.body = body; };
  const it = createInterface(/** @type {any} */ ({ db, HttpError: Error, featOn: () => true, ...WEB, send }));
  /** Call an admin route. @param {string} method @param {string[]} parts */
  const route = async (method, ...parts) => { await it.handle({ method }, {}, ['interface', 'hooks', ...parts], { role: 'admin' }); return answer.body; };
  return { ...it, route };
}

/** A webhook to a new receiver. @param {import('node:test').TestContext} t */
async function webhook(t) {
  const move = clock(t), log = logOf(t), r = await receiver(t), db = database(), it = hooks(db);
  db.prepare("INSERT INTO webhooks (name, url, secret) VALUES ('w', ?, 's')").run(r.url);
  /** Messages still owed. */
  const waiting = () => Number(db.prepare("SELECT COUNT(*) AS n FROM alert_state WHERE key GLOB 'hook:*'").get().n);
  /** Fire and wait until the attempts are over. @param {string} title @param {number} calls @param {object} [more] */
  const fire = async (title, calls, more = {}) => {
    it.fire('printer', null, { title, text: '', ...more });
    assert.ok(await waitUntil(() => r.got.length >= calls), `${calls} calls, got ${r.got.join()}`);
    await it.flush();
  };
  return { move, log, r, db, it, waiting, fire };
}

/** The pauses of a refused message: 1, 5, 15, 60 minutes, not a moment earlier. @param {{ got: string[] }} r @param {any} it @param {(m: number) => void} move */
async function fourMoreAttempts(r, it, move) {
  for (const [tries, minutes] of [[2, 1], [3, 5], [4, 15], [5, 60]]) {
    const before = r.got.length;
    move(minutes - 0.2);
    await it.flush();
    assert.equal(r.got.length, before, `not before ${minutes} minutes are over`);
    move(0.2);
    await it.flush();
    assert.equal(r.got.length, before + 1, `attempt ${tries}`);
  }
}

for (const status of [400, 413, 415, 422]) {
  test(`webhook: HTTP ${status} for one message lets the next ones pass, after five attempts it is given up with a note`, async (t) => {
    const { move, log, r, db, it, waiting, fire } = await webhook(t);
    r.answer = (title) => [title === 'bad' ? status : 200];
    await fire('bad', 1);
    await fire('good', 2);
    assert.deepEqual(r.taken, ['good'], 'the refused message does not hold the next one');
    assert.equal(waiting(), 1);
    assert.equal(paceOf(db, 'hook:1'), null, 'the webhook itself works');
    await fourMoreAttempts(r, it, move);
    assert.equal(waiting(), 0);
    assert.equal(log.length, 2, log.join('\n'));
    assert.match(log[1], new RegExp(`verworfen.*${status}.*bad`));
    const [hook] = (await it.route('GET')).hooks;
    assert.match(hook.dropped, new RegExp(`^1 Meldung verworfen, weil der Empfänger ihren Inhalt ablehnt \\(HTTP ${status}\\)`));
    r.answer = () => [200];
    await it.route('POST', '1', 'test');
    assert.equal((await it.route('GET')).hooks[0].dropped, null, 'a successful test removes the note');
  });
}

for (const status of [401, 403, 404, 410, 429, 500, 503]) {
  test(`webhook: HTTP ${status} holds the queue as before`, async (t) => {
    const { r, waiting, fire } = await webhook(t);
    r.answer = () => [status];
    await fire('first', 1);
    await fire('second', 2);
    assert.deepEqual(r.got, ['first', 'first'], 'the second waits behind the first');
    assert.equal(waiting(), 2);
  });
}

test('webhook: a refused message survives a restart, and a change by hand starts it over', async (t) => {
  const { move, r, db, waiting, fire } = await webhook(t);
  r.answer = () => [422];
  await fire('bad', 1);
  const again = hooks(db);
  await again.flush();
  assert.equal(r.got.length, 1, 'the restart does not end the pause');
  move(1);
  await again.flush();
  assert.equal(JSON.parse(db.prepare("SELECT value FROM alert_state WHERE key GLOB 'hook:*'").get().value).aside.tries, 2);
  r.answer = () => [200];
  await again.route('PUT', '1');
  await again.flush();
  assert.deepEqual(r.taken, ['bad']);
  assert.equal(waiting(), 0);
});

test('webhook: deleting it removes the note', async (t) => {
  const { move, r, db, it, fire } = await webhook(t);
  r.answer = () => [400];
  await fire('bad', 1);
  for (const minutes of [1, 5, 15, 60]) { move(minutes); await it.flush(); }
  assert.ok(db.prepare("SELECT 1 FROM alert_state WHERE key = 'dropped:hook:1'").get());
  await it.route('DELETE', '1');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM alert_state').get().n, 0);
});

test('webhook: an urgent message goes out at once, although another waits aside and the receiver asked to wait', async (t) => {
  const { r, fire } = await webhook(t);
  r.answer = (title) => [title === 'bad' ? 400 : 200];
  await fire('bad', 1);
  await fire('alarm', 2, { urgent: true });
  r.answer = () => [429, { 'Retry-After': '600' }];
  await fire('plain', 3);
  r.answer = () => [200];
  await fire('later', 3);
  assert.equal(r.got.length, 3, 'a new message respects Retry-After');
  await fire('fire', 4, { urgent: true });
  assert.ok(await waitUntil(() => r.taken.length === 4), r.taken.join());
  assert.deepEqual(r.taken, ['alarm', 'fire', 'plain', 'later']);
});

for (const [name, header, minutes] of [['seconds', () => '600', 10], ['a date', () => new Date(Date.now() + 600_000).toUTCString(), 10],
  ['more than an hour', () => '86400', 60]]) {
  test(`webhook: 503 with Retry-After as ${name} is kept, at most one hour`, async (t) => {
    const { move, r, it, fire } = await webhook(t);
    r.answer = () => [503, { 'Retry-After': header() }];
    await fire('first', 1);
    r.answer = () => [200];
    move(minutes - 0.5);
    await it.flush();
    assert.equal(r.got.length, 1, 'still waiting');
    move(0.5);
    await it.flush();
    assert.deepEqual(r.taken, ['first']);
  });
}

test('retryAfterMs: only 429 and 503, seconds or date, capped, nonsense ignored', () => {
  assert.equal(retryAfterMs(429, '30'), 30_000);
  assert.equal(retryAfterMs(503, 30), 30_000);
  assert.equal(retryAfterMs(500, '30'), 0);
  assert.equal(retryAfterMs(429, '99999'), 3_600_000);
  for (const value of [undefined, null, '', 'bald', '-5', 'Thu, 01 Jan 1970 00:00:00 GMT']) assert.equal(retryAfterMs(429, value), 0, String(value));
});

/** The phone notifications on a database. @param {import('node:sqlite').DatabaseSync} db @param {Record<string, any>} settings */
function phone(db, settings) {
  /** The settings of the test. */
  const getSettings = () => settings;
  /** A route answers with its body. */
  const reply = (_res, _status, body) => body;
  return createNotifications(/** @type {any} */ ({ db, featOn: () => true, HttpError: Error,
    ...WEB, getSettings, reply, setSettingValue: WEB.logEvent, getInterface: WEB.logEvent, eventFromNotify: WEB.logEvent }));
}

/** Replace fetch by a Bot API that answers per message title. @param {import('node:test').TestContext} t @param {(body: any) => any} answer */
function botApi(t, answer) {
  const got = /** @type {any[]} */ ([]);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(String(options.body));
    got.push(body);
    const no = answer(body);
    return no ? Response.json({ ok: false, error_code: no[0], description: no[1], ...(no[2] ? { parameters: no[2] } : {}) }, { status: no[0] })
      : Response.json({ ok: true, result: {} });
  });
  /** Title of each call. */
  const titles = () => got.map((b) => /<b>(?:(?:🌙 )?\d{1,2}:\d{2} · )?(.*?)<\/b>/.exec(b.text)?.[1]);
  return { got, titles };
}

const TELEGRAM = { notify_channel: 'telegram', tg_token: 't', tg_chat: '1' };

/** Telegram with the queue. @param {import('node:test').TestContext} t @param {(body: any) => any} answer */
function telegram(t, answer) {
  const move = clock(t), log = logOf(t), db = database(), api = botApi(t, answer);
  return { move, log, db, api, app: phone(db, TELEGRAM) };
}

for (const [status, description] of [[400, 'Bad Request: message is too long'], [413, 'Request Entity Too Large']]) {
  test(`telegram: ${status} „${description}“ lets the next ones pass, is given up after five attempts, a test removes the note`, async (t) => {
    let broken = true;
    const { move, log, db, api, app } = telegram(t, (b) => (broken && b.text.includes('bad') ? [status, description] : null));
    assert.equal(await app.notify('print', null, { title: 'bad', text: 'x' }), false);
    assert.equal(await app.notify('print', null, { title: 'good', text: 'x' }), true, 'the next one does not wait behind it');
    assert.equal(paceOf(db, 'notify:main'), null);
    for (const minutes of [1, 5, 15, 60]) {
      const before = api.got.length;
      move(minutes - 0.2);
      await app.flushQuiet();
      assert.equal(api.got.length, before, `not before ${minutes} minutes are over`);
      move(0.2);
      await app.flushQuiet();
      assert.equal(api.got.length, before + 1);
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 0);
    assert.match(log.join('\n'), /verworfen.*bad/);
    assert.match(String(app.lastError()), /1 Meldung verworfen.*Eine Testnachricht entfernt den Hinweis/);
    broken = false;
    await app.notifyRoutes(/** @type {any} */ ({ req: {}, res: {}, url: new URL('http://x/'), method: 'POST', action: 'test' }));
    assert.equal(app.lastError(), null);
  });
}

test('telegram: an unknown chat (400 as well) holds the queue and loses nothing', async (t) => {
  const { db, api, app } = telegram(t, () => [400, 'Bad Request: chat not found']);
  await app.notify('print', null, { title: 'first', text: 'x' });
  await app.notify('print', null, { title: 'second', text: 'x' });
  assert.deepEqual(api.titles(), ['first', 'first']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 2);
  assert.ok(paceOf(db, 'notify:main'));
});

test('telegram: 429 keeps the time it names, urgent messages still go out', async (t) => {
  let busy = true;
  const { move, api, app } = telegram(t, () => (busy ? [429, 'Too Many Requests: retry after 600', { retry_after: 600 }] : null));
  await app.notify('print', null, { title: 'first', text: 'x' });
  busy = false;
  await app.notify('print', null, { title: 'second', text: 'x' });
  move(9);
  await app.flushQuiet();
  assert.deepEqual(api.titles(), ['first'], 'nothing before the time it named');
  await app.notify('hms', null, { title: 'alarm', text: 'x', urgent: true });
  assert.ok(await waitUntil(() => api.got.length === 4), api.titles().join());
  assert.deepEqual(api.titles(), ['first', 'alarm', 'first', 'second']);
});

test('telegram: a text too long for one message arrives whole in parts, the buttons at the last', async (t) => {
  const { got } = botApi(t, (b) => (b.text.length > 4096 ? [400, 'Bad Request: message is too long'] : null));
  const lines = Array.from({ length: 300 }, (_, i) => `Zeile ${i} ${'x'.repeat(30)}`);
  await sendTelegram({ token: 't', chat: 1 }, { title: 'T', text: lines.join('\n'), buttons: [[{ text: 'ok', data: 'd' }]] });
  assert.ok(got.length > 1);
  assert.equal(got.map((b) => b.text).join('').match(/Zeile \d+ /g)?.length, 300);
  assert.deepEqual(got.map((b) => !!b.reply_markup), got.map((_, i) => i === got.length - 1));
});

test('telegram: formatting Telegram cannot read is sent again as plain text', async (t) => {
  const { got } = botApi(t, (b) => (b.parse_mode ? [400, 'Bad Request: can\'t parse entities: Unsupported start tag'] : null));
  await sendTelegram({ token: 't', chat: 1 }, { title: 'A & B', text: '', html: '<b>5 &lt; 6</b>' });
  assert.equal(got[1].text, 'A & B\n5 < 6');
  assert.equal(got.length, 2);
});

for (const code of [552, 554]) {
  test(`email: ${code} to the message itself refuses that one mail only`, async (t) => {
    logOf(t);
    const got = /** @type {string[]} */ ([]);
    let refuse = code;
    const smtp = await smtpFake((mail) => got.push(mail), () => false, () => refuse);
    t.after(smtp.close);
    const db = database();
    const app = phone(db, { notify_channel: 'email', notify_email_to: 'a@example.org', smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none',
      smtp_from: 'b@example.org', ui: { features: { email: true } } });
    await app.notify('print', null, { title: 'bad', text: 'x' });
    refuse = 0;
    await app.notify('print', null, { title: 'good', text: 'x' });
    assert.equal(got.length, 1, 'the refused mail does not hold the next one');
    assert.equal(paceOf(db, 'notify:main'), null);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 1);
  });
}

/** ntfy behind a receiver. @param {import('node:test').TestContext} t */
async function ntfy(t) {
  const move = clock(t), log = logOf(t), r = await receiver(t), db = database();
  return { move, log, r, db, app: phone(db, { notify_channel: 'ntfy', ntfy_server: r.base, ntfy_topic: 'refused_test' }) };
}

/** Error body of ntfy. @param {number} code */
const ntfyError = (code) => JSON.stringify({ code, http: Math.floor(code / 100), error: 'x' });

for (const [status, code] of [[413, 41303], [400, 40057]]) {
  test(`ntfy: ${status} (${code}) refuses one message only`, async (t) => {
    const { r, db, app } = await ntfy(t);
    r.answer = (title) => (title === 'bad' ? [status, {}, ntfyError(code)] : [200]);
    await app.notify('print', null, { title: 'bad', text: 'x' });
    await app.notify('print', null, { title: 'good', text: 'x' });
    assert.deepEqual(r.taken, ['good']);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 1);
  });
}

test('ntfy: a topic it does not take (400 40009) holds the queue', async (t) => {
  const { r, app } = await ntfy(t);
  r.answer = () => [400, {}, ntfyError(40009)];
  await app.notify('print', null, { title: 'first', text: 'x' });
  await app.notify('print', null, { title: 'second', text: 'x' });
  assert.deepEqual(r.got, ['first', 'first']);
});

test('ntfy: the same message waiting aside is kept only once', async (t) => {
  const { r, db, app } = await ntfy(t);
  r.answer = () => [413, {}, ntfyError(41303)];
  await app.notify('print', null, { title: 'bad', text: 'x' });
  await app.notify('print', null, { title: 'bad', text: 'x' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 1);
});

test('ntfy: a long text the server does not take is sent again shortened', async (t) => {
  const bodies = /** @type {string[]} */ ([]);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    bodies.push(JSON.parse(String(options.body)).message);
    return Buffer.byteLength(bodies.at(-1) ?? '') > 4096 ? new Response(ntfyError(40014), { status: 400 }) : Response.json({ id: 'a' });
  });
  await sendNtfy({ topic: 't' }, { title: 'T', text: 'ü'.repeat(3000) });
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /^ü+ … Den Rest siehst du in der App\.$/);
});

test('ntfy: after a failed test message, a new message does not queue up behind one that only waits aside', async (t) => {
  const { r, app } = await ntfy(t);
  r.answer = (title) => (title === 'bad' ? [413, {}, ntfyError(41303)] : [200]);
  await app.notify('print', null, { title: 'bad', text: 'x' });
  r.answer = () => [500];
  await assert.rejects(() => app.notifyRoutes(/** @type {any} */ ({ req: {}, res: {}, url: new URL('http://x/'), method: 'POST', action: 'test' })));
  r.answer = () => [200];
  assert.equal(await app.notify('print', null, { title: 'good', text: 'x' }), true);
});
