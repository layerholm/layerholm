// A print booked without a gram: get its print file once more and suggest the grams. Function "print_refetch" (off by default) allows asking
// the printer; a file the app already holds (archive or share) is read without it. The printer is only read. Nothing is booked here by itself:
//   POST prints/:id/file   { plate? } → where the file comes from, what matches the print and what does not, the suggested grams
//   POST prints/:id/grams  { items: [{ spool_id, grams }], plate? } → books them, only while the print still has no gram
import fs from 'node:fs';
import path from 'node:path';
import { isConfigured, ifaceOf } from '../printers/adapters/index.js';
import { handsOutFile } from '../printers/printer-types.js';
import { mustExist } from '../http/http-error.js';
import { plateInName } from '../util/print-plate.js';
import { plainError } from '../util/plain-error.js';
import { round1 } from '../util/util.js';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../util/time-units.js';
import { slicedAt } from './print-file-time.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {{ full: string, name: string, from: 'archive'|'share'|'printer' }} Found */
/** @typedef {{ key: string, label: string, ok: boolean, expected: string, found: string }} Check */

/** Slicer and printer disagree by this much at least before a print time counts as different: seconds, and share of the file's time. */
const TIME_SLACK_S = 600, TIME_SLACK_SHARE = 0.2;
/** The clocks of slicer and server may differ by this much. */
const CLOCK_SLACK_MS = 2 * 60 * 60 * 1000;
const MIN_FREE_B = 100 * 1024 * 1024;
const PERCENT = 100;

/** Minutes as text. @param {number} seconds */
const minutes = (seconds) => (seconds ? `${Math.round((seconds * MS_PER_SECOND) / MS_PER_MINUTE)} min` : 'nicht bekannt');
/** A moment as German text. @param {number|null} ms */
const moment = (ms) => (ms ? new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'nicht bekannt');

/**
 * Does the file's name fit the print? A file of the archive under the name the print carries is its own file.
 * @param {(n: any) => string} designKey comparison name
 * @param {Found} found
 * @param {string} wanted name of the printer job or the print
 * @returns {Check}
 */
function nameCheck(designKey, found, wanted) {
  const ok = found.from === 'archive' || designKey(found.name) === designKey(wanted);
  return { key: 'name', label: 'Name', ok, expected: wanted, found: found.name };
}

/** Was the file there when the print started, and has no later print of this name replaced it since? @returns {Check} */
function timeCheck(/** @type {{ made: number|null, start: number, later: boolean }} */ { made, start, later }) {
  const ok = !!made && made <= start + CLOCK_SLACK_MS && !later;
  const found = later ? 'seitdem lief ein Druck mit diesem Namen' : made ? `geslict ${moment(made)}` : 'Datum nicht bekannt';
  return { key: 'time', label: 'Zeitraum', ok, expected: `Start ${moment(start)}`, found };
}

/** The plate of the file that was printed: the one the print names, else the only one. @returns {{ plate: any, check: Check }} */
function pickedPlate(/** @type {any[]} */ plates, /** @type {number|null} */ wanted, /** @type {number|null} */ chosen) {
  /** The plate with this number. */
  const by = (/** @type {number|null} */ n) => plates.find((p) => p.index === n);
  const plate = by(chosen) ?? by(wanted) ?? (plates.length === 1 ? plates[0] : null);
  const ok = !!plate && (!wanted || plate.index === wanted);
  return { plate: plate ?? plates[0], check: { key: 'plate', label: 'Platte', ok, expected: wanted ? `Platte ${wanted}` : 'nicht bekannt',
    found: plates.length === 1 ? `Platte ${plates[0].index}` : `${plates.length} Platten: ${plates.map((p) => p.index).join(', ')}` } };
}

/** Does the print time fit? A print that broke off ran shorter than the file says. @param {any} print @param {any} plate @returns {Check} */
function timeSpanCheck(print, plate) {
  const file = Number(plate?.duration_s) || 0, real = Number(print.duration_s) || 0;
  const slack = Math.max(TIME_SLACK_S, file * TIME_SLACK_SHARE);
  const ok = !!file && !!real && real <= file + slack && (!print.success || real >= file - slack);
  return { key: 'duration', label: 'Druckzeit', ok, expected: minutes(real), found: minutes(file) };
}

/**
 * Where a print's file can come from without asking anybody: the archive (the print's own file) or the share (the file of its printer job).
 * @param {any} core
 * @param {any} print
 * @param {any} job printer job of the print, if there is one
 * @returns {Found|null}
 */
