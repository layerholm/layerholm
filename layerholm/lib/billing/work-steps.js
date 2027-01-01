// Working steps with time of a project (feature work_steps): name, minutes, count. Their total is the „Eigene Arbeit“ of the calculation, so it
// is written to projects.quote_labor_h in hours; the calculation itself stays as it was. Table project_work_steps, read it with workSteps().
import { cutText } from '../../shared/cut-text.js';
import { parseAmount } from '../util/util.js';
import { mustExist } from '../http/http-error.js';

const MAX_STEPS = 30;
const NAME_MAX = 60;
const MAX_MINUTES = 100000;
const MAX_QTY = 10000;
const MINUTES_PER_HOUR = 60;

/**
 * The working steps of a project in their order. `shown` says whether they stand on the status page and on offer and invoice.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @returns {{ name: string, minutes: number, qty: number, shown: number }[]}
 */
export function workSteps(db, projectId) {
  return /** @type {any} */ (db.prepare('SELECT name, minutes, qty, shown FROM project_work_steps WHERE project_id = ? ORDER BY position, id').all(projectId));
}

/**
 * The routes of the project window: sales/offer/<project> (GET what is released, POST release, PUT answer read, DELETE take back) and
 * sales/steps/<project> (GET, PUT).
 * @param {Record<string, any>} deps db, HttpError, send, readBody, transaction, offers (lib/billing/offer-release.js), link
 * @returns {(action: string, sub: string, method: string, req: any, res: any) => Promise<boolean>} true = answered
 */
export function createOfferRoutes({ db, HttpError, send, readBody, transaction, offers, link }) {
  /**
   * One request for the offer of a project.
   * @param {number} id
   * @param {string} method
   * @returns {object}
   */
  function offerRoute(id, method) {
    if (method === 'POST') {
      transaction(() => {
        offers.release(mustExist(db.prepare('SELECT * FROM projects WHERE id = ?').get(id), 'Projekt nicht gefunden'));
        link(id);
      });
    } else if (method === 'PUT') offers.seen(id);
    else if (method === 'DELETE') offers.withdraw(id);
    return offers.projectView(id);
  }
  return async (action, sub, method, req, res) => {
    const id = Number(sub);
    if (action === 'offer' && sub && ['GET', 'POST', 'PUT', 'DELETE'].includes(method)) { send(res, 200, offerRoute(id, method)); return true; }
    if (action !== 'steps' || !sub || (method !== 'GET' && method !== 'PUT')) return false;
    if (method === 'PUT') saveWorkSteps({ db, HttpError, transaction }, id, await readBody(req));
    send(res, 200, { steps: workSteps(db, id) });
    return true;
  };
}

/**
 * Working steps and released offers of a project that is deleted, to put them into the trash with it.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {number} id
 * @returns {Record<string, any[]>}
 */
export function takeOfferRows(db, table, id) {
  if (table !== 'projects') return {};
  return Object.fromEntries(['project_work_steps', 'project_offers']
    .map((name) => /** @type {[string, any[]]} */ ([name, db.prepare(`SELECT * FROM ${name} WHERE project_id = ? ORDER BY id`).all(id)]))
    .filter(([, rows]) => rows.length));
}

/** One step as a short phrase, e.g. "Lackieren 4 × 20 Min". @param {{ name: string, minutes: number, qty: number }} s @returns {string} */
export const stepText = (s) => `${s.name} ${s.qty > 1 ? `${s.qty} × ` : ''}${String(s.minutes).replace('.', ',')} Min`;

/** The steps that may be shown to the customer. @param {import('../core/types.js').Db} db @param {number} projectId @returns {string[]} */
export const shownSteps = (db, projectId) => workSteps(db, projectId).filter((s) => s.shown).map(stepText);

/**
 * One line from the request.
 * @param {any} raw
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ name: string, minutes: number, qty: number }}
 */
function stepOf(raw, HttpError) {
  const name = cutText(String(raw?.name ?? '').trim(), NAME_MAX);
  if (!name) throw new HttpError(400, 'Arbeitsschritt: Name fehlt');
  const minutes = parseAmount(raw.minutes ?? ''), qty = parseAmount(raw.qty === '' || raw.qty === undefined ? 1 : raw.qty);
  if (!(minutes > 0 && minutes <= MAX_MINUTES)) throw new HttpError(400, `${name}: Minuten von 1 bis ${MAX_MINUTES}`);
  if (!(Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY)) throw new HttpError(400, `${name}: Anzahl ab 1`);
  return { name, minutes, qty };
}

/**
 * The sender names the steps it was drawn with. If another window has stored other ones since, nothing is replaced.
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {Record<string, any>[]} now stored steps
 * @param {unknown} seen as GET gave them; not sent (scripts, pages from before): no check
 * @returns {void}
 */
function refuseOvertaken(HttpError, now, seen) {
  /** Steps as compared. @param {any[]} list @returns {string} */
  const text = (list) => JSON.stringify(list.map((s) => [s?.name, s?.minutes, s?.qty, !!s?.shown]));
  if (Array.isArray(seen) && text(seen) !== text(now)) throw new HttpError(409, 'Die Arbeitsschritte wurden inzwischen anderswo geändert. Speichere noch einmal');
}

/**
 * Replace the steps of a project. Without steps the field „Eigene Arbeit (h)“ is free again (and empty if it held their total).
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, transaction: Function }} deps
 * @param {number} projectId
 * @param {any} body { steps: [{ name, minutes, qty }], shown, seen }
 * @returns {void}
 */
export function saveWorkSteps({ db, HttpError, transaction }, projectId, body) {
  const project = mustExist(db.prepare('SELECT invoice_no FROM projects WHERE id = ?').get(projectId), 'Projekt nicht gefunden');
  if (project.invoice_no) throw new HttpError(409, `Gesperrt wegen Rechnung ${project.invoice_no}`);
  refuseOvertaken(HttpError, workSteps(db, projectId), body.seen);
  if (!Array.isArray(body.steps) || body.steps.length > MAX_STEPS) throw new HttpError(400, `Höchstens ${MAX_STEPS} Arbeitsschritte`);
  const steps = body.steps.map((/** @type {any} */ raw) => stepOf(raw, HttpError)), shown = body.shown === true ? 1 : 0;
  const hours = steps.reduce((/** @type {number} */ sum, /** @type {any} */ s) => sum + s.minutes * s.qty, 0) / MINUTES_PER_HOUR;
  transaction(() => {
    const had = db.prepare('DELETE FROM project_work_steps WHERE project_id = ?').run(projectId).changes;
    const insert = db.prepare('INSERT INTO project_work_steps (project_id, position, name, minutes, qty, shown) VALUES (?, ?, ?, ?, ?, ?)');
    steps.forEach((/** @type {any} */ s, /** @type {number} */ i) => insert.run(projectId, i, s.name, s.minutes, s.qty, shown));
    if (steps.length || had) db.prepare('UPDATE projects SET quote_labor_h = ? WHERE id = ?').run(steps.length ? hours : null, projectId);
  });
}
