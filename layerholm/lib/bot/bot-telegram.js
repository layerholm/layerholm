// Calls to the Telegram Bot API (https://core.telegram.org/bots/api), stateless.
// fetch is only looked up at call time so that tests can replace it.

import { splitTelegramMessage } from '../mail/notify.js';
import { readWithLimit } from '../util/util.js';
import { plainError } from '../util/plain-error.js';

/** Largest answer of the Bot API that is read (getUpdates has at most 100 entries) */
const API_ANSWER_BYTES = 10 * 1024 * 1024;
/** Largest file that is read; the Bot API hands out up to 20 MB (https://core.telegram.org/bots/api#getfile) */
const FILE_BYTES = 25 * 1024 * 1024;

const API = 'https://api.telegram.org';
// getUpdates waits up to 50 s for messages (long polling) – the timeout must be higher than that
const GET_UPDATES_TIMEOUT_MS = 70000;
const CALL_TIMEOUT_MS = 20000;
// Uploading photos or videos takes longer than a text message
const PHOTO_TIMEOUT_MS = 30000;
const VIDEO_TIMEOUT_MS = 120000;
// Download print files up to 20 MB
const DOWNLOAD_TIMEOUT_MS = 120000;

/**
 * Bot URL for a method (the token is encoded so that no special character distorts the path).
 * @param {string} token bot token
 * @param {string} method API method
 * @returns {string}
 */
const methodUrl = (token, method) => `${API}/bot${encodeURIComponent(token)}/${method}`;

/**
 * Call a Telegram method with JSON.
 * @param {string} token bot token
 * @param {string} method API method, e.g. sendMessage
 * @param {Record<string, any>} [body] parameters
 * @returns {Promise<any>} result of the response
 * @throws {Error & { code?: number }} on errors; code = Telegram error code (e.g. 401 wrong token, 409 second poll)
 */
export async function telegramCall(token, method, body) {
  const r = await fetch(methodUrl(token, method), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(method === 'getUpdates' ? GET_UPDATES_TIMEOUT_MS : CALL_TIMEOUT_MS),
  });
  // no JSON response: reported below as an error with the HTTP status
  const d = /** @type {import('../core/types.js').TelegramAnswer} */ (await readWithLimit(r, API_ANSWER_BYTES, 'Antwort von Telegram')
    .then((b) => JSON.parse(b.toString('utf8'))).catch(() => ({}))); // huge or no JSON: the HTTP status counts
  if (!d.ok) throw Object.assign(new Error(d.description || `HTTP ${r.status}`), { code: d.error_code });
  return d.result;
}

/**
 * Side call (typing indicator, button feedback, command menu …): if it fails, only a minor detail is missing.
 * @param {string} token bot token
 * @param {string} method API method
 * @param {Record<string, any>} [body] parameters
 * @returns {Promise<any>} result, or undefined on error
 */
export const telegramOptional = (token, method, body) => telegramCall(token, method, body).catch(() => { /* not decisive for the reply */ });


/**
 * Send an HTML reply, in several messages if needed.
 * @param {Record<string, any>} cfg notification settings (tg_token)
 * @param {string} chat chat ID
 * @param {string} html Telegram-HTML
 * @returns {Promise<void>}
 */
export async function reply(cfg, chat, html) {
  for (const p of splitTelegramMessage(plainError(html))) {
    await telegramCall(cfg.tg_token, 'sendMessage', { chat_id: chat, text: p, parse_mode: 'HTML', disable_web_page_preview: true });
  }
}

/**
 * Send a photo.
 * @param {Record<string, any>} cfg notification settings (tg_token)
 * @param {string} chat chat ID
 * @param {Buffer} image JPEG
 * @param {string} caption caption
 * @returns {Promise<void>}
 * @throws {Error} if Telegram rejects it
 */
export async function sendPhoto(cfg, chat, image, caption) {
  const fd = new FormData();
  fd.append('chat_id', chat); fd.append('caption', caption);
  fd.append('photo', new Blob([image], { type: 'image/jpeg' }), 'drucker.jpg');
  const r = await fetch(methodUrl(cfg.tg_token, 'sendPhoto'), { method: 'POST', body: fd, signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`Telegram ${r.status}`);
}

/**
 * Send a video as a reply to a message.
 * @param {Record<string, any>} cfg notification settings (tg_token)
 * @param {string} chat chat ID
 * @param {number} replyTo message being replied to
 * @param {Buffer} video MP4
 * @param {string} caption caption (without HTML)
 * @returns {Promise<boolean>} false = did not work (network, or Telegram rejects it)
 */
export async function sendVideo(cfg, chat, replyTo, video, caption) {
  const fd = new FormData();
  fd.append('chat_id', chat); fd.append('reply_to_message_id', String(replyTo)); fd.append('supports_streaming', 'true');
  fd.append('caption', caption);
  fd.append('video', new Blob([video], { type: 'video/mp4' }), 'zeitraffer.mp4');
  const options = { method: 'POST', body: fd, signal: AbortSignal.timeout(VIDEO_TIMEOUT_MS) };
  const response = await fetch(methodUrl(cfg.tg_token, 'sendVideo'), options).catch(() => null); // network error/timeout: treated like a rejection → false
  return !!(response && response.ok);
}

/**
 * Download a file sent to the bot.
 * @param {Record<string, any>} cfg notification settings (tg_token)
 * @param {string} fileId Telegram file ID
 * @returns {Promise<Buffer>}
 */
export async function downloadFile(cfg, fileId) {
  const f = await telegramCall(cfg.tg_token, 'getFile', { file_id: fileId });
  const r = await fetch(`${API}/file/bot${encodeURIComponent(cfg.tg_token)}/${f.file_path}`, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`Download ${r.status}`);
  return readWithLimit(r, FILE_BYTES, 'Datei von Telegram');
}
