// Book printer jobs as prints without opening the app: via a button in the Telegram message "print finished" (good / flaws /
// failed print) or automatically at print start (setting auto_book), finish at the end with real time, power and photo
// and let the user rate via a button; plus the reasons why a job was not booked automatically (bookReasons).
// Entry point: createPrintBooking, created in createAssist (lib/bot/assist.js); needs savePrint (lib/printing/prints-capture.js),
// updatePrint and costsNewCompute (lib/printing/prints-rebooking.js). Not to be confused with createPrintRebooking: that one changes recorded prints.
import { NEUTRAL_PRINT } from '../guests/guest-workshop.js';
import { writeWhole } from '../core/write-failure.js';
import { shortBefore, shrinkGoneItems } from '../core/fallback-role.js';
import { rememberBooking } from './booking-record.js';
import fs from 'node:fs';
import path from 'node:path';
import { formatEuro, round1, round2, errorText, escHtml, percentLimited } from '../util/util.js';
import { unsureSpool } from './spool-pick.js';

// Usage below half a gram is not booked (rounding noise of the print file)
export const MIN_BOOK_GRAMS = 0.5;

/**
 * Book the position? Always from half a gram. Below that only if the print file explicitly reports the filament as used
 * (lib/util/zip3mf.js, e.g. 0.37 g black for eyes) and the spool is certain; an unclear tiny amount does not hold up booking.
 * @param {{ used?: boolean, best?: number|null }} f filament from the spool suggestion
 * @param {number} grams rounded amount
 * @returns {boolean}
 */
export const isWorthBooking = (f, grams) => grams >= MIN_BOOK_GRAMS || (grams > 0 && !!f.used && !!f.best);

/**
 * Booking positions from the spool suggestion, proportional to progress.
 * @param {Array<{ used_g: number, best?: number|null, used?: boolean }>} filaments
 * @param {number} percent 100 = whole print
 * @returns {Array<{ spool_id: number|null|undefined, grams: number }>}
 */
export function bookPositions(filaments, percent) {
  return filaments.map((f) => ({ f, grams: round1((f.used_g * percent) / 100) })).filter((x) => isWorthBooking(x.f, x.grams))
    .map((x) => ({ spool_id: x.f.best, grams: x.grams }));
}
const PRINT_RESULT_LABEL = { good: 'gut', flawed: 'gut mit Mängeln', failed: 'Fehldruck' };
// Column prints.review: print still running / please rate / rated
const REVIEW_RUNNING = 2;
const REVIEW_PENDING = 1;
const UNKNOWN_ABORT_NOTE = 'Abgebrochen, aber die App weiß nicht wie weit. Gebucht ist noch die volle Menge vom Start. Trag den echten Verbrauch ein.';
const REVIEW_DONE = 0;
// Plausibility limit: no real print file reports more filament per print (the file comes from the printer and is not trusted),
// so do not book automatically, have it checked by hand in the app
export const MAX_BOOK_GRAMS_PER_PRINT = 5000;

/**
 * Store the photo of the print in the photo folder and note it on the print.
 * @param {any} db
 * @param {string} folder photo folder
 * @param {number} printId print
 * @param {Buffer} image JPEG
 * @returns {void}
 */
function savePrintPhoto(db, folder, printId, image) {
  if (db.prepare('SELECT 1 FROM prints WHERE id = ? AND name = ?').get(printId, NEUTRAL_PRINT)) return; // guest deleted during the print
  fs.mkdirSync(folder, { recursive: true });
  const name = `print-${printId}-${Date.now()}.jpg`;
  writeWhole(path.join(folder, name), image);
  db.prepare('UPDATE prints SET photo = ? WHERE id = ?').run(name, printId);
}

/** Is the printer still on this print (buttons of an older message must not rate it)? @param {any} db @param {number} printId @returns {boolean} */
const jobRunning = (db, printId) => !!db.prepare('SELECT 1 FROM printer_jobs WHERE print_id = ? AND ended_at IS NULL').get(printId);

