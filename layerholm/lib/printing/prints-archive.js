// Print archive: keep every printed file once (copy from the share), grouped by model, with paging.
// Entry point: createPrintArchive (queueArchive, archiveList, archivePage, isSliced, designKey), core part, created in lib/core/core.js (PARTS).
// Needs storage (storage, archive marker) from the core; archiveRestore (lib/printing/prints-list.js) puts the file back into the share.
import fs from 'node:fs';
import path from 'node:path';
import { zipHasEntry } from '../util/zip3mf.js';
import { pageParams, pageOf, queryMatcher } from '../http/routes-helper.js';
import { errorText } from '../util/util.js';
import { serveArchiveDownload, archiveFile as archivedDownload } from './prints-archive-download.js';
import { openOutcomeSql } from '../db/open-print.js';

/** @typedef {import('../core/core.js').Core} Core */

/**
 * One model of the print archive as the server sends it.
 * @typedef {{ key: string, name: string, count: number, ok: number, unrated: number, marked: number, last: string, first: string, avg_g: number|null, avg_cost: number|null,
 *   avg_s: number|null, thumb_id: number|null, file: string|null, sliced: boolean, projects: string[], last_id: number }} ArchiveRow
 */
/**
 * What createPrintArchive registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CorePrintArchive
 * @property {string} ARCHIVE_DIR Folder of the print archive (<DATA_DIR>/archiv)
 * @property {(name: string, after?: (() => void) | null) => Promise<void>} queueArchive Queue an archive copy (one after another, never two at once); after runs afterwards.
 * @property {Map<any, any>} slicedCache
 * @property {(name: string) => boolean} isSliced Is the archived file printable?
 * @property {(full: string) => boolean} slicedPath Is the file printable (G-code plates or move commands)? Result cached per size and modification time.
 * @property {(n: any) => string} designKey
 * @property {() => ArchiveRow[]} archiveList Print archive: prints grouped by model (comparison name), with counts and the archived file.
 * @property {(res: import('node:http').ServerResponse, url: URL) => true} archiveDownload GET archive/download?id=<print ID> (lib/printing/prints-archive-download.js)
 * @property {(url: URL) => ArchiveRow[] | { items: ArchiveRow[], total: number, offset: number, limit: number }} archivePage GET archive: without ?limit all
 *   models (for older UIs and scripts); with ?limit one page, searched (q: name, project) and sorted
 * @property {(id: number) => { full: string, name: string }} archivedFile The archived file of a print (404 without one)
 */

/**
 * Is the file in the archive? A name that safeName rejects (hidden, wrong extension, on Linux also with a backslash) counts as not present
 * and does not abort the list.
 * @param {string} folder Archive folder
 * @param {(n: any) => string} safeName File name without path (throws on invalid input)
 * @param {string} f File name from the database
 * @returns {boolean}
 */
function imArchive(folder, safeName, f) {
  let name;
  try { name = safeName(f); } catch (e) { if (e instanceof Error && 'status' in e) return false; throw e; }
  return fs.existsSync(path.join(folder, name));
}

/**
 * Print archive group without file details (those live on disk, not in the database; see withFile).
 * @typedef {{ key: string, name: string, count: number, ok: number, unrated: number, marked: number, last: string, first: string, avg_g: number|null,
 *   avg_cost: number|null, avg_s: number|null, thumb_id: number|null, projects: string[], last_id: number, files: string[] }} ArchiveGroup
 */
/** All prints with their project, newest first. */
const ARCHIVE_SQL = `SELECT p.id, p.name, p.date, p.success, p.mark, ${openOutcomeSql('p')} AS unrated, p.flawed, p.grams, p.cost_total, p.duration_s, p.thumb,
      p.file_name, p.printer_id, pj.name AS project
  FROM prints p LEFT JOIN projects pj ON pj.id = p.project_id ORDER BY p.date DESC, p.id DESC`;

/**
 * Group prints freshly from the database by model (comparison name), newest group first.
 * @param {Core['db']} db Database
 * @param {(x: number) => number} round2 round to 2 decimals
 * @param {(n: any) => string} designKey Comparison name
 * @returns {ArchiveGroup[]}
 */
