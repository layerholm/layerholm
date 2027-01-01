// Job slip of a project (feature `job_slip`): the steps of an order. The default list lives in the setting `slip_steps`; a project gets its own
// copy when its slip is opened for the first time. "Printed" follows the parts list, "handed over" follows the project itself (stage and handover),
// so both never count twice.
import { progressFrom } from './sales.js';
import { settingSet } from '../core/setting-save.js';
import { isOn } from '../core/features.js';
import { workSteps } from './work-steps.js';
import { HttpError } from '../http/http-error.js';

/** Kinds of a step that exist at most once; 'own' as often as wanted. */
export const SINGLE_KINDS = ['printed', 'packed', 'handover'];
/** Steps of a new installation (the names are user text). */
export const DEFAULT_STEPS = Object.freeze([['printed', 'Gedruckt'], ['own', 'Nachbearbeitet'], ['own', 'Geprüft'], ['packed', 'Verpackt'],
  ['handover', 'Versendet oder abgeholt']].map(([kind, name]) => Object.freeze({ kind, name })));
const SHIPPED_NAMES = new Set(DEFAULT_STEPS.map((s) => s.name));
/** A step name for "Nur ansehen": the shipped ones stay, a name somebody typed can name a person. @param {string} name @returns {string} */
export const viewerStepName = (name) => (SHIPPED_NAMES.has(name) ? name : 'Eigener Schritt');
const MAX_STEPS = 20;
const MAX_NAME = 60;

/** A step name, trimmed; empty or too long is refused. @param {unknown} value @returns {string} */
export function stepName(value) {
  const name = String(value ?? '').trim();
  if (!name) throw new HttpError(400, 'Gib dem Schritt einen Namen');
  if (name.length > MAX_NAME) throw new HttpError(400, `Ein Schritt hat höchstens ${MAX_NAME} Zeichen`);
  return name;
}

/** Check a default list from the request. @param {unknown} list @returns {{ kind: string, name: string }[]} */
export function cleanSteps(list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Mindestens ein Schritt muss bleiben');
  if (list.length > MAX_STEPS) throw new HttpError(400, `Höchstens ${MAX_STEPS} Schritte`);
  const seen = new Set();
  return list.map((step) => {
    const kind = SINGLE_KINDS.includes(step?.kind) && !seen.has(step.kind) ? step.kind : 'own';
    seen.add(kind);
    return { kind, name: stepName(step?.name) };
  });
}

/**
 * The default list: the stored one, else the one of a new installation.
 * @param {Record<string, any>} settings
 * @returns {ReadonlyArray<{ kind: string, name: string }>}
 */
export const defaultSteps = (settings) => (Array.isArray(settings.slip_steps) && settings.slip_steps.length ? settings.slip_steps : DEFAULT_STEPS);

/** Store a new default list. @param {import('../core/types.js').Db} db @param {unknown} list @returns {{ kind: string, name: string }[]} */
export function saveDefaults(db, list) {
  const steps = cleanSteps(list);
  settingSet(db, 'slip_steps', steps);
  return steps;
}

/**
 * Does the parts list say that everything is printed? False without a parts list.
 * @param {Record<string, any>} settings
 * @param {{ total: number, ready: number }|null|undefined} progress
 * @returns {boolean}
 */
export const allPrinted = (settings, progress) => isOn(settings, 'parts_list') && !!progress?.total && progress.ready >= progress.total;

/**
 * Is the step done? "Handed over" is the project's own state, "printed" follows the count unless the person set it.
 * @param {Record<string, any>} step
 * @param {{ project: Record<string, any>, printed: boolean }} at
 * @returns {boolean}
 */
export function isDone(step, { project, printed }) {
  if (step.kind === 'handover') return progressFrom(project).stage === 'handed_over';
  if (step.kind === 'printed' && !step.manual) return printed;
  return !!step.done;
}

/**
 * Give the project its own copy of the default list, once.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @param {Record<string, any>} settings
 * @returns {void}
 */
export function ensureSlip(db, projectId, settings) {
  if (db.prepare('SELECT 1 FROM project_slips WHERE project_id = ?').get(projectId)) return;
  db.prepare('INSERT INTO project_slips (project_id, created_at) VALUES (?, ?)').run(projectId, new Date().toISOString());
  const add = db.prepare('INSERT INTO slip_steps (project_id, position, kind, name) VALUES (?, ?, ?, ?)');
  defaultSteps(settings).forEach((s, i) => add.run(projectId, i, s.kind, s.name));
}

/**
 * Own steps before the handover, in the order given. Call inside a transaction, for a project with its own list (ensureSlip).
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @param {string[]} names checked with stepName
 * @param {string[]} [before] kinds they stand in front of
 * @returns {void}
 */
export function insertSteps(db, projectId, names, before = ['handover']) {
  const steps = stepsOf(db, projectId), last = steps.findIndex((s) => before.includes(s.kind)), at = last < 0 ? steps.length : last;
  steps.forEach((s, i) => db.prepare('UPDATE slip_steps SET position = ? WHERE id = ?').run(i < at ? i : i + names.length, s.id));
  const add = db.prepare("INSERT INTO slip_steps (project_id, position, kind, name) VALUES (?, ?, 'own', ?)");
  names.forEach((name, i) => add.run(projectId, at + i, name));
}

