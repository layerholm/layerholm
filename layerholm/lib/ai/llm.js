// One AI for everything (order mails, questions to the bot, price fallback): local (Ollama) or via an API.
//   provider 'ollama'    – own Ollama server on the home network (url, model, threads)
//   provider 'anthropic' – Claude via the Anthropic API (key, model)
//   provider 'openai'    – any OpenAI-compatible interface: OpenAI, Mistral, Groq, OpenRouter, LM Studio … (url, key, model)
//   provider 'off'       – no AI
// The API key stays in the container (setting ai_api_key) and is never given to the browser.

import { providerWord } from './ai-words.js';
import { cutText } from '../../shared/cut-text.js';

export const PROVIDERS = ['off', 'ollama', 'anthropic', 'openai'];
export const API_DEFAULTS = {
  anthropic: { url: 'https://api.anthropic.com', model: 'claude-haiku-5-5' },
  openai: { url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
};
const ANTHROPIC_VERSION = '2023-06-01';
/** Timeout of the connection test (fetching the model list), ms */
const TEST_TIMEOUT_MS = 10000;
/** Time to wait for an AI response (ms) – local models on weak hardware take a long time */
const CHAT_TIMEOUT_MS = 300000;
/** maximum response length (tokens) for text requests */
const CHAT_MAX_TOKENS = 1500;
/** maximum response length (tokens) for requests with an image */
const VISION_MAX_TOKENS = 800;
/** Added to max_tokens for Claude: its models think by default and the thinking counts against the limit */
const THINKING_ROOM = 8000;
/** Said for an answer that stopped at the length limit: half data is never taken over */
const CUT_OFF = 'Die Antwort der KI ist abgeschnitten, sie passt nicht in die erlaubte Länge';
/** Appended to a free text answer that stopped at the length limit */
const CUT_MARK = ' … (Antwort abgeschnitten)';
/** this much of the response text of an error response goes into the message */
const MAX_ERROR_TEXT = 160;
/** shorter limit for the text on "not found", because an explanation already precedes it */
const MAX_NOT_FOUND_TEXT = 120;
/** largest AI response that is read (test run 4, A4-R2: otherwise a manipulated gateway makes memory overflow) */
const MAX_ANSWER_BYTES = 2 * 1024 * 1024;
const TOO_LARGE = 'KI-Antwort zu groß (höchstens 2 MB). Stimmt die Adresse der KI?';

/**
 * @typedef {object} LlmConfig connection to the AI
 * @property {string} provider 'off' | 'ollama' | 'anthropic' | 'openai'
 * @property {string} url base address without trailing slash
 * @property {string} model
 * @property {string} key API key (empty for Ollama)
 * @property {number} threads CPU threads for Ollama (0 = default)
 * @property {string} [vision_model] dedicated image model for Ollama
 */

/**
 * @typedef {object} ChatRequest
 * @property {string} system system text
 * @property {Array<{ role: string, content: unknown, images?: string[] }>} messages
 * @property {boolean} json force the answer to be a JSON object
 * @property {object|null} schema JSON schema of the answer (optional)
 * @property {number} maxTokens
 * @property {number} temperature
 * @property {number} timeoutMs
 */

/**
 * Settings → Connection. Without ai_provider Ollama applies: installations from the time when there was only Ollama
 * have stored only ai_url/ai_model and are meant to keep running without a switch.
 * @param {Record<string, any>} settings settings
 * @param {{ ai_url?: string, ai_model?: string, ai_threads?: number }} aiDefaults defaults for Ollama
 * @returns {LlmConfig}
 */
export function llmConfig(settings, aiDefaults) {
  const stored = String(providerWord(settings.ai_provider) ?? ''); // an old stored word must not fall through to Ollama
  const provider = PROVIDERS.includes(stored) ? stored : 'ollama';
  if (provider === 'ollama') {
    return {
      provider,
      url: String(settings.ai_url || aiDefaults.ai_url || '').replace(/(?<!\/)\/+$/, ''),
      model: settings.ai_model || aiDefaults.ai_model,
      threads: Number(settings.ai_threads ?? aiDefaults.ai_threads) || 0,
      key: '',
      vision_model: String(settings.ai_vision_model || '').trim(),
    };
  }
  const defaults = API_DEFAULTS[provider] || {};
  return {
    provider,
    url: String(settings.ai_api_url || defaults.url || '').replace(/(?<!\/)\/+$/, ''),
    model: String(settings.ai_api_model || defaults.model || ''),
    key: String(settings.ai_api_key || ''),
    threads: 0,
  };
}

/**
 * Is an AI fully set up?
 * @param {LlmConfig} cfg connection
 * @returns {boolean}
 */
export const llmOn = (cfg) => cfg.provider !== 'off' && !!cfg.url && !!cfg.model && (cfg.provider === 'ollama' || !!cfg.key);

/**
 * Display name of the configured AI, e.g. "Claude (claude-haiku-5-5)".
 * @param {LlmConfig} cfg connection
 * @returns {string}
 */
export const llmLabel = (cfg) => ({
  off: 'aus', ollama: `Ollama (${cfg.model})`, anthropic: `Claude (${cfg.model})`, openai: `${hostOf(cfg.url)} (${cfg.model})`,
}[cfg.provider] || cfg.provider);

/**
 * Host name of an address; if it is not a valid URL, the address itself.
 * @param {string} u address
 * @returns {string}
 */
const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };


