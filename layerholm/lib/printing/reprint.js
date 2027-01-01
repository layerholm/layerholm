// Feature "reprint_missing": parts lost by a failed or partly good print go back into the queue, but only when a person says so.
//   GET  reprints            → { questions: [{ print_id, name, date, missing, total }], notes: { entryId: { missing, total } } }
//   POST reprints/<printId>  { again: true|false }  → { ok, entry_id, file_missing }
// What the queue already does: a finished job ticks its entry off (queueDone, noted in queue_ticks); a failed job leaves it open.
// So "again" gives the ticked entry its copy back (project, wish and price stay), makes a new one only if there is none,
// and nothing is asked while the entry is still open. A sliced file cannot be split: the whole plate is printed again.
import fs from 'node:fs';
import path from 'node:path';
import { nowIso } from '../core/input-values.js';
import { addDays } from '../util/time-units.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { copyWhole } from '../core/write-failure.js';
import { pickupTakeBack } from '../gateway/gateway-pickup.js';
import { printedSql } from '../db/open-print.js';
import { projectReopen } from '../guests/wish-state.js';
import { partsLoad, openOf } from '../guests/wish-parts.js';
import { piecesLost } from '../guests/wish-parts-queue.js';
import { givenShift, plateKey, countsByNumber } from '../guests/wish-given.js';
import { errorText } from '../util/util.js';
import { nameKey } from '../util/name-key.js';
import { brandOfKind } from '../util/material-name.js';
import { plateInName, platesOfFile, severalPlates } from '../util/print-plate.js';

/** Older prints are not asked about any more. */
const ASK_DAYS = 14;

/** Rated prints that lost parts, newest first; reprinted() takes out those that were printed again since. */
const LOST_SQL = `SELECT p.id, p.name, p.date, p.project_id, p.file_name, p.parts_ok, p.parts_total, p.created_at,
    (SELECT missing FROM print_reprints WHERE print_id = p.id AND again = 2) AS gone FROM prints p
  WHERE p.success = 0 AND COALESCE(p.flawed, 0) = 0 AND p.review = 0 AND COALESCE(p.open_outcome, 0) = 0 AND p.mark IS NULL
  AND (p.date >= ? OR EXISTS (SELECT 1 FROM print_reprints d WHERE d.print_id = p.id AND d.again IN (2, 3)))
    AND NOT EXISTS (SELECT 1 FROM print_reprints r WHERE r.print_id = p.id AND r.again <> 3 AND (r.again <> 2 OR NOT EXISTS (SELECT 1 FROM wish_parts t
      JOIN wishes w ON w.id = t.wish_id WHERE t.id = r.planned_id AND w.status = 'accepted' AND t.done_qty + t.given_up < t.qty)))
  ORDER BY p.id DESC`;

/**
 * Later good prints of the same file that can be the reprint of a lost one. Not one that ran beside it on another printer, and not another copy from the queue: if the lost
 * job ticked off a copy, a later tick of an entry that was queued before the loss is one of the other copies.
 */
const LATER_GOOD_SQL = `SELECT g.id FROM prints p JOIN prints g ON g.file_name = p.file_name AND g.id > p.id AND ${printedSql('g')} AND g.review = 0
  WHERE p.id = ?
    AND NOT EXISTS (SELECT 1 FROM printer_jobs pj JOIN printer_jobs gj ON gj.print_id = g.id
      WHERE pj.print_id = p.id AND gj.printer_id IS NOT pj.printer_id AND datetime(gj.started_at) < datetime(pj.ended_at))
    AND NOT EXISTS (SELECT 1 FROM printer_jobs gj JOIN queue_ticks t ON t.job_id = gj.id
      JOIN printer_jobs pj ON pj.print_id = p.id JOIN queue_ticks pt ON pt.job_id = pj.id
      WHERE gj.print_id = g.id AND datetime(t.planned_created) <= datetime(COALESCE(pj.ended_at, p.created_at)))`;

/** Has a good print of the same plate been the reprint since? @param {any} db @param {Record<string, any>} p lost print */
function reprinted(db, p) {
  const later = db.prepare(LATER_GOOD_SQL).all(p.id);
  if (!later.length) return false;
  const plates = platesOfFile(db, p.file_name), several = severalPlates(p.file_name, plates), own = plates.get(p.id);
  return later.some((/** @type {Record<string, any>} */ g) => !several || (Boolean(own) && plates.get(g.id) === own));
}

