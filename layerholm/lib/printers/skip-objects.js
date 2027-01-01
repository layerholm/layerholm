// Leave out a failed part while the print goes on (feature "skip_objects", off by default, not checked on a real device).
//   Bambu Lab: MQTT { print: { command: 'skip_objects', obj_list: [identify_id, …] } }, the printer reports the skipped ones in print.s_obj and
//              says in bit 49 of print.fun that it can do it. Numbers and places come from the print file (lib/util/zip3mf.js plateLabels).
//   Klipper:   G-code EXCLUDE_OBJECT NAME=<name>, list and state from the Moonraker object "exclude_object" (names, outlines, excluded ones).
// The app offers nothing without a certain list with places, never takes away every part, sends only for the print that was shown and calls a part
// left out only after the printer says so. Sources: BambuStudio (DeviceManager.cpp, PartSkipDialog.cpp) and
// Klipper's Exclude_Object documentation.
import fs from 'node:fs';
import path from 'node:path';
import { baseUrl } from './adapters/common.js';
import { fname } from './adapters/bambu.js';
import { send } from './print-send.js';
import { SAMPLE_REFUSAL } from './sample-printer.js';
import { decodeLogo } from '../pdf/images.js';
import { plateLabels } from '../util/zip3mf.js';
import { sleep } from '../util/util.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {{ key: string, name: string, box: number[], polygon: number[][]|null, done: boolean }} Part */
/** @typedef {{ parts: Part[], view: number[] }} Plate */
/** @typedef {{ refusal: string }} Refusal */

export const CANNOT = 'Teil abwählen kann dein Drucker nicht.';
const NO_PRINT = 'Gerade läuft kein Druck.';
const NO_PLACES = 'Die Druckdatei nennt die Teile nicht sicher genug (Nummer, Name, Lage). Die App rät nicht.';
const PRINTING = new Set(['RUNNING', 'PAUSE']);
/** Bit of print.fun with which a Bambu printer says that it can skip objects */
const FUN_SKIP_BIT = 1n << 49n;
/** How often and how long the app asks whether the printer took the part away */
const CHECK_TRIES = 20, CHECK_MS = 500;
const TIMEOUT_MS = 15000;
/** A name that can stand in a G-code line as it is */
const SAFE_NAME = /^[^\s;"'=]{1,100}$/;
/** Half size of the mark for a Klipper object that names only its centre (mm) */
const CENTER_HALF_MM = 5;
const VIEW_MARGIN = 0.06;
/** Fewer parts than this: nothing to leave out; fewer corners than this: no outline */
const MIN_PARTS = 2, MIN_CORNERS = 3, PAIR = 2;
/** Ids of the pick picture: one colour byte each for red, green and blue */
const BYTE = 256, TWO_BYTES = BYTE * BYTE, COLOURS = 3;
const MOONRAKER_PORT = 7125;

/**
 * Box around every id of the pick picture (red + green × 256 + blue × 65536).
 * @param {Buffer} pick PNG
 * @param {Set<number>} ids
 * @returns {{ boxes: Map<number, number[]>, width: number, height: number }|null}
 */
function pickBoxes(pick, ids) {
  const image = decodeLogo(`data:image/png;base64,${pick.toString('base64')}`);
  if (!image || image.kind !== 'raw' || image.comps !== COLOURS) return null;
  const { data, alpha, w, h } = image, boxes = new Map();
  for (let i = 0; i < w * h; i++) {
    const id = data[i * COLOURS] + data[i * COLOURS + 1] * BYTE + data[i * COLOURS + 2] * TWO_BYTES;
    if (!ids.has(id) || (alpha && !alpha[i])) continue;
    boxGrow(boxes, id, i % w, Math.floor(i / w));
  }
  return { boxes, width: w, height: h };
}

/** Widen the box of an id by one pixel. @param {Map<number, number[]>} boxes @param {number} id @param {number} x @param {number} y @returns {void} */
function boxGrow(boxes, id, x, y) {
  const [x0, y0, x1, y1] = boxes.get(id) || [x, y, x + 1, y + 1];
  boxes.set(id, [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)]);
}

/**
 * Parts of one plate of a Bambu print file.
 * @param {Buffer} file sliced 3MF
 * @param {number} plate
 * @param {Set<number>} skipped ids the printer reports as left out
 * @returns {Plate|Refusal}
 */
