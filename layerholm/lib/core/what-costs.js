// „Was kostet das?“ (feature „what_costs“): costs of a print as a round sum to share, for friends and acquaintances.
// One name, one function: called from the cost calculator, the project or a print wish. Time and weight come
// from the slicer file (existing readers lib/util/zip3mf.js and lib/printing/gcode-meta.js), from the prints of the project or from the
// input. Power and wear are taken by the app from the printer; if nothing is entered there, presets per model apply.
//   GET  what-costs/options   printers, materials in stock, presets (electricity price, failed print surcharge, hourly rate)
//   POST what-costs           { grams, seconds, printer_id?, spool_id?, material?, project_id?, power, failed_prints, work_min?, rounding,
//                              form? = the filled-in cost calculator: its prices, rates and small parts count, so both show the same sum }
//   POST what-costs/file?name slicer file (3MF, G-code, binary G-code) as raw data → { grams, seconds, material }
// At the top the pure calculation functions (without database, unit test tests/unit/what-costs.test.mjs).
import { activePrinters, withoutEmpty } from '../printers/empty-record.js';
import fs from 'node:fs';
import { round2, NORMAL_SPOOL_SQL, groupThousands } from '../util/util.js';
import { strictNumber } from './input-values.js';
import { parse3mf } from '../util/zip3mf.js';
import { parseGcode, isBgcode, bgcodeToText, GCODE_HEAD_BYTES, GCODE_END_BYTES } from '../printing/gcode-meta.js';
import { createTariff } from '../power/tariff.js';
import { readRawLimited, MB } from '../http/routes-helper.js';
import { cutText } from '../../shared/cut-text.js';

// Save memory: text G-code is streamed, only the start and the end are kept. Slicers write print time and
// weight in the header (Bambu/Orca, Cura) or at the end (PrusaSlicer); binary G-code has the details right at the front.
// 3MF is a ZIP and needs the whole file, so a fixed limit applies there.
/** largest 3MF file (lies entirely in memory) */
const MAX_3MF_BYTES = 100 * MB;
/** largest G-code file (only counted, not kept) */
const MAX_GCODE_BYTES = 2048 * MB;
/** extensions that are read streamed */
const GCODE_SUFFIX_RE = /\.(b?gcode|gco|g)$/i;
const SECONDS_PER_HOUR = 3600;
const WATT_PER_KW = 1000;
const GRAMS_PER_KG = 1000;
/** Filament price if nothing with a price is in stock (€/kg) */
const DEFAULT_EURO_PER_KG = 25;
/** Default of the column printers.power_w. If it is still there, nobody has entered the power */
const WATT_UNCHANGED = 150;
/** Largest sensible inputs (catch typos) */
const MAX_GRAMS = 100000;
const MAX_SECONDS = 30 * 24 * SECONDS_PER_HOUR;
const MAX_WORK_MIN = 6000;

// Estimates per printer model (average power while printing in watts, wear in €/print hour ≈ purchase price ÷ lifetime
// including nozzles, belts, build plate). Own estimates, apply only if nothing is entered on the printer.
const MODEL_DEFAULTS = {
  A1M: { watt: 75, euro_h: 0.04 }, A1: { watt: 95, euro_h: 0.06 }, A2L: { watt: 110, euro_h: 0.08 },
  P1P: { watt: 110, euro_h: 0.07 }, P1S: { watt: 110, euro_h: 0.08 }, P2S: { watt: 120, euro_h: 0.09 },
  X1C: { watt: 120, euro_h: 0.12 }, X1E: { watt: 130, euro_h: 0.2 }, X2D: { watt: 150, euro_h: 0.15 },
  H2S: { watt: 180, euro_h: 0.15 }, H2D: { watt: 200, euro_h: 0.2 }, H2C: { watt: 200, euro_h: 0.22 },
};
/** without a printer or unknown model */
export const GENERAL_DEFAULT = { watt: 120, euro_h: 0.08 };

/** Rounding that only calculates the material */
const FRIEND_PRICE = 'down_1';
/** Old keys of the roundings (old → new), data in lib/core/legacy/what-costs.json */
const OLD_ROUNDINGS = /** @type {Record<string, string>} */ (JSON.parse(fs.readFileSync(new URL('./legacy/what-costs.json', import.meta.url), 'utf8')).roundings);
/**
 * Key of a rounding in the new spelling (an old key is mapped, anything else stays as it is).
 * @param {unknown} key key from a request
 * @returns {string}
 */