/** Entry a print's job ticked off, if both still exist. */
const TICKED_SQL = `SELECT e.* FROM printer_jobs j JOIN queue_ticks t ON t.job_id = j.id
  JOIN planned_prints e ON e.id = t.planned_id AND e.created_at = t.planned_created WHERE j.print_id = ?`;

/** Was the entry of a note printed successfully since? */
const TICKED_SINCE_SQL = 'SELECT 1 FROM queue_ticks WHERE planned_id = ? AND planned_created = ? AND datetime(at) > datetime(?)';

/** Missing and total pieces of a lost print (after a deleted reprint: what it had open); both null = the whole plate. @param {Record<string, any>} p */
const counts = (p) => (p.parts_total ? { missing: p.gone ?? p.parts_total - (p.parts_ok || 0), total: p.parts_total } : { missing: null, total: null });

/** Recent lost prints nobody has decided about. @param {any} core @returns {Record<string, any>[]} */
const lost = (core) => core.db.prepare(LOST_SQL).all(addDays(core.today(), -ASK_DAYS))
  .filter((/** @type {Record<string, any>} */ p) => !reprinted(core.db, p));

/** The queue as matchJob compares it. @param {any} core @returns {Record<string, any>[]} */
const queueEntries = (core) => core.db.prepare('SELECT * FROM planned_prints ORDER BY id DESC').all()
  .map((/** @type {Record<string, any>} */ e) => ({ ...e, fetched_at: null }));

/** Colours a print used, as the rows of a wish name them. */
const USED_SQL = `SELECT s.material, s.color
  FROM print_items i JOIN spools s ON s.id = i.spool_id WHERE i.print_id = ?`;

/** Was the print made of what this row of a wish asks for? null = nothing to tell it by. @param {any} core @param {any} p lost print @param {any} entry */
function rowFits(core, p, entry) {
  const row = core.db.prepare('SELECT material, color FROM wish_parts WHERE id = ?').get(entry.wish_part_id);
  const used = core.db.prepare(USED_SQL).all(p.id);
  if (!used.length || !row?.color) return null;
  return used.some((/** @type {any} */ u) => nameKey(u.color) === nameKey(row.color)
    && (nameKey(u.material).startsWith(nameKey(row.material)) || brandOfKind(u.material, row.material)));
}

/**
 * The name of a wish leads to its first row. Is that one done while another row still waits, the print was for the other one, unless its spool
 * says otherwise.
 * @param {any} core
 * @param {any} p lost print
 * @param {Record<string, any>} done finished entry the name led to
 * @param {Record<string, any>[]} entries the queue
 * @returns {Record<string, any>|undefined} open entry of the same wish
 */
function waitingRow(core, p, done, entries) {
  if (!done.wish_id || !done.wish_part_id) return undefined;
  const open = entries.filter((e) => !e.done && !e.file && e.wish_id === done.wish_id && e.wish_part_id && e.wish_part_id !== done.wish_part_id).reverse();
  if (!open.length || rowFits(core, p, done)) return undefined;
  return open.find((e) => rowFits(core, p, e)) || open[0];
}

/**
 * Where the pieces of a lost print stand: 'ticked' or 'done' = give a copy back, 'open' = still queued, 'new' = nothing.
 * @param {any} core
 * @param {any} p
 * @param {Record<string, any>[]} [entries] the queue, read once for several prints
 */
