// Evaluation of the ongoing status reports of a printer: report a pause with reason and camera image,
// hint when a print starts during quiet hours, note the start of idle time, report printer errors (HMS),
// "bed cooled, part can come off" and trigger the sync of AMS and chips.
import { monoMs } from '../util/clock.js';
import { jobTitle, printErrorCode } from './printer-state.js';
import { hmsHelpUrl } from './hms-texts.js';
import { sleep, errorText } from '../util/util.js';
import { movingAs } from '../inventory/spool-moves.js';
import { MINUTE_MS, HOUR_MS } from '../bot/assist-shared.js';

// Pause: report at most every 5 min; error codes often arrive a few reports later, so wait up to 10 x 2 s
// (tests set shorter values via deps.pauseReasonPolls / deps.pauseReasonPollMs, in operation both are absent)
const PAUSE_NOTIFY_GAP_MS = 5 * MINUTE_MS;
const PAUSE_REASON_POLLS = 10;
const PAUSE_REASON_POLL_MS = 2000;
/**
 * Name of the print a printer shows right now.
 * @param {any} live live state of the printer
 * @returns {string|null}
 */
function printName(live) {
  const print = (live || {}).print || {};
  return print.title || jobTitle(print.file);
}
// Stage 255 means "no stage"
const STAGE_NONE = 255;
// Expensive evaluations (AMS, chips, errors, bed) only every 3 s, the printer reports several times per second
const REPORT_SUMMARY_GAP_MS = 3000;
// After 4 h we no longer wait for cooling (the message would come too late to be useful)
const COOL_WATCH_MAX_MS = 4 * HOUR_MS;
// only watch from 3 °C above the limit, otherwise "cooled" would fire immediately
const COOL_START_MARGIN_C = 3;

// Print stage (stg_cur / mc_print_sub_stage), often the only hint at the reason during a pause
const PAUSE_STAGE = {
  5: 'Pause durch Befehl im G-Code (M400)', 6: 'Filament ist ausgegangen', 16: 'Von Hand pausiert (Display, App oder Bambu Handy)',
  17: 'Frontabdeckung abgefallen', 20: 'Störung der Düsentemperatur', 21: 'Störung der Betttemperatur', 23: 'Schrittverlust erkannt',
  26: 'Verbindung zum AMS verloren', 27: 'Hotend-Lüfter zu langsam', 28: 'Fehler bei der Kammertemperatur', 30: 'Pause durch Befehl im G-Code (M601)',
  32: 'Filament um die Düse gewickelt', 33: 'Fehler am Filamentschneider', 34: 'Fehler in der ersten Schicht erkannt', 35: 'Düse verstopft',
};
// Stages in which the printer checks something; if it pauses there, the check has usually failed
const CHECK_STAGE = {
  11: 'Druckplatte wird erkannt: falsche oder keine Platte, oder Platte passt nicht zum Slicer?', 41: 'Prüfung Schnellverschluss', 42: 'Prüfung Tür und Abdeckung',
  44: 'Prüfung der Druckplatte / Plattform', 52: 'Materialprüfung', 55: 'Prüfung der Materialposition', 10: 'Prüfung der ersten Schicht',
  9: 'Scan der Bettoberfläche', 45: 'Prüfung der Kameraposition',
};
// Stage 13 = tool head moves to the reference points (homing); if that fails, usually the plate is wrong or
// something is in the way. Only count it if the printer is in this stage RIGHT NOW: the homing run at the start of a print
// would otherwise stay stuck as "last stage" (while printing it reports stage 0) and would wrongly explain later pauses.
const CURRENT_ONLY_STAGE = { 13: 'Referenzfahrt (Homing): Druckplatte richtig eingelegt, nichts im Weg?' };
const NO_TEXT_ERROR = 'Fehler ohne Text bei Bambu';
const NO_TEXT_HMS = 'Meldung ohne Text bei Bambu';