function archiveGroupsCompute(db, round2, designKey) {
  const rows = db.prepare(ARCHIVE_SQL).all();
  const groups = new Map();
  for (const p of rows) {
    const k = designKey(p.file_name || p.name) || `#${p.id}`;
    const g = groups.get(k) || { key: k, name: p.name, prints: [], files: new Set(), thumb_id: null };
    g.prints.push(p);
    if (!g.thumb_id && p.thumb) g.thumb_id = p.id;
    if (p.file_name) g.files.add(String(p.file_name)); // order = newest print first (like the earlier search by file)
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => {
    const prints = /** @type {any[]} */ (g.prints), ok = prints.filter((p) => p.success && !p.mark);
    /**
     * Average of a column over the successful prints (null without prints).
     * @param {string} f Column
     * @returns {number|null}
     */
    const avg = (f) => (ok.length ? round2(ok.reduce((s, p) => s + (p[f] || 0), 0) / ok.length) : null);
    return { key: g.key, name: g.name, count: g.prints.length, ok: ok.filter((p) => !p.unrated).length, unrated: prints.filter((p) => p.unrated).length,
      marked: prints.filter((p) => p.mark && !p.unrated).length, last: g.prints[0].date, first: g.prints[g.prints.length - 1].date,
      avg_g: avg('grams'), avg_cost: avg('cost_total'), avg_s: avg('duration_s'), thumb_id: g.thumb_id,
      projects: [...new Set(prints.map((p) => p.project).filter(Boolean))], last_id: g.prints[0].id, files: [...g.files] };
  });
}

// Cache of the grouping: when paging, the UI asks page by page, and each page used to regroup
// all prints (noticeable with 4000 prints). The key is the state of the whole database, not a list
// of places that would have to invalidate it, so no forgotten write path can show a stale state:
//   - total_changes() counts every change on THIS connection (INSERT/UPDATE/DELETE in any table, also via triggers,
//     foreign key actions and restoring a backup), so also prints and projects,
//   - PRAGMA data_version changes when ANOTHER connection commits something (e.g. a tool or a
//     test writing directly into the file); it stays the same for the own connection, hence both together.
// Any change anywhere invalidates the cache (better to recompute once too often, it only costs the old computing time); inside a
// running transaction nothing is cached, because a ROLLBACK does not count total_changes back (like the
// settings cache in lib/core/settings.js). A plain time-based cache would be simpler, but would show the old state shortly after
// a change. Whether the file is in the archive and printable is not in the database: withFile
// checks that freshly on every call, when paging only for the groups of the page.
/**
 * Grouping with cache (valid as long as nothing in the database has changed).
 * @param {Core['db']} db Database
 * @param {Core['transaction']} transaction Transaction helper (active() = one is running)
 * @param {(x: number) => number} round2 round to 2 decimals
 * @param {(n: any) => string} designKey Comparison name
 * @returns {() => ArchiveGroup[]} Groups, do not modify (they belong to the cache)
 */
function archiveGroupsStorage(db, transaction, round2, designKey) {
  const qChanges = db.prepare('SELECT total_changes() AS n');
  const qDataVersion = db.prepare('PRAGMA data_version');
  /** @type {{ state: string, groups: ArchiveGroup[] } | null} */
  let storage = null;
  /** Is a transaction running? @returns {boolean} */
  const inTx = () => (transaction && transaction.active ? transaction.active() : !!db.isTransaction);
  return () => {
    const state = `${qChanges.get()?.n}|${qDataVersion.get()?.data_version}`; // both queries always return exactly one row
    if (storage && storage.state === state && !inTx()) return storage.groups;
    const groups = archiveGroupsCompute(db, round2, designKey);
    storage = inTx() ? null : { state, groups };
    return groups;
  };
}

/**
 * Print archive list: slice detection per file, groups per design and the archive list.
 * Provides: slicedCache, isSliced, slicedPath, designKey, archiveGroups, withFile, archiveList.
 * @param {{ ARCHIVE_DIR: any, db: Core['db'], transaction: Core['transaction'], round2: Core['round2'], safeName: Core['safeName'] }} deps What is needed from the main part
 */
