// Settings of the AI for order mails: local AI (Ollama) or AI on the internet (OpenAI-compatible or similar).
// Stored in the settings table under keys with the prefix "ai_" (values as JSON).
import { llmConfig, llmOn, llmLabel, PROVIDERS, API_DEFAULTS } from './llm.js';
import { providerWord } from './ai-words.js';
import { settingSet, settingDelete } from '../core/setting-save.js';
import { SETTING_RENAMES } from '../db/names-migration.js';
import { legacyUseNote } from '../core/legacy-use.js';
import { allOrNothing } from '../db/all-or-nothing.js';
import { brokenAddress } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * Factory settings of the local AI; they apply as long as settings holds nothing else. Deliberately no address: every
 * installation has its own AI server – empty means "not set up" (llmOn is then off), instead of sending mails to an
 * unknown address on the home network. Stored addresses stay as they are.
 */
export const DEFAULTS = { ai_url: '', ai_model: 'qwen2.5:3b-instruct', ai_threads: 12, ai_timeout: 1500 };

// An address must consist of at least a scheme and a host name
const HTTP_URL_RE = /^https?:\/\/[^\s/]+/i;
// Truncate model names so no novel ends up in the settings
const MAX_MODEL_NAME = 120;
// Ollama allows any number of threads; more than 256 is certainly a typo
const MAX_THREADS = 256;
// Timeout of the local AI in seconds: under a minute no model manages a mail, over two hours something is stuck
const MIN_TIMEOUT_S = 60;
const MAX_TIMEOUT_S = 7200;

/** Fields saveSettings reads (ki_api_key_clear is a public name that stays; the response field ki_api_key_set as well) */
const BODY_KEYS = new Set(['ai_provider', 'ai_api_url', 'ai_api_model', 'ai_api_key', 'ki_api_key_clear', 'ai_url', 'ai_model', 'ai_vision_model',
  'ai_threads', 'ai_timeout']);

/**
 * Body of PUT ai/settings: an old ki_* name is translated to its ai_* name (and counted as an old name), an unknown key is refused like in PUT settings
 * (f12d3-4: the answer was 200 and nothing was saved). The new name wins when both are sent.
 * @param {import('../core/types.js').HttpErrorClass} HttpError error class
 * @param {Record<string, any>} body fields from the request
 * @returns {Record<string, any>} fields under their ai_* names
 */
function bodyNormalize(HttpError, body) {
  const renames = /** @type {Record<string, string>} */ (SETTING_RENAMES);
  /** @type {Record<string, any>} */
  const out = {};
  /** @type {Record<string, any>} */
  const old = {};
  /** @type {string[]} */
  const unknown = [];
  for (const [key, value] of Object.entries(body && typeof body === 'object' ? body : {})) {
    const now = Object.hasOwn(renames, key) ? renames[key] : '';
    if (BODY_KEYS.has(key)) out[key] = value;
    else if (BODY_KEYS.has(now)) { old[now] = value; legacyUseNote('api_path', `Einstellung ${key}`, now); } else unknown.push(now ? `${key} (heißt jetzt ${now})` : key);
  }
  if (unknown.length) throw new HttpError(400, `Unbekannte Einstellung: ${unknown.join(', ')}`);
  return { ...old, ...out };
}

/**
 * Address without spaces and without trailing slashes.
 * @param {unknown} value input from the form
 * @returns {string}
 */
const trimmedUrl = (value) => String(value || '').trim().replace(/(?<!\/)\/+$/, '');
/**
 * Model name cleaned and shortened.
 * @param {unknown} value input from the form
 * @returns {string}
 */
const modelName = (value) => cutText(String(value || '').trim(), MAX_MODEL_NAME);

/**
 * Integer in the range [min, max]; a comma as decimal separator is allowed because the form is German.
 * @param {unknown} value input
 * @param {number} min smallest allowed value
 * @param {number} max largest allowed value
 * @returns {number|null} rounded number, or null if invalid or out of range
 */