export function bambuPlate(file, plate, skipped) {
  const { labelled, objects, pick } = plateLabels(file, plate);
  const ids = new Set(objects.map((o) => o.id));
  if (!labelled) return { refusal: 'Die Datei ist ohne „Objekte beschriften“ geslict. So lässt sich kein Teil einzeln abwählen.' };
  if (!pick || objects.length < MIN_PARTS || ids.size !== objects.length || objects.some((o) => !o.name)) return { refusal: objects.length === 1
    ? 'Auf der Platte liegt nur ein Teil. Dafür gibt es Abbrechen.' : NO_PLACES };
  const places = pickBoxes(pick, ids);
  if (!places || objects.some((o) => !places.boxes.has(o.id))) return { refusal: NO_PLACES };
  const parts = objects.map((o) => /** @type {Part} */ ({ key: String(o.id), name: o.name, box: places.boxes.get(o.id), polygon: null,
    done: skipped.has(o.id) }));
  return { parts, view: [0, 0, places.width, places.height] };
}

/** A pair of finite numbers? @param {any} p @returns {boolean} */
const isPoint = (p) => Array.isArray(p) && p.length >= PAIR && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/**
 * One Klipper object in drawing coordinates (y downwards), null without outline and centre or with a name G-code cannot take.
 * @param {Record<string, any>} o
 * @param {Set<string>} excluded
 * @returns {Part|null}
 */
function klipperPart(o, excluded) {
  const name = String(o?.name ?? '');
  const polygon = Array.isArray(o?.polygon) && o.polygon.length >= MIN_CORNERS && o.polygon.every(isPoint) ? o.polygon.map((p) => [p[0], -p[1]]) : null;
  const c = isPoint(o?.center) ? [o.center[0], -o.center[1]] : null;
  const points = polygon || (c ? [[c[0] - CENTER_HALF_MM, c[1] - CENTER_HALF_MM], [c[0] + CENTER_HALF_MM, c[1] + CENTER_HALF_MM]] : null);
  if (!SAFE_NAME.test(name) || !points) return null;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return { key: name, name, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], polygon, done: excluded.has(name.toUpperCase()) };
}

/**
 * Parts from the Klipper object "exclude_object".
 * @param {Record<string, any>|undefined} status
 * @returns {Plate|Refusal}
 */
export function klipperPlate(status) {
  if (!status || !Array.isArray(status.objects)) return { refusal: 'Dein Klipper meldet kein „exclude_object“. So lässt sich kein Teil einzeln abwählen.' };
  const excluded = new Set((status.excluded_objects || []).map((/** @type {unknown} */ n) => String(n).toUpperCase()));
  const read = status.objects.map((/** @type {Record<string, any>} */ o) => klipperPart(o, excluded));
  if (read.length < MIN_PARTS && read.length) return { refusal: 'Auf der Platte liegt nur ein Teil. Dafür gibt es Abbrechen.' };
  const parts = /** @type {Part[]} */ (read.filter(Boolean));
  if (!parts.length || parts.length !== read.length) return { refusal: NO_PLACES };
  const [lefts, tops, rights, bottoms] = [...parts[0].box.keys()].map((side) => parts.map((p) => p.box[side]));
  const x = Math.min(...lefts), y = Math.min(...tops);
  const w = Math.max(...rights) - x, h = Math.max(...bottoms) - y, m = Math.max(w, h) * VIEW_MARGIN;
  return { parts, view: [x - m, y - m, w + m + m, h + m + m] };
}

/** Moonraker: address and key of the printer. @param {Record<string, any>} cfg @returns {{ base: string, auth: { apiKey: string }|null }} */
const moonraker = (cfg) => ({ base: String(baseUrl(cfg.ip, MOONRAKER_PORT)), auth: cfg.code ? { apiKey: cfg.code } : null });

/** The object list as Klipper has it now. @param {Record<string, any>} cfg @returns {Promise<Plate|Refusal>} */
async function klipperNow(cfg) {
  const { base, auth } = moonraker(cfg);
  const text = await send(`${base}/printer/objects/query?exclude_object&print_stats`, { method: 'GET', auth, timeout: TIMEOUT_MS });
  const status = JSON.parse(text || '{}').result?.status || {};
  if (!['printing', 'paused'].includes(status.print_stats?.state)) return { refusal: NO_PRINT };
  return klipperPlate(status.exclude_object);
}

/** Can this Bambu printer skip objects? Without its word: no. @param {unknown} fun hex text @returns {boolean} */
export function bambuCanSkip(fun) {
  return /^[0-9a-f]+$/i.test(String(fun || '')) && (BigInt(`0x${fun}`) & FUN_SKIP_BIT) > BigInt(0);
}

