// The list „Wartet auf dich“ (function "waiting_list", page #waiting, tile on the dashboard, number in the menu).
// It is computed from the real state on every call; the sources are in waiting-sources.js. Only a cleared plate is ticked off.
//   GET    waiting         → { items, count, failed: [labels of sources that could not be read], snoozed }
//   GET    waiting/count   → { count }
//   POST   waiting/snooze  { key }  → this entry comes back after a day („Später erinnern“; not for printer errors)
//   POST   waiting/cleared { key } → the plate of this finished print is clear, for every account (the printer cannot report it)
//   DELETE waiting/cleared { key } → the tick is taken back, the point shows again
//   DELETE waiting/snooze  → show all own postponed entries again
// Stored is what was put off, setting "waiting_snooze" { userId: { key: time in ms } }, and "waiting_cleared" (waiting-sources.js).
import { allowed } from '../auth/auth.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { settingSet } from './setting-save.js';
import { WAITING_SOURCES, CLEARED_SETTING, clearedPlates } from './waiting-sources.js';
import { errorText } from '../util/util.js';
import { MS_PER_DAY } from '../util/time-units.js';
import { cutText } from '../../shared/cut-text.js';

const SNOOZE_SETTING = 'waiting_snooze';
const KEY_MAX = 300;

/** A stored date or time as ISO, null if unreadable. SQLite's "YYYY-MM-DD HH:MM:SS" is UTC. @param {unknown} value @returns {string|null} */
export function isoTime(value) {
  const text = String(value || '');
  const at = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(text) ? `${text.replace(' ', 'T')}Z` : text);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** Urgent first, then the oldest; unknown time last. @param {any} a @param {any} b @returns {number} */
const byUrgency = (a, b) => Number(b.pressing) - Number(a.pressing) || String(a.since || '9').localeCompare(String(b.since || '9'));

/**
 * Create the list: its routes and its data.
 * @param {object} deps
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {Function} deps.send
 * @param {import('./types.js').ReadBodyFn} deps.readBody
 * @param {import('./waiting-sources.js').WaitingDeps} deps.sources data of the sources
 * @param {import('./waiting-sources.js').WaitingSource[]} [deps.list] the sources themselves (tests)
 * @returns {{ handle: (req: any, res: any, parts: string[]) => Promise<boolean>, data: (me: any) => Record<string, any> }}
 */
export function createWaiting({ HttpError, send, readBody, sources, list = WAITING_SOURCES }) {
  const { db, featOn } = sources;
  /** Stored postponements of all accounts. @returns {Record<string, Record<string, number>>} */
  function stored() {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SNOOZE_SETTING);
    try { return row ? JSON.parse(row.value) || {} : {}; } catch { return {}; /* unreadable: nothing is postponed */ }
  }
  /** Postponements of this account that still count. @param {any} me @returns {Record<string, number>} */
  const snoozedBy = (me) => Object.fromEntries(Object.entries(stored()[String(me?.id)] || {}).filter(([, until]) => until > Date.now()));
  /** Entries of one source in the form of the list. @param {import('./waiting-sources.js').WaitingSource} source @param {any} me */
  const entriesOf = (source, me) => source.load(sources, me).map((e) => ({ key: e.key, text: e.text, link: e.link, source: source.id,
    since: isoTime(e.since), pressing: !!e.pressing, snooze: !e.sticky, ...(e.done ? { done: e.done } : {}), ...(e.clear ? { clear: e.clear } : {}),
    ...(e.stop ? { stop: e.stop } : {}) }));
  /** Everything waiting for this account, postponed entries included; a failing source is named, the rest stays. @param {any} me */
  function all(me) {
    /** @type {any[]} */
    const items = [];
    /** @type {string[]} */
    const failed = [];
    for (const source of list) {
      if (!source.feats.every(featOn) || !allowed(me, source.can[0], source.can[1])) continue;
      try { items.push(...entriesOf(source, me)); } catch (e) {
        failed.push(source.label);
        console.error(`Wartet auf dich, ${source.id}:`, errorText(e));
      }
    }
    return { items: items.sort(byUrgency), failed };
  }
  /** The list as the reader sees it. @param {any} me */
  function data(me) {
    const { items, failed } = all(me), away = snoozedBy(me);
    const shown = items.filter((x) => !(x.snooze && away[x.key]));
    return { items: shown, count: shown.length, failed, snoozed: items.length - shown.length };
  }
  /** Only a signed-in person has a list of their own to change. @param {any} me */
  function ownAccount(me) {
    if (!me || me.api || me.id == null) throw new HttpError(403, 'Nur für angemeldete Benutzer');
  }
  /** Save the postponements of one account (expired ones drop out). @param {any} me @param {Record<string, number>} mine */
  function save(me, mine) {
    const everyone = stored();
    everyone[String(me.id)] = mine;
    settingSet(db, SNOOZE_SETTING, everyone);
  }
  /** The entry a request names, as this account sees it. @param {any} req @returns {Promise<any>} */
  async function named(req) {
    ownAccount(req.me);
    const key = cutText(String(requireObjectBody(await readBody(req), HttpError).key || ''), KEY_MAX);
    const entry = all(req.me).items.find((x) => x.key === key);
    if (!entry) throw new HttpError(404, 'Der Punkt ist schon erledigt');
    return entry;
  }
  /** POST waiting/cleared. @param {any} req @param {any} res */
  async function cleared(req, res) {
    const entry = await named(req);
    if (!entry.clear) throw new HttpError(400, 'Diesen Punkt kannst du nicht abhaken');
    settingSet(db, CLEARED_SETTING, { ...clearedPlates(db), [entry.clear]: entry.key });
    send(res, 200, data(req.me));
  }
  /** DELETE waiting/cleared: the tick was wrong, the point comes back. @param {any} req @param {any} res */
  async function uncleared(req, res) {
    ownAccount(req.me);
    if (!allowed(req.me, 'POST', ['waiting', 'cleared'])) throw new HttpError(403, 'Das darfst du nicht');
    const key = String(requireObjectBody(await readBody(req), HttpError).key || '');
    settingSet(db, CLEARED_SETTING, Object.fromEntries(Object.entries(clearedPlates(db)).filter(([, stored]) => stored !== key)));
    send(res, 200, data(req.me));
  }
  /** POST waiting/snooze. @param {any} req @param {any} res */
  async function snooze(req, res) {
    const entry = await named(req);
    if (!entry.snooze) throw new HttpError(400, 'Diesen Punkt kannst du nicht verschieben');
    save(req.me, { ...snoozedBy(req.me), [entry.key]: Date.now() + MS_PER_DAY });
    send(res, 200, data(req.me));
  }
  /** Routes of the area "waiting". @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function handle(req, res, parts) {
    if (req.method === 'GET' && !parts[1]) { send(res, 200, data(req.me)); return true; }
    if (req.method === 'GET' && parts[1] === 'count' && !parts[2]) { send(res, 200, { count: data(req.me).count }); return true; }
    if (parts[1] === 'cleared' && !parts[2] && ['POST', 'DELETE'].includes(req.method)) { await (req.method === 'POST' ? cleared : uncleared)(req, res); return true; }
    if (parts[1] !== 'snooze' || parts[2]) return false;
    if (req.method === 'POST') { await snooze(req, res); return true; }
    if (req.method !== 'DELETE') return false;
    ownAccount(req.me);
    save(req.me, {});
    send(res, 200, data(req.me));
    return true;
  }
  return { handle, data };
}