function heldFile(core, print, job) {
  const places = /** @type {const} */ ([['archive', core.ARCHIVE_DIR, print.file_name], ['share', core.PRINTFILES_DIR, job?.file_name]]);
  for (const [from, dir, name] of places) {
    const full = name ? path.join(dir, path.basename(String(name))) : '';
    if (full && /\.(3mf|gcode)$/i.test(full) && fs.existsSync(full)) return { full, name: path.basename(full), from };
  }
  return null;
}

/** May the app ask the printer of this print? @param {any} core @param {any} print */
function printerCanSend(core, print) {
  if (!core.featOn('print_refetch') || !print.printer_id) return false;
  const printer = core.db.prepare('SELECT active FROM printers WHERE id = ?').get(print.printer_id);
  const config = core.printerConfig(print.printer_id);
  return !!printer?.active && handsOutFile(ifaceOf(config), false) && isConfigured(config);
}

/** Folder for the file of one print until its grams are booked. @param {any} core @param {number} id */
const holdDir = (core, id) => path.join(core.DATA_DIR, 'refetch', String(id));

/** The file of this print that is already fetched. @param {any} core @param {number} id @returns {Found|null} */
function fetchedFile(core, id) {
  const dir = holdDir(core, id);
  const name = fs.existsSync(dir) ? fs.readdirSync(dir).find((n) => /\.(3mf|gcode)$/i.test(n)) : undefined;
  return name ? { full: path.join(dir, name), name, from: 'printer' } : null;
}

/** Ask the printer for the file of a print. It only reads there. @param {any} core @param {any} print @param {any} job @returns {Promise<Found>} */
async function askPrinter(core, print, job) {
  if (!core.storage.canWrite(MIN_FREE_B)) throw new core.HttpError(507, 'Speicher fast voll. Räume unter Einstellungen › Speicherplatz auf.');
  const dir = holdDir(core, print.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    await core.connOf(print.printer_id).fetchFile({ ...job, name: job?.name || print.name, refetch: true }, dir);
  } catch (e) { throw new core.HttpError(502, plainError(/** @type {Error} */ (e).message)); }
  return /** @type {Found} */ (fetchedFile(core, print.id));
}

/** Has a later printer job of the same name run on this printer? Its file replaces the one of this print. @param {any} core @param {any} job */
const runAgain = (core, job) => !!job && !!core.db.prepare('SELECT 1 FROM printer_jobs WHERE printer_id = ? AND name = ? AND id > ?')
  .get(job.printer_id, job.name, job.id);

/** The share of the plate the print really used: how far the job got, the whole plate otherwise. @param {any} print @param {any} job */
const usedPercent = (print, job) => (!print.success && job?.percent !== null && job?.percent !== undefined ? Number(job.percent) : PERCENT);

/** Everything the window shows for a found file. @returns {Record<string, any>} */
function comparison(/** @type {any} */ core, /** @type {any} */ print, /** @type {any} */ job, /** @type {Found} */ found, /** @type {number|null} */ chosen) {
  const parsed = /** @type {{ plates: any[], error: string|null }} */ (core.parseAt(found.full, found.name));
  if (!parsed.plates.length) throw new core.HttpError(422, `Aus der Datei „${found.name}“ lassen sich keine Gramm lesen. ${parsed.error || ''}`.trim());
  const wanted = Number(print.file_plate || job?.plate) || plateInName(print.name) || null;
  const { plate, check } = pickedPlate(parsed.plates, wanted, chosen);
  const start = job ? Date.parse(job.started_at) : Date.parse(`${print.date}T23:59:59`);
  const checks = [nameCheck(core.designKey, found, job?.name || print.name),
    timeCheck({ made: slicedAt(found.full), start, later: found.from !== 'archive' && runAgain(core, job) }), check, timeSpanCheck(print, plate)];
  const percent = usedPercent(print, job), suggested = core.suggestFor(plate, print.printer_id, new Set(), true);
  return { from: found.from, file: found.name, checks, sure: checks.every((c) => c.ok), percent, plate: plate.index,
    plates: parsed.plates.map((p) => ({ index: p.index, name: p.name })), broke_off: !print.success,
    filaments: suggested.filaments.map((/** @type {any} */ f) => ({ type: f.type, color: f.color, best: f.best || null, grams: round1((f.used_g * percent) / PERCENT) })) };
}

