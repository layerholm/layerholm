// Dates and progress on the print wish (features "wish_dates", "wish_progress"): wishes.wanted_by is the guest's desired date (YYYY-MM-DD, also from the gateway),
// the workshop confirms it on acceptance. "Fertig bis" is in the project (projects.due_date, feature "delivery_date"), output `done_by`. On acceptance
// the app checks the date against the calendar (sales.js calendarTag): too much on that day → note and next free day. "In Bearbeitung" =
// accepted, at least one print assigned, not yet printed (`in_progress` = number of prints).
import { nothingPrinted, partsStored } from './wish-parts.js';
import { isRealDate } from '../util/util.js';
import { addDays } from '../util/time-units.js';
import { nowIso } from '../core/input-values.js';
import { createSalesCalendar } from '../billing/sales.js';
import { zonedNow } from '../util/local-time.js';
import { mustExist } from '../http/http-error.js';
import { peopleHidden } from '../core/view-visibility.js';

/** how far ahead a date may lie (days) */
export const MAX_APPOINTMENT_DAYS = 366;

/**
 * Read a date from input: empty = no date; otherwise a real date YYYY-MM-DD, not before today and at most one year ahead.
 * @param {unknown} value input
 * @param {string} today today's date YYYY-MM-DD
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {string} [name] label in the error message
 * @returns {string|null}
 */
export function appointmentRead(value, today, HttpError, name = 'Termin') {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !isRealDate(value)) throw new HttpError(400, `${name} als Datum angeben (JJJJ-MM-TT)`);
  if (value < today) throw new HttpError(400, `${name} liegt in der Vergangenheit`);
  if (value > addDays(today, MAX_APPOINTMENT_DAYS)) throw new HttpError(400, `${name} höchstens ein Jahr im Voraus`);
  return value;
}

/**
 * Number from a query "SELECT COUNT(*) AS n …" with one parameter.
 * @param {import('../core/types.js').Db} db
 * @param {string} sql
 * @param {number} id
 * @returns {number}
 */
function number(db, sql, id) {
  return Number(/** @type {{ n: number }} */ (db.prepare(sql).get(id)).n);
}

/**
 * Number of prints assigned to an accepted wish: prints in the wish's project, but at least the already
 * finished entries of its queue (depending on the path, the print is in one or the other).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {number}
 */
export function printsOfWish(db, wish) {
  const imProject = wish.project_id ? number(db, 'SELECT COUNT(*) AS n FROM prints WHERE project_id = ?', wish.project_id) : 0;
  const done = number(db, 'SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ? AND COALESCE(done, 0) = 1', wish.id);
  return Math.max(imProject, done);
}

/**
 * "In Bearbeitung": only an accepted wish with at least one assigned print (after that "Gedruckt" applies).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {number|null} number of prints, otherwise null
 */
export function inEditing(db, wish) {
  // nothing printed (every piece given up): the card says that, not "(1 erledigt)"
  if (wish.status !== 'accepted' || nothingPrinted(partsStored(db, wish.id))) return null;
  const n = printsOfWish(db, wish);
  return n > 0 ? n : null;
}

/** Load customer names: not needed here, the load check needs only numbers. @returns {void} */
function noNames() { /* nothing to do */ }

/**
 * Text for "In Bearbeitung": how many of the wished pieces are finished. The number of prints says nothing about that (a failed one counts as well).
 * @param {{ qty: number, done_qty: number }[]} parts rows of the wish
 * @returns {string}
 */
export function editingText(parts) {
  let wanted = 0, finished = 0;
  for (const p of parts) { wanted += p.qty; finished += p.done_qty; }
  return wanted > 1 ? `In Bearbeitung (${finished} von ${wanted} Teilen fertig)` : 'In Bearbeitung';
}

/**
 * "Fertig bis", load check and "In Bearbeitung" for wishes, with the routes GET/POST wishes/<id>/appointment.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, getSettings: () => Record<string, any>,
 *   featOn: (key: string) => boolean, today?: () => string, transaction: <T>(fn: () => T) => T,
 *   send: (res: any, code: number, body: any) => void, readBody: (req: any) => Promise<any>,
 *   wishById: (id: number) => Record<string, any>|undefined, wishPublic: (wish: Record<string, any>) => object,
 *   createProject: (wishId: number) => { project_id: number } }} deps createProject: 'Als Projekt annehmen' (lib/printing/print-wishes.js);
 *   today: today's date (default: German local time)
 * @returns {{ today: () => string, appointmentsOn: () => boolean, processingOn: () => boolean, wantedBy: (body: Record<string, any>) => string|null,
 *   extra: (wish: Record<string, any>, state: { due_date: string|null }|null, reads?: any) => { done_by: string|null, in_progress: number|null },
 *   withCheck: <T extends object>(answer: T, wishId: number) => T, routes: (req: any, res: any, id: number, url: URL, me: any) => Promise<boolean> }}
 */
