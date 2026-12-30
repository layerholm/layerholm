// Bring the state of accepted print wishes in line with queue and project: a wish knows its queue entries through
// planned_prints.wish_id (placeholder on acceptance, later the linked sliced file – also several plates). When all are done
// (print finished and ticked off – lib/printing/queue.js queueDone – or "✓ Gedruckt" in the queue), the wish counts as printed.
// With "Als Projekt annehmen" the wish follows the project's state (printed, handed over → picked up). Conversely "Gedruckt" on the wish ticks off
// its open entries, and "Abgeholt" on the wish hands over the linked project (board: "Abgeholt / verschickt", closed).
// Syncing happens when the wishes are read – so every path reaches the goal without touching each print route.
import { nowIso } from '../core/input-values.js';
import { pickupTakeBack } from '../gateway/gateway-pickup.js';
import { progressFrom } from '../billing/sales.js';
import { partsFollow, partsAllDone, partsDoneForPrinted, deletedCovered, NOTHING_PRINTED_SQL, partsLoad } from './wish-parts.js';
import { givenSettle } from './wish-given.js';
import { linkTarget } from './wish-parts-queue.js';

/** at most this many entries (plates) can be linked to a wish at once */
const MAX_LINK = 20;
/** Order of the states – the sync never resets */
const RANG = { accepted: 0, printed: 1, collected: 2 };
/** Condition: no row of the parts list is open (without the table or without rows: true) */
const noOpenRow = 'NOT EXISTS (SELECT 1 FROM wish_parts r WHERE r.wish_id = wishes.id AND r.done_qty < r.qty - r.given_up)';
/** Project stages that a printed wish does not move (already at "fertig" or beyond; a closed project stays too). Any other value counts as "anfrage" like on the board. */
const FINISHED_STAGES = ['finished', 'delivered'];
/** State of the project (progressFrom) → state of the wish */
const PROJECT_TO_WISH = { printed: 'printed', handed_over: 'collected' };

/**
 * The wish became "gedruckt": its project jumps to "fertig" (owner decision 16.12.). Only a project that is still before "fertig" and not closed moves;
 * a project without a wish, or one the workshop set further on by hand, stays as it is. Called at the moment of the change only, never as a standing rule,
 * so a project put back by hand stays put (a later reprint shows a hint instead, see projectState in lib/printing/print-wishes.js).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {boolean} true if the project moved
 */
export function projectFinish(db, wishId) {
  const p = db.prepare('SELECT p.id, p.stage, p.closed FROM wishes w JOIN projects p ON p.id = w.project_id WHERE w.id = ?').get(wishId);
  if (!p || p.closed || FINISHED_STAGES.includes(p.stage)) return false;
  // remember the stage before: projectReopen puts the project back there if the wish is reset (owner decision F1, 16.12.)
  db.prepare("UPDATE projects SET stage = 'finished', stage_before_finish = ? WHERE id = ?").run(p.stage || 'request', p.id);
  return true;
}

/**
 * The wish was reset from "gedruckt" to "angenommen" (by hand in the app, over the API, or a parts list change without a reprint): the project goes back to the
 * stage it had before projectFinish moved it. Only if projectFinish moved it itself (remembered stage) and nobody changed the stage since (the generic project
 * update forgets the remembered stage on every change of the stage, lib/db/tables-rules.js), and only while nothing hangs on the project that
 * documents the work as done: no invoice (the app locks an invoiced project), not paid, not handed over, not closed. Otherwise the project stays as it is.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {boolean} true if the project moved back
 */
export function projectReopen(db, wishId) {
  const p = db.prepare(`SELECT p.id, p.stage, p.closed, p.paid, p.handover, p.invoice_no, p.stage_before_finish AS prev
    FROM wishes w JOIN projects p ON p.id = w.project_id WHERE w.id = ?`).get(wishId);
  if (!p || !p.prev || p.stage !== 'finished' || p.closed || Number(p.paid) === 1 || p.handover || p.invoice_no || hasInvoice(db, p.id)) return false;
  db.prepare('UPDATE projects SET stage = ?, stage_before_finish = NULL WHERE id = ?').run(p.prev, p.id);
  return true;
}

/**
 * Does any invoice document (invoice, credit note, cancellation) point at the project? Without the table (partial database): no.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @returns {boolean}
 */
function hasInvoice(db, projectId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'invoices'").get()) return false;
  return Boolean(db.prepare('SELECT 1 FROM invoices WHERE project_id = ?').get(projectId));
}

/**
 * Sync and link with the queue.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, transaction: <T>(fn: () => T) => T }} deps
 * @returns {{ reconcile: () => void, entriesDone: (wishId: number, finishProject?: boolean) => void, projectHandedOver: (wishId: number) => void,
 *   linkPrintFile: (wish: Record<string, any>, body: Record<string, any>) => void,
 *   statusChanged: (wishId: number, from: string, to: string|undefined) => void }}
 */
