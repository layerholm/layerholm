// Wishes of a deleted guest with everything the workshop made of them (owner decision 10 Dec: everything of the guest is gone, accepted wishes too).
// Wish, history, photo, file (quarantine with preview) and the copy in the library are dropped. The workshop's own records (project, prints in the
// print archive, finished queue entries, costs, role usage) stay as history, but lose name, wish number, wish text and guest files.
// Open queue entries are dropped with the wish (their file is a copy of the guest model). Link to the wish: wish → project (project_id),
// wish → entries (planned_prints.wish_id), wish → library model (model_from_wish).
// Prints without a project are not touched
// (no safe link, a print of the same name may belong to the workshop). Free text of the workshop that mentions the name mid-sentence stays
// untouched: only whole lines and fields are replaced, never parts of a sentence (f3d3-01); the steps of the job slips are the exception.
// Entry point: wishesRemove(db, places, wishes, names) → count.
import fs from 'node:fs';
import path from 'node:path';
import { colorLine } from './wish-guest.js';
import { DELETED_NAME, namesKey } from '../gateway/gateway-guest-delete.js';
import { wishFilesRemove } from './wish-files.js';
import { historyDelete } from './wish-history.js';
import { tableExists } from '../util/util.js';
import { shareCopiesPlan } from './share-copy.js';
import { solveSlips } from '../billing/job-slip-tables.js';
import { projectTextsClean } from '../db/project-texts.js';
import { namedParts, withoutNames } from '../util/name-parts.js';

/** Name of a project that came from a wish, after the wish was deleted */
export const NEUTRAL_PROJECT = 'Projekt aus gelöschtem Wunsch';
/** Name of a print in the print archive that came from a deleted wish */
export const NEUTRAL_PRINT = 'Druck aus gelöschtem Wunsch';
/** Name of a finished queue entry that belonged to a deleted wish */
export const NEUTRAL_ENTRY = 'Druck aus gelöschtem Wunsch';

/**
 * Where the workshop stores files (all optional: if a place is missing, nothing is deleted there).
 * @typedef {object} Places
 * @property {string} dataDir data folder (quarantine, photos)
 * @property {string} [queueDir] folder of the queue
 * @property {string} [archiveDir] folder of the print archive
 * @property {string} [printfilesDir] folder of the share (print files)
 * @property {string} [thumbDir] folder of the print thumbnails
 * @property {(id: number) => void} [removeModel] deletes a library model with its folder
 * @property {(id: number) => { full: string, file: string }|null} [modelOf] path and file name of a library model
 * @property {(file: string) => string} [shareName] name under which "put in share" stores a model file
 */
/**
 * What belongs to the wishes.
 * @typedef {object} TraceRecord
 * @property {number[]} projects projects of the wishes
 * @property {Set<string>} titles titles of the wishes, lower case
 * @property {Set<string>} noteLines lines of message, link and color note of the guest (the project note takes them over on acceptance)
 * @property {Set<string>} nameKeys name keys of the guest (namesKey)
 * @property {string[]} plainNames names of the guest as they were stored
 * @property {Array<Record<string, any>>} entries queue entries (id, name, file, done)
 * @property {number[]} models library models that came from guest files
 */

/** Columns of a table (fixed names from this code only); empty if it does not exist. @param {import('../core/types.js').Db} db @param {string} t @returns {Set<string>} */
const columns = (db, t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => String(c.name)));
/** Text for comparison: trimmed, lower case. @param {unknown} t @returns {string} */
const small = (t) => String(t ?? '').trim().toLowerCase();
/** Placeholders for an IN list. @param {unknown[]} list @returns {string} */
const sqlPlaceholders = (list) => list.map(() => '?').join(', ');
/** File name without folder part (names come from our database, but must never leave a path). @param {unknown} n @returns {string} */
const onlyName = (n) => path.basename(String(n ?? ''));
/** Name in the queue without the prefix in front ("mwrs4hjh-", as in queueShown). @param {unknown} n @returns {string} */
const withoutAbbreviation = (n) => String(n ?? '').replace(/^[0-9a-z]+-/, '');
/** Is the text a name of the guest (or the placeholder name for a deleted guest)? @param {unknown} text @param {TraceRecord} trace @returns {boolean} */
const isName = (text, trace) => { const k = namesKey(text); return !!k && (trace.nameKeys.has(k) || k === namesKey(DELETED_NAME)); };

