// Send a file to a Bambu printer and (on request) start it; feature "bambu_send", only together with "live_control".
// ⚠ At your own risk: Bambu does not officially document these LAN commands. Flow as in slicer/community tools:
//   1. .gcode.3mf via FTPS (port 990, user bblp, access code) into the root directory of the SD card
//   2. MQTT command print.project_file with plate, MD5, AMS mapping (which filament of the file comes from which AMS slot)
// Safeguards: printer connected and idle, bed confirmed clear (checked by the caller), print file is sliced (.gcode.3mf),
// every filament of the plate sits in the AMS (otherwise upload only), printer with two nozzles: upload only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ftpsSession } from './ftps.js';
import { colorDistanceHex, COLOR_PRINT_FITS_DISTANCE } from '../inventory/color-rules.js';
import { withSafetyMargin } from '../printing/spool-margin.js';

/**
 * Filament group of an AMS slot or of the file.
 * @typedef {{ type: string, color: string }} FilamentNeed
 */

/** A refusal before anything could start: the caller shows "not started" instead of "unclear" */
const NOT_SENT_STATUS = 409;
/** @param {string} message @returns {Error} */
const refusal = (message) => Object.assign(new Error(message), { status: NOT_SENT_STATUS });

/** Material name in capital letters only ("PLA Basic" → "PLABASIC"). @param {string|null|undefined} s @returns {string} */
const typeKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '');
/** Longest file name on the SD card (the last characters stay so that the .gcode.3mf extension is kept) */
const SD_NAME_MAX = 120;
// Like the queue (lib/core/schedule.js typeFits/colorDistanceHex, perceived color distance < COLOR_PRINT_FITS_DISTANCE), with one deliberate difference:
// filament without a material specification NEVER fits here, because no slot should be guessed when starting.
/**
 * Does the material in the slot match the material of the file (equal, or one starts with the other)?
 * @param {string} need Material of the file
 * @param {string} have Material in the slot
 * @returns {boolean}
 */
const typeFits = (need, have) => { const a = typeKey(need), b = typeKey(have); return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a)); };
/** File name on the SD card: without special characters the firmware does not like. @param {string|null|undefined} name @returns {string} */
const sdName = (name) => String(name || 'druck.gcode.3mf').replace(/[^\w.() -]+/g, '_').replace(/\s+/g, '_').slice(-SD_NAME_MAX);

const SLOTS_PER_AMS = 4;
const FTPS_TIMEOUT_MS = 60000;
const BUSY_STATES = ['RUNNING', 'PREPARE', 'PAUSE'];
const SMALL_SD_MODELS = /^(A1|A1M|P1P|P1S)$/; // A1/P1 series: SD card under /mnt/sdcard, X1/H2: /sdcard (like Bambu Studio)

/**
 * Occupied AMS slot with global slot number.
 * @typedef {{ global: number, amsId: number, ams: string, slot: number, type: string, color: string }} LoadedTray
 */

/**
 * Occupied slots of an AMS unit (AMS HT: own number, otherwise unit × 4 + slot).
 * @param {{ id: number, ht: boolean, name: string, trays?: object[] }} unit
 * @returns {LoadedTray[]}
 */
function loadedTraysOf(unit) {
  return (unit.trays || []).filter((t) => !t.empty)
    .map((t) => ({ global: unit.ht ? unit.id : unit.id * SLOTS_PER_AMS + (t.slot - 1), amsId: unit.id, ams: unit.name, slot: t.slot, type: t.type, color: t.color }));
}

/**
 * Occupied AMS slots of all units.
 * @param {{ ams?: object[] }|null|undefined} live summarize() state
 * @returns {LoadedTray[]}
 */
export function loadedTrays(live) {
  const trays = [];
  for (const a of (live && live.ams) || []) trays.push(...loadedTraysOf(a));
  return trays;
}

/**
 * Among the free slots with the same material and colour as the first choice the one whose roll is enough, the smallest such rest first
 * (a started roll before a full one, a sample last). The first choice stays if its rest is unknown or no other roll is known to be enough.
 * @param {(LoadedTray & { d: number|null })[]} candidates best first
 * @param {Set<number>} used slots other filaments of the plate took
 * @param {number} need grams of the filament
 * @param {import('../printing/ams-plan.js').TrayRest} restOf
 * @returns {(LoadedTray & { d: number|null })|undefined}
 */
