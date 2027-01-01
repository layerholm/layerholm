// Core: print files in the share and suggestions of matching spools/hotends (see lib/core/core.js).
// Core parts createPrintFiles and createPrintFileRoutes (/api/printfiles/...).
import { rankSpools, pickSpools, otherColor, elsewhere, unitPrinters, byRemaining } from './spool-pick.js';
import { spoolHex } from '../inventory/color-names.js';
import { plateOfJob } from './tray-usage.js';
import { windowsFileName } from '../util/file-name.js';
import fs from 'node:fs';
import path from 'node:path';
import { parse3mf } from '../util/zip3mf.js';
import { parseGcode, gcodeEnds } from './gcode-meta.js';
import { colorDistanceHex, COLOR_SAME_SPOOL_GAP, COLOR_SIMILAR_DISTANCE } from '../inventory/color-rules.js';
import { MS_PER_DAY } from '../util/time-units.js';
import { hotendSuggestion } from '../printers/hotend-slot.js';
import { requestInFile } from '../http/routes-helper.js';
import { mustExist } from '../http/http-error.js';
import { onShelf, yieldToEventLoop } from '../util/util.js';
import { readScope } from '../util/read-scope.js';
import { brandOfKind } from '../util/material-name.js';
import { plainError } from '../util/plain-error.js';
import { activePrinters } from '../printers/empty-record.js';

// Suggestions: spools with this many points count as a certain match; at most this many candidates per filament
const SUGGEST_BEST_MIN_SCORE = 6;
const SUGGEST_MAX_CANDIDATES = 8;

/** largest print file that can be uploaded to the share (bytes) */
const PRINT_FILE_MAX_BYTES = 400 * 1024 * 1024;

/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/core.js').FileContent} FileContent */

/**
 * What the print files part adds to the core (for the sections see the core in lib/core/core.js).
 * @typedef {object} CorePrintFiles
 * @property {(n: any) => string} safeName Check a file name without path (.3mf/.gcode, not hidden), otherwise error 400.
 * @property {(n: string) => boolean} isGcode
 * @property {(full: string, name: string) => FileContent} parseAt Read a print file by its path (not cached).
 * @property {(name: string) => FileContent} parseFile Read a print file of the share (plates, filaments); result cached per name, modification time and size.
 * @property {() => Promise<{ name: string; size: number; mtime: string; error: string | null; booked: { print_id: number; name: string; date: string; } | null; old: boolean;
 *   plates: object[]; }[]>} listFiles Print files of the share (without those of open printer jobs), newest first.
 * @property {(req: AppRequest, url: URL) => Promise<{ name: string; }>} uploadFile Upload a print file to the share (same name: "Datei (1).gcode.3mf");
 *   at most 400 MB.
 * @property {(name: string) => { ok: boolean; }} deleteFile Delete a print file from the share.
 * @property {(plate: { filaments: object[]; }, printerId?: number | null, reported?: Set<number>, byName?: boolean) => object} suggestFor Suggestions: which spools,
 *   hotends and which plate fit the filaments of the file?
 */
/** Folders that were younger when listed may have changed again within the same time step (resolution of the folder time) */
const TIMESTAMP_UNSAFE_MS = 2500;

/**
 * Is the folder time unreliable as a "folder unchanged" marker? Measured (Windows, NTFS): in 17% of cases it stays the same after a
 * second file created right away. As with git ("racy"): if the folder was at most 2.5 s old when listed, list again.
 * @param {number} folderTime modification time of the folder (ms)
 * @param {number} listedUm time at which the list was cached (ms)
 * @returns {boolean}
 */
export const timestampUnsafe = (folderTime, listedUm) => listedUm - folderTime <= TIMESTAMP_UNSAFE_MS;

/**
 * The share is a network folder that users can reach: a removed or renamed folder comes back instead of failing every page that lists it.
 * @param {string} dir
 * @returns {void}
 */