class LlmError extends Error {
  /**
   * An error that may be shown.
   * @param {string} text message
   * @param {number} [status] HTTP status of the service, if it answered with an error
   */
  constructor(text, status = 0) { super(text); this.status = status; }
}

/**
 * Read the response text of the AI, at most MAX_ANSWER_BYTES (label, receipt, order mail need only a few kB). Larger: abort and give its
 * own understandable message – never the internal error message (e.g. "Cannot create a string longer …") to the browser.
 * @param {Response} r
 * @returns {Promise<string>}
 * @throws {LlmError}
 */
async function answerText(r) {
  try {
    if (Number(r.headers.get('content-length')) > MAX_ANSWER_BYTES) throw new LlmError(TOO_LARGE);
    return await piecewiseRead(r);
  } catch (e) {
    await r.body?.cancel().catch(() => {}); // a cancel error does not matter
    throw e instanceof LlmError ? e : new LlmError('KI-Antwort unvollständig (Verbindung abgebrochen)');
  }
}
/**
 * Read the body piece by piece and abort when MAX_ANSWER_BYTES is exceeded.
 * @param {Response} r
 * @returns {Promise<string>}
 * @throws {LlmError} too large
 */
async function piecewiseRead(r) {
  /** @type {Buffer[]} */
  const parts = [];
  let size = 0;
  for await (const piece of /** @type {AsyncIterable<Uint8Array>} */ (r.body || [])) {
    size += piece.length;
    if (size > MAX_ANSWER_BYTES) throw new LlmError(TOO_LARGE);
    parts.push(Buffer.from(piece));
  }
  return Buffer.concat(parts).toString('utf8');
}

/**
 * Understandable error message for an HTTP error response of the AI.
 * @param {number} status HTTP-Status
 * @param {any} parsed parsed JSON response or null
 * @param {string} text response text
 * @returns {string}
 */
function httpErrorMessage(status, parsed, text) {
  const msg = (parsed && (parsed.error && (parsed.error.message || parsed.error))) || cutText(text, MAX_ERROR_TEXT);
  if (status === 401 || status === 403) return 'API-Schlüssel ungültig oder ohne Berechtigung';
  if (status === 404) return `Modell oder Adresse nicht gefunden (${cutText(String(msg), MAX_NOT_FOUND_TEXT)})`;
  if (status === 429) return 'Zu viele Anfragen oder Guthaben aufgebraucht (429)';
  return `KI antwortet mit Fehler ${status}: ${cutText(String(msg), MAX_ERROR_TEXT)}`;
}

/**
 * Send JSON to the AI and read the JSON response.
 * @param {string} url target address
 * @param {Record<string, string>} headers additional header lines
 * @param {object} body request
 * @param {number} timeoutMs timeout
 * @returns {Promise<any>} parsed response
 * @throws {LlmError} on network error, timeout, HTTP error or unreadable response
 */
