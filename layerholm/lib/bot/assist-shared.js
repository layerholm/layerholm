// Shared building blocks of the printer helpers (lib/bot/assist.js and the modules it wires together):
// state per printer, feature switches, camera image, print file of a job.
// The per-printer state lives only here so that all parts see the same object (pause, idle, cooling down …).
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import { errorText, formatGramsText, TZ } from '../util/util.js';
import path from 'node:path';
import { cameraGate } from '../camera/camera-gate.js';
import { isOn } from '../core/features.js';
import { settingSet } from '../core/setting-save.js';
import { cfsPlan } from '../inventory/cfs-debit.js';
import { storedPlan } from '../printing/end-due.js';
import { plateOfJob } from '../printing/tray-usage.js';

export const MINUTE_MS = 60000;
export const HOUR_MS = 3600000;
export { MS_PER_DAY as DAY_MS } from '../util/time-units.js';
/** Wait time before the camera image is fetched a second time */
const PHOTO_REPEAT_MS = 8000;

/**
 * Shared helpers for all parts of the printer helpers.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist); replacementImage(pid) = last time-lapse image
 * @returns {Record<string, any>} printerState, resetIdle, setSetting, formatGrams, localDay, snapshotEnabled, featOn, photo, planFor
 */
export function createAssistShared(deps) {
  const { db, getSettings, PRINTFILES_DIR, parseFile, suggestFor, printerConfig, replacementImage, withdraw } = deps;

  // State per printer (pause, idle, cooling down, messages)
  const printerStates = new Map();
  /**
   * State of a printer; created on first access.
   * @param {number} pid printer
   * @returns {Record<string, any>}
   */
  const printerState = (pid) => {
    if (!printerStates.has(pid)) {
      printerStates.set(pid, { pid, idleSince: null, idleNoted: false, autoOffDone: false, cool: null, hmsSeen: new Set(), lastSum: -Infinity,
        prevState: null, pauseSentAt: 0, prevStage: null, lastRfid: -Infinity, lastAmsSync: -Infinity });
    }
    return printerStates.get(pid);
  };
  /**
   * Restart (or end) the idle period: notice and shutdown may then occur again.
   * @param {Record<string, any>} state state of the printer
   * @param {number|null} [since] start of the idle period (null = not idle)
   * @returns {void}
   */
  const resetIdle = (state, since = null) => {
    // a hint still waiting for the end of the quiet time would be out of date
    if (state.idleNoted) withdraw?.(`idle:${state.pid}:${state.idleSince}`);
    state.idleSince = since; state.idleMono = since === null ? undefined : monoMs(); state.idleNoted = false; state.autoOffDone = false;
    state.autoOffFails = 0; state.autoOffRetryAt = undefined;
  };
  /**
   * Store a setting as JSON.
   * @param {string} key key
   * @param {unknown} value value
   * @returns {void}
   */
  const setSetting = (key, value) => {
    settingSet(db, key, value);
  };
  /** Weight as "1.250 g". @param {number} grams @returns {string} */
  const formatGrams = formatGramsText;
  /** Date "JJJJ-MM-TT" in the configured time zone. @param {Date} [date] @returns {string} */
  const localDay = (date = new Date()) => date.toLocaleDateString('sv-SE', { timeZone: TZ });
  /** Camera images allowed? (setting printer_snapshot, on by default) @returns {boolean} */
  const snapshotEnabled = () => Number(getSettings().printer_snapshot ?? 1) === 1;
  /** Feature switched on under "Einstellungen › Funktionen"? (default from lib/core/features.js) @param {string} key @returns {boolean} */
  const featOn = (key) => isOn(getSettings(), key);

  /**
   * Camera image of a printer: on error retry after 8 s, then the last time-lapse image (at most 1 min before the end of the print);
   * null if switched off or neither is available (only logged).
   * @param {number} pid printer
   * @returns {Promise<Buffer|null>}
   */
  async function photo(pid) {
    if (!snapshotEnabled()) return null;
    /** Fetch one camera image (errors are only logged). @type {() => Promise<Buffer|null>} */
    const fetchImage = async () => { try { return await cameraGate.image(printerConfig(pid)); } catch (e) { console.error('Kamera:', errorText(e)); return null; } };
    // At the end of a print the H2C camera sometimes briefly does not respond (29 Nov.): retry once, otherwise use the last time-lapse image
    const image = (await fetchImage()) || (await new Promise((r) => { setTimeout(r, deps.fotoPauseMs ?? PHOTO_REPEAT_MS); }).then(fetchImage));
    if (image) return image;
    const replacement = typeof replacementImage === 'function' ? replacementImage(pid) : null;
    if (replacement) console.log('Kamera: letztes Zeitraffer-Bild als Foto verwendet');
    return replacement || null;
  }

  /**
   * Print file of a job: plate and spool suggestion. null if the file is missing or names no filament.
   * @param {Record<string, any>|undefined} job row from printer_jobs
   * @returns {{ plate: Record<string, any>, sug: Record<string, any> }|null}
   */
  function planOutFile(job) {
    if (!job || !job.file_name || !fs.existsSync(path.join(PRINTFILES_DIR, job.file_name))) return null;
    const parsed = parseFile(job.file_name);
    const plate = (parsed.plates || []).find((p) => p.index === job.plate) || (parsed.plates || [])[0];
    if (!plate || !plate.filaments || !plate.filaments.length) return null;
    const said = plateOfJob(plate, job);
    return { plate, sug: suggestFor(said.plate, job.printer_id, said.reported) };
  }

  /**
   * Plan of a job: from the print file, otherwise (Creality CFS) from the per-color consumption that the printer reports.
   * A booking a process end cut off brings the plan of then (lib/printing/end-due.js).
   * @param {Record<string, any>|undefined} job row from printer_jobs
   * @returns {{ plate: Record<string, any>, sug: Record<string, any> }|null}
   */
  const planFor = (job) => planOutFile(job) || (job && storedPlan(db, job.id)) || cfsPlan(deps, job);

  return { printerState, resetIdle, setSetting, formatGrams, localDay, snapshotEnabled, featOn, photo, planFor };
}
