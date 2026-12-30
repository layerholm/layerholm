// Job slips (feature `job_slip`, page #slip?id=<project>):
//   GET    slips/defaults                 { steps } default list
//   PUT    slips/defaults                 { steps: [{ kind, name }] } (admin, lib/auth/auth.js)
//   GET    slips/print.html?ids=1,2       print page
//   GET    slips/<project>                the slip; opening it gives the project its own list (not for `Nur ansehen`)
//   PUT    slips/<project>                { carrier, tracking_no, shipped_on }
//   POST   slips/<project>/steps          { name } one more step for this order
//   PUT    slips/<project>/steps/<step>   { done }
//   DELETE slips/<project>/steps/<step>   only a step of the own kind
// The handover itself is a change of the project (PUT projects/<id>), with all its rules; the slip only notes who ticked it.
import { slipView, projectOf } from './job-slip-view.js';
import { slipPrintHtml } from './job-slip-print.js';
import { allPrinted, defaultSteps, ensureSlip, saveDefaults, setMark, slipCounts, stepName, stepsOf, viewerStepName } from './job-slip.js';
import { onlyView } from '../core/view-visibility.js';
import { isRealDate } from '../util/util.js';
import { mustExist, HttpError } from '../http/http-error.js';

const OK = 200;
const CREATED = 201;
const MAX_PRINTED = 100;
const MAX_CARRIER = 40;
const MAX_TRACKING = 60;
const STEP_PARTS = 4;

/** Text of a shipping field, null when empty. @param {unknown} v @param {number} max @param {string} label @returns {string|null} */
function short(v, max, label) {
  const text = String(v ?? '').trim();
  if (text.length > max) throw new HttpError(400, `${label}: höchstens ${max} Zeichen`);
  return text || null;
}

/** The shipping fields that the request names. @param {Record<string, any>} body @returns {[string, string|null][]} */
function shippingFields(body) {
  const out = /** @type {[string, string|null][]} */ ([]);
  if ('carrier' in body) out.push(['carrier', short(body.carrier, MAX_CARRIER, 'Versanddienst')]);
  if ('tracking_no' in body) out.push(['tracking_no', short(body.tracking_no, MAX_TRACKING, 'Sendungsnummer')]);
  if (!('shipped_on' in body)) return out;
  if (body.shipped_on && !isRealDate(String(body.shipped_on))) throw new HttpError(400, 'Datum fehlt oder ist falsch');
  out.push(['shipped_on', body.shipped_on || null]);
  return out;
}

/**
 * Routes and counts of the job slips.
 * @param {import('./job-slip-view.js').SlipDeps & { send: import('../core/types.js').SendFn, readBody: (req: any) => Promise<any>, qrBase: (req: any) => string,
 *   progressByProject: () => (projectId: number) => { total: number, ready: number } }} deps
 */