function createArchiveList(deps) {
  const { ARCHIVE_DIR, db, transaction, round2, safeName } = deps;
  // Is the archived file really printable? 3MF with G-code plates, .bgcode, or .gcode with move commands
  // (the copy from the Klipper/OctoPrint/PrusaLink printer contains only the comment lines and is not printable).
  const slicedCache = new Map();
  /**
   * Is the archived file printable?
   * @param {string} name File name in the archive
   * @returns {boolean}
   */
  const isSliced = (name) => slicedPath(path.join(ARCHIVE_DIR, path.basename(String(name || ''))));
  /**
   * Is the file printable (G-code plates or move commands)? Result cached per size and modification time.
   * @param {string} full full path
   * @returns {boolean}
   */
  function slicedPath(full) {
    let st; try { st = fs.statSync(full); } catch { return false; } // file gone: not printable
    const k = `${st.size}|${st.mtimeMs}`, c = slicedCache.get(full);
    if (c && c.k === k) return c.v;
    let v = false;
    try {
      if (/\.bgcode$/i.test(full)) v = true;
      else if (/\.gcode$/i.test(full)) {
        const fd = fs.openSync(full, 'r'), buf = Buffer.alloc(Math.min(st.size, 16 * 1024 * 1024));
        fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
        v = /^[^\S\n]*G[0-3][ \t]/m.test(buf.toString('latin1'));
      } else if (/\.3mf$/i.test(full)) v = zipHasEntry(fs.readFileSync(full), (n) => /^Metadata\/plate_\d+\.gcode$/i.test(n));
    } catch { v = false; } // unreadable = not printable
    slicedCache.set(full, { k, v });
    return v;
  }
  // same file printed several times: "Holder (1).gcode.3mf" = "Holder.gcode.3mf"
  // Comparison name of a file/job: extensions and counters "(2)" removed everywhere; Bambu Studio turns
  // "Part.gcode.3mf" on the second open into e.g. the job "Part.gcode(2)" or the file "Part.gcode(2).gcode.3mf"
  /**
   * Key of a model from file or job name (without extension, plate, copy suffixes).
   * @param {any} n File or job name
   * @returns {string}
   */
  const designKey = (n) => {
    let s = String(n || '').toLowerCase().trim(), prev;
    do { prev = s; s = s.replace(/(?<!\s)\s*\(\d+\)$/, '').replace(/\.(gcode|3mf|bgcode)$/, '').trim(); } while (s !== prev);
    return s.replace(/[^a-z0-9äöüß]+/g, ' ').trim();
  };
  const archiveGroups = archiveGroupsStorage(db, transaction, round2, designKey);
  /**
   * Group for the response: archived file (that of the newest print that is in the archive) and whether it is printable, each
   * time fresh from disk. New object, the cache stays untouched.
   * @param {ArchiveGroup} g
   * @returns {ArchiveRow}
   */
  function withFile(g) {
    const file = g.files.find((f) => imArchive(ARCHIVE_DIR, safeName, f)) || null;
    return { key: g.key, name: g.name, count: g.count, ok: g.ok, unrated: g.unrated, marked: g.marked, last: g.last, first: g.first,
      avg_g: g.avg_g, avg_cost: g.avg_cost, avg_s: g.avg_s,
      thumb_id: g.thumb_id, file, sliced: !!(file && isSliced(file)), projects: [...g.projects], last_id: g.last_id };
  }
  /**
   * Print archive: prints grouped by model (comparison name), with counts and the archived file.
   * @returns {ArchiveRow[]}
   */
  function archiveList() {
    return archiveGroups().map(withFile);
  }

  return { slicedCache, isSliced, slicedPath, designKey, archiveGroups, withFile, archiveList };
}

