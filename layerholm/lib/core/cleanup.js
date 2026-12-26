// Tidy up data with selection (item G, owner request 03.12.): per kind, a list of files with size and age; only the
// explicitly chosen ones are deleted. Unlike the storage guard (lib/db/storage.js), this module never deletes on its own.
// Safeguards against mistakes:
//   – A file counts only if it appears in the freshly read list of its folder. The browser sends names, never paths, so
//     a name with folder parts or a foreign folder can never be deleted (path check = comparison with the real folder content).
//   – Anything tied to a print, project or open queue entry (or the only copy in the share) is deleted only after the
//     confirmation prompt has named it (withLinked); otherwise the answer is a request for confirmation and nothing is deleted.
//   – Backups: the newest ones always stay (as in the emergency stage of the storage guard), and so does one currently in use.
//   – Every deletion goes into the log ('Mehr › Status › Protokoll').
// Switching on and off: feature `data_cleanup` (lib/core/features.js, lock in lib/core/feature-lock.js); admin required in lib/auth/auth.js.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../http/http-error.js';
import { errorText, germanDecimal } from '../util/util.js';
import { legacyUseNote } from './legacy-use.js';
import { NIGHT_RE, MEDIA_RE, EARLIER_RE, IN_USE, PRE_RE } from './package-info.js';
import { BEFORE_PLAIN_RE } from './package-names.js';
import { OLD_FOLDERS } from './data-names.js';
import { cutText } from '../../shared/cut-text.js';

/** `Stand vorher` when restoring (lib/backup/backups.js) */
const BEFORE_RE = BEFORE_PLAIN_RE; // before-YYYY-MM-DD-hhmmss.db (old prefix too)
/** Copies made before importing the sample data in earlier versions (bk3-D): no code cleans them up any more, here they can be deleted */
const EXAMPLE_RE = /^vor-beispieldaten-[\w.-]{1,60}\.db$/;
const MAX_IDS = 1000;           // at most this many files per delete job
const MAX_NAMES_LOG = 25; // this many file names appear in the log entry (the rest as `und n weitere`)
const MB = 1024 * 1024;
const MAX_NAME_DISPLAY = 120;    // this many characters of an unknown name from the request appear in the answer
const NIGHT_KEEP = 3;         // this many newest nightly backups always stay (as EMERGENCY_BACKUPS in lib/db/storage.js)


/**
 * A kind that can be tidied up. matches = which files in the folder count (top level only, never subfolders).
 * @typedef {object} KindWord
 * @property {string} key Key in the API (art=…)
 * @property {string} label Name for display and the log
 * @property {string} dir Key of the folder in DIRS (lib/db/storage.js)
 * @property {(name: string) => boolean} matches does the file belong to this kind?
 */
/** @type {KindWord[]} */
export const KINDS = [
  { key: 'timelapse', label: 'Zeitraffer-Videos', dir: 'timelapse', matches: (n) => /^[\w.-]+\.mp4$/.test(n) },
  { key: 'photos', label: 'Fotos und Vorschaubilder', dir: 'photos', matches: (n) => /^[\w.-]+\.(jpe?g|png|webp)$/i.test(n) },
  { key: 'archive', label: 'Druckarchiv', dir: 'archive', matches: (n) => !n.startsWith('.') && !n.endsWith('.part') },
  { key: 'printfiles', label: 'Druckdateien (Druckordner)', dir: 'printfiles', matches: (n) => !n.startsWith('.') && !n.endsWith('.part') },
  { key: 'queue', label: 'Warteschlange (geslicte Dateien)', dir: 'queue', matches: (n) => !n.startsWith('.') },
  { key: 'backups', label: 'Sicherungen', dir: 'backups', matches: (n) => [NIGHT_RE, MEDIA_RE, EARLIER_RE, PRE_RE, EXAMPLE_RE].some((re) => re.test(n)) },
];

/** @typedef {{ id: number, name: string, project: string|null, trashed?: boolean }} PrintRef Print a file is attached to */
/** @typedef {{ attached_to: string[], print_id: number|null }} Attachment */
/**
 * @typedef {object} EntryRecord
 * @property {string} id File name (key for deleting)
 * @property {number} size bytes
 * @property {number} mtime Modification time (ms)
 * @property {string[]} attached_to what the file is attached to, or what is lost on deletion (text for the confirmation prompt)
 * @property {string|null} protected Reason why it must not be deleted (null = may be deleted)
 * @property {number|null} print_id Print the preview/video belongs to (for the link to the view)
 */

/**
 * Top-level folder content: real files only (no subfolders, no links).
 * @param {string} dir folder
 * @param {(name: string) => boolean} fits name filter
 * @returns {Promise<{ name: string, size: number, mtime: number }[]>} empty if the folder is missing
 */
