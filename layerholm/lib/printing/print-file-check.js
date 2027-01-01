// Is the fetched print file the one the printer is printing? A Bambu printer names a print only by its name, and the card can still hold an older
// file of that name. The remaining time (against the M73 lines of the plate's G-code, else the slicer's prediction) and the number of layers tell.
// judge() is pure; readFacts() takes from the file what judge() needs; createFileChecks() holds the booking back while nothing can be said yet and
// throws a contradicting file away, so that the next one is fetched. Part of lib/printing/orders.js.
import fs from 'node:fs';
import readline from 'node:readline';
import { parse3mf, zipEntryStream, zipHasEntry } from '../util/zip3mf.js';
import { jsonOr, errorText } from '../util/util.js';

/** The remaining time contradicts the file only if it is off by more than this many minutes AND by more than this share. */
const SLACK_MIN = 5, SLACK_SHARE = 0.15;
/** Speed level "standard" of Bambu (spd_lvl); at any other the remaining time says nothing about the file */
const STANDARD_SPEED = 2;
/** From this progress on one contradicting message is enough; below it takes two in a row */
const SURE_PCT = 1, SURE_STRIKES = 2;
/** A printer that is printing and still says nothing useful after this long: the print is booked as if the file fitted */
export const CHECK_WAIT_MS = 5 * 60 * 1000;
const MINUTE_S = 60, FULL_PCT = 100;
const MARK = 'file_check:';
const M73 = /^M73 P(\d+) R(\d+)/;
const LAYERS = /^; total layer number: (\d+)/;

/** @typedef {{ index: number, seconds: number, layers: number, curve: number[][] }} PlateFacts curve = [percent, minutes left] of the M73 lines */
/** @typedef {'fits'|'contradicts'|'open'} Verdict */

/**
 * Minutes the file expects to be left at this progress, as a range.
 * @param {PlateFacts} plate
 * @param {number} percent
 * @returns {number[]|null} [low, high], null = the file does not say
 */
function expectedRest(plate, percent) {
  if (!plate.curve.length) return plate.seconds ? Array(2).fill((plate.seconds / MINUTE_S) * (1 - percent / FULL_PCT)) : null;
  const here = plate.curve.filter(([p]) => p === percent).map(([, r]) => r);
  if (here.length) return [Math.min(...here), Math.max(...here)];
  const before = plate.curve.findLast(([p]) => p < percent), after = plate.curve.find(([p]) => p > percent);
  return [after ? after[1] : 0, before ? before[1] : plate.curve[0][1]];
}

/**
 * What the remaining time says; null = nothing to compare on either side, 'near' = off by a large share but by few minutes (a short print).
 * @param {PlateFacts} plate
 * @param {any} print
 * @returns {Verdict|'near'|null}
 */
function timeVerdict(plate, print) {
  const speed = print.spd_lvl ?? STANDARD_SPEED;
  if (Number(speed) !== STANDARD_SPEED || print.mc_remaining_time == null || (!plate.curve.length && !plate.seconds)) return null;
  const rest = Number(print.mc_remaining_time), percent = print.mc_percent == null ? NaN : Number(print.mc_percent);
  if (!(rest > 0) || !(percent >= 0 && percent < FULL_PCT)) return 'open'; // nothing yet, or left over from the print before
  const [low, high] = /** @type {number[]} */ (expectedRest(plate, percent));
  const near = Math.min(Math.max(rest, low), high), off = Math.abs(rest - near);
  if (off <= near * SLACK_SHARE) return 'fits';
  return off > SLACK_MIN ? 'contradicts' : 'near';
}

/** What the number of layers says; null = nothing to compare on either side. @param {PlateFacts} plate @param {any} print @returns {Verdict|null} */
function layerVerdict(plate, print) {
  if (print.total_layer_num == null || !plate.layers) return null;
  const total = Number(print.total_layer_num);
  if (!(total > 0) || !(Number(print.mc_percent) >= SURE_PCT)) return 'open'; // before that it may be the count of the print before
  return total === plate.layers ? 'fits' : 'contradicts';
}

/** While preparing, or running at 100 %, progress and layers can still be those of the print before. @param {any} print @returns {boolean} */
const stale = (print) => print.gcode_state === 'PREPARE' || (print.gcode_state === 'RUNNING' && Number(print.mc_percent) >= FULL_PCT);

/** Time first; the layers decide only where the time does not (nobody has seen yet how a printer counts them). @param {PlateFacts} plate @param {any} print @returns {Verdict} */
function plateVerdict(plate, print) {
  const time = timeVerdict(plate, print);
  if (time === 'fits' || time === 'contradicts') return time;
  const layers = stale(print) && plate.layers ? 'open' : layerVerdict(plate, print);
  return layers || (time === 'open' ? 'open' : 'fits'); // neither side can tell: book as ever
}

/**
 * Does the file fit the running print?
 * @param {PlateFacts[]} plates plates of the file the printer may be printing
 * @param {any} print raw.print of the printer, undefined = it is not reporting this print
 * @returns {Verdict}
 */
export function judge(plates, print) {
  if (!plates.length) return 'fits';
  if (!print) return 'open';
  const all = plates.map((plate) => plateVerdict(plate, print));
  if (all.includes('fits')) return 'fits';
  return all.includes('open') ? 'open' : 'contradicts';
}

/** Note one G-code line: the first and the last M73 of every percent, and the number of layers. @param {PlateFacts} plate @param {string} line */
function noteLine(plate, line) {
  const step = M73.exec(line);
  if (!step) { plate.layers ||= Number(LAYERS.exec(line)?.[1] || 0); return; }
  const point = [Number(step[1]), Number(step[2])], last = plate.curve.at(-1), before = plate.curve.at(-2);
  if (last?.[0] === point[0] && before?.[0] === point[0]) last[1] = point[1];
  else plate.curve.push(point);
}