/**
 * Reason why a job was not booked automatically (card under Printer > Record > From printer).
 * @typedef {object} BookingReason
 * @property {string} code reason code (one of the values in REASON_RANG)
 * @property {string} text sentence for the card
 * @property {string} [link] jump target in the app (e.g. AMS slots, setting)
 * @property {string} [button] label of the button for the jump target
 * @property {string|null} [color] color of the filament from the print file
 */
// Order on the card: first what overrides everything else
const REASON_RANG = ['off', 'skipped', 'same_print', 'unseen', 'offline', 'unwatched', 'too_short', 'ended', 'file', 'no_filament', 'no_spool',
  'uncertain', 'quantity', 'resolved', 'unknown'];
// Reasons that only applied at the moment of automatic booking (the list cannot determine them again)
const REASON_ONLY_AT_START = ['offline', 'unwatched', 'ended'];
/** @type {BookingReason} */
const REASON_OUT = { code: 'off', text: 'Automatisch buchen ist in den Einstellungen aus', link: '#settings?g=printer&f=auto_book', button: 'Einstellung öffnen' };
/** @type {BookingReason} */
const REASON_NO_FILAMENT = { code: 'no_filament', text: 'Die Druckdatei nennt kein Filament (z. B. G-Code ohne Slicer-Angaben)' };
/** @type {BookingReason} */
const REASON_QUANTITY = { code: 'quantity', text: 'Die Druckdatei nennt über 5 kg Filament. Das stimmt wohl nicht, prüfe es und erfasse von Hand' };
/** Parts were left out on the printer: booked by itself the print would count as good. @param {Record<string, any>} job @returns {BookingReason[]} */
const skipReasons = (job) => (job.parts_skipped > 0
  ? [{ code: 'skipped', text: `Abgewählte Teile: ${job.parts_skipped} von ${job.parts_count}. Erfasse den Druck als „teilweise gut“` }] : []);
/** @type {BookingReason} */
const REASON_UNSEEN = { code: 'unseen', text: 'Die App hat das Ende dieses Drucks nicht gesehen. Prüfe, ob er geklappt hat, und erfasse ihn dann' };
/** @type {BookingReason} */
const REASON_SAME_PRINT = { code: 'same_print', text: 'Vielleicht ist das noch der schon gebuchte Druck mit diesem Namen. '
  + 'Erfasse ihn nur, wenn du zweimal gedruckt hast. Sonst verwirf ihn' };
/** Reasons that follow from what the app could not see. @param {Record<string, any>} job @returns {BookingReason[]} */
const blindReasons = (job) => [...(job.doubt ? [REASON_SAME_PRINT] : []), ...(job.state === 'UNKNOWN' ? [REASON_UNSEEN] : [])];
/** Sort reasons by REASON_RANG. @type {(reasons: BookingReason[]) => BookingReason[]} */
const toRang = (reasons) => [...reasons].sort((a, b) => REASON_RANG.indexOf(a.code) - REASON_RANG.indexOf(b.code));
/**
 * Read remembered reasons from printer_jobs.book_reason (broken or empty = none).
 * @param {string|null|undefined} text JSON
 * @returns {BookingReason[]}
 */
function rememberedReasons(text) {
  try {
    const list = JSON.parse(text || '[]');
    return Array.isArray(list) ? list.filter((g) => g && typeof g.code === 'string' && typeof g.text === 'string') : [];
  } catch { return []; /* broken entry: treat as if nothing was remembered */ }
}

/** Telegram HTML line about spools that may be empty now ('' = none). @param {{ label: string }[]|undefined} emptied @returns {string} */
export const emptiedHint = (emptied) => (emptied && emptied.length ? `\n⚠ jetzt leer? ${emptied.map((e) => escHtml(e.label)).join(', ')}` : '');