const roundingKey = (key) => (typeof key === 'string' && Object.hasOwn(OLD_ROUNDINGS, key) ? OLD_ROUNDINGS[key] : String(key ?? ''));
/** Roundings for the sum: key → [step in €, round up or down, name shown] */
const ROUNDINGS = {
  up_1: [1, 'up', 'auf volle Euro aufrunden'],
  up_050: [0.5, 'up', 'auf 50 Cent aufrunden'],
  up_5: [5, 'up', 'auf 5 € aufrunden'],
  down_1: [1, 'down', 'Freundschaftspreis (nur Material)'],
  exact: [0.01, 'up', 'genau (auf den Cent)'],
};

/**
 * Power and wear of a printer: entered values, otherwise the model's preset, otherwise general.
 * @param {{ model?: string|null, power_w?: number|null, price?: number|null, lifetime_hours?: number|null }|null} printer
 * @returns {{ watt: number, euro_h: number, source: 'own'|'model'|'general' }}
 */
export function printerDefaults(printer) {
  const model = printer && MODEL_DEFAULTS[String(printer.model || '').toUpperCase()];
  const base = model || GENERAL_DEFAULT;
  const wattOwn = printer && Number(printer.power_w) > 0 && Number(printer.power_w) !== WATT_UNCHANGED ? Number(printer.power_w) : null;
  const wearOwn = printer && Number(printer.price) > 0 && Number(printer.lifetime_hours) > 0 ? Number(printer.price) / Number(printer.lifetime_hours) : null;
  const own = wattOwn !== null || wearOwn !== null;
  return { watt: wattOwn ?? base.watt, euro_h: round2((wearOwn ?? base.euro_h) * 1000) / 1000,
    source: own ? 'own' : model ? 'model' : 'general' };
}

/**
 * Round the sum in a friendly way.
 * @param {number} sum exact
 * @param {string} rounding key from ROUNDINGS (unknown = up_1; an old key counts)
 * @returns {number}
 */
export function roundFriendly(sum, rounding) {
  // own keys only, „__proto__“ or „constructor“ would otherwise find entries of the prototype
  const key = roundingKey(rounding);
  const [step, direction] = Object.hasOwn(ROUNDINGS, key) ? ROUNDINGS[key] : ROUNDINGS['up_1'];
  if (sum <= 0) return 0;
  const n = sum / step;
  // do not count small floating-point remainders (3.0000001) as „more“
  const whole = direction === 'down' ? Math.floor(n + 1e-9) : Math.ceil(n - 1e-9);
  return round2(Math.max(direction === 'down' ? step : 0, whole * step));
}

/** Amount as text with a comma: 4 → „4 €“, 3,5 → „3,50 €“. @param {number} amount @returns {string} */
export const euroText = (amount) => `${groupThousands(Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace('.', ','))} €`;

/** @typedef {{ material: number|null, power: number, wear: number, consumables: number, small_parts: number }} CalculatorParts */
/**
 * Amounts of the cost calculator for the values in the dialog. A measured power counts only for the unchanged print.
 * @param {(body: Record<string, any>) => Record<string, any>} computeCost calculation of the cost calculator (lib/printing/print-costs.js)
 * @param {Record<string, any>} body request with form
 * @param {{ grams: number, seconds: number }} typed weight and time of the dialog
 * @returns {{ parts: CalculatorParts, defaults: { watt: number, euro_h: number, source: string } }|null} null = not opened from the calculator
 */
export function calculatorBasis(computeCost, body, typed) {
  const form = body.form;
  if (!form || typeof form !== 'object') return null;
  const printerId = Number(body.printer_id) || form.printer_id;
  const same = typed.seconds === Number(form.duration_s) && (!form.printer_id || Number(printerId) === Number(form.printer_id));
  const c = computeCost({ ...form, duration_s: typed.seconds, printer_id: printerId, ...(same ? {} : { job_id: null, energy_wh: null }) });
  const grams = round2(c.items.reduce((/** @type {number} */ s, /** @type {{ grams: number }} */ it) => s + it.grams, 0));
  // another material or no weight in the form: then the price of the stock counts
  const own = grams > 0 && !body.material;
  const material = own ? (grams === round2(typed.grams) ? c.material : round2((typed.grams * c.material) / grams)) : null;
  return { parts: { material, power: c.power, wear: c.depreciation, consumables: c.consumables, small_parts: c.parts },
    defaults: { watt: c.rates.printer?.power_w || 0, euro_h: c.rates.depreciation_per_h, source: 'calculator' } };
}