const roundedInRange = (value, min, max) => {
  const n = Math.round(Number(String(value).replace(',', '.')));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/**
 * Reading and saving the AI settings.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass }} ctx
 * @returns {{ settings: () => Record<string, any>, publicSettings: () => object, saveSettings: (body: Record<string, any>) => object }}
 */
export function createAiSettings(ctx) {
  const { db, HttpError } = ctx;

  /**
   * All AI settings including the API key – only for the server itself; publicSettings() goes outward.
   * @returns {Record<string, any>} stored values (JSON), different per key
   */
  function settings() {
    /** @type {Record<string, any>} */
    const out = { ...DEFAULTS };
    for (const r of db.prepare("SELECT key, value FROM settings WHERE key LIKE 'ai\\_%' ESCAPE '\\'").all()) {
      try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
    }
    return out;
  }

  /** Settings for the browser: the API key is only revealed as "set yes/no". @returns {object} */
  function publicSettings() {
    const s = settings();
    const cfg = llmConfig(s, DEFAULTS);
    const { ai_api_key: key, ...rest } = s;
    return { ...rest, ai_provider: cfg.provider, ki_api_key_set: !!key, api_defaults: API_DEFAULTS, label: llmLabel(cfg), on: llmOn(cfg) };
  }

  /**
   * Store a value as JSON (create or overwrite).
   * @param {string} key key in settings
   * @param {unknown} value value
   * @returns {void}
   */
  const upsertSetting = (key, value) => {
    settingSet(db, key, value);
  };

  /**
   * Store provider and access for an AI on the internet.
   * @param {Record<string, any>} body form fields
   * @returns {void}
   */
  function saveApiSettings(body) {
    if ('ai_provider' in body) {
      const provider = providerWord(body.ai_provider); // a script or an older browser may still send the old word
      if (!PROVIDERS.includes(/** @type {string} */ (provider))) throw new HttpError(400, 'Unbekannter KI-Anbieter');
      upsertSetting('ai_provider', provider);
    }
    if ('ai_api_url' in body) {
      const url = trimmedUrl(body.ai_api_url);
      if (url && !HTTP_URL_RE.test(url)) throw new HttpError(400, 'API-Adresse muss mit https:// oder http:// beginnen');
      if (brokenAddress(url, settings().ai_api_url)) throw new HttpError(400, 'API-Adresse ungültig (Beispiel: https://api.example.com/v1)');
      upsertSetting('ai_api_url', url);
    }
    if ('ai_api_model' in body) upsertSetting('ai_api_model', modelName(body.ai_api_model));
    // set the key only if one was entered: the form never shows the old one, empty means "keep"
    if (typeof body.ai_api_key === 'string' && body.ai_api_key.trim()) upsertSetting('ai_api_key', body.ai_api_key.trim());
    if (body.ki_api_key_clear) settingDelete(db, 'ai_api_key');
  }

  /**
   * Store address and models of the local AI (Ollama).
   * @param {Record<string, any>} body form fields
   * @returns {void}
   */
  function saveOllamaAddress(body) {
    if ('ai_url' in body) {
      const url = trimmedUrl(body.ai_url);
      // empty is allowed: then the local AI is not set up (there is no default address any more)
      if (url && !HTTP_URL_RE.test(url)) throw new HttpError(400, 'Adresse muss mit http:// beginnen (z. B. http://ki-rechner:11434)');
      if (brokenAddress(url, settings().ai_url)) throw new HttpError(400, 'Adresse des KI-Servers ungültig (Beispiel: http://192.168.1.50:11434)');
      upsertSetting('ai_url', url);
    }
    if ('ai_model' in body) {
      const model = String(body.ai_model || '').trim();
      if (!model) throw new HttpError(400, 'Modell fehlt');
      upsertSetting('ai_model', model);
    }
    if ('ai_vision_model' in body) upsertSetting('ai_vision_model', modelName(body.ai_vision_model));
  }

  /**
   * Store threads and timeout of the local AI.
   * @param {Record<string, any>} body form fields
   * @returns {void}
   */
  function saveOllamaLimits(body) {
    if ('ai_threads' in body) {
      const threads = roundedInRange(body.ai_threads, 0, MAX_THREADS);
      if (threads === null) throw new HttpError(400, 'Threads: 0 bis 256 (0 = automatisch)');
      upsertSetting('ai_threads', threads);
    }
    if ('ai_timeout' in body) {
      const timeout = roundedInRange(body.ai_timeout, MIN_TIMEOUT_S, MAX_TIMEOUT_S);
      if (timeout === null) throw new HttpError(400, 'Zeitlimit: 60 bis 7200 Sekunden');
      upsertSetting('ai_timeout', timeout);
    }
  }

  /**
   * Store settings (only the fields sent along): all of them or, if one is refused, none. The order matches the form,
   * so that the message names the first field the user sees.
   * @param {Record<string, any>} raw form fields (old ki_* names are translated, unknown ones rejected)
   * @returns {object} the new public settings
   */
  function saveSettings(raw) {
    const body = bodyNormalize(HttpError, raw);
    allOrNothing(db, () => {
      saveApiSettings(body);
      saveOllamaAddress(body);
      saveOllamaLimits(body);
    });
    return publicSettings();
  }

  return { settings, publicSettings, saveSettings };
}