/** Does the print file report an implausible amount of filament (total above MAX_BOOK_GRAMS_PER_PRINT)? @param {{ grams: number }[]} items @returns {boolean} */
export const quantityImplausible = (items) => items.reduce((sum, i) => sum + (Number(i.grams) || 0), 0) > MAX_BOOK_GRAMS_PER_PRINT;

/**
 * Returns the percentage clamped to 0-100 (unreadable = 0)
 * @param {unknown} value
 * @returns {number} percentage clamped to 0-100 (unreadable = 0)
 */
const clampPercent = percentLimited;
/**
 * Run time of a job from start and end (only useful if the start is known exactly).
 * @param {Record<string, any>} job job with started_at and ended_at
 * @returns {number} seconds
 */
const exactDurationS = (job) => Math.round((Date.parse(job.ended_at) - Date.parse(job.started_at)) / 1000);
/**
 * Button row "Good / Flaws / Failed print".
 * @param {'b'|'r'} prefix b = book, r = rate
 * @param {number} id print number
 * @returns {{ text: string, data: string }[]}
 */
const resultButtonRow = (prefix, id) => [
  { text: '✓ Gut', data: `${prefix}:${id}:good` }, { text: '~ Mängel', data: `${prefix}:${id}:flawed` }, { text: '✗ Fehldruck', data: `${prefix}:${id}:failed` },
];

/**
 * Reason "already finished": print ran while the app was off (no start in the timeline), or the file arrived only after the end.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} job job
 * @returns {BookingReason}
 */
function endReason(db, job) {
  if (job.state === 'UNKNOWN') return REASON_UNSEEN;
  /** Is there an event of this kind? @param {string} kind */
  const seen = (kind) => db.prepare('SELECT 1 FROM job_events WHERE job_id = ? AND kind = ? LIMIT 1').get(job.id, kind);
  const startSeen = seen('start');
  if (!startSeen && seen('unwatched')) return { code: 'unwatched', text: 'Die App hat diesen Druck nie laufen sehen, der Drucker meldete nur sein Ende. Prüfe, ob er stattfand' };
  if (!startSeen) return { code: 'offline', text: 'Der Druck lief, als die App nicht lief. Sie hat ihn erst nach dem Ende bemerkt' };
  return { code: 'ended', text: 'Die Druckdatei kam erst nach dem Druckende. Automatisch gebucht wird nur, solange der Druck läuft' };
}
/**
 * A print of which only the end was seen: was there time for it since the print before on this printer?
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} job job
 * @param {number|null|undefined} planned run time of the file in seconds
 * @returns {BookingReason[]}
 */
function tooShort(db, job, planned) {
  if (job.seen_at !== null || !job.ended_at || !planned) return []; // seen running at some point: the run is real
  const before = db.prepare(`SELECT ended_at FROM printer_jobs WHERE printer_id = ? AND id <> ? AND seen_at IS NOT NULL AND end_unseen = 0 AND ended_at <= ?
    ORDER BY ended_at DESC LIMIT 1`).get(job.printer_id, job.id, job.ended_at);
  const free = before ? (Date.parse(job.ended_at) - Date.parse(String(before.ended_at))) / 1000 : Infinity;
  if (free >= planned) return [];
  const text = `Seit dem vorigen Druck vergingen nur ${Math.round(free / 60)} min, die Datei braucht ${Math.round(planned / 60)} min. Prüfe, ob er stattfand`;
  return [{ code: 'too_short', text }];
}
/** Book what the printer really printed from. @param {any} deps @param {number} jobId @param {number} printId @param {Map<number, number>} [short] */
function splitBooking(deps, jobId, printId, short) {
  try { deps.backupSplit(jobId, printId, short); } catch (e) { console.error('Ersatzrolle:', errorText(e)); }
}

