// Notifications to the phone: ntfy (app "ntfy", subscribe to a topic) or Telegram (own bot).
// The server only sends outbound – no inbound access needs to be opened.
import { escHtml, errorText, fetchExplained, readWithLimit } from '../util/util.js';
import { retryAfterMs } from './retry-pace.js';
import { cutText } from '../../shared/cut-text.js';

const MAX_VIDEO_BYTES = 45 * 1024 * 1024; // limit of the bot API: 50 MB
/** Timeout for uploading a time-lapse video (ms) */
const VIDEO_TIMEOUT_MS = 120000;
/** Timeout for a text message to ntfy/Telegram (ms) */
const MESSAGE_TIMEOUT_MS = 15000;
/** Timeout for uploading a photo (ms) */
const PHOTO_TIMEOUT_MS = 30000;
/** Telegram accepts photo captions up to 1024 characters – with some headroom */
const MAX_CAPTION_LENGTH = 1000;
/** Telegram allows at most 64 bytes of callback_data per button */
const MAX_CALLBACK_DATA = 64;
/** this much of the response text of a rejected ntfy message goes into the error message */
const MAX_ERROR_TEXT = 200;
/** ntfy priority "normal" (scale 1–5) */
const DEFAULT_PRIORITY = 3;
/** first HTTP status that no longer means success */
const HTTP_FIRST_NOT_OK = 300;
const HTTP_BAD_REQUEST = 400;
const HTTP_TOO_LARGE = 413;
/** Telegram takes at most 4096 characters (https://core.telegram.org/bots/api#sendmessage): longer texts go in parts of this size */
const TG_PART_MAX_CHARS = 3800;
/** A message ntfy refuses for its size is sent again this short; its limit is 4096 bytes (https://docs.ntfy.sh/publish/#limitations) */
const NTFY_SHORT_BYTES = 3500;
/** Descriptions of Telegram that refuse this one message; other 400 answers (chat unknown …) concern the settings */
const TELEGRAM_CONTENT = /message is too long|can't parse entities|text is empty|text must be non-empty|button_data_invalid|wrong http url/i;
/** Error codes of ntfy (400) that refuse this one message (server/errors.go of ntfy); 40009 „topic invalid“ and others concern the settings */
const NTFY_CONTENT = [40011, 40014, 40018, 40041, 40057, 40058];

/** @type {Record<number, string>} advice by HTTP status of ntfy */
const NTFY_ADVICE = { 401: 'Das Thema ist geschützt, der Server verlangt eine Anmeldung.',
  403: 'Der Server erlaubt dieses Thema nicht.',
  429: 'Zu viele Nachrichten auf einmal. Die App versucht es später noch einmal.',
};
/** @type {Record<number, string>} advice by HTTP status of the Bot API (the text in "description" is not a fixed contract, https://core.telegram.org/bots/api#making-requests). */
const TELEGRAM_ADVICE = { 401: 'Der Bot-Token ist falsch oder gesperrt. Hol ihn bei BotFather und trag ihn neu ein.',
  404: 'Der Bot-Token ist falsch. Hol ihn bei BotFather und trag ihn neu ein.',
  403: 'Der Bot darf in diesen Chat nicht schreiben. Schreib ihm selbst oder hol ihn wieder in die Gruppe.',
  429: 'Zu viele Nachrichten auf einmal. Die App versucht es später noch einmal.',
};
/** Largest answer of Telegram (getUpdates has at most 100 entries) or ntfy that is read */
const SERVICE_ANSWER_BYTES = 10 * 1024 * 1024;
/** Text of an answer of a service, cut off (empty) when it is too large or breaks off. @param {Response} r @returns {Promise<string>} */
const answerText = async (r) => (await readWithLimit(r, SERVICE_ANSWER_BYTES, 'Antwort').catch(() => Buffer.alloc(0))).toString('utf8'); // status code counts then
/** JSON of such an answer; anything else gives {}. @param {Response} r @returns {Promise<any>} */
const answerJson = async (r) => answerText(r).then(JSON.parse).catch(() => ({})); // not JSON: the status code counts

