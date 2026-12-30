// Feature "pickup_reminder": a finished print wish or project that nobody has picked up for some days (setting "pickup_days", default 7).
//   GET  pickup        → { days, items: [{ key, kind, id, title, since, waited, later }] }  only the due ones; "view only" gets none
//   POST pickup/later  { key }   → remind again after the same number of days
//   PUT  pickup/days   { days }  → 1 to 365
// Tells the workshop only (in the app and over its own ways of notification), never a guest. Deletes nothing, sets no deadline for anyone.
// Since when something is ready: a wish knows its last change, a project does not, so it counts from the first time the app saw it finished.
// Stored: setting "pickup_state" { key: { since, later? } }, gone as soon as the matter is no longer ready.
import { storedMap } from '../core/stored-map.js';
import { settingSet } from '../core/setting-save.js';
import { addDays, MS_PER_DAY } from '../util/time-units.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { strictNumber } from '../core/input-values.js';
import { onlyView } from '../core/view-visibility.js';
import { isoTime } from '../core/waiting.js';
import { cutText } from '../../shared/cut-text.js';

const DAYS_DEFAULT = 7, DAYS_MAX = 365, KEY_MAX = 40;

/** Printed wishes with no open queue entry. */
const WISHES_SQL = `SELECT w.id, w.title, w.updated_at AS changed FROM wishes w WHERE w.status = 'printed'
  AND NOT EXISTS (SELECT 1 FROM planned_prints e WHERE e.wish_id = w.id AND COALESCE(e.done, 0) = 0)`;

/** Finished projects for somebody (customer or "for whom"), not handed over; a project of a wish counts as that wish. */
const PROJECTS_SQL = `SELECT p.id, p.name AS title, NULL AS changed FROM projects p WHERE p.stage = 'finished' AND p.closed = 0 AND COALESCE(p.handover, '') = ''
  AND (p.customer_id IS NOT NULL OR COALESCE(p.person, '') <> '')
  AND NOT EXISTS (SELECT 1 FROM wishes w WHERE w.project_id = p.id AND w.status IN ('accepted', 'printed', 'collected'))
  AND NOT EXISTS (SELECT 1 FROM planned_prints e WHERE e.project_id = p.id AND COALESCE(e.done, 0) = 0)`;

/** The configured waiting time in days. @param {any} core @returns {number} */
function daysOf(core) {
  const n = Number(core.getSettings().pickup_days);
  return Number.isInteger(n) && n >= 1 && n <= DAYS_MAX ? n : DAYS_DEFAULT;
}

/** Everything that is ready, whose feature is on. @param {any} core @returns {Record<string, any>[]} */
function ready(core) {
  /** The rows of one kind. @param {'wish'|'project'} kind @param {string} feature @param {string} sql @returns {Record<string, any>[]} */
  const of = (kind, feature, sql) => (core.functionAn(feature)
    ? core.db.prepare(sql).all().map((/** @type {Record<string, any>} */ r) => ({ ...r, kind, key: `${kind}:${r.id}` })) : []);
  return [...of('wish', 'wishes', WISHES_SQL), ...of('project', 'projects', PROJECTS_SQL)];
}

/** Keep one state entry per ready matter and drop the others. @param {any} core @returns {Array<Record<string, any>>} ready matters with since and later */
function follow(core) {
  const state = storedMap(core.db, 'pickup_state');
  const items = ready(core), keys = new Set(items.map((x) => x.key));
  const stored = new Map(state.entries()); // read once: every state.get reads the setting again
  for (const key of stored.keys()) if (!keys.has(key)) state.delete(key);
  return items.map((x) => {
    let known = stored.get(x.key);
    if (!known) state.set(x.key, known = { since: isoTime(x.changed) || new Date().toISOString() });
    return { ...x, since: known.since, later: known.later || null };
  });
}

/** Ready for the set number of days and not put off. @param {any} core @returns {Array<Record<string, any>>} */
function due(core) {
  if (!core.functionAn('pickup_reminder')) return [];
  const days = daysOf(core), today = core.today();
  return follow(core).map((x) => /** @type {Record<string, any>} */ ({ ...x, waited: Math.floor((Date.now() - Date.parse(x.since)) / MS_PER_DAY) }))
    .filter((x) => x.waited >= days && !(x.later && x.later > today))
    .map(({ changed, ...x }) => x);
}

/** Put one due matter off for the set number of days. @param {any} core @param {unknown} key @returns {boolean} false = no such due matter */
function later(core, key) {
  const wanted = cutText(String(key || ''), KEY_MAX);
  const item = due(core).find((x) => x.key === wanted);
  if (!item) return false;
  storedMap(core.db, 'pickup_state').set(wanted, { since: item.since, later: addDays(core.today(), daysOf(core)) });
  return true;
}

/** PUT pickup/days and POST pickup/later. @param {any} core @param {any} req @param {string} action @returns {Promise<boolean>} false = no such route */
async function change(core, req, action) {
  /** The body as an object. @returns {Promise<Record<string, any>>} */
  const body = async () => requireObjectBody(await core.readBody(req), core.HttpError);
  if (req.method === 'POST' && action === 'later') {
    if (!later(core, (await body()).key)) throw new core.HttpError(404, 'Der Punkt ist schon erledigt');
    return true;
  }
  if (req.method !== 'PUT' || action !== 'days') return false;
  const days = strictNumber((await body()).days, 'Tage', { min: 1, max: DAYS_MAX, whole: true });
  if (days == null) throw new core.HttpError(400, 'Tage: eine Zahl von 1 bis 365');
  settingSet(core.db, 'pickup_days', days);
  return true;
}

/**
 * @typedef {object} CorePickup
 * @property {() => Array<Record<string, any>>} pickupDue matters that are due now
 * @property {(req: any, res: any, parts: string[]) => Promise<boolean>} pickupRoutes /api/pickup
 */

/**
 * Reminder for finished things that were not picked up.
 * @param {any} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPickup(core) {
  /** The answer as this reader sees it. @param {any} req */
  const shown = (req) => ({ days: daysOf(core), items: onlyView(req.me) ? [] : due(core) });
  /** Routes of the area "pickup". @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function pickupRoutes(req, res, parts) {
    if (!(req.method === 'GET' && !parts[1]) && (parts[2] || !await change(core, req, parts[1]))) return false;
    core.send(res, 200, shown(req));
    return true;
  }
  Object.assign(core, /** @satisfies {CorePickup} */ ({ pickupDue: () => due(core), pickupRoutes }));
}