async function filesRead(dir, fits) {
  let entries = [];
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return []; } // folder missing, nothing there
  const out = [];
  for (const e of entries) {
    if (!e.isFile() || !fits(e.name)) continue;
    try {
      const s = await fs.promises.stat(path.join(dir, e.name));
      out.push({ name: e.name, size: s.size, mtime: s.mtimeMs });
    } catch { /* gone in the meantime, do not count */ }
  }
  return out;
}

/**
 * Backups that always stay: the 3 newest nightly backups, the newest `Stand vorher`, the newest media package
 * (as EMERGENCY_BACKUPS in lib/db/storage.js) and everything currently in use.
 * @param {{ name: string, mtime: number }[]} list backups
 * @returns {Set<string>} names
 */
function backupsProtected(list) {
  /**
   * The n newest files of a name pattern.
   * @param {RegExp} re name pattern
   * @param {number} n count
   * @returns {string[]} names
   */
  const newest = (re, n) => list.filter((f) => re.test(f.name)).sort((a, b) => b.mtime - a.mtime).slice(0, n).map((f) => f.name);
  const used = list.map((f) => f.name).filter((n) => IN_USE.has(n));
  return new Set([...newest(NIGHT_RE, NIGHT_KEEP), ...newest(BEFORE_RE, 1), ...newest(MEDIA_RE, 1), ...used]);
}

/**
 * Records of a table that wait in the recycle bin: they can come back and need their files.
 * @param {import('./types.js').Db} db
 * @param {string} table
 * @returns {any[]}
 */
const trashedRows = (db, table) => db.prepare('SELECT data FROM trash WHERE restored_at IS NULL').all()
  .flatMap((t) => JSON.parse(String(t.data)).rows?.[table] || []);

/**
 * All prints that name a file in a column: file name → prints (with project name).
 * @param {import('./types.js').Db} db database
 * @param {string[]} fields Columns of prints (fixed names from the code only, never from the request)
 * @param {(value: string) => string} key Column value → file name (for file_name only the name without folder)
 * @returns {Map<string, PrintRef[]>}
 */
function printsToFile(db, fields, key) {
  /** @type {Map<string, PrintRef[]>} */
  const card = new Map();
  for (const field of fields) {
    const sql = `SELECT p.id, p.name, pr.name AS project, p.${field} AS file FROM prints p LEFT JOIN projects pr ON pr.id = p.project_id `
      + `WHERE p.${field} IS NOT NULL AND p.${field} != ''`;
    for (const z of db.prepare(sql).all()) {
      enter(card, key(String(z.file)), { id: Number(z.id), name: String(z.name), project: z.project == null ? null : String(z.project) });
    }
    for (const z of trashedRows(db, 'prints').filter((p) => p[field])) {
      enter(card, key(String(z[field])), { id: Number(z.id), name: String(z.name), project: null, trashed: true });
    }
  }
  return card;
}
/**
 * Add the print under the file name (each print at most once per file).
 * @param {Map<string, PrintRef[]>} card file name → prints
 * @param {string} name file name
 * @param {PrintRef} printRef print
 * @returns {void}
 */
function enter(card, name, printRef) {
  const list = card.get(name) || [];
  if (!list.some((x) => x.id === printRef.id)) list.push(printRef);
  card.set(name, list);
}
/**
 * Text for the confirmation prompt, for example `Zeitraffer von Druck 5 "Name" (Projekt "X")`.
 * @param {PrintRef} d print
 * @param {string} what what it is attached to (e.g. `Zeitraffer`)
 * @returns {string}
 */
const printText = (d, what) => `${what} von Druck ${d.id} „${d.name}“${d.project ? ` (Projekt „${d.project}“)` : ''}${d.trashed ? ' im Papierkorb' : ''}`;
/**
 * Link between a file and the prints that name it.
 * @param {Map<string, PrintRef[]>} card file name → prints
 * @param {string} what Word for the text (`Zeitraffer`, `Foto` …)
 * @returns {(name: string) => Attachment}
 */
const toPrint = (card, what) => (name) => {
  const prints = card.get(name) || [];
  // a print in the recycle bin cannot be opened: no "view" link
  return { attached_to: prints.map((d) => printText(d, what)), print_id: prints.find((d) => !d.trashed)?.id ?? null };
};
/**
 * Archive and share: printed files name the print; a file in the share without a copy in the archive is the only one.
 * @param {import('./types.js').Db} db database
 * @param {Record<string, string>} DIRS folder per area
 * @param {KindWord} kind archive or printfiles
 * @returns {Promise<(name: string) => Attachment>}
 */