/**
 * Work a project needs (the working steps of its quote): put it on the slip, each name once, before packing.
 * Call inside a transaction.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings
 * @param {number} projectId
 * @param {unknown[]} names
 * @returns {number} how many were added
 */
export function appendSteps(db, settings, projectId, names) {
  ensureSlip(db, projectId, settings);
  const known = new Set(stepsOf(db, projectId).map((s) => String(s.name).toLowerCase()));
  const fresh = names.map(stepName).filter((name) => !known.has(name.toLowerCase()) && known.add(name.toLowerCase()));
  const room = Math.max(0, MAX_STEPS - stepsOf(db, projectId).length);
  insertSteps(db, projectId, fresh.slice(0, room), ['packed', 'handover']);
  return Math.min(fresh.length, room);
}

/**
 * Working steps of the quote that are not on the slip yet.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings
 * @param {number} projectId
 * @returns {string[]}
 */
export function missingWork(db, settings, projectId) {
  if (!isOn(settings, 'work_steps')) return [];
  const known = new Set(stepsOf(db, projectId).map((s) => String(s.name).toLowerCase()));
  return [...new Set(workSteps(db, projectId).map((s) => s.name))].filter((name) => !known.has(name.toLowerCase()));
}

/** The steps of a project in order. @param {import('../core/types.js').Db} db @param {number} projectId @returns {Record<string, any>[]} */
export const stepsOf = (db, projectId) => db.prepare('SELECT * FROM slip_steps WHERE project_id = ? ORDER BY position, id').all(projectId);

/**
 * Keep the stored mark and its date of the counted step in line with the count.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>[]} steps changed in place
 * @param {boolean} printed
 * @returns {void}
 */
export function syncPrinted(db, steps, printed) {
  for (const step of steps.filter((s) => s.kind === 'printed' && !s.manual && !!s.done !== printed)) {
    Object.assign(step, { done: printed ? 1 : 0, done_at: printed ? new Date().toISOString() : null, done_by: null });
    db.prepare('UPDATE slip_steps SET done = ?, done_at = ?, done_by = ? WHERE id = ?').run(step.done, step.done_at, null, step.id);
  }
}

/**
 * Set or clear the mark of one step. A mark that already stands stays as it is, so the first one to tick keeps name and date.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} step
 * @param {{ done: boolean, by: string|null, project: Record<string, any>, printed: boolean }} at
 * @returns {void}
 */
export function setMark(db, step, { done, by, project, printed }) {
  const delivered = progressFrom(project).stage === 'handed_over';
  if (step.kind === 'handover' && done !== delivered) throw new HttpError(409, 'Die Übergabe steht am Projekt. Lade die Seite neu und versuch es noch einmal');
  // the project already holds the state of the handover: only who ticked it and when is noted here
  if (step.kind !== 'handover' && isDone(step, { project, printed }) === done) return;
  if (step.kind === 'handover' && done && step.done) return;
  const manual = step.kind === 'printed' && done !== printed ? 1 : 0;
  db.prepare('UPDATE slip_steps SET done = ?, manual = ?, done_at = ?, done_by = ? WHERE id = ?')
    .run(done ? 1 : 0, manual, done ? new Date().toISOString() : null, done ? by : null, step.id);
}

/** Rows of a table grouped by project. @param {Record<string, any>[]} rows @returns {Map<number, Record<string, any>[]>} */
function byProject(rows) {
  const out = new Map();
  for (const row of rows) out.set(row.project_id, [...(out.get(row.project_id) || []), row]);
  return out;
}

/**
 * What is still open on a slip: 'pack' = not packed yet, 'ship' = packed (or no packing step), not handed over.
 * @param {Record<string, any>[]} steps
 * @param {{ project: Record<string, any>, printed: boolean }} at
 * @returns {'pack'|'ship'|''}
 */
function waitingFor(steps, at) {
  if (progressFrom(at.project).stage === 'handed_over' || at.project.closed) return '';
  const packed = steps.find((s) => s.kind === 'packed');
  if (packed && !isDone(packed, at)) return 'pack';
  return steps.some((s) => s.kind === 'handover') ? 'ship' : '';
}

/**
 * "3 of 5 steps" and what is waiting (board and project list), everything read once: every project with a slip, and every open order of a
 * customer. An order whose slip nobody has opened yet counts with the default list, otherwise it would be missing where it is needed most.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings
 * @param {() => (projectId: number) => { total: number, ready: number }} progressByProject counts of the parts lists
 * @returns {Map<number, { done: number, total: number, waiting: 'pack'|'ship'|'' }>}
 */
export function slipCounts(db, settings, progressByProject) {
  const out = new Map();
  if (!isOn(settings, 'job_slip')) return out;
  const steps = byProject(db.prepare('SELECT * FROM slip_steps ORDER BY position, id').all());
  const progressOf = progressByProject();
  const projects = db.prepare('SELECT id, stage, closed, handover, customer_id FROM projects').all();
  for (const project of projects.filter((p) => steps.has(p.id) || (p.customer_id && !p.closed))) {
    const at = { project, printed: allPrinted(settings, progressOf(project.id)) }, list = steps.get(project.id) || [...defaultSteps(settings)];
    out.set(project.id, { done: list.filter((s) => isDone(s, at)).length, total: list.length, waiting: waitingFor(list, at) });
  }
  return out;
}