/**
 * Error text for a rejected Telegram call.
 * @param {string} label start of the text
 * @param {number} status HTTP status
 * @param {string} [description] text of Telegram
 * @returns {Error}
 */
function telegramRefused(label, status, description) {
  const chat = /chat not found/i.test(description || '') ? 'Der Chat ist unbekannt. Schreib dem Bot und tippe „Chat finden“.' : '';
  const garbled = !description && status < HTTP_FIRST_NOT_OK ? 'unverständliche Antwort' : '';
  const advice = chat || TELEGRAM_ADVICE[status] || garbled;
  const refused = status === HTTP_TOO_LARGE || (status === HTTP_BAD_REQUEST && TELEGRAM_CONTENT.test(description || ''));
  return Object.assign(new Error(`${label}: ${description || status}${advice ? ` · ${advice}` : ''}`), { refused, waitMs: 0 });
}

/** Split a message at line boundaries into parts that Telegram accepts; very long lines are split themselves. @param {string} html @returns {string[]} */
export function splitTelegramMessage(html) {
  const parts = /** @type {string[]} */ ([]);
  let cur = '';
  /** Close the part collected so far. */
  const flush = () => { if (cur.trim()) parts.push(cur); cur = ''; };
  for (let line of String(html).split('\n')) {
    while (line.length > TG_PART_MAX_CHARS) { flush(); const part = cutText(line, TG_PART_MAX_CHARS); parts.push(part); line = line.slice(part.length); }
    if ((cur + line).length > TG_PART_MAX_CHARS && cur.trim()) flush();
    cur += `${line}\n`;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

/** The text of an HTML message without its formatting. @param {string} html @returns {string} */
const plainText = (html) => html.replace(/<\/?[bi]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/**
 * One sendMessage call.
 * @param {string} token bot token
 * @param {Record<string, any>} body parameters
 * @returns {Promise<void>}
 * @throws {Error & { refused?: boolean, waitMs?: number }} if Telegram rejects it
 */
async function telegramPost(token, body) {
  const r = await fetchExplained('Telegram', `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(MESSAGE_TIMEOUT_MS),
  });
  const d = await answerJson(r); // no JSON answer → the status code counts below
  if (r.ok && d.ok) return;
  const waitMs = retryAfterMs(r.status, d.parameters?.retry_after ?? r.headers.get('retry-after'));
  throw Object.assign(telegramRefused('Telegram', r.status, d.description), { waitMs });
}

/** Send one part; if Telegram cannot read its formatting, send it as plain text. @param {string} token @param {Record<string, any>} body */
async function telegramPart(token, body) {
  try { await telegramPost(token, body); } catch (e) {
    if (!/can't parse entities/i.test(/** @type {Error} */ (e).message)) throw e;
    const { parse_mode, text, ...rest } = body;
    await telegramPost(token, { ...rest, text: plainText(text) });
  }
}

/**
 * @typedef {object} TelegramTarget
 * @property {string} token  bot token
 * @property {string | number} chat  chat ID
 */

/**
 * @typedef {object} NotifyMessage
 * @property {string} title
 * @property {string} [text]  plain text
 * @property {string} [html]  fully formatted text (only <b>, <i>) – Telegram only
 * @property {string} [url]
 * @property {string[]} [tags]  ntfy tags, e.g. ['printer']
 * @property {number} [priority]  1–5
 * @property {{ text: string, data: string }[][]} [buttons]  buttons the bot answers itself
 * @property {Buffer} [photo]  JPEG or PNG
 * @property {Buffer} [video]  MP4 (time-lapse)
 */

/**
 * Send a video (time-lapse). Only log errors so the text message still goes out –
 * but a failed video is visible in the log.
 * @param {TelegramTarget} target bot and chat
 * @param {Buffer} video MP4 data
 * @param {string} title caption
 * @returns {Promise<void>}
 */
async function sendTelegramVideo({ token, chat }, video, title) {
  const fd = new FormData();
  fd.append('chat_id', String(chat));
  fd.append('caption', cutText(String(title || ''), MAX_CAPTION_LENGTH));
  fd.append('supports_streaming', 'true');
  fd.append('video', new Blob([video], { type: 'video/mp4' }), 'zeitraffer.mp4');
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendVideo`;
  const videoResponse = await fetch(url, { method: 'POST', body: fd, signal: AbortSignal.timeout(VIDEO_TIMEOUT_MS) })
    .catch((e) => { console.error('Telegram-Zeitraffer nicht gesendet:', errorText(e)); return null; });
  if (videoResponse && !videoResponse.ok) console.error(`Telegram-Zeitraffer abgelehnt (HTTP ${videoResponse.status})`);
}

/** Error for a rejected ntfy publish: does it concern this message only, and how long to wait? @param {Response} r */
async function ntfyRefused(r) {
  const text = await answerText(r);
  let code = 0;
  try { code = Number(JSON.parse(text).code); } catch { /* a proxy answered, not ntfy */ }
  const refused = r.status === HTTP_TOO_LARGE || (r.status === HTTP_BAD_REQUEST && NTFY_CONTENT.includes(code));
  const advice = NTFY_ADVICE[r.status] ? ` · ${NTFY_ADVICE[r.status]}` : '';
  return Object.assign(new Error(`ntfy: ${r.status} ${cutText(text, MAX_ERROR_TEXT)}${advice}`), { refused,
    waitMs: retryAfterMs(r.status, r.headers.get('retry-after')) });
}

/** The start of a long text with a pointer to the app. @param {string} text @returns {string} */
const shortened = (text) => `${Buffer.from(text).subarray(0, NTFY_SHORT_BYTES).toString().replace(/\uFFFD+$/, '')} … Den Rest siehst du in der App.`;

/**
 * Message to ntfy.
 * @param {{ server?: string, topic: string }} target ntfy server (default ntfy.sh) and topic
 * @param {NotifyMessage} msg message
 * @returns {Promise<void>}
 * @throws {Error} if the topic is missing or ntfy rejects it
 */
export async function sendNtfy(target, msg) {
  try { await ntfyPublish(target, msg); } catch (e) {
    if (!(/** @type {any} */ (e).refused) || Buffer.byteLength(String(msg.text || '')) <= NTFY_SHORT_BYTES) throw e;
    await ntfyPublish(target, { ...msg, text: shortened(String(msg.text)) });
  }
}

/** One publish. @param {{ server?: string, topic: string }} target @param {NotifyMessage} msg */
async function ntfyPublish({ server = 'https://ntfy.sh', topic }, msg) {
  if (!topic) throw new Error('ntfy: Thema fehlt');
  const base = String(server || 'https://ntfy.sh').replace(/(?<!\/)\/+$/, '');
  // JSON publish: umlauts in title/text are no problem here
  const r = await fetchExplained('ntfy', base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic, title: msg.title, message: msg.text, tags: msg.tags || [], priority: msg.priority || DEFAULT_PRIORITY,
      ...(msg.url ? { click: msg.url, actions: [{ action: 'view', label: 'Öffnen', url: msg.url }] } : {}),
    }),
    redirect: 'error', // a 307 would send the topic, which works like a password, on to the other address
    signal: AbortSignal.timeout(MESSAGE_TIMEOUT_MS),
  });
  if (!r.ok) throw await ntfyRefused(r);
  // ntfy answers a publish with the message as JSON (https://docs.ntfy.sh/subscribe/api/#json-message-format); a login page of a Wi-Fi portal is no delivery
  const answer = await answerText(r).then(JSON.parse).catch(() => null); // not JSON is the same as no answer: reported below
  if (!answer || typeof answer !== 'object') throw new Error('ntfy: unverständliche Antwort. Prüf die Serveradresse.');
}

/**
 * Message to Telegram (optionally with photo/video first and buttons).
 * @param {TelegramTarget} target bot and chat
 * @param {NotifyMessage} msg message
 * @returns {Promise<void>}
 * @throws {Error} if token/chat are missing or Telegram rejects it
 */
export async function sendTelegram({ token, chat }, msg) {
  if (!token) throw new Error('Telegram: Bot-Token fehlt');
  if (!chat) throw new Error('Telegram: Chat-ID fehlt. Schreib dem Bot und tippe „Chat finden“.');
  // msg.html: fully formatted text (only <b>, <i>) – otherwise plain text
  const text = `<b>${escHtml(msg.title)}</b>\n${msg.html || escHtml(msg.text)}`;
  const body = { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true };
  // Append the link as text (Telegram often rejects buttons for home-network addresses with an IP)
  if (msg.url) body.text += `\n${escHtml(msg.url)}`;
  // Buttons the bot answers itself: [[{ text, data }]]
  const keyboard = Array.isArray(msg.buttons) && msg.buttons.length ? { reply_markup: {
    inline_keyboard: msg.buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: String(b.data).slice(0, MAX_CALLBACK_DATA) }))),
  } } : {};
  // Send the photo (e.g. camera image) first – captions are limited to 1024 characters
  if (msg.photo && msg.photo.length) {
    await sendTelegramPhoto({ token, chat }, msg.photo, msg.title).catch((e) => console.error('Telegram-Foto nicht gesendet:', errorText(e)));
  }
  if (msg.video && msg.video.length && msg.video.length < MAX_VIDEO_BYTES) await sendTelegramVideo({ token, chat }, msg.video, msg.title);
  const parts = body.text.length > TG_PART_MAX_CHARS ? splitTelegramMessage(body.text) : [body.text];
  for (const [i, part] of parts.entries()) await telegramPart(token, { ...body, text: part, ...(i === parts.length - 1 ? keyboard : {}) });
}