export function createJobSlips(deps) {
  const { db, transaction, getSettings, plannedList, send, readBody, qrBase, progressByProject } = deps;

  /** Answer and report the request as handled. @param {any} res @param {object} data @param {number} [status] @returns {true} */
  const reply = (res, data, status = OK) => { send(res, status, data); return true; };

  /** Ticks, steps and shipping all work on the project's own list. @param {number} id @returns {Record<string, any>} the project */
  function openSlip(id) {
    const project = projectOf(db, id);
    transaction(() => ensureSlip(db, id, getSettings()));
    return project;
  }

  /** The print page for the ids of the address. @param {any} req @param {any} res @returns {true} */
  function printPage(req, res) {
    const wanted = String(new URL(req.url, 'http://localhost').searchParams.get('ids') || '').split(',').map(Number);
    const ids = [...new Set(wanted)].filter((n) => Number.isInteger(n) && n > 0).slice(0, MAX_PRINTED)
      .filter((n) => db.prepare('SELECT 1 FROM projects WHERE id = ?').get(n));
    if (!ids.length) throw new HttpError(400, 'Kein Projekt ausgewählt');
    const html = slipPrintHtml(ids.map((id) => slipView(deps, id, onlyView(req.me))), qrBase(req));
    res.printPage = true;
    res.writeHead(OK, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
    return true;
  }

  /** PUT slips/<project>/steps/<step> and DELETE. @param {any} req @param {any} res @param {number} id @param {number} stepId @returns {Promise<boolean>} */
  async function stepRoute(req, res, id, stepId) {
    if (req.method !== 'PUT' && req.method !== 'DELETE') return false;
    const body = req.method === 'PUT' ? await readBody(req) : null;
    const project = openSlip(id), step = mustExist(stepsOf(db, id).find((s) => s.id === stepId), 'Schritt nicht gefunden');
    if (!body) {
      if (step.kind !== 'own') throw new HttpError(409, 'Diesen Schritt kannst du nur in der Vorgabe weglassen');
      db.prepare('DELETE FROM slip_steps WHERE id = ?').run(stepId);
    } else {
      const printed = allPrinted(getSettings(), plannedList(id, { demand: false }).progress);
      setMark(db, step, { done: body.done === true, by: req.me?.name ?? null, project, printed });
    }
    return reply(res, { ok: true });
  }

  /** POST slips/<project>/steps: one more step of the own kind, before the handover. @param {any} req @param {any} res @param {number} id */
  async function addStep(req, res, id) {
    const name = stepName((await readBody(req))?.name);
    openSlip(id);
    const steps = stepsOf(db, id), last = steps.findIndex((s) => s.kind === 'handover');
    const position = last < 0 ? steps.length : last;
    transaction(() => {
      steps.forEach((s, i) => db.prepare('UPDATE slip_steps SET position = ? WHERE id = ?').run(i < position ? i : i + 1, s.id));
      db.prepare("INSERT INTO slip_steps (project_id, position, kind, name) VALUES (?, ?, 'own', ?)").run(id, position, name);
    });
    return reply(res, { ok: true }, CREATED);
  }

  /** GET and PUT slips/<project>. @param {any} req @param {any} res @param {number} id @returns {Promise<boolean>} */
  async function slipRoute(req, res, id) {
    if (req.method === 'GET') return reply(res, slipView(deps, id, onlyView(req.me)));
    if (req.method !== 'PUT') return false;
    const fields = shippingFields(await readBody(req));
    openSlip(id);
    for (const [column, value] of fields) db.prepare(`UPDATE project_slips SET ${column} = ? WHERE project_id = ?`).run(value, id);
    return reply(res, { ok: true });
  }

  /** The default list as this account may read it. @param {any} me */
  function defaultsFor(me) {
    const steps = defaultSteps(getSettings());
    return onlyView(me) ? steps.map((s) => ({ ...s, name: viewerStepName(s.name) })) : steps;
  }

  /** slips/defaults. @param {any} req @param {any} res @returns {Promise<boolean>} */
  async function defaultsRoute(req, res) {
    if (req.method === 'GET') return reply(res, { steps: defaultsFor(req.me) });
    if (req.method !== 'PUT') return false;
    return reply(res, { steps: saveDefaults(db, (await readBody(req))?.steps) });
  }

  /**
   * /api/slips/…
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true if answered
   */
  async function handle(req, res, parts) {
    const [, first, sub, stepId] = parts, id = Number(first);
    if (first === 'defaults') return defaultsRoute(req, res);
    if (first === 'print.html' && req.method === 'GET') return printPage(req, res);
    if (!Number.isInteger(id) || id < 1) return false;
    if (!sub) return slipRoute(req, res, id);
    if (sub !== 'steps') return false;
    if (!stepId && req.method === 'POST') return addStep(req, res, id);
    return parts.length === STEP_PARTS && stepRoute(req, res, id, Number(stepId));
  }

  /** "3 of 5 steps" per project (board and project list). @returns {ReturnType<typeof slipCounts>} */
  const counts = () => slipCounts(db, getSettings(), progressByProject);

  return { handle, counts };
}