function folderEnsure(dir) { fs.mkdirSync(dir, { recursive: true }); }
/** Suffix of a half upload of Layerholm; other programs write their own .part files into the share (p14c low 7) */
const OWN_PART = '.layerholm.part';
/**
 * At start: remove the half uploads a crash or power loss left behind. Only at start, then no upload is running yet.
 * @param {string} dir the print folder of the share
 * @returns {void}
 */
function halfUploadsRemove(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith(OWN_PART)); } catch { return; /* no folder yet, nothing left behind */ }
  for (const name of names) fs.rmSync(path.join(dir, name), { force: true });
  if (names.length) console.log(`Druckordner: ${names.length} abgebrochene(r) Upload(s) entfernt`);
}
/** Upload targets (lower case) that a running upload already owns; its file does not exist yet. @type {Set<string>} */
const uploading = new Set();
/**
 * First path for an upload that neither a file nor a running upload owns: "name (1).gcode.3mf" and so on.
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function freeUploadPath(dir, name) {
  let full = path.join(dir, name);
  for (let i = 1; fs.existsSync(full) || uploading.has(full.toLowerCase()); i++) full = path.join(dir, name.replace(/(\.gcode)?\.3mf$|\.gcode$/i, ` (${i})$&`));
  return full;
}
/**
 * Write an upload through its .part file. The name is claimed before the first await: two uploads of the same name must not share one .part file.
 * @param {string} full target path, from freeUploadPath without an await in between
 * @param {(tmp: string) => Promise<unknown>} write
 * @returns {Promise<void>}
 */
async function claimedWrite(full, write) {
  const claim = full.toLowerCase(), tmp = full + OWN_PART;
  uploading.add(claim);
  try {
    await write(tmp);
    fs.renameSync(tmp, full);
  } finally { uploading.delete(claim); }
}

/** The function, asked once per value. @param {(v: any) => any} ask @returns {(v: any) => any} */
function askedOnce(ask) {
  const known = new Map();
  return (v) => {
    if (!known.has(v)) known.set(v, ask(v));
    return known.get(v);
  };
}

/**
 * The helpers of the suggestion for one request: each value is read or computed once.
 * @param {any} core norm, effRemaining, spoolLabel, mainPrinterId, featOn and the two ratings of createPrintFiles
 * @param {import('../util/read-scope.js').ReadScope} reads
 * @returns {any}
 */
function suggestHelpers(core, reads) {
  const { norm, effRemaining, spoolLabel, mainPrinterId, featOn, profileColorWord, spoolScore } = core;
  /** The main printer, asked once. @returns {number|null} */
  const main = () => reads.once('main printer', mainPrinterId);
  return { db: reads, norm: reads.once('norm', () => askedOnce(norm)), effRemaining, spoolLabel, mainPrinterId: main, profileColorWord, spoolScore,
    lentOn: reads.once('lent', () => featOn('lent')) };
}

/** Everything the score of a spool depends on: spools that agree here get the same points. @param {any} s spool @returns {string} */
const scoreKey = (s) => JSON.stringify([s.manufacturer, s.material, s.color, s.color_hex, s.by_name, s.ams_unit_id, s.status === 'opened']);

/**
 * The spools a filament is compared with, the one with the least left first (rankSpools keeps that order on a tie).
 * @param {any} h helpers of createPrintFiles
 * @param {Set<number>} reported spools the printer says it prints from
 * @param {boolean} byName a spool without colour code is compared by the colour of its name
 * @returns {{ rows: any[], shelf: { spool: any, remaining: number|null, key: string }[] }} rows as stored, shelf prepared for the rating
 */
function shelfRead(h, reported, byName) {
  const here = onShelf(h.lentOn); // a lent spool is only proposed when the printer itself names it
  const rows = /** @type {any[]} */ (h.db.prepare("SELECT * FROM spools WHERE status <> 'empty'").all()).filter((s) => here(s) || reported.has(s.id));
  const spools = byName ? rows.map((s) => ({ ...s, color_hex: spoolHex(s), by_name: !s.color_hex })) : rows;
  const shelf = spools.map((s) => ({ spool: s, remaining: h.effRemaining(s), key: scoreKey(s) }));
  return { rows, shelf: shelf.sort(byRemaining) };
}

