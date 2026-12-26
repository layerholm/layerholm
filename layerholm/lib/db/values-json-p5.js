// Database › stored values of package 5 (business and connections), step 17: JSON text inside settings. The old and new words are data in
// layerholm/legacy/json-values-p5.json; this file only moves them. (The receipt archive setting and its status moved in step 16, names-p4.json.)
// The parts (kinds of phone notifications, provider of the AI, words of the stored AI results) are described at their functions.
// Everything else in the settings stays. On the way forward the parts run after the renaming of the keys, on the way back before it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keysMoved } from '../../shared/legacy/json-keys.js';

/** Names version of this step (reserved for package 5 in layerholm/legacy/steps.json) */
export const P5_SINCE = 17;
/** Setting with the switch per kind of notification (an object: kind → on/off) */
export const NOTIFY_TYPES_SETTING = 'notify_types';
/** Setting with the kinds of notification that also go into the Telegram group (a list) */
export const TELEGRAM_GROUP_SETTING = 'tg_group_types';
/** Setting with the provider of the AI (a word: off, ollama, anthropic, openai) */
export const PROVIDER_SETTING = 'ai_provider';

const DATA = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy', 'json-values-p5.json'), 'utf8'));
/** Kinds of phone notifications, old → new */
const NOTIFY_WORDS = DATA.notify_types;
/** Stored words of the setting ai_provider, old → new */
const PROVIDER_WORDS = DATA.ai_provider;
/** Words inside ai_jobs.result: field → old → new */
const RESULT_WORDS = DATA.ai_result;

/**
 * Pairs of a map in the direction asked.
 * @param {Record<string, string>} map old → new
 * @param {boolean} back the way back: new → old
 * @returns {Map<string, string>} from → to
 */
function direction(map, back) {
  return new Map(Object.entries(map).map(([old, now]) => (back ? [now, old] : [old, now])));
}

/**
 * Is the value a plain object?
 * @param {unknown} v
 * @returns {v is Record<string, any>}
 */
function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * One value moved when it is a word of the table; anything else stays.
 * @param {unknown} value
 * @param {Map<string, string>} table from → to
 * @returns {unknown}
 */
function wordMoved(value, table) {
  return typeof value === 'string' && table.has(value) ? table.get(value) : value;
}

/**
 * A setting with JSON object text converted; null when nothing changes (no setting, unreadable text, no object, already in form).
 * @param {import('../core/types.js').Db} db
 * @param {string} key setting key
 * @param {(doc: any) => any} convert
 * @param {(v: unknown) => boolean} [accepts] which stored values are converted (default: JSON objects)
 * @returns {string|null}
 */
function settingChanged(db, key, convert, accepts = isObject) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
  let doc;
  try { doc = row && JSON.parse(String(row.value)); } catch { return null; /* unreadable: left alone */ }
  if (!accepts(doc)) return null;
  const text = JSON.stringify(convert(doc));
  return text === JSON.stringify(doc) ? null : text;
}

/**
 * Part that converts one setting.
 * @param {import('../core/types.js').Db} db
 * @param {string} key setting key
 * @param {(doc: any) => any} convert
 * @param {(v: unknown) => boolean} [accepts] which stored values are converted (default: JSON objects)
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function settingPart(db, key, convert, accepts = isObject) {
  return {
    needed: () => settingChanged(db, key, convert, accepts) !== null,
    /** Write the converted setting. @returns {number} 1 when the setting changed */
    run: () => {
      const text = settingChanged(db, key, convert, accepts);
      if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, key);
      return text === null ? 0 : 1;
    },
  };
}

/**
 * A list of words with the words of the table moved; a word that is already there once more is dropped (no double entry), anything else stays.
 * @param {unknown} list stored list
 * @param {Map<string, string>} table from → to
 * @returns {unknown}
 */
function listMoved(list, table) {
  if (!Array.isArray(list)) return list;
  return list.map((word) => wordMoved(word, table)).filter((word, at, all) => typeof word !== 'string' || all.indexOf(word) === at);
}