function enoughTray(candidates, used, need, restOf) {
  const first = candidates[0], mine = first && !used.has(first.global) ? restOf(first) : null;
  if (!mine || mine.g === null) return first;
  const enough = candidates.filter((c) => !used.has(c.global) && c.d === first.d && c.color === first.color && typeKey(c.type) === typeKey(first.type))
    .map((tray) => ({ tray, rest: restOf(tray) }))
    .filter((x) => x.rest && x.rest.g !== null && x.rest.g >= withSafetyMargin(need))
    .sort((a, b) => Number(a.rest?.sample) - Number(b.rest?.sample) || Number(a.rest?.g) - Number(b.rest?.g));
  return enough[0]?.tray ?? first;
}

/** What the plan says about one filament and its slot. @param {any} f @param {LoadedTray} t @param {import('../printing/ams-plan.js').TrayRest} restOf */
function pickOf(f, t, restOf) {
  const rest = restOf(t), need = Number(f.used_g) || 0;
  return { id: f.id, type: f.type, color: f.color, ams: t.ams, slot: t.slot, spool: rest?.spool ?? null, need_g: Math.round(need),
    rem_g: rest?.g == null ? null : Math.max(0, Math.round(rest.g)), short: rest?.g != null && need > 0 && rest.g < withSafetyMargin(need) };
}

/**
 * The slots a filament can be taken from: its material and a fitting colour.
 * @template {{ type: string, color: string }} T
 * @param {{ type: string, color: string }} f filament from the file
 * @param {T[]} trays
 * @returns {(T & { d: number|null })[]}
 */
export const slotTrays = (f, trays) => trays.filter((t) => typeFits(f.type, t.type)).map((t) => ({ ...t, d: colorDistanceHex(f.color, t.color) }))
  // if a color is missing (file or slot), the distance is null; then do NOT count it as matching (do not guess a slot)
  .filter((t) => t.d !== null && t.d < COLOR_PRINT_FITS_DISTANCE);

/**
 * AMS mapping of the filaments of a plate.
 * @param {Array<{ id: number|string, type: string, color: string, used_g?: number }>} filaments Filaments of the plate (id 1-based, as in the file)
 * @param {object} live summarize() state
 * @param {import('../printing/ams-plan.js').TrayRest} [restOf] roll and rest of a slot
 * @returns {{ mapping: number[], missing: Array<{ type: string, color: string }>, picks: object[] }}
 *   mapping: index = filament no. − 1, value = global slot number (−1 = none)
 */
export function amsMapping(filaments, live, restOf = () => null) {
  const trays = loadedTrays(live);
  const maxId = Math.max(0, ...filaments.map((f) => Number(f.id) || 0));
  const mapping = Array.from({ length: maxId }, () => -1);
  const used = new Set(), missing = [], picks = [];
  for (const f of filaments) {
    const candidates = slotTrays(f, trays).sort((x, y) => (Number(used.has(x.global)) - Number(used.has(y.global))) || x.d - y.d); // still free slots first
    const t = enoughTray(candidates, used, Number(f.used_g) || 0, restOf);
    if (!t) { missing.push({ type: f.type, color: f.color }); continue; }
    used.add(t.global);
    mapping[Number(f.id) - 1] = t.global;
    picks.push(pickOf(f, t, restOf));
  }
  return { mapping, missing, picks };
}

/**
 * Before uploading: only sliced files, one nozzle when starting, every filament in the AMS.
 * @param {{ name: string, live: object, filaments: object[], start: boolean, restOf?: import('../printing/ams-plan.js').TrayRest }} request
 * @returns {ReturnType<typeof amsMapping>|null} Mapping (null if only uploaded)
 */
function checkBeforeUpload({ name, live, filaments, start, restOf }) {
  if (!/\.gcode\.3mf$/i.test(name)) throw refusal('An Bambu-Drucker geht nur eine geslicte Datei (.gcode.3mf). Im Slicer: „Druckplatte exportieren (geslict)“');
  const nozzles = (live && live.nozzles) || [];
  if (start && nozzles.length > 1) throw refusal('Drucker mit zwei Düsen: Layerholm lädt die Datei nur hoch. Starte am Drucker (die Düsen-Zuordnung ist zu heikel)');
  if (!start) return null;
  const assignment = amsMapping(filaments, live, restOf);
  if (assignment.missing.length) {
    const missingText = assignment.missing.map((m) => `${m.type || '?'} ${m.color || ''}`.trim()).join(', ');
    throw refusal(`Nicht im AMS: ${missingText}. Erst Filament einlegen oder nur hochladen`);
  }
  return assignment;
}