/** Positions were shrunk here: the same duration again makes the total follow, also without a position left. @param {number[]} gone @param {any} print */
const recomputed = (gone, print) => (gone.length ? { duration_s: print.duration_s } : {});
/** Cancelled: book the share reached. Nobody knows how far it got: the booking from the start stays, the print asks for the amount.
 * @param {{ getRow: Function, updatePrint: Function, bookFailedShare: Function }} tools
 * @param {Record<string, any>} job
 * @param {number} printId
 * @returns {void}
 */
function settleAbort({ getRow, updatePrint, bookFailedShare }, job, printId) {
  if (job.percent != null) return bookFailedShare(job, printId);
  updatePrint(printId, { result: 'failed', notes: getRow('prints', printId).notes || UNKNOWN_ABORT_NOTE });
}

/**
 * Did someone rate the print while it was still running? It is booked as good at the start, anything else was chosen by a person.
 * @param {Record<string, any>} job job
 * @param {Record<string, any>} print print before the end changes it
 * @returns {boolean}
 */
const ratedWhileRunning = (job, print) => job.state === 'FINISH' && (!print.success || !!print.flawed);

/** Answer of an old rating button: what is saved and where to change it. @param {Record<string, any>} print @returns {string} Telegram-HTML */
function alreadyRated(print) {
  const bad = print.parts_ok == null ? PRINT_RESULT_LABEL.failed : 'teilweise gut';
  const label = print.success ? PRINT_RESULT_LABEL[print.flawed ? 'flawed' : 'good'] : bad;
  const reason = print.fail_reason ? ` (${escHtml(print.fail_reason)})` : '';
  return `Schon bewertet: <b>${label}</b>${reason}. Ändern kannst du das in der App unter Drucke.`;
}

/** Answer of an old booking button: a saved rating is named, a running or open one is only "recorded". @param {any} print @returns {string} */
const recordedReply = (print) => (print && print.review === REVIEW_DONE ? alreadyRated(print) : 'Ist schon erfasst ✓');

/**
 * Everything the end of the print changes about its booking: power, time, share of an abort, replacement spool and "please rate".
 * @param {{ deps: Record<string, any>, bookFailedShare: (job: any, printId: number) => void }} tools deps of createAssist and the share of an abort
 * @param {Record<string, any>} job job
 * @param {Record<string, any>} print print
 * @returns {void}
 */
function settleEnd({ deps, bookFailedShare }, job, print) {
  const { db, getRow, updatePrint, costsNewCompute } = deps;
  if (job.energy_wh != null) {
    db.prepare('UPDATE prints SET energy_wh = ?, grid_wh = ?, cost_power = ? WHERE id = ?')
      .run(job.energy_wh, job.grid_wh ?? null, round2(deps.energyCost(job.energy_wh, job.grid_wh, job)), print.id);
  }
  // exact duration from the printer; otherwise recalculate with the previous duration (power just arrived)
  if (job.start_exact && job.ended_at && !job.end_unseen) updatePrint(print.id, { duration_s: exactDurationS(job) });
  else costsNewCompute(print.id);
  const short = shortBefore(db, print.id); // before an abort shrinks the positions
  if (job.state === 'FAILED') settleAbort({ getRow, updatePrint, bookFailedShare }, job, print.id);
  splitBooking(deps, job.id, print.id, short);
  db.prepare(`UPDATE prints SET review = ${ratedWhileRunning(job, print) ? REVIEW_DONE : REVIEW_PENDING} WHERE id = ?`).run(print.id);
}

/** No spool to choose from: none entered, or the fitting ones sit in other printers. @param {number} away how many there @param {string} filament */
function noCandidate(away, filament) {
  if (!away) return { code: 'no_spool', text: `Für ${filament} ist keine passende Rolle eingetragen` };
  return { code: 'uncertain', text: `Für ${filament} ist die Rolle nicht eindeutig (sie steckt in einem anderen Drucker)` };
}

/**
 * Booking and rating prints.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {Record<string, Function>}
 */
