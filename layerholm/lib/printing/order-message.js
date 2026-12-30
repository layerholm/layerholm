// Message "print finished / cancelled" with times, power, file, usage and new state of the spools, including buttons
// (rate, book, time-lapse). Part of lib/printing/orders.js.
import { worthTelling, bookOnFile } from './end-due.js';
import fs from 'node:fs';
import path from 'node:path';
import { jobTitle } from '../printers/printer-state.js';
import { isConfigured } from '../printers/adapters/index.js';
import { sleep, errorText, formatGramsText, TZ, lowLimit, onShelf, percentLimited } from '../util/util.js';
import { multicolorNameNow } from '../core/terms.js';
import { BOOK_BY_BUTTON, RATE_BY_BUTTON, withoutButtonWording } from '../mail/notify-words.js';
import { reportedForJob } from '../inventory/job-use.js';
import { placeWithPrinter } from '../db/slot-place.js';

/** Mention a deviation from the planned print time only from this many minutes */
const PLAN_DIFF_MIN = 3;
/** Do not report smaller estimated amounts (purge leftovers, rounding) */
const MIN_REPORTED_G = 0.5;
/** Wait for the print file: check this often, this long in between (at most 2 minutes in total) */
const FILE_WAIT_TRIES = 24;
const FILE_WAIT_STEP_MS = 5000;
/** Text that is replaced in the HTML version by the hint to the booking buttons */
const UNKNOWN_ABORT = '⛔ abgebrochen, wie weit der Druck kam, weiß die App nicht';
const NOT_BOOKED_HTML_RE = /<i>Noch nicht gebucht[^<]*<\/i>/;

/** What the booked amount covers and what to do now. @param {boolean} ok @param {boolean} known @returns {[string, string]} */
function bookedTexts(ok, known) {
  if (!known) return [' (volle Menge vom Start)', 'Trag in der App ein, wie viel wirklich verbraucht wurde.'];
  return [ok ? '' : ' (bis zum Abbruch)', `Schon gebucht. Rollen prüfen und bewerten ${RATE_BY_BUTTON}.`];
}

/**
 * Build one message in two versions at the same time: plain text (ntfy) and HTML (Telegram).
 * @param {(s: string) => string} escapeHtml
 * @returns {{ both: (plain: string, rich?: string) => void, gap: () => void, result: () => { text: string, html: string } }}
 */
function messageLines(escapeHtml) {
  const text = [], html = [];
  return {
    both: (plain, rich = escapeHtml(plain)) => { text.push(plain); html.push(rich); },
    gap: () => { text.push(''); html.push(''); },
    result: () => ({ text: text.join('\n'), html: html.join('\n') }),
  };
}

/** Duration in seconds, only if start and end are known exactly. @type {(job: any) => number|null} */
const jobDurationS = (job) => (job.start_exact && !job.end_unseen ? Math.max(0, (Date.parse(job.ended_at) - Date.parse(job.started_at)) / 1000) : null);

/**
 * The print is over but nobody saw how it ended: say so, show what is booked.
 * @param {any} job
 * @param {(s: string) => string} escH
 * @returns {any}
 */
function buildUnseenMsg(job, escH) {
  const msg = messageLines(escH);
  msg.both(`📄 ${job.file_name || job.name}${job.plate ? ` · Platte ${job.plate}` : ''}`);
  msg.both('Die App hat das Ende nicht gesehen, die Verbindung war weg. Sieh bitte nach, ob der Druck fertig wurde.');
  const booked = !!job.print_id;
  const hint = booked ? 'Gebucht ist die volle Menge. Bewerte den Druck. War es ein Abbruch, passe die Menge in der App an.'
    : 'Noch nicht gebucht. Prüfe den Druck und erfasse ihn in der App.';
  msg.gap();
  msg.both(hint, `<i>${escH(hint)}</i>`);
  const { text, html } = msg.result();
  return { title: `❓ Druck beendet, Ende nicht gesehen: ${jobTitle(job.name)}`, tags: ['warning'], hash: booked ? '#prints' : '#print', text, html };
}
/**
 * A booking a process end cut off: book the start now; if the end has passed too, finish the print right after.
 * @param {Record<string, any>} assist
 * @param {ReturnType<typeof import('./end-due.js').createEndDue>} due
 * @param {number} jobId
 * @param {boolean} endThrough
 */
async function bookMissed(assist, due, jobId, endThrough) {
  if (!bookOnFile(assist, jobId, true)) return;
  if (endThrough) await assist.finalizeJob(jobId, true);
  due.booked(jobId);
}