/**
 * Costs of a print for 'Was kostet das?'.
 * @param {object} e inputs
 * @param {number} e.grams Filament in g
 * @param {number} e.seconds print time
 * @param {number} e.euroPerKg filament price
 * @param {{ watt: number, euro_h: number }} e.printer power and wear
 * @param {number} e.powerPrice €/kWh
 * @param {number} e.failurePct surcharge for failed prints in %
 * @param {boolean} e.withPower include electricity
 * @param {boolean} e.withFailed include failed prints
 * @param {number} [e.workMin] own working time in minutes (0 = off)
 * @param {number} [e.hourlyRate] euros per hour for the working time
 * @param {string} [e.rounding] key from ROUNDINGS
 * @param {CalculatorParts|null} [e.calculator] amounts of the cost calculator instead of price, power and wear
 * @returns {{ parts: { material: number, power: number, wear: number, failed_prints: number, work: number,
 *   consumables?: number, small_parts?: number }, sum: number, rounded: number, text: string }}
 */
export function whatCostsCompute(e) {
  const hours = Math.max(0, e.seconds) / SECONDS_PER_HOUR;
  const own = e.calculator || null;
  const material = own?.material ?? round2((Math.max(0, e.grams) * e.euroPerKg) / GRAMS_PER_KG);
  const power = e.withPower ? own?.power ?? round2(hours * (e.printer.watt / WATT_PER_KW) * e.powerPrice) : 0;
  const wear = own?.wear ?? round2(hours * e.printer.euro_h);
  const extra = own ? { consumables: own.consumables, small_parts: own.small_parts } : {};
  const subtotal = [material, wear, own?.consumables || 0, power, own?.small_parts || 0].reduce((s, x) => s + x, 0);
  const failedPrints = e.withFailed ? round2(subtotal * (e.failurePct / 100)) : 0;
  const work = e.workMin > 0 ? round2((e.workMin / 60) * (e.hourlyRate || 0)) : 0;
  const sum = round2(subtotal + failedPrints + work);
  const rounding = roundingKey(e.rounding || 'up_1');
  // Friendship price = material only, rounded down (concept 4.1); „genau“ without „ca.“
  const rounded = roundFriendly(rounding === FRIEND_PRICE ? material : sum, rounding);
  const text = rounding === 'exact' ? euroText(rounded) : `ca. ${euroText(rounded)}`;
  return { parts: { material, power, wear, failed_prints: failedPrints, work, ...extra }, sum, rounded, text };
}

/**
 * Time, weight and material from a slicer file (first plate or all plates together).
 * @param {Buffer} buf file
 * @param {string} name file name (the extension determines the format)
 * @returns {{ grams: number, seconds: number, material: string|null, name: string }}
 */
export function slicerValues(buf, name) {
  let info;
  if (/\.bgcode$/i.test(name) || isBgcode(buf)) info = parseGcode(bgcodeToText(buf), name);
  else if (/\.(gcode|gco|g)$/i.test(name)) info = parseGcode(buf.toString('utf8'), name);
  else info = parse3mf(buf, name);
  const plates = info.plates || [];
  const fil = plates.flatMap((p) => p.filaments || []);
  return { grams: round2(plates.reduce((s, p) => s + (Number(p.weight_g) || 0), 0)), seconds: plates.reduce((s, p) => s + (Number(p.duration_s) || 0), 0),
    material: fil.length ? String(fil[0].type || '') || null : null, name: String(name).replace(/(\.gcode)?\.(3mf|b?gcode|gco|g)$/i, '') };
}

/**
 * Read a G-code file piece by piece and keep only the start and the end (at most about 10 MB in memory, no matter how large
 * the file is). A line break is inserted between the two parts so that no two half lines stick together.
 * @param {AsyncIterable<Buffer>} source request body
 * @param {number} maxBytes largest accepted file
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {Promise<Buffer>}
 * @throws {Error} HttpError 413 if the file is larger than maxBytes
 */