async function printFileLinks(db, DIRS, kind) {
  const card = printsToFile(db, ['file_name'], (w) => path.basename(w.replace(/\\/g, '/')));
  const imArchive = kind.key === 'printfiles' ? new Set((await filesRead(DIRS.archive, () => true)).map((f) => f.name)) : null;
  const printed = toPrint(card, 'Druckdatei');
  return (name) => {
    const v = printed(name);
    if (imArchive && !imArchive.has(name)) v.attached_to.push('keine Kopie im Druckarchiv, danach ist die Datei weg');
    return v;
  };
}
/**
 * A video hangs on its print, or waits at a job that is not booked yet - deleting it would lose it for that print.
 * @param {import('./types.js').Db} db
 * @returns {(name: string) => Attachment}
 */
function videoLinks(db) {
  const booked = toPrint(printsToFile(db, ['timelapse'], (w) => w), 'Zeitraffer');
  const columns = db.prepare('PRAGMA table_info(printer_jobs)').all();
  const waiting = columns.some((c) => c.name === 'timelapse') ? db.prepare('SELECT name, timelapse FROM printer_jobs WHERE print_id IS NULL AND timelapse IS NOT NULL').all() : [];
  return (name) => {
    const job = waiting.find((j) => j.timelapse === name);
    return job ? { attached_to: [`Zeitraffer beim noch nicht gebuchten Auftrag „${job.name}“`], print_id: null } : booked(name);
  };
}
/**
 * Links of all files of one kind (one query per kind, not per file).
 * @param {import('./types.js').Db} db database
 * @param {Record<string, string>} DIRS folder per area
 * @param {KindWord} kind kind
 * @returns {Promise<(name: string) => Attachment>}
 */
async function links(db, DIRS, kind) {
  if (kind.key === 'timelapse') return videoLinks(db);
  if (kind.key === 'photos') return toPrint(printsToFile(db, ['photo', 'thumb'], (w) => w), 'Foto');
  if (kind.key === 'archive' || kind.key === 'printfiles') return printFileLinks(db, DIRS, kind);
  if (kind.key === 'queue') {
    const planned = [...db.prepare('SELECT name, file FROM planned_prints WHERE done = 0 AND file IS NOT NULL').all(),
      ...trashedRows(db, 'planned_prints').filter((r) => !r.done && r.file).map((r) => ({ ...r, name: `${r.name} (im Papierkorb)` }))];
    return (name) => ({ attached_to: planned.filter((r) => r.file === name).map((r) => `offener Eintrag „${r.name}“ in der Warteschlange`), print_id: null });
  }
  return () => ({ attached_to: [], print_id: null });
}
/**
 * After deleting, clear the database references that would otherwise point nowhere (time-lapse, photos).
 * @param {import('./types.js').Db} db database
 * @param {KindWord} kind kind
 * @param {string} name deleted file
 * @returns {void}
 */
function referenceClear(db, kind, name) {
  if (kind.key === 'timelapse') {
    db.prepare('UPDATE prints SET timelapse = NULL WHERE timelapse = ?').run(name);
    if (db.prepare('PRAGMA table_info(printer_jobs)').all().some((c) => c.name === 'timelapse')) {
      db.prepare('UPDATE printer_jobs SET timelapse = NULL WHERE timelapse = ?').run(name);
    }
  }
  if (kind.key === 'photos') {
    db.prepare('UPDATE prints SET photo = NULL WHERE photo = ?').run(name);
    db.prepare('UPDATE prints SET thumb = NULL WHERE thumb = ?').run(name);
  }
}
/** Names of the kinds before 18.12.2026 (values of kind in storage/files; scripts may still send them) -> the English key. */
const LEGACY_KINDS = new Map(Object.entries(OLD_FOLDERS)); // the old names are data: lib/core/legacy/data-files.json
/**
 * Kind for the key; unknown = error 400.
 * @param {unknown} key Key from the request
 * @returns {KindWord}
 */
function kindFrom(key) {
  const old = LEGACY_KINDS.get(String(key));
  if (old) legacyUseNote('read', `Art ${String(key)}`, old);
  const kind = KINDS.find((a) => a.key === (old || key));
  if (!kind) throw new HttpError(400, 'Unbekannte Art');
  return kind;
}
/**
 * Compare the selection with the fresh list: only what appears there and is not protected enters the selection.
 * @param {Map<string, EntryRecord>} state fresh list (name → entry)
 * @param {unknown[]} ids chosen names from the browser
 * @returns {{ target: EntryRecord[], skipped: { id: string, reason: string }[] }}
 */
function selectionCheck(state, ids) {
  /** @type {EntryRecord[]} */
  const target = [];
  /** @type {{ id: string, reason: string }[]} */
  const skipped = [];
  for (const id of new Set(ids.map(String))) {
    const e = state.get(id);
    if (!e) skipped.push({ id: cutText(id, MAX_NAME_DISPLAY), reason: 'nicht in der Liste (schon weg oder nicht erlaubt)' });
    else if (e.protected) skipped.push({ id, reason: e.protected });
    else target.push(e);
  }
  return { target, skipped };
}
/**
 * Log entry for a deletion.
 * @param {(level: string, area: string, text: string, user?: string|null) => void} logEvent log
 * @param {{ kind: KindWord, names: string[], bytes: number, withLink: number, who: string|null }} was What was deleted
 * @returns {void}
 */