/**
 * The print file of the running job, only if its name is exactly the job's name.
 * @param {Core} core
 * @param {Record<string, any>} job
 * @returns {Promise<Buffer|Refusal>}
 */
async function jobFile(core, job) {
  if (!job.file_name) await core.fetchJobFile(job.id, { force: true });
  const name = core.getRow('printer_jobs', job.id)?.file_name;
  const file = name ? path.join(core.PRINTFILES_DIR, path.basename(name)) : '';
  if (!file || !fs.existsSync(file) || fname(String(name).replace(/ \(\d+\)(?=\.)/, '')) !== fname(job.name)) {
    return { refusal: 'Die App hat die Druckdatei zu genau diesem Druck nicht. Ohne sie weiß sie nicht, welches Teil wo liegt.' };
  }
  return fs.readFileSync(file);
}

/** Parts of the running Bambu print. @param {Core} core @param {Record<string, any>} runtime @param {Record<string, any>} job @returns {Promise<Plate|Refusal>} */
async function bambuNow(core, runtime, job) {
  const print = runtime.conn.raw().print || {};
  if (!bambuCanSkip(print.fun)) return { refusal: CANNOT };
  const plate = Number(String(print.gcode_file || '').match(/plate_(\d+)\.gcode/i)?.[1]);
  if (!plate) return { refusal: NO_PLACES };
  const file = await jobFile(core, job);
  if (!Buffer.isBuffer(file)) return file;
  return bambuPlate(file, plate, new Set((print.s_obj || []).map(Number)));
}

/**
 * What can be left out on this printer right now.
 * @param {Core} core
 * @param {number} printerId
 * @returns {Promise<(Plate & { job: number, cfg: Record<string, any>, runtime: Record<string, any> })|Refusal>}
 */
export async function skipState(core, printerId) {
  const cfg = core.printerConfig(printerId);
  if (!cfg.id) throw new core.HttpError(404, 'Drucker nicht gefunden');
  if (cfg.sample) return { refusal: SAMPLE_REFUSAL };
  if (!['bambu', 'moonraker'].includes(cfg.iface)) return { refusal: CANNOT };
  const runtime = core.runtimes.get(cfg.id), live = runtime?.conn.live();
  if (live?.status !== 'connected') return { refusal: 'Drucker ist nicht verbunden.' };
  const job = /** @type {any} */ (core.db.prepare('SELECT * FROM printer_jobs WHERE task_key = ? AND ended_at IS NULL').get(runtime.lastSeen.key || ''));
  if (!job || !PRINTING.has(live.print?.state)) return { refusal: NO_PRINT };
  let plate;
  try { plate = cfg.iface === 'bambu' ? await bambuNow(core, runtime, job) : await klipperNow(cfg); } catch (e) {
    return { refusal: `Die Teile ließen sich nicht lesen: ${e.message}` };
  }
  return 'refusal' in plate ? plate : { ...plate, job: Number(job.id), cfg, runtime };
}

/** Keys of the parts the printer reports as left out now. @param {Plate & { cfg: any, runtime: any }} now @returns {Promise<Set<string>>} */
async function skippedNow(now) {
  if (now.cfg.iface === 'bambu') return new Set((now.runtime.conn.raw().print?.s_obj || []).map(String));
  const fresh = await klipperNow(now.cfg).catch(() => ({ refusal: '' }));
  return new Set('refusal' in fresh ? [] : fresh.parts.filter((p) => p.done).map((p) => p.key));
}

/** Send the command for these parts. @param {Plate & { cfg: any, runtime: any }} now @param {Part[]} parts @returns {Promise<void>} */
async function sendSkip(now, parts) {
  if (now.cfg.iface === 'bambu') {
    await now.runtime.conn.commandAnswered({ print: { command: 'skip_objects', obj_list: parts.map((p) => Number(p.key)) } });
    return;
  }
  const { base, auth } = moonraker(now.cfg);
  for (const part of parts) {
    await send(`${base}/printer/gcode/script?script=${encodeURIComponent(`EXCLUDE_OBJECT NAME=${part.key}`)}`, { method: 'POST', auth, timeout: TIMEOUT_MS });
  }
}

/** Ask until the printer lists every part, or give up. @param {any} now @param {Part[]} parts @param {number} tries @returns {Promise<Set<string>>} */
async function confirmed(now, parts, tries) {
  let done = await skippedNow(now);
  for (let n = 1; n < tries && !parts.every((p) => done.has(p.key)); n++) {
    await sleep(CHECK_MS);
    done = await skippedNow(now);
  }
  return done;
}