/**
 * Message about a print whose end nobody saw, with rating buttons if it is booked.
 * @param {{ getRow: (t: string, id: number) => any, getAssist: () => any, prTag: (pid: number|null) => string, notify: Function,
 *   build: (jobId: number) => any, due: { told: (jobId: number) => void } }} ctx
 * @param {number} jobId
 * @returns {Promise<any>} result of notify
 */
async function announceUnseen({ getRow, getAssist, prTag, notify, build, due }, jobId) {
  const job = getRow('printer_jobs', jobId), assist = getAssist();
  const msg = build(jobId);
  if (job.print_id) msg.buttons = assist.rateButtons(job.print_id);
  assist.onJobDone(jobId);
  msg.title += prTag(job.printer_id);
  const sent = notify('print', `job:${jobId}`, msg); // stored before it returns, the mark can go
  due.told(jobId);
  return sent;
}

/** Line of a message sent after a restart */
const LATE_NOTE = 'Nachgeholt: Die App wurde beim Ende dieses Drucks neu gestartet.';

/**
 * Usage of a filament whose spool is unclear.
 * @param {any} f filament of the print file
 * @param {number} g grams
 * @returns {string}
 */
const unclearSpoolLine = (f, g) => `• ${[f.vendor, f.type].filter(Boolean).join(' ') || 'Filament'} ${f.color || ''}: ${formatGramsText(g)} (Rolle unklar)`;

/**
 * How many new spools of the same type are on the shelf, besides this one.
 * @param {any} db
 * @param {any} spool
 * @param {boolean} lentOn is the function "lent" on
 * @returns {number}
 */
function newSpares(db, spool, lentOn) {
  return db.prepare(`SELECT lent_to FROM spools WHERE status = 'new' AND is_sample = 0 AND id <> ? AND namekey(manufacturer) = namekey(?)
    AND namekey(material) = namekey(?) AND namekey(COALESCE(color,'')) = namekey(?)`).all(spool.id, spool.manufacturer, spool.material, spool.color || '')
    .filter(onShelf(lentOn)).length;
}

/**
 * The message of the end: rating buttons for a booked print, otherwise booking buttons, and the time-lapse button.
 * @param {Record<string, any>} parts from createOrderMessage
 * @param {number} jobId
 * @param {{ printId: number, photo?: Buffer|null }|null} finished
 * @param {boolean} late after a restart: no camera image, it would show what the printer does now
 * @returns {Promise<any>}
 */
async function doneMessage({ getRow, getAssist, getTimelapse, prTag, build, addRatingParts, addBookingParts }, jobId, finished, late) {
  const assist = getAssist(), msg = build(jobId), job = getRow('printer_jobs', jobId);
  // late: the booking may have been through before the restart, then only the rating is open
  const open = late && job.print_id && /** @type {any} */ (getRow('prints', job.print_id))?.review === 1;
  const rate = finished || (open ? { printId: job.print_id } : null);
  if (rate) addRatingParts(msg, assist, rate);
  else await addBookingParts(msg, assist, jobId, late);
  const timelapse = getTimelapse();
  if (timelapse && timelapse.available()) msg.buttons = [...(msg.buttons || []), [{ text: '🎞 Zeitraffer zeigen', data: `tl:j${jobId}` }]];
  msg.title += prTag(job.printer_id) || '';
  if (late) { msg.text += `\n\n${LATE_NOTE}`; msg.html += `\n\n<i>${LATE_NOTE}</i>`; }
  return msg;
}

/**
 * Carry out what a process end has cut off (lib/printing/end-due.js).
 * @param {Parameters<typeof announceUnseen>[0] & { due: ReturnType<typeof import('./end-due.js').createEndDue> }} parts
 * @param {(jobId: number, late: boolean) => Promise<any>} sendJobDone
 * @returns {(jobId: number) => Promise<any>} message about an unseen end
 */
function resumeMissed(parts, sendJobDone) {
  /** Message about an unseen end. @param {number} jobId */
  const sendUnseen = (jobId) => announceUnseen(parts, jobId);
  parts.due.finishOpen({ book: (jobId, endThrough) => bookMissed(parts.getAssist(), parts.due, jobId, endThrough),
    end: (jobId) => sendJobDone(jobId, true), tell: sendUnseen });
  return sendUnseen;
}