/**
 * Part that converts the JSON text of one column row by row; rows with unreadable text or text that does not change stay.
 * @param {import('../core/types.js').Db} db
 * @param {string} table table name (a constant of this file)
 * @param {string} column column with the JSON text (a constant of this file)
 * @param {(doc: any) => any} convert
 * @returns {{ needed: () => boolean, run: () => number }|null} null when the table or the column does not exist
 */
function jsonColumnPart(db, table, column, convert) {
  if (!db.prepare(`PRAGMA table_info("${table}")`).all().some((c) => c.name === column)) return null;
  const query = `SELECT id, ${column} AS text FROM ${table} WHERE ${column} IS NOT NULL`;
  /** Rows whose text changes: [id, new text]. @returns {Array<[number, string]>} */
  const changes = () => /** @type {{ id: number, text: string }[]} */ (db.prepare(query).all()).flatMap((row) => {
    let doc;
    try { doc = JSON.parse(String(row.text)); } catch { return []; /* unreadable: left alone */ }
    const text = JSON.stringify(convert(doc));
    return text === JSON.stringify(doc) ? [] : [[row.id, text]];
  });
  return {
    needed: () => changes().length > 0,
    /** Write the converted texts. @returns {number} rows changed */
    run: () => {
      const update = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`);
      return changes().reduce((n, [id, text]) => n + Number(update.run(text, id).changes), 0);
    },
  };
}

/**
 * Part that moves the words of a JSON list in a column (webhooks.events: the kinds of notification a webhook listens to; "*" and unknown words stay).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back
 * @returns {{ needed: () => boolean, run: () => number }|null} null when the table or the column does not exist
 */
function webhookPart(db, back) {
  const table = direction(NOTIFY_WORDS, back);
  return jsonColumnPart(db, 'webhooks', 'events', (list) => listMoved(list, table));
}

/**
 * The stored result of an AI job with the words moved: orders[].mail_type and orders[].items[].category. Text that is no list of orders stays.
 * @param {unknown} list stored result
 * @param {boolean} back the way back
 * @returns {unknown}
 */
function resultMoved(list, back) {
  if (!Array.isArray(list)) return list;
  const type = direction(RESULT_WORDS.mail_type, back), category = direction(RESULT_WORDS.category, back);
  return list.map((order) => {
    if (!isObject(order)) return order;
    /** @type {Record<string, any>} */
    const out = Object.hasOwn(order, 'mail_type') ? { ...order, mail_type: wordMoved(order.mail_type, type) } : { ...order };
    /** One item with its category moved. @param {any} item @returns {any} */
    const itemMoved = (item) => (isObject(item) && Object.hasOwn(item, 'category') ? { ...item, category: wordMoved(item.category, category) } : item);
    if (Array.isArray(out.items)) out.items = out.items.map(itemMoved);
    return out;
  });
}

/**
 * Part that moves the words inside ai_jobs.result (JSON text of the recognised orders; jobs that wait or failed have none).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back
 * @returns {{ needed: () => boolean, run: () => number }|null} null when the table or the column does not exist
 */
function aiResultPart(db, back) {
  return jsonColumnPart(db, 'ai_jobs', 'result', (list) => resultMoved(list, back));
}

/**
 * The parts of package 5: kinds of notifications (settings, webhooks), provider of the AI, stored AI results.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: English → German
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {Array<{ needed: () => boolean, run: () => number }>}
 */
export function p5JsonParts(db, back, known) {
  if (back && P5_SINCE <= known) return [];
  if (!db.prepare('PRAGMA table_info("settings")').all().some((c) => c.name === 'value')) return [];
  const notify = direction(NOTIFY_WORDS, back), provider = direction(PROVIDER_WORDS, back);
  return [
    // the switches per kind of notification: the kinds are the keys; the Telegram group: the kinds are the entries of a list
    settingPart(db, NOTIFY_TYPES_SETTING, (doc) => keysMoved(doc, NOTIFY_WORDS, !back)),
    settingPart(db, TELEGRAM_GROUP_SETTING, (list) => listMoved(list, notify), Array.isArray),
    settingPart(db, PROVIDER_SETTING, (word) => wordMoved(word, provider), (v) => typeof v === 'string'),
    ...[webhookPart(db, back), aiResultPart(db, back)].filter((part) => part !== null),
  ];
}