function log(logEvent, { kind, names, bytes, withLink, who }) {
  const rest = names.length > MAX_NAMES_LOG ? ` … und ${names.length - MAX_NAMES_LOG} weitere` : '';
  const withValue = withLink ? `, davon ${withLink} mit Verknüpfung (Druck/Projekt/Warteschlange)` : '';
  const text = `${names.length} Datei(en), ${germanDecimal((bytes / MB).toFixed(1))} MB aus „${kind.label}“ gelöscht${withValue}`;
  logEvent('warn', 'Aufräumen', `${text}: ${names.slice(0, MAX_NAMES_LOG).join(', ')}${rest}`, who);
}

/**
 * Tidy up data with selection: lists per kind and targeted deletion.
 * @param {{ db: import('./types.js').Db, DIRS: Record<string, string>, logEvent: (level: string, area: string, text: string, user?: string|null) => void,
 *   deleted?: () => void }} deps DIRS = folder per area (the same object as in createStorage); deleted = called after deleting (recount sizes)
 * @returns {{ kinds: KindWord[], list: (kind: string) => Promise<{ kind: string, label: string, entries: EntryRecord[], count: number, bytes: number }>,
 *   remove: (kind: string, ids: unknown, options: { withLinked?: boolean, who?: string|null }) => Promise<Record<string, any>> }}
 */
export function createCleanup({ db, DIRS, logEvent, deleted = () => {} }) {
  /**
   * List of one kind with size, age and links, oldest first.
   * @param {string} key kind
   * @returns {Promise<{ kind: string, label: string, entries: EntryRecord[], count: number, bytes: number }>}
   */
  async function list(key) {
    const kind = kindFrom(key);
    const files = await filesRead(DIRS[kind.dir], kind.matches);
    const linked = await links(db, DIRS, kind);
    const locked = kind.key === 'backups' ? backupsProtected(files) : new Set();
    /**
     * Reason why a file must not be deleted (null = may be deleted).
     * @param {string} n file name
     * @returns {string|null}
     */
    const reason = (n) => (!locked.has(n) ? null : IN_USE.has(n) ? 'wird gerade benutzt' : 'die neueste Sicherung bleibt immer');
    const entries = files.sort((a, b) => a.mtime - b.mtime)
      .map((f) => ({ id: f.name, size: f.size, mtime: f.mtime, ...linked(f.name), protected: reason(f.name) }));
    return { kind: kind.key, label: kind.label, entries, count: entries.length, bytes: entries.reduce((s, e) => s + e.size, 0) };
  }
  /**
   * Delete chosen files. Only what appears in the freshly read list and is not protected gets deleted. If something is attached
   * to a print, project or queue and the confirmation prompt did not explicitly confirm it, nothing happens: answer
   * { confirm_needed: true, linked }.
   * @param {string} key kind
   * @param {unknown} ids File names from the list (array)
   * @param {{ withLinked?: boolean, who?: string|null }} options withLinked = prompt confirmed; who = account for the log
   * @returns {Promise<Record<string, any>>} { deleted, bytes, skipped } or { confirm_needed, linked, skipped }
   */
  async function remove(key, ids, { withLinked = false, who = null } = {}) {
    const kind = kindFrom(key);
    if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'Keine Dateien gewählt');
    if (ids.length > MAX_IDS) throw new HttpError(400, `Höchstens ${MAX_IDS} Dateien auf einmal`);
    const { target, skipped } = selectionCheck(new Map((await list(kind.key)).entries.map((e) => [e.id, e])), ids);
    const linked = target.filter((e) => e.attached_to.length).map((e) => ({ id: e.id, attached_to: e.attached_to }));
    if (linked.length && !withLinked) return { confirm_needed: true, linked, skipped };
    const way = [];
    for (const e of target) {
      try { await fs.promises.unlink(path.join(DIRS[kind.dir], e.id)); } catch (err) { skipped.push({ id: e.id, reason: `nicht gelöscht: ${errorText(err)}` }); continue; }
      referenceClear(db, kind, e.id);
      way.push(e);
    }
    const bytes = way.reduce((s, e) => s + e.size, 0);
    if (way.length) {
      deleted();
      log(logEvent, { kind, names: way.map((e) => e.id), bytes, withLink: way.filter((e) => e.attached_to.length).length, who });
    }
    return { deleted: way.length, bytes, skipped };
  }
  return { kinds: KINDS, list, remove };
}