async function post(url, headers, body, timeoutMs) {
  let r;
  try {
    // redirect: 'error' – follow no redirect: otherwise the body (and, depending on the provider, the API key) would go to a foreign host
    r = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
  } catch (e) { throw new LlmError(e.name === 'TimeoutError' ? 'KI hat zu lange gebraucht' : `KI nicht erreichbar oder leitet weiter (${hostOf(url)})`); }
  const text = await answerText(r);
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* no JSON – parsed stays null, the message comes from the text below */ }
  if (!r.ok) throw new LlmError(httpErrorMessage(r.status, parsed, text), r.status);
  if (!parsed) throw new LlmError('KI-Antwort nicht lesbar');
  return parsed;
}

/** Context window for Ollama (tokens) – enough for long order mails including instructions */
const OLLAMA_CONTEXT = 8192;

/**
 * Prepend the system text as the first message (Ollama, OpenAI).
 * @param {string} system system text (empty = none)
 * @param {ChatRequest['messages']} messages history
 * @returns {ChatRequest['messages']}
 */
const withSystem = (system, messages) => [...(system ? [{ role: 'system', content: system }] : []), ...messages];

/**
 * Chat via Ollama (/api/chat).
 * @param {LlmConfig} cfg connection
 * @param {ChatRequest} request request
 * @returns {Promise<string>} response text
 */
async function chatOllama(cfg, { system, messages, json, schema, maxTokens, temperature, timeoutMs }) {
  const answer = await post(`${cfg.url}/api/chat`, {}, {
    model: cfg.model, stream: false, keep_alive: '5m', ...(json ? { format: schema || 'json' } : {}),
    options: { temperature, num_ctx: OLLAMA_CONTEXT, num_predict: maxTokens, ...(cfg.threads ? { num_thread: cfg.threads } : {}) },
    messages: withSystem(system, messages),
  }, timeoutMs);
  // done_reason "length": num_predict was reached (https://github.com/ollama/ollama/blob/main/llm/server.go, DoneReason)
  return cutAware(String((answer.message && answer.message.content) || ''), answer.done_reason === 'length', json);
}

/**
 * The answer, or what has to be said about one that stopped at the length limit: data (JSON) is refused, a text says that it is cut.
 * @param {string} text answer
 * @param {boolean} cut it stopped at the length limit
 * @param {boolean} json data was asked for
 * @returns {string}
 * @throws {LlmError}
 */
function cutAware(text, cut, json) {
  if (!cut) return text;
  if (json || !text.trim()) throw new LlmError(CUT_OFF);
  return `${text.trimEnd()}${CUT_MARK}`;
}
/**
 * Send, and if the service rejects a setting that only some of its models reject, send the other form once.
 * @param {() => Promise<any>} first
 * @param {RegExp} rejected words of the 400 answer
 * @param {() => Promise<any>} second
 * @returns {Promise<any>}
 */
async function retryRejected(first, rejected, second) {
  try { return await first(); } catch (e) {
    if (e instanceof LlmError && e.status === 400 && rejected.test(e.message)) return second();
    throw e;
  }
}

/**
 * Body for the Anthropic API.
 * @param {LlmConfig} cfg connection
 * @param {ChatRequest} request request
 * @param {boolean} forced the answer tool is forced (not every model allows that)
 * @returns {object}
 */
function anthropicBody(cfg, { system, messages, json, schema, maxTokens }, forced) {
  // no temperature/top_p/top_k: current Claude models are to be asked without them
  // (https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide#remove-sampling-parameters)
  const ask = json && !forced ? `${system}\n\nAntworte, indem du das Werkzeug answer aufrufst.`.trim() : system;
  const body = { model: cfg.model, max_tokens: maxTokens + THINKING_ROOM, system: ask || undefined, messages };
  if (!json) return body;
  // reliable JSON: as a "tool" with a schema that the AI must call
  return { ...body, tools: [{ name: 'answer', description: 'Gib das Ergebnis zurück.', input_schema: schema || { type: 'object' } }],
    tool_choice: forced ? { type: 'tool', name: 'answer' } : { type: 'auto' } };
}

/**
 * Chat via the Anthropic API (/v1/messages).
 * @param {LlmConfig} cfg connection
 * @param {ChatRequest} request request
 * @returns {Promise<string>} response text (with json: JSON text)
 */