/**
 * The parts the request means. Never all that are left.
 * @param {Core} core
 * @param {Plate} now
 * @param {unknown} keys
 * @returns {Part[]}
 */
function chosenParts(core, now, keys) {
  const wanted = new Set(Array.isArray(keys) ? keys.map(String) : []);
  const open = now.parts.filter((p) => !p.done), chosen = open.filter((p) => wanted.has(p.key));
  if (!chosen.length || chosen.length !== wanted.size) throw new core.HttpError(400, 'Wähle Teile, die noch gedruckt werden.');
  if (chosen.length >= open.length) throw new core.HttpError(400, 'Mindestens ein Teil muss bleiben. Soll alles weg, brich den Druck ab.');
  return chosen;
}

/**
 * Send, read back and remember how many parts of this print are gone (for the proposal "partly good").
 * @param {Core} core
 * @param {any} now from skipState
 * @param {Part[]} chosen
 * @param {{ who: string, tries: number }} opt
 * @returns {Promise<{ done: string[], open: string[] }>} names the printer confirmed, and those it did not
 */
async function skipNow(core, now, chosen, { who, tries }) {
  /** Names of parts. @param {Part[]} list */
  const names = (list) => list.map((p) => p.name);
  try { await sendSkip(now, chosen); } catch (e) {
    core.logEvent('warn', 'Steuerung', `Teil abwählen auf ${now.cfg.name} fehlgeschlagen: ${e.message}`, who);
    throw new core.HttpError(502, `Der Drucker hat den Befehl nicht angenommen: ${e.message}`);
  }
  const gone = await confirmed(now, chosen, tries);
  const total = now.parts.filter((/** @type {Part} */ p) => p.done || gone.has(p.key)).length;
  core.db.prepare('UPDATE printer_jobs SET parts_count = ?, parts_skipped = ? WHERE id = ?').run(now.parts.length, total, now.job);
  const done = chosen.filter((p) => gone.has(p.key)), open = chosen.filter((p) => !gone.has(p.key));
  core.logEvent('warn', 'Steuerung', `Teil abwählen auf ${now.cfg.name}: ${names(chosen).join(', ')} (${done.length} von ${chosen.length} bestätigt)`, who);
  return { done: names(done), open: names(open) };
}

/** Refuse while the feature is off. @param {Core} core @returns {void} */
function switchedOn(core) {
  if (!core.featOn('skip_objects')) throw new core.HttpError(403, '„Teil abwählen“ ist unter Einstellungen › Funktionen ausgeschaltet');
}

/**
 * Routes GET/POST printer/skip. The area "printers" is checked before, for every POST under printer/ (lib/auth/rights.js).
 * @param {Core} core
 * @param {{ tries?: number }} [opt]
 * @returns {{ GET: (route: any) => any, POST: (route: any) => any }}
 */
export function createSkipRoutes(core, { tries = CHECK_TRIES } = {}) {
  const { HttpError, reply } = core, busy = new Set();
  /** GET printer/skip?id=: parts of the running print, or why there are none. @param {any} route */
  async function list({ res, url }) {
    switchedOn(core);
    const now = await skipState(core, Number(url.searchParams.get('id')));
    return reply(res, 200, 'refusal' in now ? now : { job: now.job, printer: now.cfg.name, parts: now.parts, view: now.view });
  }
  /** POST printer/skip { id, job, parts, confirm }: leave the parts out. @param {any} route */
  async function skip({ req, res }) {
    switchedOn(core);
    const body = await core.readBody(req), id = Number(body.id);
    if (body.confirm !== true) throw new HttpError(400, 'Bestätige, dass der Befehl an den Drucker gehen soll');
    if (busy.has(id)) throw new HttpError(409, 'Der vorige Befehl läuft noch. Warte kurz.');
    busy.add(id);
    try {
      const now = await skipState(core, id);
      if ('refusal' in now) throw new HttpError(409, now.refusal);
      if (now.job !== Number(body.job)) throw new HttpError(409, 'Inzwischen läuft ein anderer Druck. Öffne die Liste neu.');
      return reply(res, 200, await skipNow(core, now, chosenParts(core, now, body.parts), { who: req.me?.name || 'Nutzer', tries }));
    } finally { busy.delete(id); }
  }
  return { GET: list, POST: skip };
}