/** Read the G-code of one plate into its facts; without it the prediction stays. @param {Buffer} buf @param {PlateFacts} plate */
async function scanGcode(buf, plate) {
  const stream = zipEntryStream(buf, `Metadata/plate_${plate.index}.gcode`);
  if (!stream) return;
  for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) noteLine(plate, line);
}

/** Is the ZIP directory there? Without it the file is only partly on the printer (still being sent). @param {Buffer} buf @returns {boolean} */
function whole(buf) {
  let found = false;
  try { zipHasEntry(buf, () => false); found = true; } catch { /* no directory: not complete */ }
  return found;
}

/**
 * What judge() needs from a fetched 3MF.
 * @param {string} full path
 * @param {number|null} wanted plate the printer names (null = any of the file)
 * @returns {Promise<PlateFacts[]|null>} empty = no plate to compare with, null = the file is not complete
 */
export async function readFacts(full, wanted) {
  try {
    const buf = await fs.promises.readFile(full);
    if (!whole(buf)) return null;
    const all = parse3mf(buf).plates, named = all.filter((/** @type {any} */ p) => p.index === wanted);
    const plates = (named.length ? named : all).map((/** @type {any} */ p) => ({ index: p.index, seconds: p.duration_s, layers: 0, curve: [] }));
    for (const plate of plates) await scanGcode(buf, plate);
    return plates;
  } catch (e) { console.error('Druckdatei prüfen:', errorText(e)); return []; }
}

/** Is the printer really printing, so that it should have named time and layers by now? @param {any} print @returns {boolean} */
const printing = (print) => print?.gcode_state === 'RUNNING' && Number(print.mc_percent) >= SURE_PCT && !stale(print);

/**
 * The checks of fetched files. The state per job is a row of alert_state (an older version ignores it):
 * { file, id (remote file), plates, inTime, since, strikes } while a file waits, rejected = remote files that did not fit.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {(fn: Function) => any} deps.transaction
 * @param {(jobId: number, inTime: boolean) => void} deps.book the file fits: start warning and automatic booking
 * @param {(jobId: number) => void} deps.markBook mark the booking as due (lib/printing/end-due.js)
 * @param {(name: string) => void} deps.deleteFile
 * @param {(jobId: number) => void} deps.fetchNext fetch the next file of the printer
 */
export function createFileChecks({ db, transaction, book, markBook, deleteFile, fetchNext }) {
  /** @param {number} jobId @returns {any} */
  const read = (jobId) => jsonOr(db.prepare('SELECT value FROM alert_state WHERE key = ?').get(`${MARK}${jobId}`)?.value, null);
  /** @param {number} jobId @param {object} mark */
  const write = (jobId, mark) => db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(`${MARK}${jobId}`, JSON.stringify(mark));
  /** @param {number} jobId */
  const drop = (jobId) => db.prepare('DELETE FROM alert_state WHERE key = ?').run(`${MARK}${jobId}`);
  /** Remote files that did not fit this job. @param {number} jobId @returns {string[]} */
  const rejected = (jobId) => read(jobId)?.rejected ?? [];
  /** A fetched file waits for its check. @param {number} jobId @param {{ file: string, id: string, plates: PlateFacts[], inTime: boolean }} fetched */
  const hold = (jobId, fetched) => write(jobId, { ...fetched, rejected: rejected(jobId), since: Date.now(), strikes: 0 });
  /** Take a self-fetched file that did not fit away again. @param {number} jobId @param {any} mark */
  function reject(jobId, mark) {
    transaction(() => {
      db.prepare('UPDATE printer_jobs SET file_name = NULL, file_error = NULL WHERE id = ?').run(jobId);
      write(jobId, { rejected: [...mark.rejected, mark.id] });
    });
    try { deleteFile(mark.file); } catch { /* already gone */ }
    console.log(`Drucker: Datei ${mark.file} passt nicht zum laufenden Druck und wird nicht gebucht`);
    fetchNext(jobId);
  }
  /** The file counts: book. @param {number} jobId @param {any} mark */
  function accept(jobId, mark) {
    transaction(() => { drop(jobId); if (mark.inTime) markBook(jobId); });
    book(jobId, mark.inTime);
  }
  /**
   * Decide about a waiting file. message = a new printer message (counts as a strike), final = no later message will tell more.
   * @param {any} job
   * @param {any} print raw.print of this print, undefined = not reported
   * @param {{ message?: boolean, final?: boolean }} [how]
   */
  function settle(job, print, { message = false, final = false } = {}) {
    const mark = read(job.id);
    if (!mark?.file || mark.file !== job.file_name) return;
    if (job.print_id || job.dismissed) { drop(job.id); return; }
    const verdict = judge(mark.plates, print), against = verdict === 'contradicts';
    const strikes = against ? mark.strikes + (message ? 1 : 0) : 0;
    const sure = against && (final || strikes >= SURE_STRIKES || (print.gcode_state !== 'PREPARE' && Number(print.mc_percent) >= SURE_PCT));
    if (sure) return reject(job.id, mark);
    if (verdict === 'fits' || final || (!against && printing(print) && Date.now() - mark.since >= CHECK_WAIT_MS)) return accept(job.id, mark);
    if (strikes !== mark.strikes) write(job.id, { ...mark, strikes });
  }
  /** Is the file of a running job still being checked? @param {any} job @returns {boolean} */
  const waiting = (job) => !job.ended_at && !!job.file_name && read(job.id)?.file === job.file_name;
  return { hold, settle, waiting, rejected, drop };
}