/** The print without a gram, and its printer job. @param {any} core @param {number} id */
function openPrint(core, id) {
  const print = mustExist(core.getRow('prints', id), 'Druck nicht gefunden');
  if (Number(print.grams) > 0) throw new core.HttpError(409, 'Dieser Druck hat schon Gramm. Nichts wurde abgebucht.');
  if (print.review === 2) throw new core.HttpError(409, 'Der Druck läuft noch.');
  return { print, job: core.db.prepare('SELECT * FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(id) };
}

/** Keep a file the printer sent with the print, as the archive keeps every printed file. @param {any} core @param {any} print */
function keepFile(core, print) {
  const found = fetchedFile(core, print.id);
  if (!found) return;
  if (!print.file_name) {
    fs.mkdirSync(core.ARCHIVE_DIR, { recursive: true });
    const free = fs.existsSync(path.join(core.ARCHIVE_DIR, found.name)) ? `${print.id}-${found.name}` : found.name;
    fs.copyFileSync(found.full, path.join(core.ARCHIVE_DIR, free));
    core.db.prepare('UPDATE prints SET file_name = ? WHERE id = ?').run(free, print.id);
  }
  fs.rmSync(holdDir(core, print.id), { recursive: true, force: true });
}

/** Book the confirmed grams onto the print: a position that waits on 0 g takes them, another spool is added. */
function bookGrams(/** @type {any} */ core, /** @type {number} */ id, /** @type {any[]} */ items) {
  return core.transaction(() => {
    const { print } = openPrint(core, id);
    const waiting = core.db.prepare('SELECT id, spool_id FROM print_items WHERE print_id = ?').all(id);
    const changes = items.filter((i) => i && Number(i.spool_id) && Number(i.grams) > 0).map((i) => {
      const held = waiting.find((/** @type {any} */ w) => w.spool_id === Number(i.spool_id));
      return held ? { id: held.id, grams: i.grams } : { spool_id: Number(i.spool_id), grams: i.grams };
    });
    if (!changes.length) throw new core.HttpError(400, 'Wähl die Rolle und gib die Gramm an');
    const result = core.updatePrint(id, { items: changes });
    keepFile(core, print);
    return { ...result, booked: changes.map((c) => ({ ...c, spool_id: c.spool_id ?? waiting.find((/** @type {any} */ w) => w.id === c.id).spool_id })) };
  });
}

/**
 * The routes of a print that belong to this part: prints/:id/file and prints/:id/grams.
 * @param {any} core
 * @param {(res: any, status: number, data: any) => true} reply
 * @param {(req: any) => Promise<any>} readBody
 */
export const refetchRoutes = (core, reply, readBody) => ({
  file: { POST: async (/** @type {any} */ { req, res, numericId }) => reply(res, 200, await core.late.refetchLook(numericId, Number((await readBody(req)).plate) || null)) },
  grams: { POST: async (/** @type {any} */ { req, res, numericId }) => reply(res, 200, core.late.refetchBook(numericId, await readBody(req))) },
});

/**
 * What this part adds to the core.
 * @typedef {object} CorePrintRefetch
 * @property {(print: any) => 'archive'|'share'|'printer'|null} refetchSource Where the file of a print without grams can come from.
 * @property {(id: number, plate?: number|null) => Promise<Record<string, any>>} refetchLook POST prints/:id/file.
 * @property {(id: number, body: any) => Record<string, any>} refetchBook POST prints/:id/grams.
 */

/**
 * The part of the core that finds the file again.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintRefetch(core) {
  const at = /** @type {any} */ (core);
  fs.rmSync(path.join(at.DATA_DIR, 'refetch'), { recursive: true, force: true }); // files nobody booked do not pile up
  /** Where the file of a print without grams can come from. @param {any} print @returns {'archive'|'share'|'printer'|null} */
  const refetchSource = (print) => {
    const job = at.db.prepare('SELECT * FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(print.id);
    return heldFile(at, print, job)?.from ?? (printerCanSend(at, print) ? 'printer' : null);
  };
  /** POST prints/:id/file. @param {number} id @param {number|null} [plate] plate the person picked */
  async function refetchLook(id, plate = null) {
    const { print, job } = openPrint(at, id);
    let found = heldFile(at, print, job) ?? fetchedFile(at, id);
    if (!found && !printerCanSend(at, print)) throw new at.HttpError(404, 'Zu diesem Druck gibt es keine Datei, die die App holen kann.');
    found ??= await askPrinter(at, print, job);
    return comparison(at, print, job, found, plate);
  }
  /** POST prints/:id/grams. @param {number} id @param {any} body */
  const refetchBook = (id, body) => bookGrams(at, id, Array.isArray(body.items) ? body.items : []);
  Object.assign(core, /** @satisfies {CorePrintRefetch} */ ({ refetchSource, refetchLook, refetchBook }));
}