export async function headAndEnd(source, maxBytes, HttpError) {
  const head = [], end = [];
  let headLength = 0, endLength = 0, total = 0;
  for await (const chunk of source) {
    total += chunk.length;
    if (total > maxBytes) throw new HttpError(413, `Datei zu groß (höchstens ${Math.round(maxBytes / MB)} MB)`);
    if (headLength < GCODE_HEAD_BYTES) { head.push(chunk); headLength += chunk.length; continue; }
    end.push(chunk);
    endLength += chunk.length;
    // discard the oldest piece as long as the rest still suffices for the end
    while (end.length > 1 && endLength - end[0].length >= GCODE_END_BYTES) endLength -= end.shift().length;
  }
  return end.length ? Buffer.concat([...head, Buffer.from('\n'), ...end]) : Buffer.concat(head);
}

/**
 * Read a slicer file from the request: G-code streamed (start and end), 3MF entirely with a size limit.
 * @param {AsyncIterable<Buffer>} req request body
 * @param {string} name file name (the extension determines the path)
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {Promise<Buffer>}
 */
function slicerFileRead(req, name, HttpError) {
  if (GCODE_SUFFIX_RE.test(name)) return headAndEnd(req, MAX_GCODE_BYTES, HttpError);
  return readRawLimited(req, MAX_3MF_BYTES, `3MF-Datei zu groß (höchstens ${MAX_3MF_BYTES / MB} MB). Trag Druckzeit und Gewicht aus dem Slicer von Hand ein`,
    HttpError);
}

/**
 * Grams or minutes from the input („1.000“ = 1000); empty = 0, anything unreadable or out of range is refused and never counted as 0.
 * @param {unknown} v
 * @param {string} label German field name
 * @param {number} max
 * @returns {number}
 */
const number = (v, label, max) => strictNumber(v, label, { min: 0, max }) ?? 0;
/**
 * Print time in seconds. The window sends what it cannot read as text, so the person learns how to type it.
 * @param {unknown} v
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {number}
 * @throws {Error} HttpError 400 for anything that is not a time up to MAX_SECONDS
 */
function secondsIn(v, HttpError) {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
  if (!(n >= 0)) throw new HttpError(400, 'Druckzeit: Gib die Zeit so ein: 2:30');
  if (n > MAX_SECONDS) throw new HttpError(400, `Druckzeit: höchstens ${MAX_SECONDS / SECONDS_PER_HOUR} h`);
  return n;
}

/**
 * Routes of „Was kostet das?“.
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {Function} deps.send
 * @param {Function} deps.readBody
 * @param {() => Record<string, any>} deps.getSettings
 * @param {(k: string) => boolean} deps.featOn
 * @param {(body: Record<string, any>) => Record<string, any>} deps.computeCost calculation of the cost calculator
 * @returns {{ handle: (req: any, res: any, parts: string[], url: URL) => Promise<boolean>, compute: (body: Record<string, any>) => Record<string, any> }}
 */