/**
 * Message "print finished".
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {(table: string, id: number) => any} ctx.getRow
 * @param {string} ctx.PRINTFILES_DIR
 * @param {string} ctx.THUMB_DIR
 * @param {(spool: object) => number|null} ctx.effRemaining
 * @param {(spool: object) => string} ctx.spoolLabel
 * @param {number} ctx.DEFAULT_SPOOL_G
 * @param {(name: string) => any} ctx.parseFile
 * @param {Function} ctx.suggestFor
 * @param {(jobId: number) => void} ctx.queueHintAfter
 * @param {(pid?: number) => any} ctx.printerConfig
 * @param {(pid: number|null) => string} ctx.prTag
 * @param {(seconds: number) => string} ctx.fmtDur
 * @param {(s: string) => string} ctx.escH
 * @param {object} ctx.notifications notifyConfig, notify
 * @param {object} ctx.power closeJobEnergy
 * @param {() => any} ctx.getAssist
 * @param {() => any} ctx.getTimelapse
 * @param {(key: string) => boolean} ctx.featOn is this function switched on
 * @param {{ fetching: Set<number> }} ctx.state shared state of the jobs (which file is being fetched right now)
 * @param {(jobId: number) => Promise<void>} ctx.fetchJobFile
 * @param {ReturnType<typeof import('./end-due.js').createEndDue>} ctx.due marks of ends that are not yet through
 * @returns {{ buildJobDoneMsg: (jobId: number) => any, sendJobDone: (jobId: number) => Promise<any>,
 *   sendUnseen: (jobId: number) => Promise<any> }}
 */