function placeOf(core, p, entries = queueEntries(core)) {
  const ticked = core.db.prepare(TICKED_SQL).get(p.id);
  if (ticked) return { kind: 'ticked', entry: ticked };
  const job = core.db.prepare('SELECT plate FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(p.id);
  // a print recorded by hand has no job: the plate then stands in its name
  const plate = job?.plate || plateInName(p.name);
  const print = { name: p.name, file_name: p.file_name, plate };
  const open = core.matchJob(print, entries);
  if (open) return { kind: 'open', entry: open };
  const hit = core.matchJob(print, entries.filter((e) => e.done).map((e) => ({ ...e, done: 0 })));
  const done = hit && entries.find((e) => e.id === hit.id); // the entry itself, not the copy that was matched as open
  const waiting = done && waitingRow(core, p, done, entries);
  if (waiting) return { kind: 'open', entry: waiting };
  return { kind: done ? 'done' : 'new', entry: done, plate };
}

/** A wish that was picked up with no piece open. */
const PICKED_UP_SQL = `SELECT 1 FROM wishes w WHERE w.id = ? AND w.status = 'collected'
  AND NOT EXISTS (SELECT 1 FROM wish_parts r WHERE r.wish_id = w.id AND r.done_qty + r.given_up < r.qty)`;

/** Does the place still want the pieces? Not while the entry is queued anyway, not once the wish was picked up complete. @param {any} core @param {any} place */
const wanted = (core, { kind, entry }) => kind !== 'open' && !(entry?.wish_id && core.db.prepare(PICKED_UP_SQL).get(entry.wish_id));

/** Lost prints that wait for an answer. @param {any} core */
function questions(core) {
  const prints = lost(core), entries = prints.length ? queueEntries(core) : [];
  return prints.filter((p) => wanted(core, placeOf(core, p, entries))).map((p) => ({ print_id: p.id, name: p.name, date: p.date, ...counts(p) }));
}

/** Missing pieces per queue entry, shown on the entry until it is printed. @param {any} core @returns {Record<number, object>} */
function notes(core) {
  /** @type {Record<number, object>} */
  const out = {};
  const since = core.db.prepare(TICKED_SINCE_SQL);
  const decided = core.db.prepare(`SELECT r.planned_id, r.planned_created, r.at, p.parts_ok, p.parts_total FROM print_reprints r
    JOIN prints p ON p.id = r.print_id JOIN planned_prints e ON e.id = r.planned_id AND e.created_at = r.planned_created
    WHERE r.again = 1 AND e.done = 0 ORDER BY r.at`).all();
  for (const r of decided) if (!since.get(r.planned_id, r.planned_created, r.at)) out[r.planned_id] = counts(r);
  const prints = lost(core).reverse(), entries = prints.length ? queueEntries(core) : [];
  for (const p of prints) {
    const { kind, entry } = placeOf(core, p, entries);
    if (kind === 'open' && !since.get(entry.id, entry.created_at, p.created_at)) out[entry.id] = counts(p);
  }
  return out;
}

/** Path of an archived print file of one of these names, or null. @param {any} core @param {unknown[]} names @returns {string|null} */
const archived = (core, names) => names.filter(Boolean).map((n) => path.join(core.ARCHIVE_DIR, path.basename(String(n)))).find((f) => fs.existsSync(f)) ?? null;

/** The file of a ticked entry may have been cleared away: bring it back from the print archive. @param {any} core @param {any} entry @param {any} p */
function fileBack(core, entry, p) {
  if (!entry.file || fs.existsSync(path.join(core.QUEUE_DIR, entry.file))) return true;
  const copy = archived(core, [p.file_name, core.queueShown(entry.file)]);
  if (!copy) return false;
  fs.mkdirSync(core.QUEUE_DIR, { recursive: true });
  copyWhole(copy, path.join(core.QUEUE_DIR, entry.file));
  return true;
}

/** Give a ticked entry one copy back. @param {any} core @param {any} entry @param {any} p @returns {{ id: number, fileMissing: boolean, fresh?: boolean }} */
function restore(core, entry, p) {
  const there = fileBack(core, entry, p);
  const change = entry.done ? 'done = 0' : 'qty = qty + 1, ticked_qty = MAX(ticked_qty - 1, 0)';
  core.db.prepare(`UPDATE planned_prints SET ${change}, fetched_at = NULL${there ? '' : ', file = NULL'} WHERE id = ?`).run(entry.id);
  return { id: entry.id, fileMissing: !there, fresh: false };
}

/** Take back what queueAddFile made: several plates and nobody knows which one failed. @param {any} core @param {number[]} ids */
function takeBack(core, ids) {
  const stored = core.db.prepare('SELECT file FROM planned_prints WHERE id = ?').get(ids[0])?.file;
  for (const id of ids) core.db.prepare('DELETE FROM planned_prints WHERE id = ?').run(id);
  if (stored) fs.rmSync(path.join(core.QUEUE_DIR, stored), { force: true });
}

/** The sliced file of a print from the archive as a new entry; null if there is none or the plate is unknown. @param {any} core @param {any} p @param {number} [plate] */
function fromArchive(core, p, plate) {
  const file = archived(core, [p.file_name]);
  if (!file) return null;
  try {
    const { ids } = core.queueAddFile(file, p.file_name, { projectId: p.project_id, plate: plate || plateInName(p.name) });
    if (ids.length === 1) return ids[0];
    takeBack(core, ids);
  } catch (e) { console.error('Nachdruck, Datei aus dem Archiv:', errorText(e)); }
  return null;
}

/**
 * A new entry: with the archived file, otherwise as a reminder without one.
 * @param {any} core
 * @param {any} p
 * @param {number} [plate]
 * @returns {{ id: number, fileMissing: boolean, fresh?: boolean }}
 */
function create(core, p, plate) {
  const id = fromArchive(core, p, plate);
  if (id) return { id, fileMissing: false, fresh: true };
  const added = core.db.prepare('INSERT INTO planned_prints (project_id, name, filaments, qty, created_at) VALUES (?, ?, ?, 1, ?)')
    .run(p.project_id, p.name, '[]', nowIso());
  return { id: Number(added.lastInsertRowid), fileMissing: !!p.file_name, fresh: true }; // by hand there never was a file
}

/**
 * The wish a queue entry belongs to: its own, otherwise the only accepted or printed wish of the project.
 * @param {any} db
 * @param {Record<string, any>} at queue entry or lost print (wish_id, project_id)
 * @returns {Record<string, any>|undefined}
 */
function wishOf(db, at) {
  const ofProject = at.project_id ? db.prepare("SELECT id FROM wishes WHERE project_id = ? AND status IN ('accepted', 'printed')").all(at.project_id) : [];
  const id = at.wish_id || (ofProject.length === 1 ? ofProject[0].id : null);
  return id ? db.prepare('SELECT * FROM wishes WHERE id = ?').get(id) : undefined;
}

/**
 * The entry belongs to the wish; the lost pieces count as open again, a printed wish is open until the reprint is done.
 * @param {any} core
 * @param {number} entryId
 * @param {Record<string, any>} wish row before the change
 * @param {import('../guests/wish-parts.js').WishPart[]} before parts list before the change
 * @param {number} lost pieces that come off the printed ones
 * @param {number} missing pieces the print lost
 * @returns {boolean} false: the row had been given up as a whole, nothing came off it
 */
function keepWish(core, entryId, wish, before, lost, missing) {
  const { db } = core;
  db.prepare('UPDATE planned_prints SET wish_id = ? WHERE id = ?').run(wish.id, entryId);
  if (!['accepted', 'printed'].includes(wish.status)) return true;
  const off = piecesLost(db, before, entryId, lost, missing);
  const reopened = db.prepare("UPDATE wishes SET status = 'accepted', updated_at = ? WHERE id = ? AND status = 'printed'").run(nowIso(), wish.id);
  if (reopened.changes) projectReopen(db, wish.id);
  pickupTakeBack(db, wish);
  return off;
}

/**
 * A deleted reprint is answered again: first the pieces count as before it was lost, then the answer works like the first one.
 * @param {any} db
 * @param {number} printId
 * @returns {{ wishId: number, part: number }|null}
 */
function lossUndo(db, printId) {
  const r = db.prepare(`SELECT r.*, r.planned_id AS part, t.wish_id FROM print_reprints r JOIN wish_parts t ON t.id = r.planned_id
    WHERE r.print_id = ? AND r.again = 2`).get(printId);
  if (!r) return null;
  db.prepare('UPDATE wish_parts SET done_qty = MIN(qty - given_up, done_qty + ?) WHERE id = ?').run(r.counted ?? r.missing, r.part);
  db.prepare('DELETE FROM print_reprints WHERE print_id = ?').run(printId);
  return { wishId: Number(r.wish_id), part: Number(r.part) };
}

/** Entry and wish of the lost pieces. @param {any} core @param {any} p @param {ReturnType<typeof lossUndo>} gone */
function lostAt(core, p, gone) {
  const place = placeOf(core, p);
  if (!gone) return { place, wish: wishOf(core.db, place.entry ?? p) };
  // an entry of another wish with the same name is not the one
  const entry = place.entry?.wish_id === gone.wishId ? place.entry : undefined;
  return { place: { ...place, entry }, wish: wishOf(core.db, { wish_id: gone.wishId }) };
}

/**
 * A print with a plate count was recorded by hand: its pieces never counted for the wish. Only what goes beyond the open ones comes off the row.
 * @param {import('../core/types.js').Db} db
 * @param {import('../guests/wish-parts.js').WishPart[]} rows parts list before the change
 * @param {number} entryId reprint entry
 * @param {number} lost pieces on the plate
 * @returns {number}
 */
function countedOnRow(db, rows, entryId, lost) {
  const part = db.prepare('SELECT wish_part_id FROM planned_prints WHERE id = ?').get(entryId)?.wish_part_id;
  const row = rows.find((r) => r.id === Number(part)) ?? rows[0];
  return row ? Math.min(row.done_qty, Math.max(0, lost - openOf(row))) : 0;
}

/**
 * Queue the pieces of a lost print (inside a transaction).
 * @param {any} core
 * @param {any} p
 * @param {ReturnType<typeof lossUndo>} gone
 * @returns {{ id: number, fileMissing: boolean, fresh?: boolean, counted?: number|null }}
 */
function queueAgain(core, p, gone) {
  const { place, wish } = lostAt(core, p, gone);
  const before = wish ? partsLoad(core.db, wish) : [];
  const made = place.entry ? restore(core, place.entry, p) : create(core, p, place.plate);
  if (gone) core.db.prepare('UPDATE planned_prints SET wish_part_id = COALESCE(wish_part_id, ?) WHERE id = ?').run(gone.part, made.id);
  if (!wish) return made;
  // a lost print without a count (failed as a whole) is one piece
  const lost = counts(p).missing || 1, plate = p.parts_total && p.parts_ok == null;
  const counted = plate ? countedOnRow(core.db, before, made.id, lost) : null;
  const off = keepWish(core, made.id, wish, before, counted ?? lost, lost);
  return { ...made, counted: off ? counted : 0 };
}

/**
 * "No": the row that gives the lost pieces up, with the plate they were lost on; null without a wish.
 * @param {any} core
 * @param {any} p
 * @param {ReturnType<typeof lossUndo>} gone
 * @returns {{ row: number, plate: string }|null}
 */
function givenBy(core, p, gone) {
  const { place, wish } = lostAt(core, p, gone);
  if (!wish || !['accepted', 'printed'].includes(wish.status)) return null;
  const rows = partsLoad(core.db, wish), part = gone?.part ?? place.entry?.wish_part_id;
  const row = rows.find((r) => r.id === Number(part)) ?? rows[0];
  return row?.id ? { row: row.id, plate: plateKey(place.entry) } : null;
}

/** Note the answer; "no" on a wish also takes the pieces off its row (inside a transaction). @param {any} core @param {any} p @param {boolean} again */
function decide(core, p, again) {
  const gone = lossUndo(core.db, p.id);
  core.db.prepare('DELETE FROM print_reprints WHERE print_id = ? AND again = 3').run(p.id);
  const made = again ? queueAgain(core, p, gone) : null;
  const given = again ? null : givenBy(core, p, gone);
  const entry = made && core.db.prepare('SELECT created_at FROM planned_prints WHERE id = ?').get(made.id);
  /** Keep the answer. */
  const note = () => core.db.prepare('INSERT INTO print_reprints (print_id, again, planned_id, planned_created, missing, at, made) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(p.id, again ? 1 : 0, made?.id ?? given?.row ?? null, entry?.created_at ?? given?.plate ?? null, counts(p).missing, nowIso(), made?.fresh ? 1 : 0);
  if (given) givenShift(core.db, given.row, note, () => countsByNumber(core.db, p.id));
  else note();
  if (typeof made?.counted === 'number') core.db.prepare('UPDATE print_reprints SET counted = ? WHERE print_id = ?').run(made.counted, p.id);
  return { ok: true, entry_id: made?.id ?? null, file_missing: !!made?.fileMissing };
}

/** POST reprints/<printId>. @param {any} core @param {number} printId @param {any} body */
function answer(core, printId, body) {
  const p = lost(core).find((x) => x.id === printId);
  if (!p || placeOf(core, p).kind === 'open') throw new core.HttpError(409, 'Dazu ist nichts mehr zu entscheiden. Lade die Seite neu.');
  const again = requireObjectBody(body, core.HttpError).again === true;
  return core.transaction(() => decide(core, p, again));
}

/**
 * @typedef {object} CoreReprint
 * @property {() => { print_id: number, name: string, date: string, missing: number|null, total: number|null }[]} reprintQuestions
 * @property {(req: any, res: any, parts: string[]) => Promise<boolean>} reprintRoutes /api/reprints
 */

/**
 * Reprint of missing parts: the open questions, the notes on the entries and the answer.
 * @param {any} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createReprint(core) {
  /** GET the questions and notes, POST one answer. @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function reprintRoutes(req, res, parts) {
    if (req.method === 'GET' && !parts[1]) {
      core.send(res, 200, { questions: questions(core), notes: notes(core) });
      return true;
    }
    if (req.method !== 'POST' || !parts[1] || parts[2]) return false;
    core.send(res, 200, answer(core, Number(parts[1]), await core.readBody(req)));
    return true;
  }
  Object.assign(core, /** @satisfies {CoreReprint} */ ({ reprintQuestions: () => questions(core), reprintRoutes }));
}