/**
 * Reason from the stage if the printer sent no error code.
 * @param {number} stage stage at the pause
 * @param {number|null} stageBefore last stage before that
 * @returns {string|null}
 */
function stageReason(stage, stageBefore) {
  if (PAUSE_STAGE[stage]) return PAUSE_STAGE[stage];
  if (CURRENT_ONLY_STAGE[stage]) return `Pausiert bei: ${CURRENT_ONLY_STAGE[stage]}`;
  const checkStage = [stage, stageBefore].map(Number).find((s) => CHECK_STAGE[s]);
  return checkStage !== undefined ? `Pausiert bei: ${CHECK_STAGE[checkStage]}` : null;
}

/**
 * What the printer showed when it paused: by the time the message goes out it may be finished already.
 * @param {Record<string, any>} raw raw data of the pause
 * @param {Record<string, any>|null} live state of the printer
 * @returns {{ print: Record<string, any>, stage: number, name: string|null }}
 */
function pauseEntry(raw, live) {
  const report = (raw && raw.print) || {};
  return { print: { ...(live || {}).print }, stage: Number(report.stg_cur ?? report.mc_print_sub_stage), name: printName(live) };
}

/**
 * Reasons of a pause: error codes, otherwise the stage. Null = nothing to tell: no code and the print goes on or is over.
 * @param {{ bambuLive: Function, waitForErrorReasons: Function, logPause: Function }} tools
 * @param {Record<string, any>} raw raw data (later reports keep filling it)
 * @param {number} pid printer
 * @param {{ stage: number }} entry stage at the pause
 * @param {number|null} stageBefore last stage before that
 * @returns {Promise<{ reasons: string[], stage: number }|null>}
 */
async function pauseReasons({ bambuLive, waitForErrorReasons, logPause }, raw, pid, entry, stageBefore) {
  const printReport = () => (raw && raw.print) || {}; // later reports keep filling raw, so read it fresh each time
  const reasons = await waitForErrorReasons(printReport, pid);
  logPause(pid, printReport(), stageBefore);
  const state = ((bambuLive(pid) || {}).print || {}).state;
  const paused = !state || state === 'PAUSE';
  if (reasons.length) return { reasons, stage: entry.stage };
  if (!paused) return null;
  // the stage may arrive a few reports after the pause
  const stage = stageReason(entry.stage, stageBefore) ? entry.stage : Number(printReport().stg_cur ?? printReport().mc_print_sub_stage);
  const fromStage = stageReason(stage, stageBefore);
  return { reasons: fromStage ? [fromStage] : [], stage };
}

/**
 * Evaluate the status reports of the printers.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @param {{ hmsInfo: Function, amsSync: Function, amsSerialSync: Function, rfidSync: Function, amsOccupancySync: Function }} parts other parts
 * @returns {{ onReport: Function, onJobDone: Function }}
 */