/**
 * Print archive: keep every printed file once (copy from the share), grouped by model, with paging.
 * At startup, files that were already printed are taken over from the share retroactively.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintArchive(core) {
  const { DATA_DIR, PRINTFILES_DIR, db, round2, storage, safeName, transaction, HttpError } = core;
  // ---------- Print archive: keep every printed file once, grouped by model ----------
  const ARCHIVE_DIR = path.join(DATA_DIR, 'archive');
  const ARCHIVE_START_DELAY_MS = 15000; // take over at startup only once the server already answers
  /**
   * File details or null if the file is missing.
   * @param {string} p Path
   * @returns {Promise<fs.Stats|null>} null = file missing
   */
  const statOrNull = (p) => fs.promises.stat(p).catch(() => null); // missing file: null
  /**
   * Copy a print file into the archive once (for reprinting); errors only go to the log. Asynchronous and via
   * queueArchive only one copy at a time, so a large file on a share does not block the server.
   * @param {string} name File in the share
   * @returns {Promise<void>}
   */
  async function archiveFile(name) {
    try {
      const src = path.join(PRINTFILES_DIR, safeName(name));
      const dst = path.join(ARCHIVE_DIR, safeName(name));
      const srcStat = await statOrNull(src);
      if (!srcStat) return;
      const size = srcStat.size, dstStat = await statOrNull(dst);
      // already archived: only note it if it is really the same file (same size); timestamp stays
      if (dstStat && dstStat.size === size) storage.markArchived(path.basename(src), size, false);
      if (dstStat) return;
      if (!storage.canWrite(size)) { console.log('Archiv: Speicher fast voll, Datei nicht archiviert:', name); return; }
      await fs.promises.mkdir(ARCHIVE_DIR, { recursive: true });
      // first under an intermediate name, then rename: a crash in the middle of copying leaves no half file under the
      // real name (which would otherwise count as "already archived" forever)
      await fs.promises.copyFile(src, `${dst}.part`);
      await fs.promises.rename(`${dst}.part`, dst);
      storage.markArchived(path.basename(src), size, true); // 30 days later it may leave the share (lib/db/storage.js)
    } catch (e) { console.error('Archiv:', errorText(e)); }
  }
  /** @type {Promise<void>} End of the most recently queued archive copy */
  let archiveQueue = Promise.resolve();
  /**
   * Queue an archive copy (one after another, never two at once).
   * @param {string} name File in the share
   * @param {(() => void)|null} [after] run afterwards (e.g. delete the file from the share)
   * @returns {Promise<void>} done (never fails; errors go to the log)
   */
  function queueArchive(name, after = null) {
    archiveQueue = archiveQueue.then(() => archiveFile(name)).then(() => { if (after) after(); })
      .catch((e) => console.error('Archiv:', errorText(e)));
    return archiveQueue;
  }
  /**
   * At startup: take files that were already printed and still sit in the share into the archive. Only the
   * intersection of a folder listing and the prints, instead of looking up every print of all years one by one.
   * @returns {Promise<void>}
   */
  async function archivePrintedFiles() {
    let inShare;
    try { inShare = new Set(await fs.promises.readdir(PRINTFILES_DIR)); } catch { return; } // share missing (yet), nothing to take over
    const printed = db.prepare('SELECT DISTINCT file_name FROM prints WHERE file_name IS NOT NULL').all().map((r) => String(r.file_name));
    for (const name of printed.filter((n) => inShare.has(path.basename(n)))) await queueArchive(name);
  }
  const { slicedCache, isSliced, slicedPath, designKey, archiveGroups, withFile, archiveList } = createArchiveList({ ARCHIVE_DIR, db, transaction, round2, safeName });
  /** Sort orders of the print archive; "last printed" is the order of archiveList */
  const ARCHIVE_SORTS = {
    /** @param {{ count: number }} a @param {{ count: number }} b @returns {number} */
    count: (a, b) => b.count - a.count,
    /** @param {{ name: string }} a @param {{ name: string }} b @returns {number} */
    name: (a, b) => String(a.name).localeCompare(String(b.name), 'de'),
  };
  /**
   * GET archive: without ?limit all models (for older UIs and scripts); with ?limit one page, searched (q: name, project) and sorted
   * (sort = last|count|name). The server has to group over all prints anyway, only the page goes to the browser.
   * @param {URL} url
   * @returns {ReturnType<typeof archiveList> | { items: ReturnType<typeof archiveList>, total: number, offset: number, limit: number }}
   */
  function archivePage(url) {
    const page = pageParams(url.searchParams);
    if (!page) return archiveList();
    const match = queryMatcher(page.q);
    const list = archiveGroups().filter((g) => match(g.name, g.projects)); // filter returns a new list, sort does not change the cache
    const sortKey = String(url.searchParams.get('sort') || '');
    const pageItems = pageOf(Object.hasOwn(ARCHIVE_SORTS, sortKey) ? list.sort(ARCHIVE_SORTS[sortKey]) : list, page);
    return { ...pageItems, items: pageItems.items.map(withFile) };
  }
  const downloadParts = { db, designKey, archiveGroups, withFile, ARCHIVE_DIR, safeName, slicedPath, HttpError };
  /** GET archive/download (lib/printing/prints-archive-download.js). @type {CorePrintArchive['archiveDownload']} */
  const archiveDownload = (res, url) => serveArchiveDownload(res, url, downloadParts);
  /** The archived file of a print, the same one the download gives (lib/printing/layer-preview.js). @type {CorePrintArchive['archivedFile']} */
  const archivedFile = (id) => archivedDownload(id, downloadParts);
  // at startup (after 15 s): take files that were already printed from the share into the archive
  setTimeout(() => { archivePrintedFiles().catch((e) => console.error('Archiv:', errorText(e))); }, ARCHIVE_START_DELAY_MS).unref();
  const parts = { ARCHIVE_DIR, queueArchive, slicedCache, isSliced, slicedPath, designKey, archiveList, archivePage, archiveDownload, archivedFile };
  Object.assign(core, /** @satisfies {CorePrintArchive} */ (parts));
}