export function createWishAppointment(deps) {
  const { db, HttpError, getSettings, featOn, transaction, send, readBody, wishById, wishPublic, createProject: projectCreate } = deps;
  const { calendarTag } = createSalesCalendar({ db, HttpError, getSettings, customerNames: new Map(), loadCustomerNames: noNames });
  /** Today as YYYY-MM-DD. @returns {string} */
  const today = () => (deps.today ? deps.today() : zonedNow().ymd);
  /** Is the function 'Termine am Druckwunsch' on? @returns {boolean} */
  const appointmentsAn = () => featOn('wish_dates');
  /** Is the function 'Wunsch In Bearbeitung' on? @returns {boolean} */
  const editingAn = () => featOn('wish_progress');
  /** If the feature does not exist, the route answers 404. @returns {void} */
  const onlyWithFunction = () => { if (!appointmentsAn()) throw new HttpError(404, 'Termine am Druckwunsch sind ausgeschaltet (Einstellungen › Funktionen)'); };
  /**
   * Load on one day for this wish.
   * @param {Record<string, any>} wish
   * @param {unknown} date Tag JJJJ-MM-TT
   * @returns {{ date: string, count: number, hours: number, too_much: boolean, next_free: string|null, limits: object, items: Array<{ name: string, hours: number }> }}
   */
  function check(wish, date) {
    const tag = appointmentRead(date, today(), HttpError);
    if (!tag) throw new HttpError(400, 'Tag fehlt');
    const r = calendarTag(tag, wish.project_id || null, wish.id);
    return { ...r, items: r.items.map((i) => ({ name: i.name, hours: i.hours })) };
  }
  /**
   * Set or clear (empty) "Fertig bis" on the wish. The wish's project gets the delivery date; if there is none yet, one is
   * created (like "Als Projekt annehmen") and the wish's open queue entries are attached to it – so their print time counts in the calendar.
   * @param {Record<string, any>} wish
   * @param {unknown} value day YYYY-MM-DD or empty
   * @returns {void}
   */
  function doneUntil(wish, value) {
    if (wish.status !== 'accepted') throw new HttpError(400, '„Fertig bis“ gibt es erst, wenn der Wunsch angenommen ist');
    const tag = appointmentRead(value, today(), HttpError, '„Fertig bis“');
    const present = wish.project_id && db.prepare('SELECT id FROM projects WHERE id = ?').get(wish.project_id);
    if (!tag && !present) return;
    const projectId = present ? Number(wish.project_id) : projectCreate(wish.id).project_id;
    db.prepare('UPDATE projects SET due_date = ? WHERE id = ?').run(tag, projectId);
    if (tag) db.prepare('UPDATE planned_prints SET project_id = ? WHERE wish_id = ? AND project_id IS NULL').run(projectId, wish.id);
    db.prepare('UPDATE wishes SET updated_at = ? WHERE id = ?').run(nowIso(), wish.id);
  }
  /**
   * Add the load check for the guest's desired date to the answer on acceptance (appointment_check; nothing without desired date or with
   * the feature off). The wish stays as it is – the workshop then applies it or sets another date with
   * POST wishes/<id>/appointment.
   * @template {object} T
   * @param {T} answer wish or { project_id } ('Als Projekt annehmen')
   * @param {number} wishId the wish
   * @returns {T}
   */
  function withCheck(answer, wishId) {
    const wish = wishById(wishId);
    if (!appointmentsAn() || !wish || !wish.wanted_by || wish.wanted_by < today()) return answer;
    return { .../** @type {object} */ (answer), appointment_check: check(wish, wish.wanted_by) };
  }
  /**
   * Routes GET wishes/<id>/appointment?date= (load on one day; "Nur ansehen" without names of the other projects) and
   * POST wishes/<id>/appointment { done_by } (set, or clear with null).
   * @param {any} req
   * @param {any} res
   * @param {number} id wish
   * @param {URL} url
   * @param {any} me
   * @returns {Promise<boolean>} true if answered
   */
  async function routes(req, res, id, url, me) {
    if (req.method !== 'GET' && req.method !== 'POST') return false;
    onlyWithFunction();
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    if (req.method === 'GET') {
      const r = check(wish, url.searchParams.get('date'));
      send(res, 200, peopleHidden(me) ? { ...r, items: [] } : r);
      return true;
    }
    const body = await readBody(req);
    if (!('done_by' in body)) throw new HttpError(400, 'Termin fehlt (Datum JJJJ-MM-TT oder leer)');
    send(res, 200, transaction(() => { doneUntil(wish, body.done_by); return wishPublic(/** @type {Record<string, any>} */ (wishById(id))); }));
    return true;
  }
  /**
   * Desired date from a request (field wanted_by): validated, or null without a value or with the feature off.
   * @param {Record<string, any>} body
   * @returns {string|null}
   */
  function wishUntil(body) {
    return appointmentsAn() ? appointmentRead(body.wanted_by, today(), HttpError, 'Wunschtermin') : null;
  }
  /**
   * Extra fields for a wish's output: done_by (date in the project) and in_progress (number of prints); empty depending on the feature.
   * @param {Record<string, any>} wish
   * @param {{ due_date: string|null }|null} state state of the project ('projectState' in lib/printing/print-wishes.js)
   * @param {any} [reads] the database, or the read scope of a list
   * @returns {{ done_by: string|null, in_progress: number|null }}
   */
  function extra(wish, state, reads = db) {
    return { done_by: appointmentsAn() && state ? state.due_date : null, in_progress: editingAn() ? inEditing(reads, wish) : null };
  }
  return { today, appointmentsOn: appointmentsAn, processingOn: editingAn, withCheck, routes, wantedBy: wishUntil, extra };
}