async function chatAnthropic(cfg, request) {
  const { json, timeoutMs } = request;
  /** One request. @param {boolean} forced @returns {Promise<any>} */
  const send = (forced) => post(`${cfg.url}/v1/messages`, { 'x-api-key': cfg.key, 'anthropic-version': ANTHROPIC_VERSION },
    anthropicBody(cfg, request, forced), timeoutMs);
  // some models answer a forced tool call with 400 (https://platform.claude.com/docs/en/api/errors#forced-tool-use-not-supported)
  const answer = await retryRejected(() => send(true), /tool_choice/, () => send(false));
  if (answer.stop_reason === 'refusal') throw new LlmError('Die KI hat die Anfrage abgelehnt');
  const cut = answer.stop_reason === 'max_tokens' || answer.stop_reason === 'model_context_window_exceeded';
  const blocks = answer.content || []; // chosen by type: an answer can start with "thinking" blocks
  const toolUse = json ? blocks.find((b) => b.type === 'tool_use') : null;
  if (toolUse) return cutAware(JSON.stringify(toolUse.input), cut, true);
  return cutAware(blocks.filter((b) => b.type === 'text').map((b) => b.text).join('').trim(), cut, json);
}

/**
 * Chat via an OpenAI-compatible interface (/chat/completions).
 * @param {LlmConfig} cfg connection
 * @param {ChatRequest} request request
 * @returns {Promise<string>} response text
 */
async function chatOpenAi(cfg, { system, messages, json, schema, maxTokens, temperature, timeoutMs }) {
  const systemText = json && schema
    ? `${system}\n\nAntworte ausschließlich mit einem JSON-Objekt nach diesem Schema:\n${JSON.stringify(schema)}`
    : system;
  const body = { model: cfg.model, ...(json ? { response_format: { type: 'json_object' } } : {}), messages: withSystem(systemText, messages) };
  /** One request. @param {object} settings @returns {Promise<any>} */
  const send = (settings) => post(`${cfg.url}/chat/completions`, { Authorization: `Bearer ${cfg.key}` }, { ...body, ...settings }, timeoutMs);
  // "max_tokens is deprecated" and some reasoning models reject it (https://developers.openai.com/api/reference/resources/chat);
  // many compatible services know only the old name, so that one goes first
  const answer = await retryRejected(() => send({ temperature, max_tokens: maxTokens }), /max_tokens/,
    () => send({ max_completion_tokens: maxTokens + THINKING_ROOM }));
  const choice = (answer.choices && answer.choices[0]) || {};
  return cutAware(String((choice.message && choice.message.content) || '').trim(), choice.finish_reason === 'length', json);
}

/**
 * Request to the configured AI. messages: [{ role: 'user'|'assistant', content }], system: text;
 * json: force the answer to be a JSON object (schema optional).
 * @param {LlmConfig} cfg connection
 * @param {Partial<ChatRequest> & { messages: ChatRequest['messages'] }} options request
 * @returns {Promise<string>} response text (with json: JSON text)
 * @throws {LlmError} if no AI is set up or the request fails
 */
export async function llmChat(cfg, {
  system = '', messages, json = false, schema = null, maxTokens = CHAT_MAX_TOKENS, temperature = 0, timeoutMs = CHAT_TIMEOUT_MS,
}) {
  if (!llmOn(cfg)) throw new LlmError('Keine KI eingerichtet (Einstellungen › KI)');
  const request = { system, messages, json, schema, maxTokens, temperature, timeoutMs };
  const chat = cfg.provider === 'ollama' ? chatOllama : cfg.provider === 'anthropic' ? chatAnthropic : chatOpenAi; // otherwise OpenAI compatible
  const text = await chat(cfg, request);
  if (!text) throw new LlmError('Die KI hat ohne Inhalt geantwortet'); // never hand on nothing as if it were an answer
  return text;
}

/**
 * User message with images in the format of the respective provider.
 * @param {string} provider provider
 * @param {string} prompt question about the image
 * @param {Array<{ mime?: string, b64: string }>} images images (Base64)
 * @returns {{ role: string, content: unknown, images?: string[] }}
 */
