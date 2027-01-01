// What one job slip shows (screen and paper): order, parts with "x of y printed", pieces from stock, steps and shipping. No prices.
// `Nur ansehen` gets no customer, no note, no shipping service, no tracking number and no typed step names.
import { progressFrom } from './sales.js';
import { allPrinted, defaultSteps, ensureSlip, missingWork, isDone, stepsOf, syncPrinted, viewerStepName } from './job-slip.js';
import { isOn } from '../core/features.js';
import { mustExist } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';

/** Length of a colour code without the alpha part. */
const HEX_LENGTH = 7;

/** @typedef {{ db: import('../core/types.js').Db, transaction: (fn: () => any) => any, getSettings: () => Record<string, any>,
 *   plannedList: Function }} SlipDeps plannedList: of lib/printing/scheduled-prints.js */

/** The project or 404. @param {import('../core/types.js').Db} db @param {number} id @returns {Record<string, any>} */
export const projectOf = (db, id) => mustExist(db.prepare('SELECT * FROM projects WHERE id = ?').get(id), 'Projekt nicht gefunden');

/** Who the order is for: the customer, else the name noted on the project. @param {import('../core/types.js').Db} db @param {Record<string, any>} p @returns {string} */
function customerOf(db, p) {
  const row = p.customer_id ? db.prepare('SELECT name FROM customers WHERE id = ?').get(p.customer_id) : null;
  return String(row?.name || p.quote_for || p.person || '');
}

/** Name of a colour as the stock calls it, else ''. @param {import('../core/types.js').Db} db @param {string} hex @param {string} material @returns {string} */
function colorName(db, hex, material) {
  const spool = db.prepare("SELECT color FROM spools WHERE lower(substr(color_hex, 1, 7)) = ? AND lower(material) LIKE ? AND COALESCE(color, '') <> '' LIMIT 1")
    .get(hex.slice(0, HEX_LENGTH).toLowerCase(), `${String(material || '').toLowerCase()}%`);
  return String(spool?.color || '');
}

/**
 * Colours and materials of one entry: from the row of the wish, else from the print file.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} item
 * @returns {{ text: string, hex: string }[]}
 */
function filamentsOf(db, item) {
  const wish = item.wish_part_id ? db.prepare('SELECT material, color, color_hex FROM wish_parts WHERE id = ?').get(item.wish_part_id) : null;
  if (wish && (wish.material || wish.color)) return [{ text: [wish.material, wish.color].filter(Boolean).join(' '), hex: wish.color_hex || '' }];
  return (item.filaments || []).map((/** @type {{ type?: string, color?: string }} */ f) => {
    const hex = cutText(f.color || '', HEX_LENGTH);
    return { text: [f.type, hex ? colorName(db, hex, f.type || '') : ''].filter(Boolean).join(' '), hex };
  });
}

/**
 * The parts of the order. ready is null without the parts list feature.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>[]} items
 * @param {boolean} counts
 * @returns {Record<string, any>[]}
 */
const partsOf = (db, items, counts) => items.map((it) => ({ id: it.id, name: it.name, qty: it.qty, total: it.total, ready: counts ? it.ready : null,
  filaments: filamentsOf(db, it), piece_texts: it.piece_texts }));

/** The entries without their texts per piece. @param {Record<string, any>[]} items @returns {Record<string, any>[]} */
const withoutTexts = (items) => items.map((it) => ({ ...it, piece_texts: [] }));

/** Pieces taken from the stock of finished products for this project. @param {SlipDeps} deps @param {number} projectId @returns {Record<string, any>[]} */
function stockOf({ db, getSettings }, projectId) {
  if (!isOn(getSettings(), 'product_stock')) return [];
  return db.prepare(`SELECT m.qty, m.kind, p.name AS product, v.name AS variant FROM product_moves m JOIN product_variants v ON v.id = m.variant_id
    JOIN products p ON p.id = v.product_id WHERE m.project_id = ? AND m.kind IN ('reserved', 'sold') ORDER BY m.id`).all(projectId);
}

/**
 * Steps of the slip as they stand now. Writing is allowed: the project gets its own list and the counted mark is kept in line.
 * @param {SlipDeps} deps
 * @param {Record<string, any>} project
 * @param {{ printed: boolean, write: boolean }} at
 * @returns {Record<string, any>[]}
 */
function currentSteps({ db, transaction, getSettings }, project, { printed, write }) {
  if (write) transaction(() => ensureSlip(db, project.id, getSettings()));
  let steps = stepsOf(db, project.id);
  if (write) syncPrinted(db, steps, printed);
  if (!steps.length && !write) steps = defaultSteps(getSettings()).map((s) => ({ ...s, id: 0, done: 0, manual: 0 }));
  return steps.map((s) => {
    const done = isDone(s, { project, printed });
    return { id: s.id, kind: s.kind, name: write ? s.name : viewerStepName(s.name), done, done_at: done ? s.done_at ?? null : null, 
      done_by: done && write ? s.done_by ?? null : null, // a viewer gets no account names
      auto: done && s.kind === 'printed' && !s.manual };
  });
}

/** Shipping details; service and tracking number only for those who may see them. @param {import('../core/types.js').Db} db @param {number} id @param {boolean} viewer */
function shippingOf(db, id, viewer) {
  const row = db.prepare('SELECT carrier, tracking_no, shipped_on FROM project_slips WHERE project_id = ?').get(id) || {};
  const day = { shipped_on: row.shipped_on ?? null };
  return viewer ? day : { carrier: row.carrier ?? null, ...day, tracking_no: row.tracking_no ?? null };
}

/**
 * The slip of one project.
 * @param {SlipDeps} deps
 * @param {number} id project
 * @param {boolean} viewer role "view only": reads and never writes
 * @returns {Record<string, any>}
 */
export function slipView(deps, id, viewer) {
  const { db, getSettings, plannedList } = deps, settings = getSettings();
  const project = projectOf(db, id), { items, progress } = plannedList(id, { demand: false });
  const printed = allPrinted(settings, progress);
  const steps = currentSteps(deps, project, { printed, write: !viewer });
  const state = progressFrom(project).stage;
  const view = { project: { id: project.id, name: project.name, closed: !!project.closed, stage: project.stage ?? null, handover: project.handover ?? null,
    delivered: state === 'handed_over', due_date: isOn(settings, 'delivery_date') ? project.due_date ?? null : null },
  parts: partsOf(db, viewer || !isOn(settings, 'piece_texts') ? withoutTexts(items) : items, isOn(settings, 'parts_list')),
  stock: stockOf(deps, id), steps, done: steps.filter((s) => s.done).length,
  shipping: shippingOf(db, id, viewer) };
  return viewer ? view : { ...view, customer: customerOf(db, project), note: project.notes ?? '', work: missingWork(db, settings, id) };
}
