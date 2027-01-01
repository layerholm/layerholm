// Varieties nobody wants to buy again: the button "Nicht mehr bestellen" in the order suggestion and in „Wartet auf dich“.
// Kept in the setting "order_stopped" { key of the suggestion: { manufacturer, material, color, at } }. A stopped variety leaves the suggestion
// and everything that reads it (waiting list, dashboard, Home Assistant) and raises no message about its minimum stock. It stays listed in the
// suggestion, where one tap brings it back.
//   POST order/stopped { key, stopped: true|false }
import { settingSet } from '../core/setting-save.js';
import { HttpError } from '../http/http-error.js';
import { varietyGroupKey } from './varieties.js';

/** Setting with the stopped varieties; only the server needs it. */
export const STOPPED_SETTING = 'order_stopped';

/** @typedef {{ manufacturer: string, material: string, color: string, at: string }} StoppedVariety */

/** The stopped varieties; unreadable text counts as none. @param {import('../core/types.js').Db} db @returns {Record<string, StoppedVariety>} */
export function stoppedVarieties(db) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(STOPPED_SETTING);
  try { return row ? JSON.parse(String(row.value)) || {} : {}; } catch { return {}; /* unreadable: everything is suggested again */ }
}

/** Does nobody want to buy this variety again? @param {Record<string, StoppedVariety>} stopped @param {Parameters<typeof varietyGroupKey>[0]} variety */
export const isStopped = (stopped, variety) => Object.hasOwn(stopped, varietyGroupKey(variety));

/** A variety as the mark keeps it. @param {Record<string, any>} v @param {string} at @returns {StoppedVariety} */
const marked = (v, at) => ({ manufacturer: v.manufacturer || '', material: v.material || '', color: v.color || '', at });

/**
 * A colour was renamed everywhere (also: two spellings merged): the mark goes to the new name.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} from variety before
 * @param {Record<string, any>} to variety afterwards
 * @returns {void}
 */
export function moveStop(db, from, to) {
  const stopped = stoppedVarieties(db), old = varietyGroupKey(from);
  if (!Object.hasOwn(stopped, old)) return;
  const { at } = stopped[old];
  delete stopped[old];
  settingSet(db, STOPPED_SETTING, { ...stopped, [varietyGroupKey(to)]: marked(to, at) });
}

/** A name without blanks and signs: „Bambu Lab“ and „BambuLab“ are one. @param {Record<string, any>} v */
const plainKey = (v) => varietyGroupKey(v).replace(/[^\p{L}\p{N}|]/gu, '');

/**
 * One spool got another manufacturer, material or colour. The mark follows if that is a new name (no other spool carries it) or only
 * another spelling; a spool corrected into a variety that exists already leaves that one alone. The old mark goes with the last spool,
 * unless a minimum stock would suggest the old name again.
 * @param {import('../core/types.js').Db} db
 * @param {number} id the spool
 * @param {Record<string, any>} from spool before
 * @param {Record<string, any>} to spool afterwards
 * @returns {void}
 */
export function stopFollowsSpool(db, id, from, to) {
  const old = varietyGroupKey(from), key = varietyGroupKey(to);
  const stopped = old === key ? {} : stoppedVarieties(db);
  if (!Object.hasOwn(stopped, old)) return;
  const others = db.prepare('SELECT manufacturer, material, color FROM spools WHERE id <> ?').all(id).map(varietyGroupKey);
  if (plainKey(from) !== plainKey(to) && others.includes(key) && !Object.hasOwn(stopped, key)) return;
  stopped[key] = marked(to, stopped[old].at);
  const minimum = db.prepare('SELECT manufacturer, material, color FROM sorts WHERE min_stock > 0').all().map(varietyGroupKey);
  if (!others.includes(old) && !minimum.includes(old)) delete stopped[old];
  settingSet(db, STOPPED_SETTING, stopped);
}

/**
 * Drop the stopped varieties before the colour alarms are checked: a stopped variety does not cover its colour, so the alarm still warns.
 * @template T
 * @param {import('../core/types.js').Db} db
 * @param {Map<string, T>} rows need per variety
 * @returns {Map<string, T>} the same map
 */
export function dropStopped(db, rows) {
  for (const key of Object.keys(stoppedVarieties(db))) rows.delete(key);
  return rows;
}

/**
 * Take the stopped varieties out of a suggestion and list them separately.
 * @template {{ key: string }} T
 * @param {import('../core/types.js').Db} db
 * @param {T[]} items everything that is missing
 * @returns {{ items: T[], stopped: (StoppedVariety & { key: string })[] }}
 */
export function withoutStopped(db, items) {
  const stopped = stoppedVarieties(db);
  return { items: items.filter((i) => !Object.hasOwn(stopped, i.key)), stopped: Object.entries(stopped).map(([key, variety]) => ({ ...variety, key })) };
}

/**
 * Stop a variety that is suggested right now, or suggest a stopped one again.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>[]} items the current suggestion
 * @param {Record<string, any>} body { key, stopped }
 * @returns {{ ok: boolean }}
 */
export function stopVariety(db, items, body) {
  const key = String(body?.key || '');
  if (body?.stopped === false) {
    settingSet(db, STOPPED_SETTING, Object.fromEntries(Object.entries(stoppedVarieties(db)).filter(([k]) => k !== key)));
    return { ok: true };
  }
  const item = items.find((i) => i.key === key);
  if (!item) throw new HttpError(404, 'Diese Sorte steht nicht mehr im Bestellvorschlag');
  settingSet(db, STOPPED_SETTING, { ...stoppedVarieties(db), [key]: marked(item, new Date().toISOString()) });
  return { ok: true };
}