/**
 * Change a table row, only columns that exist.
 * @param {import('../core/types.js').Db} db
 * @param {string} tab fixed table
 * @param {number} id
 * @param {Record<string, any>} values column → new value
 * @param {Set<string>} cols existing columns
 * @returns {void}
 */
function lineSet(db, tab, id, values, cols) {
  const fields = Object.keys(values).filter((k) => cols.has(k));
  if (!fields.length) return;
  db.prepare(`UPDATE ${tab} SET ${fields.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...fields.map((k) => values[k]), id);
}

/**
 * Note without the guest's lines (message, link, color note) and without lines that are only their name.
 * @param {unknown} note
 * @param {TraceRecord} trace
 * @returns {string|null} null if nothing remains
 */
function noteCleaned(note, trace) {
  if (note == null) return null;
  const lines = String(note).split('\n').filter((z) => !trace.noteLines.has(z.trim()) && !isName(z, trace));
  return lines.join('\n').replace(/\n{2,}/g, '\n').trim() || null;
}

/**
 * Is the library model of the wish the copy of a guest file? Newly taken ones carry the mark; older ones are recognized by the wish tag, the wish folder
 * and the wish title as name (this is how lib/guests/wish-files.js toLibrary creates them).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} w wish
 * @returns {number|null} number of the model
 */
function modelOutWish(db, w) {
  if (!w.model_id) return null;
  if (Number(w.model_from_wish) === 1) return Number(w.model_id);
  const m = tableExists(db, 'models') ? db.prepare('SELECT name, tags, folder FROM models WHERE id = ?').get(w.model_id) : null;
  const old = !!m && /(^|,)\s*wunsch\s*(,|$)/i.test(String(m.tags ?? '')) && small(m.folder) === 'wünsche' && small(m.name) === small(w.title);
  return old ? Number(w.model_id) : null;
}

/**
 * Queue entries of the wishes.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids numbers of the wishes
 * @returns {Array<Record<string, any>>}
 */
function entriesFrom(db, ids) {
  if (!ids.length || !tableExists(db, 'planned_prints') || !columns(db, 'planned_prints').has('wish_id')) return [];
  return db.prepare(`SELECT id, name, file, done FROM planned_prints WHERE wish_id IN (${sqlPlaceholders(ids)})`).all(...ids);
}

/**
 * Projects of the wishes, deleted ones too: their prints and trash entries still carry the name.
 * @param {Array<Record<string, any>>} wishes
 * @returns {number[]}
 */
const projectsFrom = (wishes) => [...new Set(wishes.map((w) => Number(w.project_id)).filter((p) => p > 0))];

/**
 * Collect what belongs to the wishes.
 * @param {import('../core/types.js').Db} db
 * @param {Array<Record<string, any>>} wishes
 * @param {string[]} names names of the guest
 * @returns {TraceRecord}
 */
function traceCollect(db, wishes, names) {
  const entries = entriesFrom(db, wishes.map((w) => Number(w.id)));
  const lines = wishes.flatMap((w) => [w.note, w.link, colorLine(w)]).flatMap((t) => String(t ?? '').split('\n')).map((z) => z.trim()).filter(Boolean);
  return { projects: projectsFrom(wishes), titles: new Set(wishes.map((w) => small(w.title)).filter(Boolean)), noteLines: new Set(lines),
    nameKeys: new Set(names.map(namesKey).filter(Boolean)), plainNames: names.filter((n) => n && n !== DELETED_NAME), entries,
    models: wishes.map((w) => modelOutWish(db, w)).filter((m) => m !== null) };
}

/**
 * New values of a project: name dropped if it was the wish title, note without the guest's lines, person and "for whom" dropped, guest link revoked.
 * @param {Record<string, any>} p project
 * @param {TraceRecord} trace
 * @returns {Record<string, any>}
 */
function projectValues(p, trace) {
  const name = trace.titles.has(small(p.name)) || isName(p.name, trace) ? NEUTRAL_PROJECT : p.name;
  return { name, notes: noteCleaned(p.notes, trace), person: isName(p.person, trace) ? null : p.person, quote_for: isName(p.quote_for, trace) ? null : p.quote_for,
    public_token: null };
}

/**
 * Detach projects from the wishes (name, notes, person); they stay as workshop history. An invoice on the project stays unchanged (retention duty).
 * @param {import('../core/types.js').Db} db
 * @param {TraceRecord} trace
 * @returns {void}
 */
function projectsSolve(db, trace) {
  if (!trace.projects.length || !tableExists(db, 'projects')) return;
  const cols = columns(db, 'projects');
  for (const id of trace.projects) {
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (p) lineSet(db, 'projects', id, projectValues(p, trace), cols); // a deleted one is only in the trash (trashSolve)
  }
}

/**
 * Prints that came from the wishes: only those in the wish's project. Prints without a project have no safe link to the wish (the same file name
 * can also be a custom print of the workshop) and stay untouched.
 * @param {import('../core/types.js').Db} db
 * @param {TraceRecord} trace
 * @returns {Array<Record<string, any>>}
 */
function printsFrom(db, trace) {
  if (!trace.projects.length || !tableExists(db, 'prints')) return [];
  return db.prepare(`SELECT * FROM prints WHERE project_id IN (${sqlPlaceholders(trace.projects)})`).all(...trace.projects);
}

/**
 * Delete one file of a print, unless a print that stays uses the same file. The check runs before the prints are detached.
 * @param {import('../core/types.js').Db} db
 * @param {string|undefined} dir folder of this kind of file
 * @param {'thumb'|'photo'|'timelapse'} column fixed column of prints
 * @param {unknown} file file name in the folder
 * @param {number[]} own numbers of the prints being detached (do not count as another user)
 * @returns {void}
 */
function mediaDelete(db, dir, column, file, own) {
  if (!dir || !file) return;
  const foreign = db.prepare(`SELECT 1 FROM prints WHERE ${column} = ? AND id NOT IN (${sqlPlaceholders(own)})`).get(String(file), ...own);
  if (!foreign) fs.rmSync(path.join(dir, onlyName(file)), { force: true });
}

/**
 * Delete the copy of the printed file in the print archive (a print that did not run through the queue, too), unless another print or a queue
 * entry uses a file of this name.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {unknown} file file name of the print
 * @param {number[]} own numbers of the prints being detached
 * @returns {void}
 */
function archiveDelete(db, places, file, own) {
  if (!places.archiveDir || !file) return;
  const name = onlyName(file);
  const otherwise = db.prepare(`SELECT 1 FROM prints WHERE file_name = ? AND id NOT IN (${sqlPlaceholders(own)})`).get(String(file), ...own)
    || (tableExists(db, 'planned_prints') && db.prepare("SELECT 1 FROM planned_prints WHERE substr(file, instr(file, '-') + 1) = ?").get(name));
  if (!otherwise) fs.rmSync(path.join(places.archiveDir, name), { force: true });
}

/**
 * Camera images kept because a video failed (lib/camera/timelapse.js, folders `kept-<job>-…`): they show the model too.
 * @param {import('../core/types.js').Db} db
 * @param {string|undefined} dir timelapse folder
 * @param {number} printId
 * @returns {void}
 */
function keptImagesDelete(db, dir, printId) {
  if (!dir || !tableExists(db, 'printer_jobs') || !fs.existsSync(dir)) return;
  const prefixes = db.prepare('SELECT id FROM printer_jobs WHERE print_id = ?').all(printId).map((j) => `kept-${Number(j.id)}-`);
  for (const folder of fs.readdirSync(dir).filter((f) => prefixes.some((p) => f.startsWith(p)))) {
    fs.rmSync(path.join(dir, folder), { recursive: true, force: true });
  }
}

/**
 * Delete everything that shows the guest's model: thumbnail, photo of the printer camera, timelapse video and the copy of the printed file.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {Array<Record<string, any>>} prints rows of the prints being detached or removed from the trash
 * @returns {void}
 */
export function printFilesDelete(db, places, prints) {
  const own = prints.map((p) => Number(p.id));
  for (const p of prints) {
    mediaDelete(db, places.thumbDir, 'thumb', p.thumb, own);
    mediaDelete(db, places.dataDir && path.join(places.dataDir, 'photos'), 'photo', p.photo, own);
    mediaDelete(db, places.dataDir && path.join(places.dataDir, 'timelapse'), 'timelapse', p.timelapse, own);
    keptImagesDelete(db, places.dataDir && path.join(places.dataDir, 'timelapse'), Number(p.id));
    archiveDelete(db, places, p.file_name, own);
  }
}

/**
 * Detach prints: name and file of the wish, note lines of the guest, person, pictures and video dropped; time, costs and role usage stay.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {TraceRecord} trace
 * @returns {void}
 */
function printsSolve(db, places, trace) {
  if (!tableExists(db, 'prints')) return;
  const cols = columns(db, 'prints'), jobs = tableExists(db, 'printer_jobs') ? columns(db, 'printer_jobs') : new Set();
  const prints = printsFrom(db, trace);
  printFilesDelete(db, places, [...prints, ...trashHits(db, trace).flatMap((z) => z.prints)]);
  for (const p of prints) {
    const person = isName(p.person, trace) ? null : p.person;
    const gone = /** @type {null} */ (null);
    const values = { name: NEUTRAL_PRINT, file_name: gone, thumb: gone, photo: gone, timelapse: gone, notes: noteCleaned(p.notes, trace), person };
    lineSet(db, 'prints', p.id, values, cols);
    if (jobs.has('print_id')) lineSetJobs(db, p.id, jobs);
  }
}

/**
 * The printer jobs of a detached print lose name, file and video.
 * @param {import('../core/types.js').Db} db
 * @param {number} printId
 * @param {Set<string>} cols columns of printer_jobs
 * @returns {void}
 */
function lineSetJobs(db, printId, cols) {
  for (const job of db.prepare('SELECT id FROM printer_jobs WHERE print_id = ?').all(printId)) {
    lineSet(db, 'printer_jobs', Number(job.id), { name: NEUTRAL_PRINT, file_name: null, timelapse: null }, cols);
  }
}

/**
 * Delete a queue file and its copy in the print archive if no other entry and no other print needs it.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {unknown} file file name in the queue
 * @returns {void}
 */
function fileSolve(db, places, file) {
  if (!file || db.prepare('SELECT 1 FROM planned_prints WHERE file = ?').get(String(file))) return;
  if (places.queueDir) fs.rmSync(path.join(places.queueDir, onlyName(file)), { force: true });
  const shows = withoutAbbreviation(file);
  const otherwise = db.prepare("SELECT 1 FROM planned_prints WHERE substr(file, instr(file, '-') + 1) = ?").get(shows)
    || (tableExists(db, 'prints') && db.prepare('SELECT 1 FROM prints WHERE file_name = ?').get(shows));
  if (places.archiveDir && !otherwise) fs.rmSync(path.join(places.archiveDir, onlyName(shows)), { force: true });
}

/**
 * Queue entries: open ones are dropped (with material and file), finished ones lose wish, file and name.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {TraceRecord} trace
 * @returns {void}
 */
function entriesSolve(db, places, trace) {
  const parts = tableExists(db, 'planned_parts');
  for (const e of trace.entries) {
    if (e.done) { db.prepare('UPDATE planned_prints SET wish_id = NULL, file = NULL, model_id = NULL, name = ? WHERE id = ?').run(NEUTRAL_ENTRY, e.id); continue; }
    db.prepare('DELETE FROM planned_prints WHERE id = ?').run(e.id);
    if (parts) db.prepare('DELETE FROM planned_parts WHERE planned_id = ?').run(e.id);
  }
  for (const e of trace.entries) fileSolve(db, places, e.file);
}

/**
 * Delete a library model made from a guest file: row, folder (file, preview, 3D mesh) and parts list. Its copy in the share: lib/guests/share-copy.js.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {number} id model
 * @returns {void}
 */
function modelDelete(db, places, id) {
  const m = tableExists(db, 'models') ? db.prepare('SELECT 1 FROM models WHERE id = ?').get(id) : null;
  if (places.removeModel) places.removeModel(id);
  else if (m) db.prepare('DELETE FROM models WHERE id = ?').run(id);
  if (tableExists(db, 'model_parts')) db.prepare('DELETE FROM model_parts WHERE model_id = ?').run(id);
  if (tableExists(db, 'planned_prints') && columns(db, 'planned_prints').has('model_id')) db.prepare('UPDATE planned_prints SET model_id = NULL WHERE model_id = ?').run(id);
}

/**
 * Entries of the trash with a project of the wishes or a print of one, with their print rows.
 * @param {import('../core/types.js').Db} db
 * @param {TraceRecord} trace
 * @returns {Array<{ id: number, prints: Array<Record<string, any>> }>}
 */
function trashHits(db, trace) {
  if (!trace.projects.length || !tableExists(db, 'trash')) return [];
  const proj = new Set(trace.projects), out = [];
  for (const z of db.prepare("SELECT id, data FROM trash WHERE kind IN ('projects', 'print')").all()) {
    /** @type {{ projects?: Array<Record<string, any>>, prints?: Array<Record<string, any>> }} */
    let rows = {};
    try { rows = JSON.parse(String(z.data)).rows ?? {}; } catch { continue; /* unreadable entry: nothing to check */ }
    const prints = (rows.prints ?? []).filter((p) => proj.has(Number(p.project_id)));
    if (prints.length || (rows.projects ?? []).some((p) => proj.has(Number(p.id)))) out.push({ id: Number(z.id), prints });
  }
  return out;
}

/**
 * Trash: deleted projects and prints from the wishes can no longer be restored.
 * @param {import('../core/types.js').Db} db
 * @param {TraceRecord} trace
 * @returns {void}
 */
function trashSolve(db, trace) {
  for (const z of trashHits(db, trace)) db.prepare('DELETE FROM trash WHERE id = ?').run(z.id);
}

/**
 * A name pattern for LIKE: neutralize wildcards in the name.
 * @param {string} text
 * @returns {string}
 */
const likeText = (text) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Delete rows with the guest's name from the app's log (user of the change, login rows) and from the queue of waiting notifications.
 * The queue holds each message as JSON; notices about wishes wrote the name at the start of the text ("Anna: …") or in quotes. The match
 * needs the whole name ("Max" leaves "Maximal" and "Max Meier" alone).
 * @param {import('../core/types.js').Db} db
 * @param {string[]} names names of the guest
 * @returns {void}
 */
export function namesInLogDelete(db, names) {
  for (const n of names.filter((x) => x && x !== DELETED_NAME)) {
    const l = likeText(n);
    if (tableExists(db, 'app_log')) {
      db.prepare("DELETE FROM app_log WHERE user = ? COLLATE NOCASE OR text LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\'")
        .run(n, `Anmeldung: ${l} angemeldet %`, `Anmeldung: ${l} von %`, `%„${l}“%`);
      oldGuestLinesDelete(db, l);
    }
    if (tableExists(db, 'notify_queue')) queuedNoticesDelete(db, l);
    if (tableExists(db, 'alert_state')) resendNoticesDelete(db, l);
  }
}

/**
 * Lines of earlier versions that named the guest in brackets (reset link, wish entered for a guest), with and without the area in front.
 * The brackets hold the whole name, so "Max" leaves "(Maximal)" and "(Max Meier)" alone.
 * @param {import('../core/types.js').Db} db
 * @param {string} name name, escaped for LIKE
 * @returns {void}
 */
function oldGuestLinesDelete(db, name) {
  db.prepare("DELETE FROM app_log WHERE text LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\'")
    .run(`%Reset-Link für Gast % (${name}) erzeugt%`, `%Wunsch % für Gast % (${name}) eingetragen%`);
}

/**
 * Waiting notices about wishes that name the guest.
 * @param {import('../core/types.js').Db} db
 * @param {string} name name, escaped for LIKE
 * @returns {void}
 */
function queuedNoticesDelete(db, name) {
  db.prepare(`DELETE FROM notify_queue WHERE type = 'wish' AND CASE WHEN json_valid(msg) THEN
    json_extract(msg, '$.text') LIKE :start ESCAPE '\\' OR json_extract(msg, '$.text') LIKE :quoted ESCAPE '\\' END`)
    .run({ start: `${name}: %`, quoted: `%„${name}“%` });
}

/**
 * The same for notices that only the Telegram group or the additional mail still waits for (lib/mail/notify-queue.js).
 * @param {import('../core/types.js').Db} db
 * @param {string} name name, escaped for LIKE
 * @returns {void}
 */
function resendNoticesDelete(db, name) {
  db.prepare(`DELETE FROM alert_state WHERE key GLOB 'resend:*' AND CASE WHEN json_valid(value) THEN json_extract(value, '$.type') = 'wish' AND (
    json_extract(value, '$.msg.text') LIKE :start ESCAPE '\\' OR json_extract(value, '$.msg.text') LIKE :quoted ESCAPE '\\') END`)
    .run({ start: `${name}: %`, quoted: `%„${name}“%` });
  // the same message waiting for a webhook (lib/core/webhook-queue.js)
  db.prepare(`DELETE FROM alert_state WHERE key GLOB 'hook:*' AND CASE WHEN json_valid(value) THEN json_extract(value, '$.payload.event') = 'wish' AND (
    json_extract(value, '$.payload.text') LIKE :start ESCAPE '\\' OR json_extract(value, '$.payload.text') LIKE :quoted ESCAPE '\\') END`)
    .run({ start: `${name}: %`, quoted: `%„${name}“%` });
}

/**
 * Traces of the gateway in the app: wish numbers, file notices, open disclosure.
 * @param {import('../core/types.js').Db} db
 * @param {Array<Record<string, any>>} wishes
 * @returns {void}
 */
function gatewayTracesSolve(db, wishes) {
  const ids = wishes.map((w) => Number(w.id)), refs = wishes.map((w) => w.gateway_ref).filter(Boolean);
  if (ids.length && tableExists(db, 'gateway_wish_ref')) db.prepare(`DELETE FROM gateway_wish_ref WHERE wish_id IN (${sqlPlaceholders(ids)})`).run(...ids);
  if (refs.length && tableExists(db, 'gateway_files')) db.prepare(`DELETE FROM gateway_files WHERE ref IN (${sqlPlaceholders(refs)})`).run(...refs);
}

/**
 * The workshop's texts beside the wishes' projects: a person or note that is only the guest's name goes; steps of the job slips are handled
 * like those of an anonymized customer (the name inside them is replaced).
 * @param {import('../core/types.js').Db} db
 * @param {TraceRecord} trace
 * @returns {void}
 */
function workbenchTextsSolve(db, trace) {
  const parts = trace.plainNames.flatMap(namedParts);
  projectTextsClean(db, trace.projects, (column, value) => {
    if (column === 'name') return withoutNames(value, parts, DELETED_NAME);
    if (column === 'person') return isName(value, trace) ? null : value;
    return noteCleaned(value, trace);
  });
  solveSlips(db, trace.projects, (step) => withoutNames(step, parts, DELETED_NAME));
}

/**
 * Remove a guest's wishes with everything belonging to them (see the head of the file). Belongs in a transaction of the app.
 * @param {import('../core/types.js').Db} db
 * @param {Places} places
 * @param {Array<Record<string, any>>} wishes whole rows from wishes
 * @param {string[]} names names of the guest (account name, otherwise the names from the wishes)
 * @returns {number} removed wishes
 */
export function wishesRemove(db, places, wishes, names) {
  if (!wishes.length) return 0;
  const trace = traceCollect(db, wishes, names);
  const prints = [...printsFrom(db, trace), ...trashHits(db, trace).flatMap((z) => z.prints)];
  const shareCopiesRemove = shareCopiesPlan(db, places, { wishes: wishes.map((w) => Number(w.id)), models: trace.models, entries: trace.entries, prints });
  projectsSolve(db, trace);
  printsSolve(db, places, trace);
  entriesSolve(db, places, trace);
  for (const id of trace.models) modelDelete(db, places, id);
  trashSolve(db, trace);
  workbenchTextsSolve(db, trace);
  shareCopiesRemove();
  for (const w of wishes) {
    wishFilesRemove(places.dataDir, w.id);
    historyDelete(db, w.id);
    db.prepare('DELETE FROM wishes WHERE id = ?').run(w.id);
  }
  gatewayTracesSolve(db, wishes);
  return wishes.length;
}