export function createWishState({ db, HttpError, transaction }) {
  /** Is there such a row? false without the table (partial database). @param {string} sql @param {number} wishId @returns {boolean} */
  const present = (sql, wishId) => {
    try { return Boolean(db.prepare(sql).get(wishId)); } catch { return false; /* no table */ }
  };
  /**
   * Has the wish a reprint that is still open: a row the workshop added after the print, or missing parts queued again (lib/printing/reprint.js)?
   * Then a printed project does not close the wish again.
   * @param {number} wishId
   * @returns {boolean}
   */
  const reprintOpen = (wishId) => present('SELECT 1 FROM wish_parts WHERE wish_id = ? AND reprint = 1 AND done_qty < qty - given_up', wishId)
    || present(`SELECT 1 FROM planned_prints e JOIN print_reprints r ON r.planned_id = e.id AND r.planned_created = e.created_at
      WHERE e.wish_id = ? AND e.done = 0 AND r.again = 1`, wishId)
    || present(`SELECT 1 FROM print_reprints r JOIN wish_parts t ON t.id = r.planned_id AND r.again = 2
      WHERE t.wish_id = ? AND t.done_qty < t.qty - t.given_up`, wishId)
    || present(`SELECT 1 FROM wishes WHERE id = ? AND ${NOTHING_PRINTED_SQL}`, wishId);
  /**
   * Let wishes with a project follow the project's state (forward only).
   * @param {string} t point in time
   * @returns {void}
   */
  function projectsSync(t) {
    const rows = db.prepare(`SELECT w.id, w.status, p.stage, p.closed, p.handover FROM wishes w JOIN projects p ON p.id = w.project_id
      WHERE w.status IN ('accepted', 'printed')`).all();
    for (const r of rows) {
      const target = PROJECT_TO_WISH[progressFrom(r).stage];
      if (target && RANG[target] > RANG[r.status] && !reprintOpen(r.id)) db.prepare('UPDATE wishes SET status = ?, updated_at = ? WHERE id = ?').run(target, t, r.id);
    }
  }
  /** Is there a parts list table (not in the partial database of a test)? @returns {boolean} */
  const hasParts = () => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wish_parts'").get());
  /** Treat accepted wishes whose queue entries are all done as printed; projects likewise. @returns {void} */
  function sync() {
    const t = nowIso();
    partsFollow(db);
    // a row of the parts list that is not printed yet keeps the wish open, even if the queue entries are all done (the workshop adds rows later)
    const done = `status = 'accepted' AND EXISTS (SELECT 1 FROM planned_prints p WHERE p.wish_id = wishes.id)
      AND NOT EXISTS (SELECT 1 FROM planned_prints p WHERE p.wish_id = wishes.id AND COALESCE(p.done, 0) = 0) AND ${
      hasParts() ? `${noOpenRow} AND NOT ${NOTHING_PRINTED_SQL}` : '1'}`;
    const ids = db.prepare(`SELECT id FROM wishes WHERE ${done}`).all().map((r) => Number(r.id));
    db.prepare(`UPDATE wishes SET status = 'printed', updated_at = ? WHERE ${done}`).run(t);
    for (const id of ids) projectFinish(db, id);
    projectsSync(t);
    partsDoneForPrinted(db); givenSettle(db);
  }
  /**
   * "Gedruckt" on the wish (e.g. printed directly without the queue): tick off its open queue entries.
   * @param {number} wishId
   * @param {boolean} [finishProject] the wish was not printed before: its project moves to "fertig"
   * @returns {void}
   */
  const entriesDone = (wishId, finishProject = false) => {
    db.prepare('UPDATE planned_prints SET done = 1 WHERE wish_id = ? AND COALESCE(done, 0) = 0').run(wishId);
    partsAllDone(db, wishId);
    if (finishProject) projectFinish(db, wishId); // the wish just became printed: its project jumps to "fertig" (owner decision 16.12.)
  };
  /**
   * "Abgeholt" on the wish: the linked project counts as handed over (picked up) and the board catches up, as with pickup on the project.
   * Closed when it is paid or has no price (usage mode "Freunde"); otherwise the invoice stays visibly open.
   * @param {number} wishId
   * @returns {void}
   */
  function projectHandOver(wishId) {
    const p = db.prepare('SELECT p.id, p.stage, p.paid, p.price_agreed, p.handover FROM wishes w JOIN projects p ON p.id = w.project_id WHERE w.id = ?').get(wishId);
    if (!p || p.stage === 'delivered') return;
    const closed = Number(p.paid) === 1 || !Number(p.price_agreed) ? 1 : 0;
    db.prepare("UPDATE projects SET stage = 'delivered', stage_before_finish = NULL, handover = COALESCE(handover, 'collected'), closed = ? WHERE id = ?").run(closed, p.id);
  }
  /**
   * The workshop saved a new state for the wish: "gedruckt" ticks its queue entries and moves the project to "fertig", "abgeholt" hands the project over,
   * "angenommen" after "gedruckt" is a reset and puts the project back (F1).
   * @param {number} wishId
   * @param {string} from state before
   * @param {string|undefined} to state saved (none: nothing changed)
   * @returns {void}
   */
  function statusChanged(wishId, from, to) {
    if (to === 'printed') entriesDone(wishId, from !== 'printed');
    else if (to === 'collected') projectHandOver(wishId);
    else if (to === 'accepted' && from === 'printed') projectReopen(db, wishId);
    // back from "printed" or "picked up": no longer ready for pickup
    if (to && ['printed', 'collected'].includes(from) && !['printed', 'collected'].includes(to)) pickupTakeBack(db, db.prepare('SELECT * FROM wishes WHERE id = ?').get(wishId));
  }
  /**
   * Check the chosen entries: present, open, with a sliced file, not assigned to another wish.
   * @param {Record<string, any>} wish
   * @param {unknown} list planned_ids from the request
   * @returns {number[]}
   */
  function entriesCheck(wish, list) {
    const ids = [...new Set((Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_LINK);
    if (!ids.length) throw new HttpError(400, 'Druckdatei aus der Warteschlange fehlt');
    if (wish.status !== 'accepted') throw new HttpError(400, 'Eine Druckdatei lässt sich nur mit einem angenommenen Wunsch verknüpfen');
    const fits = (r) => r && r.file && !r.done && (!r.wish_id || r.wish_id === wish.id);
    if (!ids.every((id) => fits(db.prepare('SELECT file, done, wish_id FROM planned_prints WHERE id = ?').get(id)))) {
      throw new HttpError(400, 'Nur offene Einträge der Warteschlange mit geslicter Datei, die zu keinem anderen Wunsch gehören');
    }
    return ids;
  }
  /**
   * Move what belongs to a reminder (small parts, the note of a reprint) onto the new entry, then delete the reminder.
   * @param {number} old placeholder
   * @param {number} fresh entry with a file
   * @returns {void}
   */
  function noteResolve(old, fresh) {
    try {
      db.prepare('INSERT OR IGNORE INTO planned_parts (planned_id, part_id, qty) SELECT ?, part_id, qty FROM planned_parts WHERE planned_id = ?').run(fresh, old);
      db.prepare('DELETE FROM planned_parts WHERE planned_id = ?').run(old);
    } catch { /* table missing (older database) – then there is nothing to move either */ }
    try {
      db.prepare(`UPDATE print_reprints SET planned_id = ?, planned_created = (SELECT created_at FROM planned_prints WHERE id = ?)
        WHERE planned_id = ? AND planned_created = (SELECT created_at FROM planned_prints WHERE id = ?)`).run(fresh, fresh, old, old);
    } catch { /* no table (partial database) */ }
    db.prepare('DELETE FROM planned_prints WHERE id = ?').run(old);
  }
  /**
   * Link sliced file(s) from the queue with the wish; only the reminder of the chosen row is dropped for that, its row and open pieces go to the file.
   * @param {Record<string, any>} wish
   * @param {Record<string, any>} body { planned_ids: number[], note_id?: number }
   * @returns {void}
   */
  function printFileLink(wish, body) {
    const ids = entriesCheck(wish, body.planned_ids);
    transaction(() => {
      const target = linkTarget(db, wish, body.note_id, ids, HttpError);
      for (const id of ids) entryLink(wish, id, target);
      deletedCovered(db, target.partId ?? partsLoad(db, wish)[0].id);
      if (target.note) noteResolve(target.note.id, ids[0]);
      db.prepare('UPDATE wishes SET planned_id = ?, guest_hint = NULL, updated_at = ? WHERE id = ?').run(ids[0], nowIso(), wish.id);
    });
  }
  /**
   * One entry with a file takes over row and pieces. It counts the copies it still has to print: a file entry with quantity 1 for a wish of 3 would show
   * "2 of 3" before the first print (f12d3-7). With several rows it is exactly the open pieces of its row.
   * @param {Record<string, any>} wish
   * @param {number} id
   * @param {ReturnType<typeof linkTarget>} target
   * @returns {void}
   */
  function entryLink(wish, id, target) {
    const qty = target.exact ? '?' : 'MAX(COALESCE(qty, 1), ?)';
    db.prepare(`UPDATE planned_prints SET wish_id = ?, model_id = COALESCE(model_id, ?), qty = ${qty} WHERE id = ?`).run(wish.id, wish.model_id || null, target.qty, id);
    if (target.partId) db.prepare('UPDATE planned_prints SET wish_part_id = ? WHERE id = ?').run(target.partId, id);
    if (target.note?.ticked_qty) db.prepare('UPDATE planned_prints SET ticked_qty = ? WHERE id = ?').run(target.note.ticked_qty, id);
  }
  return { reconcile: sync, entriesDone, projectHandedOver: projectHandOver, linkPrintFile: printFileLink,
    statusChanged };
}