/**
 * The spools that match a filament of the file.
 * @param {any} h helpers of createPrintFiles
 * @param {any} f filament from the file
 * @param {{ shelf: { spool: any, remaining: number|null, key: string }[], printerId: number|null, unitPrinter: Map<number, number> }} at shelf from shelfRead,
 *   printing printer, AMS unit -> printer
 * @returns {{ rated: import('./spool-pick.js').Rated[], want: { color?: string|null, word: string } }}
 */
function filamentRating(h, f, { shelf, printerId, unitPrinter }) {
  const want = { f, vend: h.norm(f.vendor), type: h.norm(f.type), cw: h.profileColorWord(f), norm: h.norm,
    distance: askedOnce((hex) => colorDistanceHex(hex, f.color)) };
  /** In a slot of the printing printer (any printer if none is named)? @param {any} s */
  const inSlot = (s) => !!s.ams_unit_id && (!printerId || (unitPrinter.get(s.ams_unit_id) ?? printerId) === printerId);
  const scores = new Map(), rated = [];
  for (const { spool: s, remaining, key } of shelf) {
    let score = scores.get(key);
    if (score === undefined) scores.set(key, score = h.spoolScore(s, want, printerId, unitPrinter));
    if (score > 0) rated.push({ spool: s, score, remaining, slot: inSlot(s), away: elsewhere(s, printerId, unitPrinter) });
  }
  return { rated, want: { color: f.color, word: want.cw } };
}
/** Candidate as the app shows it. @param {any} h @param {import('./spool-pick.js').Rated} c @param {boolean} other another colour */
const candidate = (h, { spool: s, score, remaining, away }, other) => ({ spool_id: s.id, label: h.spoolLabel(s), location: s.location, color_hex: s.color_hex,
  color: s.color, remaining_g: remaining, in_ams: !!s.ams_unit_id && !away, away, score, other_color: other });
/** The candidates shown: spools of another colour behind all others, so that they never crowd out one that fits. @param {any} h @param {any} rating */
function candidates(h, { ranked, want }) {
  const list = ranked.map((/** @type {any} */ c) => candidate(h, c, otherColor(c.spool, want)));
  return list.sort((/** @type {any} */ a, /** @type {any} */ b) => Number(a.other_color) - Number(b.other_color)).slice(0, SUGGEST_MAX_CANDIDATES);
}
/**
 * Matching spools per filament of the plate, best first, and the suggestion (lib/printing/spool-pick.js). Stock and ratings are kept in the
 * scope h.db: filaments of the same maker, material and colour are rated once, also across the plates of one request.
 * @param {any} h helpers of createPrintFiles, h.db is a read scope
 * @param {any[]} filaments filaments from the file
 * @param {number|null} printerId printing printer
 * @param {Set<number>} reported spools the printer says it prints from
 * @param {boolean} byName a spool without colour code is compared by the colour of its name (not for automatic bookings)
 * @returns {any[]} filaments with candidates, best (spool ID or null), guess and, without a suggestion, the spools that lack a colour code
 */