export function createPrintBooking(deps, shared) {
  const { db, getRow, getSettings, DATA_DIR, PRINTFILES_DIR, savePrint, updatePrint, transaction } = deps;
  const { formatGrams, localDay, photo, planFor } = shared;
  const PHOTO_DIR = path.join(DATA_DIR, 'photos');
  // print IDs that are being finished right now: if the end arrives twice in quick succession (status message + poll),
  // a second pass would otherwise book usage and replacement spool twice during the photo (await)
  const finalizing = new Set();

  /**
   * Buttons for the message "print finished/cancelled", only if all spools are unambiguous.
   * @param {number} jobId job
   * @returns {Array<Array<{ text: string, data: string }>>}
   */
  function bookButtons(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (blindReasons(job).length) return [];
    const plan = planFor(job);
    if (!plan || plan.sug.filaments.some((f) => f.used_g >= MIN_BOOK_GRAMS && !f.best)) return [];
    return job.state === 'FINISH' ? [resultButtonRow('b', jobId)] : [[{ text: '✗ Als Fehldruck buchen', data: `b:${jobId}:failed` }]];
  }

  /**
   * Reply to booking: result, grams, costs and any spools that ran empty.
   * @param {string} result good | flawed | failed
   * @param {Array<{ grams: number }>} items booked items
   * @param {Record<string, any>} saved result of savePrint
   * @returns {string} Telegram-HTML
   */
  function bookedMessage(result, items, saved) {
    const grams = items.reduce((sum, i) => sum + i.grams, 0);
    return `✅ Gebucht als <b>${PRINT_RESULT_LABEL[result]}</b>: ${formatGrams(grams)} · ${formatEuro(saved.cost.total)}${emptiedHint(saved.emptied)}\n`
      + 'Projekt, Grund oder Notiz kannst du in der App unter Drucke ergänzen.';
  }

  /**
   * Book a job via button.
   * @param {number} jobId job
   * @param {string} result good | flawed | failed
   * @returns {string} reply (Telegram HTML)
   */
  function bookJob(jobId, result) {
    const job = getRow('printer_jobs', jobId);
    if (!job) return 'Druck vom Drucker nicht gefunden.';
    if (job.print_id) return recordedReply(getRow('prints', job.print_id));
    if (job.dismissed) return 'Der Druck wurde verworfen.';
    if (blindReasons(job).length) return `${blindReasons(job)[0].text}. Das geht in der App.`;
    const plan = planFor(job);
    if (!plan) return 'Keine Druckdatei. Erfasse den Druck in der App.';
    // cancelled print: filament only proportional to progress
    const percent = job.state === 'FINISH' ? 100 : clampPercent(job.percent);
    if (job.state !== 'FINISH' && job.percent == null) return 'Wie weit der Druck kam, weiß die App nicht. Erfasse ihn in der App.';
    const items = bookPositions(plan.sug.filaments, percent);
    if (items.some((i) => !i.spool_id)) return 'Eine Rolle ist unklar. Erfasse den Druck in der App.';
    if (quantityImplausible(items)) return 'Die Druckdatei nennt über 5 kg Filament, das stimmt wohl nicht. Prüfe das in der App und erfasse von Hand.';
    const exact = job.start_exact && job.ended_at && !job.end_unseen;
    const saved = savePrint({
      name: job.name, date: localDay(new Date(job.started_at)), duration_s: exact ? exactDurationS(job) : plan.plate.duration_s || 0, result, items,
      job_id: job.id, plate_id: plan.sug.plate_id, hotend_ids: plan.sug.hotend_ids, file_name: job.file_name, sale: 0,
      planned_s: exact && job.state === 'FINISH' ? plan.plate.duration_s : null,
    }, () => rememberBooking(db, job.id, plan.sug.filaments, percent));
    return bookedMessage(result, items, saved);
  }

  /**
   * Filament of the print file for a sentence: "Filament 2 (PETG, 120 g)".
   * @param {Record<string, any>} f filament from the spool suggestion
   * @param {number} i position in the file (from 0)
   * @returns {string}
   */
  const filamentText = (f, i) => `Filament ${i + 1} (${[f.vendor, f.type].filter(Boolean).join(' ') || 'unbekannte Sorte'}, ${formatGrams(f.used_g)})`;

  /**
   * Reason for a filament without a certain spool: no matching spool at all or only uncertain matches.
   * @param {Record<string, any>} f filament from the spool suggestion (candidates, best = null)
   * @param {number} i position in the file
   * @returns {BookingReason}
   */
  function spoolsReason(f, i) {
    const jump = { link: '#ams', button: 'Rolle zuordnen', color: f.color || null };
    const { here, away, detail } = unsureSpool(/** @type {any[]} */ (f.candidates || []));
    if (!here.length) return { ...noCandidate(away, filamentText(f, i)), ...jump };
    return { code: 'uncertain', text: `Für ${filamentText(f, i)} ist die Rolle nicht eindeutig (${detail})`, ...jump };
  }

  /**
   * Reasons from the print file: no filament, filament without a certain spool, implausible amount.
   * @param {{ sug: Record<string, any> }} plan print file with spool suggestion
   * @returns {BookingReason[]}
   */
  function planReasons(plan) {
    const filamente = plan.sug.filaments.map((f, i) => ({ f, i, grams: round1(f.used_g) })).filter((x) => x.grams >= MIN_BOOK_GRAMS);
    if (!filamente.length) return [REASON_NO_FILAMENT];
    const reasons = filamente.filter((x) => !x.f.best).map((x) => spoolsReason(x.f, x.i));
    if (quantityImplausible(filamente)) reasons.push(REASON_QUANTITY);
    return reasons;
  }


  /**
   * Reason without a readable print file: none present, deleted, or it names no filament.
   * @param {Record<string, any>} job job
   * @returns {BookingReason}
   */
  function fileReason(job) {
    if (!job.file_name) return { code: 'file', text: 'Keine Druckdatei vom Drucker' };
    if (!fs.existsSync(path.join(PRINTFILES_DIR, job.file_name))) return { code: 'file', text: 'Die Druckdatei ist nicht mehr da (gelöscht?)' };
    return REASON_NO_FILAMENT;
  }

  /**
   * Why is (or was) this job not booked automatically? Same path as autoBook: empty = autoBook books.
   * @param {Record<string, any>} job job
   * @param {{ atStart?: boolean }} [opts] atStart = autoBook itself: an already finished print counts as a reason
   * @returns {BookingReason[]} ordered by importance
   */
  function bookReasons(job, { atStart = false } = {}) {
    const reasons = [];
    if (Number(getSettings().auto_book ?? 1) !== 1) reasons.push(REASON_OUT);
    reasons.push(...skipReasons(job), ...blindReasons(job));
    if (atStart && job.ended_at && job.state !== 'UNKNOWN') reasons.push(endReason(db, job));
    const plan = planFor(job);
    reasons.push(...(plan ? [...planReasons(plan), ...tooShort(db, job, plan.plate.duration_s)] : [fileReason(job)]));
    return toRang(reasons);
  }

  /**
   * Reasons for the card of an open job: what is still missing, plus the reasons that only applied at start. If
   * everything is unambiguous by now, the earlier reasons as "resolved" (then record by hand, the spools are prefilled).
   * @param {Record<string, any>} job job (not yet recorded)
   * @param {(job: Record<string, any>) => BookingReason|null} [fileCloser] more precise reason without a file (is being fetched, error ...)
   * @returns {BookingReason[]}
   */
  function openBookReasons(job, fileCloser) {
    const then = rememberedReasons(job.book_reason);
    // "ran while the app was not running" can also be detected without a remembered reason (the file never arrived, autoBook did not run)
    /** A reason that can be told again later. @param {BookingReason} g */
    const missed = (g) => ['offline', 'unwatched'].includes(g.code) && !then.some((d) => d.code === g.code);
    const offline = job.ended_at && job.state !== 'UNKNOWN' ? [endReason(db, job)].filter(missed) : [];
    const now = [...offline, ...bookReasons(job)].map((g) => (g.code === 'file' && !job.file_name && fileCloser ? fileCloser(job) || g : g));
    const reasons = toRang([...then.filter((g) => REASON_ONLY_AT_START.includes(g.code)), ...now]);
    if (reasons.length) return reasons;
    if (!then.length) return [{ code: 'unknown', text: 'Beim Druckstart passte etwas nicht (Grund nicht gespeichert). Jetzt ist alles eindeutig, erfasse den Druck' }];
    return then.map((g) => ({ code: 'resolved', text: `Beim Druckstart: ${g.text}, inzwischen behoben. Erfasse den Druck jetzt (Rollen sind vorbelegt)` }));
  }

  /**
   * Remember the reasons on the job (for the card), only on a change.
   * @param {number} jobId job
   * @param {BookingReason[]} reasons
   * @returns {void}
   */
  function rememberReasons(jobId, reasons) {
    const text = JSON.stringify(reasons.map((g) => ({ code: g.code, text: g.text })));
    db.prepare('UPDATE printer_jobs SET book_reason = ? WHERE id = ? AND book_reason IS NOT ?').run(text, jobId, text);
  }

  /**
   * Book as "good" automatically at print start (setting auto_book, default on) so the stock
   * is right during the print already. If something speaks against it (bookReasons), recording by hand remains; the reasons
   * are remembered on the job and shown on its card.
   * @param {number} jobId job
   * @param {{ fileInTime?: boolean, onDue?: (plan: object) => void }} [opts] fileInTime = the file arrived while the print ran: an end since
   *   then does not speak against it; onDue = nothing speaks against the booking, it follows now
   * @returns {number|null} new print or null
   */
  function autoBook(jobId, { fileInTime = false, onDue } = {}) {
    const job = getRow('printer_jobs', jobId);
    if (!job || job.print_id || job.dismissed) return null;
    const reasons = bookReasons(job, { atStart: !fileInTime });
    if (reasons.length) {
      rememberReasons(job.id, reasons);
      if (reasons.some((g) => g.code === 'quantity')) console.warn(`Drucker: „${job.name}“ nicht automatisch gebucht. Die Druckdatei nennt über 5 kg Filament (bitte prüfen)`);
      return null;
    }
    const plan = planFor(job);
    onDue?.(plan);
    const items = bookPositions(plan.sug.filaments, 100);
    const saved = savePrint({
      name: job.name, date: localDay(new Date(job.started_at)), duration_s: plan.plate.duration_s || 0, result: 'good', items, job_id: job.id,
      plate_id: plan.sug.plate_id, hotend_ids: plan.sug.hotend_ids, file_name: job.file_name, delete_file: false, sale: 0,
      planned_s: job.start_exact ? plan.plate.duration_s : null,
    }, (printId) => {
      db.prepare(`UPDATE prints SET review = ${REVIEW_RUNNING} WHERE id = ?`).run(printId);
      rememberBooking(db, job.id, plan.sug.filaments, 100);
    });
    console.log(`Drucker: „${job.name}“ beim Start gebucht (Druck ${saved.id})`);
    return saved.id;
  }

  /**
   * Cancelled: as failed print, filament proportional to the progress reached.
   * @param {Record<string, any>} job job
   * @param {number} printId print
   * @returns {void}
   */
  function bookFailedShare(job, printId) {
    const percent = clampPercent(job.percent);
    /** Share of an amount that was printed before the abort. */
    const shrink = (/** @type {number} */ grams) => round1((grams * percent) / 100);
    const gone = shrinkGoneItems(db, printId, shrink), // spools reported used up during the print stay used up
      items = db.prepare('SELECT id, spool_id, grams FROM print_items WHERE print_id = ?').all(printId).filter((i) => !gone.includes(i.id));
    updatePrint(printId, { result: 'failed', ...recomputed(gone, getRow('prints', printId)), items: items.map((i) => ({ ...i, grams: shrink(i.grams) })) });
  }

  /**
   * Finish once (see finalizeJob): the booking in one transaction, the photo afterwards (it takes its time).
   * @param {Record<string, any>} job job
   * @param {Record<string, any>} print print
   * @param {boolean} late after a restart: no photo, the camera shows what the printer does now
   * @returns {Promise<{ printId: number, photo: Buffer|null }>}
   */
  async function finalizeOnce(job, print, late) {
    transaction(() => settleEnd({ deps, bookFailedShare }, job, print));
    const image = late ? null : await photo(job.printer_id);
    // Only save the photo if there is enough space (the message gets it anyway)
    if (image && (!deps.canWrite || deps.canWrite(image.length))) savePrintPhoto(db, PHOTO_DIR, print.id, image);
    return { printId: print.id, photo: image };
  }

  /**
   * Print has ended: real time, power, on cancel filament proportional, photo; afterwards "please rate".
   * @param {number} jobId job
   * @param {boolean} [late] caught up after a restart
   * @returns {Promise<{ printId: number, photo: Buffer|null }|null>} null = nothing to finish
   */
  async function finalizeJob(jobId, late = false) {
    const job = getRow('printer_jobs', jobId);
    if (!job || !job.print_id) return null;
    const print = getRow('prints', job.print_id);
    if (!print || finalizing.has(print.id)) return null;
    // recorded by hand while it was still printing: the choice stays, a spool that took over still gets its share
    if (print.review !== REVIEW_RUNNING) { if (job.ended_at) splitBooking(deps, job.id, print.id); return null; }
    finalizing.add(print.id);
    try { return await finalizeOnce(job, print, late); } finally { finalizing.delete(print.id); }
  }

  /**
   * Buttons for rating an automatically booked print.
   * @param {number} printId print
   * @returns {Array<Array<{ text: string, data: string }>>}
   */
  const rateButtons = (printId) => [resultButtonRow('r', printId)];

  /**
   * Rate a print via button.
   * @param {number} printId print
   * @param {string} result good | flawed | failed
   * @returns {string} reply (Telegram HTML)
   */
  function ratePrint(printId, result) {
    const print = getRow('prints', printId);
    if (!print) return 'Druck nicht gefunden (gelöscht?).';
    if (print.review === REVIEW_RUNNING || jobRunning(db, print.id)) return 'Der Druck läuft noch.';
    if (print.review !== REVIEW_PENDING) return alreadyRated(print); // an old button never changes a saved rating
    updatePrint(print.id, { result });
    db.prepare(`UPDATE prints SET review = ${REVIEW_DONE} WHERE id = ?`).run(print.id);
    return `✅ Bewertet: <b>${PRINT_RESULT_LABEL[result]}</b>.${result === 'good' ? '' : ' Grund und Notiz kannst du in der App unter Drucke ergänzen.'}`;
  }

  /**
   * Path of the photo of a print (null = none).
   * @param {number} printId print
   * @returns {string|null}
   */
  function photoPath(printId) {
    const print = getRow('prints', printId);
    // only plain file names, protects against paths outside the photo folder
    if (!print || !print.photo || !/^[\w.-]+\.jpg$/.test(print.photo)) return null;
    const file = path.join(PHOTO_DIR, print.photo);
    return fs.existsSync(file) ? file : null;
  }

  return { bookButtons, bookJob, autoBook, bookReasons, openBookReasons, finalizeJob, rateButtons, ratePrint, photoPath };
}
