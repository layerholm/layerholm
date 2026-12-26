// Pictures and time-lapses to Telegram: the image and the video arrive with the right name, type and caption, an oversized video stays out,
// and a refused picture or video never keeps the text back. Telegram is a stand-in for fetch.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { sendTelegram } from '../../layerholm/lib/mail/notify.js';
import { sendPhoto, sendVideo } from '../../layerholm/lib/bot/bot-telegram.js';

/** What went out, and how methods are answered (default: ok). */
let sent = [], answers = {};
mock.method(globalThis, 'fetch', async (url, options) => {
  const method = String(url).split('/').pop();
  assert.match(String(url), /^https:\/\/api\.telegram\.org\/bot1%3Aabc\//);
  const body = options.body instanceof FormData ? Object.fromEntries(options.body) : JSON.parse(options.body);
  sent.push({ method, body });
  if (answers[method] === 'offline') throw new TypeError('fetch failed');
  return Response.json(answers[method] || { ok: true }, { status: answers[method]?.error_code || 200 });
});
const errors = mock.method(console, 'error', () => {});
/** Forget what went out. @param {object} [how] answers by method */
const reset = (how = {}) => { sent = []; answers = how; errors.mock.resetCalls(); };
const target = { token: '1:abc', chat: 42 };
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]), jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]), mp4 = Buffer.from('0000ftyp');
const title = `Fertig ${'x'.repeat(1100)}`;

test('message with picture and time-lapse: picture, video, then the text', async () => {
  for (const [image, name, type] of [[png, /\.png$/, 'image/png'], [jpeg, /\.jpg$/, 'image/jpeg']]) {
    reset();
    await sendTelegram(target, { title, text: 'Text', photo: image, video: mp4 });
    assert.deepEqual(sent.map((s) => s.method), ['sendPhoto', 'sendVideo', 'sendMessage']);
    const [photo, video] = sent.map((s) => s.body);
    assert.deepEqual([photo.chat_id, name.test(photo.photo.name), photo.photo.type, photo.photo.size, photo.caption.length], ['42', true, type, 4, 1000]);
    assert.deepEqual([video.chat_id, /\.mp4$/.test(video.video.name), video.video.type, video.supports_streaming, video.caption.length], ['42', true, 'video/mp4', 'true', 1000]);
  }
});

test('a video of 45 MB or more is not uploaded', async () => {
  reset();
  await sendTelegram(target, { title: 'T', text: 'Text', video: Buffer.alloc(45 * 1024 * 1024) });
  assert.deepEqual(sent.map((s) => s.method), ['sendMessage']);
});

test('refused picture or video: the text still goes out and the log says why', async () => {
  for (const how of [{ sendPhoto: { ok: false, error_code: 400, description: 'bad photo' }, sendVideo: { ok: false, error_code: 413 } }, { sendVideo: 'offline' }]) {
    reset(how);
    await sendTelegram(target, { title: 'T', text: 'Text', photo: how.sendPhoto ? jpeg : undefined, video: mp4 });
    assert.equal(sent.at(-1).method, 'sendMessage');
    const log = errors.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
    assert.match(log, how.sendPhoto ? /Telegram-Foto nicht gesendet.*bad photo[\s\S]*Zeitraffer abgelehnt \(HTTP 413\)/ : /Zeitraffer nicht gesendet/);
  }
});

test('bot: camera picture and time-lapse as an answer', async () => {
  reset();
  await sendPhoto({ tg_token: '1:abc' }, '42', jpeg, 'Drucker 1');
  assert.deepEqual([sent[0].method, sent[0].body.chat_id, sent[0].body.caption, sent[0].body.photo.type], ['sendPhoto', '42', 'Drucker 1', 'image/jpeg']);
  assert.equal(await sendVideo({ tg_token: '1:abc' }, '42', 7, mp4, 'Film'), true);
  assert.deepEqual([sent[1].body.reply_to_message_id, sent[1].body.caption, /\.mp4$/.test(sent[1].body.video.name)], ['7', 'Film', true]);
  reset({ sendPhoto: { ok: false, error_code: 400 }, sendVideo: { ok: false, error_code: 400 } });
  await assert.rejects(sendPhoto({ tg_token: '1:abc' }, '42', jpeg, ''), /Telegram 400/);
  assert.equal(await sendVideo({ tg_token: '1:abc' }, '42', 7, mp4, ''), false);
  reset({ sendVideo: 'offline' });
  assert.equal(await sendVideo({ tg_token: '1:abc' }, '42', 7, mp4, ''), false);
});