export function createWhatCosts({ db, HttpError, send, readBody, getSettings, featOn, computeCost }) {
  /**
   * Filament price per kg: chosen spool, otherwise the mean of the spools of this material, otherwise of all spools with a price.
   * @param {Record<string, any>} body
   * @returns {number}
   */
  function euroPerKg(body) {
    const spool = Number(body.spool_id) > 0 ? db.prepare('SELECT price, weight_g FROM spools WHERE id = ?').get(Number(body.spool_id)) : null;
    if (spool && spool.price > 0) return (spool.price * GRAMS_PER_KG) / (spool.weight_g || GRAMS_PER_KG);
    const sql = `SELECT AVG(price * 1000.0 / COALESCE(NULLIF(weight_g, 0), 1000)) AS p FROM spools WHERE price > 0 AND ${NORMAL_SPOOL_SQL}`;
    const material = String(body.material || '').trim();
    const withMaterial = material ? db.prepare(`${sql} AND namekey(material) = namekey(?)`).get(material).p : null;
    return round2(withMaterial || db.prepare(sql).get().p || DEFAULT_EURO_PER_KG);
  }
  /**
   * Weight and time of a project: sum of its prints.
   * @param {number} id project
   * @returns {{ grams: number, seconds: number }}
   */
  const projectValues = (id) => {
    const r = db.prepare('SELECT COALESCE(SUM(grams), 0) AS g, COALESCE(SUM(duration_s), 0) AS s FROM prints WHERE project_id = ?').get(id);
    return { grams: round2(r.g), seconds: r.s };
  };
  /** One printer, only what the calculation needs. @param {number} id @returns {Record<string, any>|undefined} */
  const printerRow = (id) => db.prepare('SELECT id, name, model, power_w, price, lifetime_hours FROM printers WHERE id = ?').get(id);
  /** Printer of the calculation (chosen or the first active one). @param {unknown} id @returns {Record<string, any>|null} */
  const printer = (id) => (Number(id) > 0 && printerRow(Number(id))) || printerRow(Number(activePrinters(db)[0]?.id) || 0) || null;
  /**
   * Calculate „Was kostet das?“; without grams/seconds from the project.
   * @param {Record<string, any>} body inputs
   * @returns {Record<string, any>} result with breakdown, text and the values used
   */
  function compute(body) {
    if (body.rounding && !Object.hasOwn(ROUNDINGS, roundingKey(body.rounding))) throw new HttpError(400, 'Unbekannte Rundung');
    const st = getSettings();
    const typed = { grams: number(body.grams, 'Gewicht (g)', MAX_GRAMS), seconds: secondsIn(body.seconds, HttpError),
      workMin: number(body.work_min, 'Arbeitszeit (Minuten)', MAX_WORK_MIN) };
    const { grams, seconds } = Number(body.project_id) > 0 && !(typed.grams > 0) ? projectValues(Number(body.project_id)) : typed;
    const d = printer(body.printer_id), basis = calculatorBasis(computeCost, body, { grams, seconds }), defaults = basis?.defaults || printerDefaults(d);
    const ownMaterial = basis?.parts.material ?? null;
    const price = ownMaterial === null || !(grams > 0) ? euroPerKg(body) : round2((ownMaterial * GRAMS_PER_KG) / grams);
    const result = whatCostsCompute({ grams, seconds, euroPerKg: price, printer: defaults, powerPrice: Number(st.power_price) || 0,
      failurePct: Number(st.failure_markup_pct) || 0, withPower: body.power !== false, withFailed: body.failed_prints !== false,
      workMin: typed.workMin, hourlyRate: Number(st.quote_hourly_rate) || 0, rounding: roundingKey(body.rounding || 'up_1'),
      calculator: basis?.parts });
    const note = body.power === false ? null : createTariff({ getSettings, explain: String }).aheadNote();
    return { ...result, grams, seconds, euro_per_kg: price, printer: d ? { id: d.id, name: d.name } : null, defaults, ...(note && { power_note: note }) };
  }
  /** Choice and presets for the dialog. @returns {Record<string, any>} */
  function options() {
    const st = getSettings();
    return { printers: withoutEmpty(db, db.prepare('SELECT id, name, model FROM printers WHERE active = 1 ORDER BY id').all()),
      materials: db.prepare("SELECT DISTINCT material FROM spools WHERE status <> 'empty' AND material <> '' ORDER BY sortkey(material)").all().map((r) => r.material),
      roundings: Object.entries(ROUNDINGS).map(([key, [, , title]]) => ({ key, title })),
      power_price: Number(st.power_price) || 0, failure_markup_pct: Number(st.failure_markup_pct) || 0, hourly_rate: Number(st.quote_hourly_rate) || 0 };
  }
  /**
   * Routes /api/what-costs/… (only with the feature switched on; the lock is in lib/core/feature-lock.js).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts
   * @param {URL} url
   * @returns {Promise<boolean>}
   */
  async function handle(req, res, parts, url) {
    if (!featOn('what_costs')) throw new HttpError(404, '„Was kostet das?“ ist unter Einstellungen › Funktionen ausgeschaltet');
    const [, action] = parts, m = req.method;
    if (m === 'GET' && action === 'options') { send(res, 200, options()); return true; }
    if (m === 'POST' && !action) { send(res, 200, compute(await readBody(req))); return true; }
    if (m !== 'POST' || action !== 'file') return false;
    const name = cutText(String(url.searchParams.get('name') || 'file.3mf'), 200);
    const buf = await slicerFileRead(req, name, HttpError);
    try { send(res, 200, slicerValues(buf, name)); } catch (e) { throw new HttpError(400, e.message || 'Datei nicht lesbar'); }
    return true;
  }
  return { handle, compute };
}