function filamentSuggestions(h, filaments, printerId, reported, byName) {
  const of = JSON.stringify([byName, [...reported]]);
  const { rows, shelf } = h.db.once(`shelf ${of}`, () => shelfRead(h, reported, byName));
  const mainP = printerId ? h.mainPrinterId() : null;
  const unitPrinter = printerId ? h.db.once(`units ${mainP}`, () => unitPrinters(h.db, mainP)) : new Map();
  const plate = filaments.map((f) => h.db.once(`rating ${of} ${printerId} ${JSON.stringify([f.vendor, f.type, f.color, h.profileColorWord(f)])}`, () => {
    const { rated, want } = filamentRating(h, f, { shelf, printerId, unitPrinter });
    return { ranked: rankSpools(rated, want, reported, SUGGEST_BEST_MIN_SCORE), want };
  }));
  /** The spool in the slot chosen when sending counts whatever its colour, unless its material does not fit at all. */
  const chosen = (/** @type {any} */ f, /** @type {number} */ i) => (plate[i].ranked.some((/** @type {any} */ c) => c.spool.id === f.chosen)
    ? { best: f.chosen, guess: false } : {});
  const picks = pickSpools(plate, reported, SUGGEST_BEST_MIN_SCORE).map((pick, i) => ({ ...pick, ...chosen(filaments[i], i) }));
  return filaments.map((f, i) => ({ ...f, candidates: candidates(h, plate[i]), ...picks[i],
    ...(byName && !picks[i].best ? { no_code: h.db.once(`nocode ${of} ${f.type}`, () => withoutCode(h, rows, f.type)) } : {}) }));
}
/** Spools of this material that cannot be compared by colour: neither code nor known name. @param {any} h @param {any[]} rows @param {string} type */
const withoutCode = (h, rows, type) => rows.filter((s) => !spoolHex(s) && (h.norm(s.material).startsWith(h.norm(type)) || brandOfKind(s.material, type)))
  .map((s) => h.spoolLabel(s));

/**
 * The plate that sits in this printer; otherwise one without a printer assignment, otherwise any default plate.
 * @param {import('../core/types.js').Db} db
 * @param {number|null} printerId
 * @returns {number|null}
 */
