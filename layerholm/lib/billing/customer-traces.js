// What is left of a customer outside the customer row and the live projects when they are anonymized (lib/billing/sales.js): prints and queue
// entries of their projects (deleted projects too), trash entries, the app log and the waiting notifications. Invoices and the receipt archive
// stay (retention duty). Entry: customerProjectIds(db, id, known) before the change, customerTracesRemove(db, customer, projectIds) inside it.

import { tableExists } from '../util/util.js';
import { solveSlips } from './job-slip-tables.js';
import { projectTextsClean } from '../db/project-texts.js';

/** Shortest value that is worth replacing in free text (shorter ones would hit ordinary words). */
const MIN_VALUE = 3;
/** Customer fields whose value must not stay in logs and waiting messages. */
const CONTACT_FIELDS = ['name', 'contact_person', 'email', 'phone', 'contact', 'street'];
/** @typedef {{ mentions: (text: unknown) => boolean, replaced: (text: unknown) => string }} Names test and replacement for name parts */
/** Columns of a table (fixed names from this code only). @param {import('../core/types.js').Db} db @param {string} t @returns {Set<string>} */
const columns = (db, t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => String(c.name)));
/** Placeholders for an IN list. @param {unknown[]} list @returns {string} */
const marks = (list) => list.map(() => '?').join(', ');

/**
 * Rows of a trash entry.
 * @param {unknown} data JSON of the entry
 * @returns {{ projects?: any[], prints?: any[] }} empty for an unreadable entry
 */
function trashRows(data) {
  try { return JSON.parse(String(data)).rows ?? {}; } catch { return {}; /* unreadable entry: nothing to check */ }
}
/**
 * Every project of the customer: the live ones, those in the trash and the ones already known (noted on the deletion list).
 * @param {import('../core/types.js').Db} db
 * @param {number} id customer
 * @param {number[]} [known]
 * @returns {number[]}
 */
export function customerProjectIds(db, id, known = []) {
  const live = db.prepare('SELECT id FROM projects WHERE customer_id = ?').all(id).map((p) => Number(p.id));
  const trashed = tableExists(db, 'trash') ? db.prepare('SELECT data FROM trash').all().flatMap((z) => trashRows(z.data).projects ?? [])
    .filter((p) => Number(p.customer_id) === id).map((p) => Number(p.id)) : [];
  return [...new Set([...live, ...trashed, ...known.map(Number)])];
}
/**
 * Trash entries that carry one of the projects or a print of one.
 * @param {import('../core/types.js').Db} db
 * @param {Set<number>} projects
 * @returns {{ id: number, kind: string, label: string|null, created_at: string }[]}
 */
export function trashEntriesOf(db, projects) {
  if (!tableExists(db, 'trash')) return [];
  return /** @type {any[]} */ (db.prepare('SELECT id, kind, label, created_at, data FROM trash ORDER BY id').all()).filter((z) => {
    const rows = trashRows(z.data);
    return (rows.projects ?? []).some((p) => projects.has(Number(p.id))) || (rows.prints ?? []).some((p) => projects.has(Number(p.project_id)));
  });
}
/**
 * Delete trash entries of the customer's projects and of their prints (restoring them would bring the name back).
 * @param {import('../core/types.js').Db} db
 * @param {Set<number>} projects
 * @returns {void}
 */
function trashRemove(db, projects) {
  for (const z of trashEntriesOf(db, projects)) db.prepare('DELETE FROM trash WHERE id = ?').run(z.id);
}
/**
 * One print or queue entry: name replaced; notes, person and file name that carry the customer dropped.
 * @param {import('../core/types.js').Db} db
 * @param {string} t prints or planned_prints
 * @param {Record<string, any>} row
 * @param {Names} names
 * @returns {void}
 */