/**
 * Put the file into the root directory of the SD card via FTPS.
 * @param {{ ip: string, code: string }} cfg
 * @param {string} full local path
 * @param {string} remote File name on the SD card
 * @returns {Promise<void>}
 */
async function uploadToSd(cfg, full, remote) {
  let session = null;
  try {
    // no connection, no sign-in: nothing was sent
    session = await ftpsSession({ host: cfg.ip, pass: cfg.code, timeoutMs: FTPS_TIMEOUT_MS }).catch((e) => { throw Object.assign(e, { status: NOT_SENT_STATUS }); });
    await session.upload(full, `/${remote}`);
  } finally { if (session) await session.close(); }
}

/**
 * Check once more right before the start command: uploading can take a minute.
 * @param {{ name: string }} cfg
 * @param {(() => object|null)|null} recheck current state of the printer
 * @returns {void} throws if the printer is disconnected or busy
 */
function assertStillFree(cfg, recheck) {
  if (!recheck) return;
  const now = recheck();
  if (!now || now.status !== 'connected') throw refusal(`Datei liegt auf ${cfg.name}, aber der Drucker ist nicht mehr verbunden. Nicht gestartet`);
  if (now.print && BUSY_STATES.includes(now.print.state)) throw refusal(`Datei liegt auf ${cfg.name}, aber er druckt inzwischen. Nicht gestartet`);
}

/**
 * MQTT command print.project_file to start the uploaded file.
 * @param {{ cfg: { model?: string }, remote: string, md5: string, plate: number, levelling: boolean, timelapse: boolean, mapping: number[] }} job
 * @returns {{ print: object }}
 */
function projectFileCommand({ cfg, remote, md5, plate, levelling, timelapse, mapping }) {
  const sdRoot = SMALL_SD_MODELS.test(cfg.model || '') ? 'file:///mnt/sdcard' : 'file:///sdcard';
  return { print: {
    command: 'project_file', param: `Metadata/plate_${Math.max(1, Number(plate) || 1)}.gcode`,
    url: `${sdRoot}/${remote}`, file: remote, md5, subtask_name: remote.replace(/\.gcode\.3mf$/i, ''),
    project_id: '0', profile_id: '0', task_id: '0', subtask_id: '0',
    bed_type: 'auto', bed_levelling: !!levelling, flow_cali: false, vibration_cali: false, layer_inspect: false, timelapse: !!timelapse,
    use_ams: true, ams_mapping: mapping,
  } };
}

/**
 * Upload the file via FTPS and, on request, start it via MQTT.
 * recheck(): current state of the printer, checked once more right before the start command, because uploading
 * can take a minute and the printer may have become busy or disconnected in the meantime.
 * @param {{ cfg: object, conn: { commandAnswered: (payload: object) => Promise<void> }, live: object, recheck?: (() => object|null)|null,
 *   full: string, name: string, plate?: number, filaments?: object[], start?: boolean, timelapse?: boolean, levelling?: boolean,
 *   restOf?: import('../printing/ams-plan.js').TrayRest,
 *   log?: Console }} request
 * @returns {Promise<{ file: string, printer: string, started: boolean, picks?: object[] }>}
 */
export async function bambuSend({ cfg, conn, live, recheck = null, full, name, plate = 1, filaments = [], start = true, timelapse = false, levelling = true,
  restOf, log = console }) {
  const assignment = checkBeforeUpload({ name, live, filaments, start, restOf });
  const remote = sdName(name);
  const md5 = crypto.createHash('md5').update(fs.readFileSync(full)).digest('hex');
  await uploadToSd(cfg, full, remote);
  log.log(`Bambu senden: ${remote} auf ${cfg.name} hochgeladen`);
  if (!start) return { file: remote, printer: cfg.name, started: false };
  assertStillFree(cfg, recheck);
  const command = projectFileCommand({ cfg, remote, md5, plate, levelling, timelapse, mapping: assignment.mapping });
  try { await conn.commandAnswered(command); } catch (e) { throw new Error(`Datei liegt auf ${cfg.name}, aber nicht gestartet: ${/** @type {Error} */ (e).message}`); }
  log.log(`Bambu senden: ${remote} auf ${cfg.name} gestartet (AMS ${JSON.stringify(assignment.mapping)})`);
  return { file: remote, printer: cfg.name, started: true, picks: assignment.picks.map(({ spool: _, ...p }) => p) };
}