function defaultPlateId(db, printerId) {
  const plate = db.prepare(`SELECT id FROM plates WHERE is_default = 1 AND retired = 0 AND (printer_id = ? OR printer_id IS NULL) ORDER BY (printer_id IS
    NULL), id LIMIT 1`).get(printerId) || (activePrinters(db).length < 2 && db.prepare('SELECT id FROM plates WHERE is_default = 1 AND retired = 0 ORDER BY id LIMIT 1').get());
  return plate ? plate.id : null;
}
/**
 * Print files in the share (prints folder): read (3MF, G-code), list, upload, delete, and
 * suggest matching spools and hotends for each file.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintFiles(core) {
  const { HttpError, PRINTFILES_DIR, db, storage, norm, effRemaining, spoolLabel } = core;
  // parts that are created later: looked up at call time (runtimes is a value: call without arguments)
  const { mainPrinterId, printerConfig, featOn, runtimes: getRuntimes } = core.late;

  halfUploadsRemove(PRINTFILES_DIR); // ---------- Print files (share) ----------
  const parseCache = new Map();
  /** Check a file name without path (.3mf/.gcode, not hidden), otherwise error 400. @type {(n: any) => string} */
  const safeName = (n) => {
    const b = path.basename(String(n || ''));
    if (!b || b.startsWith('.') || !/\.(3mf|gcode)$/i.test(b)) throw new HttpError(400, 'Ungültiger Dateiname');
    return b;
  };
  // .gcode = slim file from printers of other makers (only the slicer comments, see gcode-meta.js)
  /** Is the file plain G-code (not 3MF)? @type {(n: string) => boolean} */
  const isGcode = (n) => /\.gcode$/i.test(n) && !/\.3mf$/i.test(n);
  /**
   * Read a print file of the share (plates, filaments); result cached per name, modification time and size.
   * @param {string} name file name in the share
   * @returns {FileContent}
   */
  function parseFile(name) {
    const full = path.join(PRINTFILES_DIR, safeName(name));
    if (!fs.existsSync(full)) throw new HttpError(404, 'Datei nicht gefunden');
    const st = fs.statSync(full);
    const key = `${name}|${st.mtimeMs}|${st.size}`;
    if (parseCache.has(key)) { const hit = parseCache.get(key); parseCache.delete(key); parseCache.set(key, hit); return hit; } // least recently used goes to the back
    const res = readPrintFile(full, name);
    // at most 300 entries (oldest drop out), otherwise the list grows with every changed/deleted file
    for (const k of parseCache.keys()) { if (parseCache.size < 300) break; parseCache.delete(k); }
    parseCache.set(key, res);
    return res;
  }
  /**
   * Read a print file completely and evaluate it (without cache).
   * @param {string} full full path
   * @param {string} name file name (decides between G-code and 3MF)
   * @returns {FileContent}
   */
  function readPrintFile(full, name) {
    try { return parseBuffer(fs.readFileSync(full), name); } catch (e) { return { plates: [], error: plainError(e.message) }; }
  }
  /**
   * Evaluate the read file content (G-code as text, otherwise 3MF).
   * @param {Buffer} buf content
   * @param {string} name file name
   * @returns {FileContent}
   */
  function parseBuffer(buf, name) {
    try {
      return { ...(isGcode(name) ? parseGcode(gcodeEnds(buf).toString('utf8'), name) : parse3mf(buf, name)), error: null };
    } catch (e) { return { plates: [], error: plainError(e.message) }; } // broken file: the error is shown in the list at the file
  }
  /**
   * Like readPrintFile, but read the file asynchronously (for the share list, which often has thousands of files).
   * @param {string} full full path
   * @param {string} name file name
   * @returns {Promise<FileContent>}
   */
  async function readPrintFileAsync(full, name) {
    try { return parseBuffer(await fs.promises.readFile(full), name); } catch (e) { return { plates: [], error: plainError(e.message) }; }
  }
  // Plate overview per file for the share list (the page polls every 20 s): remember only these small details,
  // not the whole file content, so very many files fit and no 3MF is re-read on every request.
  const FILE_SUMMARY_MAX = 5000;
  /**    * @type {Map<string, { error: string|null, plates: object[] }>} key name|modification time|size */
  const fileSummaryCache = new Map();
  /**
   * Small plate overview of a print file (name, duration, weight, colors per plate), cached.
   * A file not yet remembered is read asynchronously; waiting requests are served afterwards (on the first call
   * after startup that would otherwise be thousands of files in a row).
   * @param {string} name file name in the share
   * @param {fs.Stats} st
   * @returns {Promise<{ error: string|null, plates: object[] }>}
   */
  async function fileSummary(name, st) {
    const key = `${name}|${st.mtimeMs}|${st.size}`;
    const hit = fileSummaryCache.get(key);
    if (hit) return hit;
    const p = await readPrintFileAsync(path.join(PRINTFILES_DIR, name), name);
    const summary = { error: p.error, plates: p.plates.map((pl) => ({ index: pl.index, name: pl.name, duration_s: pl.duration_s, weight_g: pl.weight_g,
      filaments: pl.filaments.map((f) => ({ color: f.color, type: f.type, used_g: f.used_g })) })) };
    // oldest entries (changed/deleted files) drop out so the list does not grow endlessly
    for (const k of fileSummaryCache.keys()) { if (fileSummaryCache.size < FILE_SUMMARY_MAX) break; fileSummaryCache.delete(k); }
    fileSummaryCache.set(key, summary);
    await yieldToEventLoop();
    return summary;
  }
  // The page polls the list every 20 s per device. Remember the whole list (name, size, time, overview) for that long,
  // and do not list again at all as long as the folder has not changed (folder modification time: new, deleted
  // or renamed file). A file overwritten in place shows up this way after 15 s at the latest.
  const LIST_CACHE_MS = 15000;
  /** after this many files while listing, let other requests go first */
  const LIST_YIELD_EVERY = 50;
  /** @typedef {{ name: string, size: number, mtimeMs: number, summary: { error: string|null, plates: object[] } }} ReleaseEntry */
  /** @type {{ at: number, dirMtime: number, entries: ReleaseEntry[] } | null} */
  let listCache = null;
  /** @type {Promise<ReleaseEntry[]>|null} listing in progress, simultaneous calls wait for the same one */
  let listing = null;
  /** Discard the remembered list (after upload/delete). @returns {void} */
  const forgetList = () => { listCache = null; };
  /** Files of the share with overview, remembered (see LIST_CACHE_MS). @returns {Promise<ReleaseEntry[]>} */
  async function folderEntries() {
    folderEnsure(PRINTFILES_DIR);
    const dirMtime = (await fs.promises.stat(PRINTFILES_DIR)).mtimeMs;
    if (listCache && Date.now() - listCache.at < LIST_CACHE_MS && listCache.dirMtime === dirMtime && !timestampUnsafe(dirMtime, listCache.at)) return listCache.entries;
    if (!listing) listing = scanFolder(dirMtime).finally(() => { listing = null; });
    return listing;
  }
  /**
   * List the share once (asynchronously, with pauses for other requests) and remember the result.
   * @param {number} dirMtime modification time of the folder before listing
   * @returns {Promise<ReleaseEntry[]>}
   */
  async function scanFolder(dirMtime) {
    const names = (await fs.promises.readdir(PRINTFILES_DIR)).filter((f) => /\.(3mf|gcode)$/i.test(f) && !f.startsWith('.'));
    /** @type {ReleaseEntry[]} */
    const entries = [];
    for (const name of names) {
      const entry = await folderEntry(name);
      if (entry) entries.push(entry);
      if (entries.length % LIST_YIELD_EVERY === 0) await yieldToEventLoop();
    }
    listCache = { at: Date.now(), dirMtime, entries };
    return entries;
  }
  /**
   * Entry of a file of the share (size, time, preview); null if it was deleted meanwhile.
   * @param {string} name file name
   * @returns {Promise<ReleaseEntry|null>} null = deleted meanwhile
   */
  async function folderEntry(name) {
    let st;
    try { st = await fs.promises.stat(path.join(PRINTFILES_DIR, name)); } catch { return null; } // deleted while listing
    return { name, size: st.size, mtimeMs: st.mtimeMs, summary: await fileSummary(name, st) };
  }
  /**
   * Booked prints for the listed files (index printer_jobs_file), not all jobs of all years.
   * @param {string[]} names
   * @returns {Map<string, { print_id: number, name: string, date: string }>} per file name the most recently booked print
   */
  function bookedByFile(names) {
    const bookedBy = new Map();
    if (!names.length) return bookedBy;
    for (const r of db.prepare(`SELECT j.file_name, p.id, p.name, p.date FROM printer_jobs j JOIN prints p ON p.id = j.print_id
      WHERE j.file_name IN (SELECT value FROM json_each(?)) ORDER BY j.id`).all(JSON.stringify(names))) bookedBy.set(r.file_name, { print_id: r.id, name: r.name, date: r.date });
    return bookedBy;
  }
  /**
   * Print files of the share (without those of open printer jobs), newest first.
   * @returns {Promise<{ name: string, size: number, mtime: string, error: string|null, booked: { print_id: number, name: string, date: string }|null, old: boolean,
   *   plates: object[] }[]>}
   */
  async function listFiles() {
    // Files belonging to an open printer job are shown by the job list (database: always asked fresh)
    const jobFiles = new Set(db.prepare('SELECT file_name FROM printer_jobs WHERE file_name IS NOT NULL AND print_id IS NULL AND dismissed = 0').all().map((r) => r.file_name));
    const entries = (await folderEntries()).filter((e) => !jobFiles.has(e.name));
    // Files whose print job is already booked (e.g. automatically at start), do not record them again
    const bookedBy = bookedByFile(entries.map((e) => e.name));
    return entries.map((e) => ({ name: e.name, size: e.size, mtime: new Date(e.mtimeMs).toISOString(), error: e.summary.error, booked: bookedBy.get(e.name) || null,
      old: Date.now() - e.mtimeMs > 30 * MS_PER_DAY, plates: e.summary.plates })).sort((a, b) => b.mtime.localeCompare(a.mtime));
  }
  /**
   * Upload a print file to the share (same name: "Datei (1).gcode.3mf"); at most 400 MB.
   * @param {AppRequest} req body = file content
   * @param {URL} url ?name=
   * @returns {Promise<{ name: string }>} stored name
   */
  async function uploadFile(req, url) {
    const full = freeUploadPath(PRINTFILES_DIR, windowsFileName(safeName(url.searchParams.get('name') || 'upload.gcode.3mf')));
    const name = path.basename(full);
    const len = Number(req.headers['content-length']) || 0;
    if (!storage.canWrite(len)) throw new HttpError(507, 'Speicher fast voll. Datei nicht gespeichert. Räume unter Einstellungen › Speicherplatz auf.');
    folderEnsure(PRINTFILES_DIR);
    await claimedWrite(full, (tmp) => requestInFile(req, tmp, PRINT_FILE_MAX_BYTES, HttpError, storage.canWrite));
    forgetList();
    return { name };
  }
  /** Delete a print file from the share. @param {string} name @returns {{ ok: boolean }} */
  function deleteFile(name) {
    const full = path.join(PRINTFILES_DIR, safeName(name));
    mustExist(fs.existsSync(full), 'Datei nicht gefunden'); fs.unlinkSync(full);
    forgetList();
    return { ok: true };
  }

  // perceived color distance (lib/inventory/color-rules.js): below COLOR_SAME_SPOOL_GAP "same color", below COLOR_SIMILAR_DISTANCE "similar"
  /** Escape text for a regular expression. @type {(s: string) => string} */
  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /**
   * Color word from the slicer profile ("Bambu PLA Basic Red @BBL" -> "Red"), normalized.
   * @param {{profile?: string, vendor?: string, type?: string}} f filament from the file
   * @returns {string}
   */
  function profileColorWord(f) {
    let colorWord = String(f.profile || '').split('@')[0];
    for (const w of [f.vendor, f.type, 'Basic', 'Bambu', 'Lab'].filter(Boolean)) colorWord = colorWord.replace(new RegExp(escapeRegExp(w), 'ig'), ' ');
    return norm(colorWord);
  }
  /**
   * Points for how well a spool fits a filament of the file (maker, material, color name, hue, location).
   * @param {object} s spool
   * @param {{f: object, vend: string, type: string, cw: string, norm: (s: any) => string, distance: (hex: any) => number|null}} want filament including
   *   normalized attributes
   * @param {number|null} printerId printing printer (null = any)
   * @param {Map<number, number>} unitPrinter AMS unit -> printer
   * @returns {number}
   */
  function spoolScore(s, want, printerId, unitPrinter) {
    const { vend, type, cw } = want;
    let score = 0;
    const man = want.norm(s.manufacturer), mat = want.norm(s.material), col = want.norm(s.color);
    if (vend && (man.includes(vend) || vend.includes(man))) score += 3;
    if (type && mat === type) score += 3; else if (type && (mat.startsWith(type) || brandOfKind(s.material, want.f.type))) score += 2; else if (type) score -= 4;
    if (cw && col && (col === cw)) score += 4; else if (cw && col && (col.includes(cw) || cw.includes(col))) score += 2;
    const d = want.distance(s.color_hex);
    // a colour taken from the name is coarse („Schwarz“ is any black): there „similar“ counts like „same“
    if (d !== null) score += d < (s.by_name ? COLOR_SIMILAR_DISTANCE : COLOR_SAME_SPOOL_GAP) ? 3 : d < COLOR_SIMILAR_DISTANCE ? 1 : -1;
    // in the AMS or on the spool holder of the printer that is printing; spools in another printer count less
    if (s.ams_unit_id) score += !printerId || (unitPrinter.get(s.ams_unit_id) ?? printerId) === printerId ? 3 : 1;
    if (s.status === 'opened') score += 1;
    return score;
  }
  /**
   * Model and live state of a printer for the hotend suggestion (installed nozzle per tool); without a connection only the model.
   * @param {number|null} printerId
   * @returns {import('../printers/hotend-slot.js').PrinterState}
   */
  function printerState(printerId) {
    if (!printerId) return {};
    const model = printerConfig(printerId).model;
    const rt = getRuntimes().get(printerId);
    if (!rt) return { model };
    return { model, live: rt.conn.live(), raw: typeof rt.conn.raw === 'function' ? rt.conn.raw() : null };
  }
  /**
   * Suggestions: which spools, hotends and which plate fit the filaments of the file?
   * @param {{filaments: object[]}} plate plate from the file
   * @param {number|null} [printerId] printing printer
   * @param {Set<number>} [reported] spools the printer reports for this job (slot history)
   * @param {boolean} [byName] compare spools without colour code by the colour of their name (for people, not for automatic bookings)
   * @param {import('../util/read-scope.js').ReadScope} [reads] scope of the caller, so that several plates of one request read the stock once
   * @returns {object} plate with filaments (including candidates), hotend_ids, plate_id
   */
  function suggestFor(plate, printerId = null, reported = new Set(), byName = false, reads = readScope(db)) {
    const helpers = suggestHelpers({ norm, effRemaining, spoolLabel, mainPrinterId, featOn, profileColorWord, spoolScore }, reads);
    const read = /** @type {any} */ (reads), hotend = hotendSuggestion(read, printerId, plate.filaments, reads.once(`state ${printerId}`, () => printerState(printerId)));
    const filaments = filamentSuggestions(helpers, plate.filaments, printerId, reported, byName).map((f, i) => ({ ...f, tool_name: hotend.names[i] }));
    return { ...plate, filaments, hotend_ids: hotend.ids, hotend_hints: hotend.hints, plate_id: defaultPlateId(read, printerId || helpers.mainPrinterId()) };
  }

  Object.assign(core, /** @satisfies {CorePrintFiles} */ ({ safeName, isGcode, parseFile, parseAt: readPrintFile, listFiles, uploadFile, deleteFile, suggestFor }));
}