/**
 * Send a photo (camera image as JPEG or preview image as PNG).
 * @param {TelegramTarget} target bot and chat
 * @param {Buffer} jpeg image data
 * @param {string} [caption] caption
 * @returns {Promise<void>}
 * @throws {Error} if Telegram rejects it
 */
async function sendTelegramPhoto({ token, chat }, jpeg, caption = '') {
  const fd = new FormData();
  fd.append('chat_id', String(chat));
  if (caption) fd.append('caption', cutText(String(caption), MAX_CAPTION_LENGTH));
  const png = jpeg[0] === 0x89; // preview image from the print file is PNG
  fd.append('photo', new Blob([jpeg], { type: png ? 'image/png' : 'image/jpeg' }), png ? 'bild.png' : 'bild.jpg');
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`;
  const r = await fetchExplained('Telegram', url, { method: 'POST', body: fd, signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
  const d = /** @type {import('../core/types.js').TelegramAnswer} */ (await answerJson(r)); // no JSON answer → the status code counts below
  if (!r.ok || !d.ok) throw telegramRefused('Telegram-Foto', r.status, d.description);
}

/**
 * Determine the chat ID: last message to the bot.
 * @param {string} token bot token
 * @returns {Promise<{ chat: string, name: string }>}
 * @throws {Error} if there is no message yet or Telegram rejects it
 */
export async function telegramFindChat(token) {
  if (!token) throw new Error('Bot-Token fehlt');
  const r = await fetchExplained('Telegram', `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates`, { signal: AbortSignal.timeout(MESSAGE_TIMEOUT_MS) });
  const d = /** @type {import('../core/types.js').TelegramAnswer} */ (await answerJson(r)); // no JSON answer → the status code counts below
  if (!r.ok || !d.ok) throw telegramRefused('Telegram', r.status, d.description);
  const msgs = (d.result || []).map((u) => u.message || u.edited_message || u.my_chat_member).filter((m) => m && m.chat);
  if (!msgs.length) throw new Error('Noch keine Nachricht gefunden. Schreib deinem Bot in Telegram „Hallo“ und versuch es noch einmal.');
  const c = msgs[msgs.length - 1].chat;
  return { chat: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.title || c.username || '' };
}