export function createOrderMessage({ db, getRow, PRINTFILES_DIR, THUMB_DIR, effRemaining, spoolLabel, DEFAULT_SPOOL_G, parseFile, suggestFor,
  queueHintAfter, printerConfig, prTag, fmtDur, escH, notifications, power, getAssist, getTimelapse, state, fetchJobFile, featOn, due }) {
  const { notifyConfig, notify } = notifications;
  const { closeJobEnergy } = power;
  /** Clock time of a moment in local time. @type {(iso: string) => string} */
  const hourMinute = (iso) => new Date(iso).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  /** Day and month of a point in time in local time. @type {(iso: string) => string} */
  const dayOf = (iso) => new Date(iso).toLocaleDateString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit' });

  /**
   * Plate from the print file (planned time, filaments).
   * @param {any} job
   * @returns {any|null} null without a file
   */
  function jobPlate(job) {
    const fileOk = job.file_name && fs.existsSync(path.join(PRINTFILES_DIR, job.file_name));
    if (!fileOk) return null;
    const plates = parseFile(job.file_name).plates || [];
    return plates.find((p) => p.index === job.plate) || plates[0] || null;
  }
  /**
   * Line "🕒 start - end · duration", for a finished print also the deviation from the planned time.
   * @param {ReturnType<typeof messageLines>} msg
   * @param {any} job
   * @param {number|null} durationS
   * @param {any} plate
   * @param {boolean} ok finished (not cancelled)
   * @returns {void}
   */
  function addJobTimes(msg, job, durationS, plate, ok) {
    if (job.end_unseen) { msg.both(`🕒 Start ${dayOf(job.started_at)} ${hourMinute(job.started_at)} · Ende nicht genau bekannt`); return; }
    const sameDay = dayOf(job.started_at) === dayOf(job.ended_at);
    const startText = job.start_exact ? `${sameDay ? '' : `${dayOf(job.started_at)} `}${hourMinute(job.started_at)}` : 'unbekannt';
    const durationText = durationS !== null ? ` · ${fmtDur(durationS)}` : '';
    msg.both(`🕒 ${startText} – ${hourMinute(job.ended_at)}${durationText}`, `🕒 <b>${escH(startText)} – ${hourMinute(job.ended_at)}</b>${durationText}`);
    if (!plate || !plate.duration_s || durationS === null || !ok) return;
    const diffMin = Math.round((durationS - plate.duration_s) / 60);
    const diffText = Math.abs(diffMin) >= PLAN_DIFF_MIN ? ` (${diffMin > 0 ? '+' : '−'}${fmtDur(Math.abs(diffMin) * 60)})` : '';
    msg.both(`   geplant ${fmtDur(plate.duration_s)}${diffText}`);
  }
  /**
   * Line "⚡ kWh · avg W" if the power of the job was measured.
   * @param {ReturnType<typeof messageLines>} msg
   * @param {any} job
   * @param {number|null} durationS
   * @returns {void}
   */
  function addJobEnergy(msg, job, durationS) {
    if (job.energy_wh == null) return;
    const kwh = (job.energy_wh / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const averageW = durationS ? Math.round(job.energy_wh / (durationS / 3600)) : null;
    const averageText = averageW ? ` · Ø ${averageW} W` : '';
    msg.both(`⚡ ${kwh} kWh${averageText}`, `⚡ <b>${kwh} kWh</b>${averageText}`);
  }
  /**
   * Line "• spool [location]: 12 g -> 300 g left (30 %)".
   * @param {ReturnType<typeof messageLines>} msg
   * @param {any} spool
   * @param {number} grams
   * @param {number|null} afterG remainder afterwards, null = unknown
   * @param {Map<number, string>} units AMS units: number -> name
   * @returns {void}
   */
  function addSpoolUsageLine(msg, spool, grams, afterG, units) {
    const where = spool.ams_unit_id ? placeWithPrinter(db, spool.ams_unit_id, `${units.get(spool.ams_unit_id) || multicolorNameNow()}·${spool.ams_slot}`) : (spool.location || '');
    const percent = afterG === null ? 0 : Math.round((afterG / (spool.weight_g || DEFAULT_SPOOL_G)) * 100);
    const restPlain = afterG === null ? '' : ` → noch ${formatGramsText(afterG)} (${percent} %)`;
    const restHtml = afterG === null ? '' : ` → noch <b>${formatGramsText(afterG)}</b> (${percent} %)`;
    msg.both(`• ${spoolLabel(spool)}${where ? ` [${where}]` : ''}: ${formatGramsText(grams)}${restPlain}`,
      `• ${escH(spoolLabel(spool))}${where ? ` <i>${escH(where)}</i>` : ''}\n   ${formatGramsText(grams)}${restHtml}`);
    if (Number(spool.weigh_g) > 0) {
      const t = `⚖ laut App leer, der Drucker zog aber weiter (${formatGramsText(Number(spool.weigh_g))} nicht abgebucht). Wiegen und Rest eintragen`;
      msg.both(`   ${t}`, `   <b>${escH(t)}</b>`);
    }
  }
  /**
   * Already booked at start: booked amounts, the rest is already the new state.
   * @param {ReturnType<typeof messageLines>} msg
   * @param {any[]} booked booked items { grams, spool_id }
   * @param {boolean} ok
   * @param {Map<number, string>} units
   * @param {boolean} [known] false = cancelled, nobody knows how far it got
   */
  function addBookedUsage(msg, booked, ok, units, known = true) {
    const [scope, hint] = bookedTexts(ok, known); msg.gap();
    msg.both(`🧵 Gebucht${scope}:`, `🧵 <b>Gebucht${scope}</b>`);
    let total = 0;
    for (const item of booked) {
      const spool = getRow('spools', item.spool_id);
      if (!spool) continue;
      addSpoolUsageLine(msg, spool, item.grams, effRemaining(spool), units);
      total += item.grams;
    }
    if (booked.length > 1) msg.both(`   zusammen ${formatGramsText(total)}`);
    msg.gap();
    msg.both(withoutButtonWording(hint), `<i>${hint}</i>`); // only Telegram shows the buttons; ntfy, mail and webhooks get the plain text
  }
  /**
   * Usage according to the print file (proportional on cancel), summarized per detected spool.
   * @param {any} plate
   * @param {number} printerId
   * @param {number} percent
   * @returns {{ perSpool: Map<number, number>, unknown: Array<{ f: any, g: number }> }}
   */
  function estimatedUsage(plate, printerId, percent) {
    const perSpool = new Map(), unknown = [];
    for (const f of suggestFor(plate, printerId).filaments) {
      const grams = (f.used_g * percent) / 100;
      if (grams < MIN_REPORTED_G) continue;
      if (f.best) perSpool.set(f.best, (perSpool.get(f.best) || 0) + grams); else unknown.push({ f, g: grams });
    }
    return { perSpool, unknown };
  }
  /** Warning "almost empty" with the number of new spools of the same type in stock. @param {any} spool @returns {string} */
  function lowSpoolWarning(spool) {
    const spare = newSpares(db, spool, featOn('lent'));
    return `⚠ ${spoolLabel(spool)} fast leer, ${spare ? `im Lager noch ${spare} neue` : 'keine neue im Lager'}`;
  }
  /**
   * Estimated usage per spool with new state and warnings for almost empty spools.
   * @param {ReturnType<typeof messageLines>} msg
   * @param {any} plate
   * @param {any} job
   * @param {boolean} ok
   * @param {number} percent
   * @param {Map<number, string>} units
   * @returns {void}
   */
  function addEstimatedUsage(msg, plate, job, ok, percent, units) {
    const { perSpool, unknown } = estimatedUsage(plate, job.printer_id, percent);
    const lowG = notifyConfig().low_g;
    msg.gap();
    msg.both(`🧵 Verbrauch${ok ? '' : ' (bis zum Abbruch, geschätzt)'}:`, `🧵 <b>Verbrauch${ok ? '' : ' (bis zum Abbruch, geschätzt)'}</b>`);
    const warnings = [];
    let total = 0;
    for (const [spoolId, grams] of perSpool) {
      const spool = getRow('spools', spoolId);
      const rest = effRemaining(spool);
      const afterG = rest === null ? null : Math.max(0, rest + Math.min(grams, reportedForJob(db, job.id, spoolId)) - grams); // reported during this job: off already
      addSpoolUsageLine(msg, spool, grams, afterG, units);
      total += grams;
      if (afterG !== null && afterG <= lowLimit(spool.weight_g, lowG)) warnings.push(lowSpoolWarning(spool));
    }
    for (const { f, g } of unknown) { msg.both(unclearSpoolLine(f, g)); total += g; }
    if (perSpool.size + unknown.length > 1) msg.both(`   zusammen ${formatGramsText(total)}`);
    if (!warnings.length) return;
    msg.gap();
    warnings.forEach((w) => msg.both(w));
  }
  /**
   * Not booked yet: usage according to the print file (or a note that it is unknown) and what to do now.
   * @param {ReturnType<typeof messageLines>} msg
   * @param {any} plate
   * @param {any} job
   * @param {boolean} ok
   * @param {number} percent
   * @param {Map<number, string>} units
   * @returns {void}
   */
  function addUnbookedUsage(msg, plate, job, ok, percent, units) {
    if (!ok && job.percent == null) msg.gap(); // no share to estimate with
    else if (plate && plate.filaments && plate.filaments.length) addEstimatedUsage(msg, plate, job, ok, percent, units);
    else {
      msg.gap();
      msg.both(job.file_error ? 'Verbrauch unbekannt: Druckdatei konnte nicht geholt werden.' : 'Verbrauch unbekannt: keine Druckdatei.');
    }
    msg.gap();
    const hint = ok ? 'Noch nicht gebucht. In der App erfassen und Projekt zuordnen.' : 'Als Fehldruck erfassen, damit der Verbrauch abgebucht wird.';
    msg.both(hint, `<i>${hint}</i>`);
  }
  /**
   * Title, tags and jump target of the message.
   * @param {any} job
   * @param {boolean} ok
   * @param {string} hash page in the app
   * @param {ReturnType<typeof messageLines>} msg
   * @returns {any}
   */
  function jobDoneResult(job, ok, hash, msg) {
    const { text, html } = msg.result();
    return ok
      ? { title: `✅ Druck fertig: ${jobTitle(job.name)}`, tags: ['white_check_mark'], hash, text, html }
      : { title: `⚠ Druck abgebrochen: ${jobTitle(job.name)}`, tags: ['warning'], priority: 4, hash, text, html };
  }
  /**
   * Finished/cancelled message for a print job: times, power, file, usage per spool.
   * @param {number} jobId
   * @returns {import('../mail/notify.js').NotifyMessage & { tags: string[], hash: string, text: string, html: string }}
   */
  function buildJobDoneMsg(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (job.state === 'UNKNOWN') return buildUnseenMsg(job, escH);
    const ok = job.state === 'FINISH';
    const percent = ok ? 100 : percentLimited(job.percent);
    const msg = messageLines(escH);
    const durationS = jobDurationS(job);
    const plate = jobPlate(job);
    addJobTimes(msg, job, durationS, plate, ok);
    addJobEnergy(msg, job, durationS);
    if (!ok) msg.both(job.percent == null ? UNKNOWN_ABORT : `⛔ abgebrochen bei ${Math.round(percent)} %`);
    msg.both(`📄 ${job.file_name || job.name}${job.plate ? ` · Platte ${job.plate}` : ''}`);
    const units = new Map(db.prepare('SELECT id, name FROM ams_units').all().map((u) => [u.id, u.name]));
    const booked = job.print_id ? db.prepare('SELECT pi.grams, pi.spool_id FROM print_items pi WHERE pi.print_id = ?').all(job.print_id) : null;
    if (booked && booked.length) {
      addBookedUsage(msg, booked, ok, units, ok || job.percent != null);
      return jobDoneResult(job, ok, '#prints', msg);
    }
    if (job.doubt) msg.both('Die App weiß nicht, ob das der schon gebuchte Druck mit diesem Namen war. Erfasse ihn nur, wenn du zweimal gedruckt hast.');
    addUnbookedUsage(msg, plate, job, ok, percent, units);
    return jobDoneResult(job, ok, '#print', msg);
  }
  /**
   * The print file normally arrives during the print already, otherwise wait briefly for it (at most 2 min).
   * @param {number} jobId
   * @returns {Promise<void>}
   */
  async function waitForJobFile(jobId) {
    for (let i = 0; i < FILE_WAIT_TRIES; i++) {
      const job = getRow('printer_jobs', jobId);
      const config = printerConfig(job.printer_id);
      if (job.file_name || (job.file_error && !state.fetching.has(jobId)) || !isConfigured(config) || !config.fetch) break;
      if (!state.fetching.has(jobId)) fetchJobFile(jobId);
      await sleep(FILE_WAIT_STEP_MS);
    }
  }
  /** Preview image from the print file, used as a substitute if there is no camera image. @param {number} printId @returns {Buffer|null} */
  function printThumb(printId) {
    const print = getRow('prints', printId);
    const file = print && print.thumb ? path.join(THUMB_DIR, print.thumb) : null;
    return file && fs.existsSync(file) ? fs.readFileSync(file) : null;
  }
  /**
   * Already booked and finished: ask for a rating.
   * @param {any} msg
   * @param {any} assist lib/bot/assist.js
   * @param {{ printId: number, photo?: Buffer|null }} finished result of assist.finalizeJob
   * @returns {void}
   */
  function addRatingParts(msg, assist, finished) {
    msg.buttons = assist.rateButtons(finished.printId);
    msg.photo = finished.photo || printThumb(finished.printId);
    msg.title = msg.title.replace(/^✅ Druck fertig/, '✅ Druck fertig, bitte bewerten');
  }
  /**
   * Not booked yet: buttons for booking (spools as suggested) and a camera image.
   * @param {any} msg
   * @param {any} assist
   * @param {number} jobId
   * @param {boolean} late no camera image
   * @returns {Promise<void>}
   */
  async function addBookingParts(msg, assist, jobId, late) {
    try { msg.buttons = assist.bookButtons(jobId); } catch (e) { console.error('Buchen-Knöpfe:', errorText(e)); }
    if (msg.buttons && msg.buttons.length) {
      msg.html = msg.html.replace(NOT_BOOKED_HTML_RE, `<i>Noch nicht gebucht. ${BOOK_BY_BUTTON}</i>`);
    }
    if (!late) msg.photo = await assist.photo(getRow('printer_jobs', jobId).printer_id);
  }
  /**
   * Send the finished message: close the power measurement, wait for the print file, finish the print (if already booked),
   * attach buttons and image. Send the time-lapse only on a button press, since the video often appears shortly after this message.
   * late = the app ended before all of this was through: nothing is measured, fetched, photographed or armed any more.
   * @param {number} jobId
   * @param {boolean} [late]
   * @returns {Promise<any>} result of notify
   */
  async function sendJobDone(jobId, late = false) {
    if (late) due.meteredEnergy(jobId);
    else await closeJobEnergy(jobId).catch((e) => console.error('Strom des Drucks nicht abgeschlossen:', errorText(e)));
    if (!late) await waitForJobFile(jobId);
    const assist = getAssist();
    let finished = null, booked = true;
    try { finished = await assist.finalizeJob(jobId, late); } catch (e) { booked = false; console.error('Druck abschließen:', errorText(e)); }
    const msg = await doneMessage(parts, jobId, finished, late);
    if (!late) assist.onJobDone(jobId);
    // the key lets the message out once, also across restarts
    const sent = !late || worthTelling(getRow('printer_jobs', jobId)) ? await notify('print', `job:${jobId}`, msg) : false;
    due.tickOff(jobId, booked, () => queueHintAfter(jobId));
    return sent;
  }
  const parts = { getRow, getAssist, getTimelapse, prTag, build: buildJobDoneMsg, addRatingParts, addBookingParts };
  const sendUnseen = resumeMissed({ ...parts, notify: notifications.notify, due }, sendJobDone);
  return { buildJobDoneMsg, sendJobDone, sendUnseen };
}