/**
 * What the print file routes part adds to the core (for the sections see the core in lib/core/core.js).
 * @typedef {object} CorePrintFileRoutes
 * @property {({ req, res, url, method, action }: ApiRoute) => Promise<boolean>} printFileRoutes /api/printfiles/... (print files of the share)
 */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/**
 * API routes of the print files: list, upload, one file with suggestions per plate, delete.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintFileRoutes(core) {
  const { db, HttpError, reply, parseFile, listFiles, uploadFile, deleteFile, suggestFor } = core;

  /** The open job of this file. @param {string} name @param {number|null} printerId @returns {any} */
  function openJobOf(name, printerId) {
    return db.prepare('SELECT tray_log FROM printer_jobs WHERE file_name = ? AND print_id IS NULL AND printer_id IS ? ORDER BY id DESC LIMIT 1').get(name, printerId);
  }
  /** /api/printfiles/... (print files of the share) @param {ApiRoute} route @returns {Promise<boolean>} */
  async function printFileRoutes({ req, res, url, method, action }) {
    if (method === 'GET' && !action) return reply(res, 200, await listFiles());
    if (method === 'POST' && action === 'upload') return reply(res, 201, await uploadFile(req, url));
    if (method === 'GET' && action) {
      const name = decodeURIComponent(action);
      const parsed = parseFile(name);
      if (parsed.error) throw new HttpError(422, parsed.error);
      // ?printer= printer of the job: then only its hotends, per filament at the matching tool slot (lib/printers/hotend-slot.js)
      const printerId = Number(url.searchParams.get('printer')) || null;
      const job = openJobOf(name, printerId);
      return reply(res, 200, { name, plates: parsed.plates.map((p) => {
        const { plate, reported } = plateOfJob(p, job);
        return suggestFor(plate, printerId, reported, true);
      }) });
    }
    if (method === 'DELETE' && action) return reply(res, 200, deleteFile(decodeURIComponent(action)));
    return false;
  }

  Object.assign(core, /** @satisfies {CorePrintFileRoutes} */ ({ printFileRoutes }));
}