export function createPrinterReports(deps, shared, parts) {
  const { getRow, notify, clearNotify, notifyConfig, ACTIVE, bambuLive, summarize, mainPrinterId, prTag } = deps;
  const { printerState, resetIdle, localDay, snapshotEnabled, featOn, photo } = shared;
  const { hmsInfo, amsSync, amsSerialSync, rfidSync, amsOccupancySync } = parts;

  /**
   * Error texts from print_error and the current HMS codes; the same text for several codes only once.
   * @param {Record<string, any>} printReport print part of the raw data
   * @param {number} pid
   * @returns {string[]}
   */
  function pauseErrorReasons(printReport, pid) {
    const errorCode = printErrorCode(printReport.print_error);
    const entries = [
      ...(errorCode ? [{ info: hmsInfo(errorCode), label: `Fehler ${errorCode}`, none: NO_TEXT_ERROR }] : []),
      ...((bambuLive(pid) || {}).hms || []).map((code) => ({ info: hmsInfo(code), label: `Code ${code}`, none: NO_TEXT_HMS })),
    ];
    const byText = new Map();
    for (const { info, label, none } of entries) {
      const text = info.text || none;
      byText.set(text, [...(byText.get(text) || []), label]);
    }
    return [...byText].map(([text, labels]) => `${text} (${labels.join(', ')})`);
  }

  /**
   * Text of the pause message: progress, reasons (or a hint to the display), camera and record hint if applicable.
   * @param {Record<string, any>} livePrint
   * @param {string[]} reasons
   * @param {number} stage
   * @param {Buffer|null} image
   * @returns {string}
   */
  function pauseText(livePrint, reasons, stage, image) {
    const layer = livePrint.layer != null ? `, Schicht ${[livePrint.layer, livePrint.total_layers].filter((n) => n != null).join('/')}` : '';
    const progress = livePrint.percent != null ? `Bei ${livePrint.percent} %${layer}.\n` : '';
    const reasonText = reasons.length ? reasons.map((r) => `⚠ ${r}`).join('\n')
      : `Der Drucker hat keinen Grund mitgeschickt${Number.isFinite(stage) ? ` (Phase ${stage})` : ''}. Der Hinweis steht am Drucker-Display.`;
    const cameraHint = image || !snapshotEnabled() ? '' : '\n(Kein Kamerabild. LAN-Liveview am Drucker an?)';
    // if a text is missing, it can be taken from the display, then it is here next time
    const noText = reasons.some((r) => r.startsWith(NO_TEXT_ERROR) || r.startsWith(NO_TEXT_HMS));
    const ownHint = noText ? '\nTipp: Den Text vom Drucker-Display kannst du in Layerholm auf der Seite Drucker an der Meldung eintragen.' : '';
    return `${progress}${reasonText}${cameraHint}${ownHint}`;
  }

  /**
   * Wait up to PAUSE_REASON_POLLS times at an interval of PAUSE_REASON_POLL_MS to see whether an error code follows (tests: deps, see above).
   * @param {() => Record<string, any>} printReport reads the current print part of the raw data
   * @param {number} pid printer
   * @returns {Promise<string[]>} reasons (empty = none reported)
   */
  async function waitForErrorReasons(printReport, pid) {
    let reasons = [];
    for (let i = 0; i < (deps.pauseReasonPolls ?? PAUSE_REASON_POLLS); i++) {
      await sleep(deps.pauseReasonPollMs ?? PAUSE_REASON_POLL_MS);
      reasons = pauseErrorReasons(printReport(), pid);
      if (reasons.length) break;
    }
    return reasons;
  }

  /**
   * Log the raw values of a pause, which helps to assign new stages and codes.
   * @param {number} pid printer
   * @param {Record<string, any>} report print part of the raw data
   * @param {number|null} stageBefore last stage before the pause
   * @returns {void}
   */
  function logPause(pid, report, stageBefore) {
    const hms = JSON.stringify((bambuLive(pid) || {}).hms || []);
    console.log(`Pause (Drucker ${pid}): print_error=${report.print_error ?? '-'} stg_cur=${report.stg_cur ?? '-'} `
      + `sub_stage=${report.mc_print_sub_stage ?? '-'} vorher=${stageBefore ?? '-'} hms=${hms}`);
  }

  /**
   * Print paused (spaghetti detection, filament end, error ...): report immediately, with reason and camera image.
   * @param {Record<string, any>} raw raw data of the printer (later reports keep filling it)
   * @param {number} pid printer
   * @returns {Promise<void>}
   */
  async function onPause(raw, pid) {
    const state = printerState(pid);
    if (monoMs() - (state.pauseMono ?? -Infinity) < PAUSE_NOTIFY_GAP_MS) return; // not on every back and forth
    state.pauseMono = monoMs(); state.pauseSentAt = Date.now();
    const pauseSentAt = state.pauseSentAt;
    const entry = pauseEntry(raw, bambuLive(pid));
    const found = await pauseReasons({ bambuLive, waitForErrorReasons, logPause }, raw, pid, entry, state.prevStage);
    if (!found) { state.pauseMono = -Infinity; return; } // nothing sent: the next pause reports again
    const image = await photo(pid);
    const name = entry.name || printName(bambuLive(pid));
    notify('hms', `pause:${pid}:${pauseSentAt}`, { title: `⏸ Druck pausiert${name ? `: ${name}` : ''}${prTag(pid)}`, urgent: true, hash: `#printer?p=${pid}`,
      photo: image, text: pauseText(entry.print, found.reasons, found.stage, image) });
  }

  /**
   * State change: report a pause; print start during quiet hours (function "quiet_hours") -> one hint.
   * @param {Record<string, any>} raw raw data
   * @param {number} pid printer
   * @param {Record<string, any>} state state of the printer
   * @param {string|null} gcodeState new state
   * @returns {void}
   */
  function handleStateChange(raw, pid, state, gcodeState) {
    if (!state.prevState) return;
    if (gcodeState === 'PAUSE' && state.prevState !== 'PAUSE') onPause(raw, pid).catch((e) => console.error('Pause-Meldung:', errorText(e)));
    const startsPrinting = gcodeState === 'RUNNING' && !['RUNNING', 'PAUSE'].includes(state.prevState);
    if (!startsPrinting || !featOn('quiet_hours') || typeof deps.inQuiet !== 'function') return;
    try {
      const quietWindow = deps.inQuiet(pid);
      if (!quietWindow) return;
      notify('start', `quiet:${pid}:${localDay()}:${new Date().getHours()}`, { title: `🌙 Druck in der Ruhezeit${prTag(pid)}`, formerly: 'low', hash: `#printer?p=${pid}`,
        text: `Ein Druck hat in der Ruhezeit (${quietWindow}) begonnen.` });
    } catch { /* quiet-hours hint is only extra info, errors in it must not disturb the message processing */ }
  }

  /**
   * Maintenance reference (lubricate, nozzle clogged, belt ...) -> matching maintenance task due.
   * @param {number} pid printer
   * @param {string} code HMS-Code
   * @param {string} text plain text
   * @returns {void}
   */
  function reportHmsToMaintenance(pid, code, text) {
    if (typeof deps.onHms !== 'function') return;
    try { deps.onHms(pid, code, text); } catch (e) { console.error('Wartung (HMS):', errorText(e)); }
  }

  /**
   * Message for a new printer error (with the link to the Bambu help page, function "error_help").
   * @param {number} pid printer
   * @param {string} code HMS-Code
   * @param {string} text plain text
   * @param {string} key message key
   * @returns {void}
   */
  function notifyHms(pid, code, text, key) {
    const url = featOn('error_help') ? hmsHelpUrl(code) : null;
    const help = url ? `\nLösung: ${url}` : '';
    notify('hms', key, { title: `⚠ Drucker meldet${prTag(pid)}`, urgent: true, hash: `#printer?p=${pid}`, text: `${text}\n(Code ${code})${help}` });
  }

  /**
   * Printer errors: report new (known) codes, forget vanished ones.
   * @param {Record<string, any>} summary processed report
   * @param {number} pid printer
   * @param {Record<string, any>} state state of the printer
   * @returns {void}
   */
  function syncHmsMessages(summary, pid, state) {
    const current = new Set(summary.hms || []);
    const notifyKey = (code) => `hms:${pid}:${code}`;
    for (const code of current) {
      if (state.hmsSeen.has(code)) continue;
      const info = hmsInfo(code);
      // without text do not mark as seen yet: when the text arrives (new list, own text), it is reported then
      if (!info.known) continue;
      state.hmsSeen.add(code);
      reportHmsToMaintenance(pid, code, info.text);
      // in the pause the reason is already in the pause message
      if (state.prevState === 'PAUSE') continue;
      notifyHms(pid, code, info.text, notifyKey(code));
    }
    for (const code of [...state.hmsSeen]) if (!current.has(code)) { state.hmsSeen.delete(code); clearNotify(notifyKey(code)); }
  }

  /**
   * After the end of a print: bed cooled below the limit -> "part can come off".
   * @param {Record<string, any>} summary processed report
   * @param {number} pid printer
   * @param {Record<string, any>} state state of the printer
   * @returns {void}
   */
  function checkBedCooled(summary, pid, state) {
    if (!state.cool) return;
    const bed = summary.bed && summary.bed.cur;
    const limit = notifyConfig().cool_c;
    if (monoMs() - state.cool.t0 > COOL_WATCH_MAX_MS) { state.cool = null; return; }
    if (bed === null || bed === undefined || !(bed <= limit)) return;
    const minutes = Math.round((monoMs() - state.cool.t0) / MINUTE_MS);
    notify('cool', `cool:${state.cool.jobId}`, { title: `🧊 ${state.cool.name}: Teil kann runter${prTag(pid)}`, hash: `#printer?p=${pid}`,
      text: `Bett ist auf ${Math.round(bed)} °C abgekühlt (${minutes} min nach Druckende).` });
    state.cool = null;
  }

  /**
   * Take over state, last stage and idle start from a report.
   * @param {Record<string, any>} raw raw data
   * @param {Record<string, any>} state state of the printer
   * @param {string|null} gcodeState state according to the report
   * @returns {void}
   */
  function trackState(raw, state, gcodeState) {
    if (gcodeState) state.prevState = gcodeState;
    // last stage before the pause (e.g. "build plate is detected")
    const stage = raw && raw.print ? Number(raw.print.stg_cur ?? raw.print.mc_print_sub_stage) : NaN;
    if (gcodeState !== 'PAUSE' && Number.isFinite(stage) && stage > 0 && stage !== STAGE_NONE) state.prevStage = stage;
    if (gcodeState && ACTIVE.has(gcodeState)) { resetIdle(state); state.cool = null; }
    else if (gcodeState && !state.idleSince) resetIdle(state, Date.now());
  }

  /**
   * Every status report of a printer: pause, quiet hours, idle, AMS/RFID, error codes, bed cooled.
   * @param {Record<string, any>} raw raw data
   * @param {number} [pid] printer (default: main printer)
   * @returns {void}
   */
  function onReport(raw, pid = mainPrinterId()) {
    const state = printerState(pid);
    const gcodeState = raw && raw.print ? raw.print.gcode_state : null;
    handleStateChange(raw, pid, state, gcodeState);
    trackState(raw, state, gcodeState);
    if (monoMs() - state.lastSum < REPORT_SUMMARY_GAP_MS) return;
    state.lastSum = monoMs();
    const summary = summarize(raw, (getRow('printers', pid) || {}).model);
    try { amsSync(summary, pid); } catch (e) { console.error('AMS erkennen:', errorText(e)); }
    try { amsSerialSync(summary, pid); } catch (e) { console.error('AMS-Seriennummer:', errorText(e)); }
    try { movingAs('ams', () => { rfidSync(summary, pid); amsOccupancySync(summary, pid); }); } catch (e) { console.error('RFID/AMS-Belegung:', errorText(e)); }
    syncHmsMessages(summary, pid, state);
    checkBedCooled(summary, pid, state);
  }

  /**
   * Job ended: idle starts now; after a successful print wait for the bed to cool.
   * @param {number} jobId job
   * @returns {void}
   */
  function onJobDone(jobId) {
    const job = getRow('printer_jobs', jobId);
    const pid = (job && job.printer_id) || mainPrinterId();
    const state = printerState(pid);
    resetIdle(state, Date.now());
    if (!job || job.state !== 'FINISH') return;
    const live = bambuLive(pid);
    const bed = live && live.bed ? live.bed.cur : null;
    if (bed !== null && bed !== undefined && bed > notifyConfig().cool_c + COOL_START_MARGIN_C) state.cool = { jobId, name: job.name, t0: monoMs() };
  }

  return { onReport, onJobDone };
}