function visionMessage(provider, prompt, images) {
  if (provider === 'ollama') return { role: 'user', content: prompt, images: images.map((i) => i.b64) };
  if (provider === 'anthropic') {
    return { role: 'user', content: [
      ...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime || 'image/jpeg', data: i.b64 } })), { type: 'text', text: prompt }] };
  }
  return { role: 'user', content: [
    { type: 'text', text: prompt }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime || 'image/jpeg'};base64,${i.b64}` } }))] };
}

/**
 * With image(s): images = [{ mime: 'image/jpeg', b64 }]. Ollama needs an image model (e.g. qwen2.5vl, llama3.2-vision,
 * gemma3) – ai_vision_model can be set for that; Claude and GPT-4o-mini can handle images out of the box.
 * @param {LlmConfig} cfg connection
 * @param {{ system?: string, prompt: string, images: Array<{ mime?: string, b64: string }>, json?: boolean, schema?: object|null,
 *   maxTokens?: number, timeoutMs?: number }} options request
 * @returns {Promise<string>} response text
 * @throws {LlmError} without AI or without image
 */
export async function llmVision(cfg, { system = '', prompt, images, json = false, schema = null, maxTokens = VISION_MAX_TOKENS, timeoutMs = CHAT_TIMEOUT_MS }) {
  if (!llmOn(cfg)) throw new LlmError('Keine KI eingerichtet (Einstellungen › KI)');
  const validImages = (images || []).filter((i) => i && i.b64);
  if (!validImages.length) throw new LlmError('Kein Bild');
  const chatCfg = cfg.provider === 'ollama' ? { ...cfg, model: cfg.vision_model || cfg.model } : cfg;
  return llmChat(chatCfg, { system, json, schema, maxTokens, timeoutMs, messages: [visionMessage(cfg.provider, prompt, validImages)] });
}

/**
 * Address and header lines for the provider's model list.
 * @param {LlmConfig} cfg connection
 * @returns {{ url: string, headers: Record<string, string> }}
 */
function modelListRequest(cfg) {
  const url = cfg.provider === 'ollama' ? `${cfg.url}/api/tags` : cfg.provider === 'anthropic' ? `${cfg.url}/v1/models?limit=100` : `${cfg.url}/models`;
  /** @type {Record<string, string>} */
  let headers = {};
  if (cfg.provider === 'anthropic') headers = { 'x-api-key': cfg.key, 'anthropic-version': ANTHROPIC_VERSION };
  else if (cfg.provider === 'openai') headers = { Authorization: `Bearer ${cfg.key}` };
  return { url, headers };
}

/**
 * JSON from the response text; unreadable = its own error.
 * @param {string} text
 * @returns {any}
 * @throws {LlmError}
 */
function readableJson(text) {
  try { return JSON.parse(text); } catch { throw new LlmError('KI-Antwort nicht lesbar'); }
}
/**
 * Message for the connection test: own messages as they are, everything else neutral (no internal error texts to the browser).
 * @param {any} e
 * @returns {string}
 */
const testError = (e) => (e.name === 'TimeoutError' ? 'keine Antwort innerhalb von 10 s'
  : e instanceof LlmError ? e.message : 'nicht erreichbar oder leitet weiter (Adresse prüfen)');
/**
 * Check the connection: fetch the model list (costs nothing).
 * @param {LlmConfig} cfg connection
 * @returns {Promise<{ provider: string, url: string, model: string, reachable: boolean, models: string[], model_found: boolean, error: string|null }>}
 */
export async function llmTest(cfg) {
  const out = { provider: cfg.provider, url: cfg.url, model: cfg.model, reachable: false, models: [], model_found: false, error: null };
  if (cfg.provider === 'off') return { ...out, error: 'KI ist ausgeschaltet' };
  if (cfg.provider !== 'ollama' && !cfg.key) return { ...out, error: 'API-Schlüssel fehlt' };
  try {
    const { url, headers } = modelListRequest(cfg);
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(TEST_TIMEOUT_MS), redirect: 'error' });
    if (r.status === 401 || r.status === 403) throw new LlmError('API-Schlüssel ungültig');
    if (!r.ok) throw new LlmError(`HTTP ${r.status}`);
    const list = /** @type {{ models?: any[], data?: any[] }} Ollama: models, OpenAI/Anthropic: data */ (readableJson(await answerText(r)));
    out.reachable = true;
    out.models = (list.models || list.data || []).map((m) => m.name || m.id || m.model).filter(Boolean);
    out.model_found = !out.models.length || out.models.some((m) => m === cfg.model || m === `${cfg.model}:latest`);
  } catch (e) { out.error = testError(e); }
  return out;
}