function rowSolve(db, t, row, { mentions, replaced }) {
  /** Value without the customer. @param {unknown} v @returns {any} */
  const free = (v) => (mentions(v) ? null : v);
  const values = { name: replaced(row.name), notes: free(row.notes), person: free(row.person), file_name: free(row.file_name) };
  const cols = columns(db, t), set = Object.keys(values).filter((k) => cols.has(k));
  db.prepare(`UPDATE ${t} SET ${set.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...set.map((k) => values[k]), row.id);
  if (t === 'prints') jobSolve(db, Number(row.id), values);
}
/**
 * Prints and queue entries of the projects.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @param {Names} names
 * @returns {void}
 */
function workSolve(db, ids, names) {
  if (!ids.length) return;
  for (const t of ['prints', 'planned_prints'].filter((x) => tableExists(db, x))) {
    for (const row of db.prepare(`SELECT * FROM ${t} WHERE project_id IN (${marks(ids)})`).all(...ids)) rowSolve(db, t, row, names);
  }
  if (tableExists(db, 'planned_prints') && columns(db, 'planned_prints').has('piece_texts')) {
    db.prepare(`UPDATE planned_prints SET piece_texts = NULL WHERE project_id IN (${marks(ids)})`).run(...ids);
  }
}
/** Printer job of a print: the same name, file only if the print keeps it. @param {import('../core/types.js').Db} db @param {number} id @param {any} v @returns {void} */
function jobSolve(db, id, v) {
  if (!tableExists(db, 'printer_jobs') || !columns(db, 'printer_jobs').has('print_id')) return;
  db.prepare('UPDATE printer_jobs SET name = ?, file_name = CASE WHEN ? THEN NULL ELSE file_name END WHERE print_id = ?').run(v.name, v.file_name === null ? 1 : 0, id);
}
/**
 * Replace the values as whole words in one text column.
 * @param {import('../core/types.js').Db} db
 * @param {[string, string, string]} where table, key column, text column (fixed names)
 * @param {RegExp} pattern
 * @param {string} [filter] condition that limits the rows (fixed text)
 * @returns {void}
 */
function textReplace(db, [t, key, col], pattern, filter = '1') {
  if (!tableExists(db, t)) return;
  for (const row of db.prepare(`SELECT ${key} AS k, ${col} AS v FROM ${t} WHERE ${filter}`).all()) {
    const next = String(row.v ?? '').replace(pattern, '[Kunde]');
    if (next !== String(row.v ?? '')) db.prepare(`UPDATE ${t} SET ${col} = ? WHERE ${key} = ?`).run(next, row.k);
  }
}
/**
 * The values of the customer that must not stay: name, contact fields and the addresses on their documents.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} customer
 * @returns {string[]}
 */
function contactValues(db, customer) {
  const sql = "SELECT json_extract(data, '$.to.email') AS email FROM invoices WHERE customer_id = ? AND json_valid(data)";
  const emails = tableExists(db, 'invoices') ? db.prepare(sql).all(customer.id).map((r) => r.email) : [];
  return [...CONTACT_FIELDS.map((k) => customer[k]), ...emails].map((v) => String(v ?? '').trim()).filter((v) => v.length >= MIN_VALUE);
}
/**
 * Pattern that finds name, contact fields and addresses of the customer as whole words.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} customer
 * @returns {RegExp|null} null without a value that is long enough
 */
export function customerPattern(db, customer) {
  const values = contactValues(db, customer);
  if (!values.length) return null;
  const escaped = [...new Set(values)].sort((a, b) => b.length - a.length).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
}
/**
 * Full name, addresses and phone of the customer out of the app log and the messages that still wait (notifications, webhooks).
 * @param {import('../core/types.js').Db} db
 * @param {RegExp|null} pattern from customerPattern
 * @returns {void}
 */
function logsSolve(db, pattern) {
  if (!pattern) return;
  textReplace(db, ['app_log', 'id', 'text'], pattern);
  textReplace(db, ['notify_queue', 'id', 'msg'], pattern);
  textReplace(db, ['alert_state', 'key', 'value'], pattern, "key GLOB 'resend:*' OR key GLOB 'hook:*'");
}
/**
 * Released offers: who answered and what they wrote goes, positions that name the customer go; amounts and dates stay.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @param {(text: unknown) => boolean} carries
 * @returns {void}
 */
function offersSolve(db, ids, carries) {
  if (!tableExists(db, 'project_offers')) return;
  db.prepare(`UPDATE project_offers SET answer_name = NULL, answer_message = NULL WHERE project_id IN (${marks(ids)})`).run(...ids);
  const rows = db.prepare(`SELECT id, doc FROM project_offers WHERE project_id IN (${marks(ids)})`).all(...ids).filter((r) => carries(r.doc));
  for (const row of rows) db.prepare("UPDATE project_offers SET doc = '' WHERE id = ?").run(row.id);
}

/**
 * Free texts that hang on the projects: the captions of the quote photos (the photos stay with the project), names on cost contributions,
 * notes on bookings of finished parts and work steps.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids projects
 * @param {(text: unknown) => boolean} carries does the text name the customer?
 * @returns {void}
 */
function projectTextsSolve(db, ids, carries) {
  if (!ids.length) return;
  if (tableExists(db, 'quote_photos')) db.prepare(`UPDATE quote_photos SET caption = '' WHERE project_id IN (${marks(ids)})`).run(...ids);
  offersSolve(db, ids, carries);
  // a work step needs a name, the other texts may be empty
  projectTextsClean(db, ids, (column, value) => { if (!carries(value)) return value; return column === 'name' ? 'Arbeitsschritt' : null; });
}
/**
 * Remove the customer's traces outside the customer row and the project texts. Call inside the transaction of the anonymizing.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} customer row with the name that is being removed
 * @param {number[]} projects from customerProjectIds
 * @param {Names} names
 * @returns {void}
 */
export function customerTracesRemove(db, customer, projects, { mentions, replaced }) {
  const values = contactValues(db, customer);
  logsSolve(db, customerPattern(db, customer));
  /** Name part or a phone number, address or contact of the customer in the text? @param {unknown} text @returns {boolean} */
  const carries = (text) => mentions(text) || values.some((v) => String(text ?? '').toLowerCase().includes(v.toLowerCase()));
  workSolve(db, projects, { mentions: carries, replaced });
  projectTextsSolve(db, projects, carries);
  solveSlips(db, projects, replaced);
  trashRemove(db, new Set(projects));
}
