// Print costs: what a print costs (material, depreciation, consumables, power, small parts, failed-print surcharge),
// the quotation per project and the cost overview.
// At the top the pure calculation functions (without a database, easy to test), used by all places that calculate
// costs: new print (computeCost), changed print duration (durationCosts), rebooked spool and quotation.
import { platePrinterIds, plateShare } from './plate-printers.js';
import { MAIN_SQL } from '../db/slot-place.js';
import { priceSql, usedRow, vatConfig, vatFields } from '../inventory/vat-price.js';
import { DEFAULT_SPOOL_G, germanDecimal, round2, sellingPrice, NORMAL_SPOOL_SQL, plural, categoryNow } from '../util/util.js';
import { DEFAULT_SETTINGS } from '../db/schema.js';
import { SECONDS_PER_HOUR, MS_PER_DAY } from '../util/time-units.js';
import { periodCondition, periodContains } from '../util/period.js';
import { mustExist } from '../http/http-error.js';
import { vatRate } from '../billing/invoice-basics.js';
import { strictNumber } from '../core/input-values.js';
import { handWaste } from './waste-items.js';
import { projectStock, noStock } from '../inventory/project-stock.js';
import { keptUntilChange } from '../util/change-cache.js';
import { activePrinters, emptyRecords } from '../printers/empty-record.js';

/** Grams per kilogram (prices "per kg", evaluations in kg) */
export const GRAMS_PER_KG = 1000;
/** Watts per kilowatt or watt hours per kilowatt hour (the power price applies per kWh) */
export const WATT_PER_KW = 1000;
/** Power of a printer as long as nobody has entered it (default of the column printers.power_w) */
const NEW_PRINTER_WATTS = 150;

/**
 * Nominal weight of a spool in g (if not given: DEFAULT_SPOOL_G).
 * @param {{ weight_g?: number|null }} spool spool
 * @returns {number}
 */
export const nominalWeight = (spool) => spool.weight_g || DEFAULT_SPOOL_G;

/**
 * Price per gram of a spool: purchase price divided by nominal weight (without a price: 0).
 * @param {{ price?: number|null, weight_g?: number|null }} spool spool
 * @returns {number} euros per gram
 */
export const pricePerGram = (spool) => (spool.price || 0) / nominalWeight(spool);

/** Print duration in hours. @param {number} seconds @returns {number} */
export const hoursOf = (seconds) => seconds / SECONDS_PER_HOUR;

/**
 * Round a cost rate per hour: to 5 decimal places (1/1000 cent) so that small rates like 0.00123 EUR/h stay visible.
 * @param {number} rate euros per hour
 * @returns {number}
 */
export const roundCostRate = (rate) => round2(rate * 1000) / 1000;

/**
 * Add the amounts in order (order as passed, important for the same rounding everywhere).
 * @param {number[]} amounts
 * @returns {number} sum (unrounded)
 */
export const costsSum = (amounts) => amounts.reduce((sum, amount) => sum + amount, 0);

/**
 * Costs that depend on the print duration: depreciation, consumables and flat power rate (from the watt figure).
 * @param {number} hours print duration
 * @param {{ depreciation_per_h: number, consumables_per_h: number, power_per_h: number }} rates cost rates (costRates)
 * @returns {{ depreciation: number, consumables: number, powerFlat: number }} each rounded to cents
 */
export function hoursCosts(hours, rates) {
  return {
    depreciation: round2(hours * rates.depreciation_per_h),
    consumables: round2(hours * rates.consumables_per_h),
    powerFlat: round2(hours * rates.power_per_h),
  };
}

/** The cost kinds beside material and power, summed for the reviews (columns of prints). */
export const COST_KINDS_SQL = `COALESCE(SUM(cost_depreciation), 0) AS depreciation, COALESCE(SUM(cost_consumables), 0) AS consumables,
  COALESCE(SUM(cost_parts), 0) AS parts, COALESCE(SUM(cost_markup), 0) AS markup`;
/** The same sums, rounded. @param {Record<string, any>} sums a row with COST_KINDS_SQL @returns {{ depreciation: number, consumables: number, parts: number, markup: number }} */
export const costKinds = (sums) => ({ depreciation: round2(sums.depreciation), consumables: round2(sums.consumables), parts: round2(sums.parts), markup: round2(sums.markup) });
// Filaments that wear a nozzle faster (carbon and glass fibre, glow, metal, marble); the same words as PAGES_ABRASIVE_RE in public/pages.js
export const ABRASIVE_RE = /(^|[\s-])(CF|GF)(\s|$|-)|carbon|glas|glow|metal|marmor|marble/i;
/**
 * How much faster the wear counts for a print with these spools; {} = as always (feature off or nothing abrasive).
 * @param {Record<string, any>} st settings
 * @param {(Record<string, any>|null|undefined)[]} spools
 * @returns {{ cost?: number, maint?: number }}
 */
export function wearFactors(st, spools) {
  if (!spools.some((s) => s && ABRASIVE_RE.test(`${s.material} ${s.color}`))) return {};
  return { cost: Number(st.abrasive_wear_cost) || 1, maint: Number(st.abrasive_wear_maint) || 1 };
}
/**
 * Failed-print surcharge and total.
 * @param {number} subtotal sum of all costs (unrounded, see costsSum)
 * @param {number} surchargePercent e.g. 10 for 10 %
 * @returns {{ markup: number, total: number }} each rounded to cents
 */
export function withSurcharge(subtotal, surchargePercent) {
  const markup = round2(subtotal * (surchargePercent / 100));
  return { markup, total: round2(subtotal + markup) };
}

/**
 * Costs that depend on the print duration, including surcharge and total, recomputed, for a captured print with a changed duration
 * (lib/printing/prints-rebooking.js). Material and small parts stay, measured power too (does not depend on the duration).
 * @param {Record<string, any>} p print (cost_material, cost_parts, energy_wh, cost_power, wear_cost)
 * @param {number} durationS new duration in seconds
 * @param {{ depreciation_per_h: number, consumables_per_h: number, power_per_h: number, markup_pct: number }} rates cost rates of the printer (costRates)
 * @returns {{ cost_depreciation: number, cost_consumables: number, cost_power: number, cost_markup: number, cost_total: number }}
 */
export function durationCosts(p, durationS, rates) {
  const { depreciation, consumables, powerFlat } = hoursCosts(hoursOf(durationS), { ...rates, depreciation_per_h: rates.depreciation_per_h * (p.wear_cost || 1) });
  const power = p.energy_wh > 0 ? p.cost_power : powerFlat;
  const { markup, total } = withSurcharge(costsSum([p.cost_material, depreciation, consumables, power, p.cost_parts || 0]), rates.markup_pct);
  return { cost_depreciation: depreciation, cost_consumables: consumables, cost_power: power, cost_markup: markup, cost_total: total };
}

/**
 * What createPrintCosts registers in the core (scopes: see core in lib/core/core.js).
 * @typedef {object} CorePrintCosts
 * @property {(printerId?: number) => { printer: DbRow | null; depreciation_per_h: number; power_per_h: number; consumables_per_h: number; consumables_source: string;
 *   consumables_hours: number; consumables_sum: number; markup_pct: number; default_margin_pct: number; }} costRates Cost rates per print hour (depreciation, power,
 *   consumables) and surcharges.
 * @property {() => Record<string, any>} ratesOverview Cost rates plus, with several printers, the rates of each (cost overview).
 * @property {(body: Record<string, any>) => Record<string, any>} computeCost Compute print costs: material, depreciation,
 *   consumables, power, small parts, failed-print surcharge.
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * Print hours and print-related expenses of the last 365 days, the same for every printer: added up once until a write or a new day.
 * @param {import('../core/types.js').Db} db
 * @returns {() => { hours: number, flagged: number }}
 */
function lastYearSums(db) {
  const since = "date >= date('now', local_offset(),'-365 day')";
  /** One sum. @param {string} sql @returns {any} */
  const sum = (sql) => db.prepare(sql).get()?.s;
  return keptUntilChange(db, () => String(db.prepare("SELECT date('now', local_offset()) AS d").get()?.d), () => ({
    hours: hoursOf(sum(`SELECT COALESCE(SUM(duration_s),0) AS s FROM prints WHERE ${since}`)),
    flagged: sum(`SELECT COALESCE(SUM(${priceSql(vatConfig(db).net)}),0) AS s FROM expenses WHERE counts_for_print = 1 AND ${since}`),
  }));
}

/** The empty record of old installations is named only when a print or an expense belongs to it. @param {import('../core/types.js').Db} db @param {Record<string, any>[]} list */
function withCosts(db, list) {
  const empty = emptyRecords(db);
  return list.filter((p) => !empty.has(p.id) || p.prints || p.items.length);
}

/** Unreadable stored numbers for the preview, only when there are some. @param {Core} core @returns {object} */
function storedHint(core) {
  const note = core.settingsNote?.();
  return note ? { settings_note: note } : {};
}

/**
 * Print costs of a print: cost rates per hour (costRates), filament items, measured power, small parts
 * and the overall calculation (computeCost).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintCosts(core) {
  const { getRow, db, spoolLabel, getSettings, pv } = core;

  // ---------- Print costs ----------
  const lastYear = lastYearSums(db);
  /**
   * Cost rates per print hour (depreciation, power, consumables) and surcharges.
   * @param {number} [printerId] without = first active printer
   * @param {number|null} [price] EUR per kWh of the time of a print; without = the price of the settings (base price)
   * @returns {{ printer: DbRow|null, depreciation_per_h: number, power_per_h: number, consumables_per_h: number, consumables_source: string, consumables_hours: number,
   *   consumables_sum: number, markup_pct: number, default_margin_pct: number }}
   */
  function costRates(printerId, price) {
    const st = getSettings();
    const printer = (printerId && getRow('printers', printerId)) || activePrinters(db)[0];
    // no printer yet: the power of a new entry counts, otherwise a print would look cheaper than it is
    const watts = printer ? printer.power_w : NEW_PRINTER_WATTS;
    const bought = usedRow(db, printer)?.price, dep = printer && printer.lifetime_hours > 0 ? bought / printer.lifetime_hours : 0;
    const power = (watts / WATT_PER_KW) * Number(price ?? (st.power_price || 0));
    const { hours, flagged } = lastYear();
    const real = hours >= Number(st.consumables_min_hours || DEFAULT_SETTINGS.consumables_min_hours) && hours > 0;
    return {
      // only what the cost calculation needs: the row also contains IP, serial number and access code
      printer: printer ? { id: printer.id, name: printer.name, model: printer.model, price: bought, lifetime_hours: printer.lifetime_hours,
        power_w: printer.power_w } : null,
      depreciation_per_h: roundCostRate(dep),
      power_per_h: roundCostRate(power),
      consumables_per_h: real ? roundCostRate(flagged / hours) : Number(st.consumables_default_per_h || 0),
      consumables_source: real ? 'real' : 'flat',
      consumables_hours: round2(hours), consumables_sum: round2(flagged),
      markup_pct: Number(st.failure_markup_pct || 0),
      default_margin_pct: Number(st.default_margin_pct || 0),
    };
  }

  /**
   * The rates of the cost overview; with more than one active printer also depreciation and power per printer.
   * @returns {Record<string, any>}
   */
  function ratesOverview() {
    const note = [core.settingsNote?.(), pv.tariff?.aheadNote()].filter(Boolean).join(' ');
    const active = activePrinters(db);
    const perPrinter = active.length < 2 ? [] : active.map((p) => {
      const { depreciation_per_h, power_per_h } = costRates(p.id);
      return { id: p.id, name: p.name, depreciation_per_h, power_per_h };
    });
    return { ...costRates(), per_printer: perPrinter, ...(note && { power_note: note }) };
  }

  /**
   * Cost of a filament item: spool (price per gram) or free price per kg.
   * @param {{spool_id?: number|string, grams?: number|string, label?: string, price_per_kg?: number|string}} it Position
   * @returns {{spool_id: number|null, grams: number, label: string, cost: number}}
   */
  function costItem(it) {
    // unreadable or negative is refused: the preview must not price it as 0 g while the booking would reject it (run 13)
    const grams = strictNumber(it.grams, 'Gramm', { min: 0 }) || 0;
    let perG = 0, label = it.label || '';
    const spool = it.spool_id ? getRow('spools', Number(it.spool_id)) : null;
    if (spool) { perG = pricePerGram(usedRow(db, spool)); label = spoolLabel(spool); }
    // EUR/kg: "1.234" = 1234 EUR; the thousands dot used to count as a comma, so 1.234 EUR (F9c-07)
    if (!it.spool_id) perG = (strictNumber(it.price_per_kg, 'Preis pro kg (€)', { min: 0 }) || 0) / GRAMS_PER_KG;
    return { spool_id: it.spool_id ? Number(it.spool_id) : null, grams, label, cost: round2(grams * perG), ...handWaste(it, grams, core.HttpError) };
  }
  /**
   * Measured power of the print: from the input, otherwise from the printer's job.
   * @param {Record<string, any>} body input (energy_wh, grid_wh, job_id)
   * @returns {{energyWh: number|null, gridWh: number|null}} null = not measured
   */
  function measuredEnergy(body) {
    const energyWh = Number(body.energy_wh) > 0 ? Number(body.energy_wh) : null;
    const gridGiven = body.grid_wh !== undefined && body.grid_wh !== null && body.grid_wh !== '';
    if (energyWh !== null) return { energyWh, gridWh: gridGiven ? Number(body.grid_wh) : null };
    const job = body.job_id ? getRow('printer_jobs', Number(body.job_id)) : null;
    if (job && job.energy_wh > 0) return { energyWh: job.energy_wh, gridWh: job.grid_wh ?? null };
    return { energyWh: null, gridWh: null };
  }
  /**
   * Calculate print costs: material, depreciation, consumables, power, small parts, failed-print surcharge.
   * @param {Record<string, any>} body printer_id (without it: the job's), duration_s, items, energy_wh, grid_wh, job_id, parts, name
   * @returns {Record<string, any>} cost breakdown including the rates used (rates)
   */
  function computeCost(body) {
    const job = body.job_id ? getRow('printer_jobs', Number(body.job_id)) : null; // preview and saving take the same printer
    const duration = Math.max(0, Number(body.duration_s || 0)), price = pv.tariff?.jobPrice(job, duration) ?? null;
    const r = costRates(Number(body.printer_id) || job?.printer_id, price);
    const hours = hoursOf(duration);
    const items = (Array.isArray(body.items) ? body.items : []).map(costItem);
    const material = round2(costsSum(items.map((i) => i.cost)));
    const wear = core.featOn?.('abrasive_wear') ? wearFactors(getSettings(), items.map((i) => (i.spool_id ? getRow('spools', i.spool_id) : null))) : {};
    const { depreciation, consumables, powerFlat } = hoursCosts(hours, { ...r, depreciation_per_h: r.depreciation_per_h * (wear.cost || 1) });
    // Power: measured (Shelly, job from the printer), otherwise flat rate from the printer's watt figure
    // PV: of that from the grid (grid_wh) at the power price, the rest at the feed-in tariff
    const { energyWh, gridWh } = measuredEnergy(body);
    const power = energyWh !== null ? round2(pv.cost(energyWh, gridWh, price)) : powerFlat;
    // Small parts (magnets, nuts ...) per print: given, otherwise from the queue entry of the same name
    const partItems = partsCostOf(body);
    const parts = round2(costsSum(partItems.map((p) => p.cost)));
    const { markup, total } = withSurcharge(costsSum([material, depreciation, consumables, power, parts]), r.markup_pct);
    return { items, material, depreciation, consumables, power, parts, part_items: partItems, energy_wh: energyWh, grid_wh: gridWh, markup, total,
      hours: round2(hours), rates: r, wear, ...priceUsed(price), ...storedHint(core) };
  }
  /** Which price a preview or booking used, only with a tariff. @param {number|null} price null = base price @returns {object} */
  function priceUsed(price) {
    if (!pv.tariff || pv.tariff.mode() === 'single') return {};
    return { power_price: price ?? (Number(getSettings().power_price) || 0), power_price_basis: price === null ? 'base' : 'time' };
  }
  // Small parts from the queue only from entries of the last 60 days (no ancient entry with a coincidentally equal name)
  const PARTS_LOOKBACK_DAYS = 60;
  /**
   * Small-part rows of a print: given or from the queue entry of the same name (including the model's parts list).
   * @param {Record<string, any>} body parts: [{part_id, qty}] or name
   * @returns {DbRow[]} rows { part_id, qty }
   */
  function partLines(body) {
    if (Array.isArray(body.parts)) return body.parts.map((p) => ({ part_id: Number(p.part_id), qty: strictNumber(p.qty, 'Teile (Stück)', { min: 0 }) || 0 }));
    if (!body.name) return [];
    // open entries first
    const since = new Date(Date.now() - PARTS_LOOKBACK_DAYS * MS_PER_DAY).toISOString();
    const planned = db.prepare('SELECT id, model_id FROM planned_prints WHERE name = ? AND created_at > ? ORDER BY done, id DESC LIMIT 1').get(String(body.name).trim(), since);
    if (!planned) return [];
    const lines = [];
    if (planned.model_id) lines.push(...db.prepare('SELECT part_id, qty FROM model_parts WHERE model_id = ?').all(planned.model_id));
    lines.push(...db.prepare('SELECT part_id, qty FROM planned_parts WHERE planned_id = ?').all(planned.id));
    return lines;
  }
  /**
   * Returns a row with name, unit, price and costs; null if the part does not exist.
   * @param {DbRow} line small-part row (part_id, qty)
   * @returns {Record<string, any>|null} row with name, unit, price and costs; null if the part does not exist
   */
  function partCost(line) {
    const part = usedRow(db, db.prepare('SELECT * FROM parts WHERE id = ?').get(line.part_id));
    if (!part) return null;
    return { part_id: line.part_id, name: part.name, unit: part.unit, qty: line.qty, price: part.price || 0, cost: round2((part.price || 0) * line.qty) };
  }
  /**
   * Returns small parts with costs.
   * @param {Record<string, any>} body print input (parts or name)
   * @returns {Record<string, any>[]} small parts with costs
   */
  function partsCostOf(body) {
    try {
      return partLines(body).filter((l) => l.part_id && l.qty > 0).map(partCost).filter(Boolean);
    } catch (e) { if (e.status) throw e; return []; } // tables missing (tests with a reduced database): without small parts; refused input is said
  }

  Object.assign(core, /** @satisfies {CorePrintCosts} */ ({ costRates, ratesOverview, computeCost }));
}

/**
 * What createCalculation registers in the core (scopes: see core in lib/core/core.js).
 * @typedef {object} CoreCalculation
 * @property {(id: number) => Record<string, any>} projectQuote Quotation of a project: printed (actual) and planned (estimate) including defaults for the UI.
 * @property {(period?: import('../util/period.js').Period|null) => { printers: Record<string,
 *   any>[]; unassigned_expenses: number; }} printerCosts Costs per printer: purchase,
 *   assigned expenses/plates/maintenance/hotends, prints with costs and power.
 * @property {() => Record<string, any>[]} allCosts All costs in one list (expenses, bought spools, hotends and build plates, maintenance, undistributed shipping), newest first.
 */
// Costs per printer: purchase (printer and AMS), assigned accessories/spare parts/hotends, prints with costs and power
/**
 * The plates that fit a printer, each with this printer's share of the price.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @returns {any[]}
 */
function plateItems(db, printerId) {
  const known = printerIdSet(db);
  return db.prepare('SELECT id, purchase_date AS date, name, type, price, printer_id, other_printers FROM plates WHERE printer_id IS NOT NULL').all().flatMap((x) => {
    const ids = platePrinterIds(x).filter((/** @type {number} */ id) => known.has(id));
    if (!ids.includes(printerId)) return [];
    const label = [x.name, x.type, ids.length > 1 ? `Anteil bei ${ids.length} Druckern` : ''].filter(Boolean).join(' · ');
    return [{ kind: 'plate', id: x.id, date: x.date, label, cat: 'Druckplatten', price: x.price && plateShare(x.price, ids, printerId) }];
  });
}
/** @param {import('../core/types.js').Db} db @returns {Set<number>} ids of all printers */
const printerIdSet = (db) => new Set(db.prepare('SELECT id FROM printers').all().map((p) => Number(p.id)));
/**
 * Assigned items of a printer (expenses, build plates, maintenance with costs, hotends), newest first.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @returns {Record<string, any>[]}
 */
function printerItems(db, printerId) {
  const exp = db.prepare('SELECT id, date, category, description, price FROM expenses WHERE printer_id = ? ORDER BY date DESC, id DESC').all(printerId);
  const hot = db.prepare(`SELECT id, purchase_date AS date, name, size, nozzle_type, price FROM hotends WHERE printer_id = ?
    ORDER BY purchase_date DESC, id DESC`).all(printerId);
  return exp.map((e) => ({ kind: 'expense', id: e.id, date: e.date, label: e.description, cat: categoryNow(e.category), price: e.price }))
    .concat(plateItems(db, printerId))
    .concat(db.prepare('SELECT id, done_at AS date, title, note, cost FROM maint_log WHERE printer_id = ? AND cost > 0').all(printerId).map((x) => ({ kind: 'maint',
    id: x.id, date: x.date, label: [x.title, x.note].filter(Boolean).join(' · '), cat: 'Wartung', price: x.cost })))
    .concat(hot.map((h) => ({ kind: 'hotend', id: h.id, date: h.date, label: `${h.name} ${germanDecimal(h.size)} mm ${h.nozzle_type || ''}`.replace(/\s+/g, ' ').trim(),
    cat: 'Düsen & Hotends', price: h.price })))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}
/**
 * Purchase price of the AMS on this printer according to the purchase receipt (lib/billing/purchase-receipt-data.js); the printer itself is in printers.price.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @param {import('../util/period.js').Period|null} period only receipts with a purchase date in it; null = all
 * @returns {number}
 */
function amsPurchasePrice(db, printerId, period) {
  const range = periodCondition(period, 'd.purchase_date');
  return round2(db.prepare(`SELECT COALESCE(SUM(g.amount), 0) AS s FROM purchase_receipt_devices g JOIN ams_units u ON u.id = g.ref_id
    LEFT JOIN purchase_receipt_docs d ON d.id = g.receipt_id WHERE g.kind = 'ams' AND COALESCE(u.printer_id, (${MAIN_SQL})) = ? AND ${range.sql}`).get(printerId, ...range.args).s);
}

/**
 * Do the active printers cost differently per hour? Then an estimate for a planned print (it has no printer yet) names the printer it took.
 * @param {Record<string, any>} r ratesOverview()
 * @returns {boolean}
 */
const ratesDiffer = (r) => new Set(r.per_printer.map((/** @type {Record<string, number>} */ p) => `${p.depreciation_per_h} ${p.power_per_h}`)).size > 1;
/** The printer the estimate took (only if they differ) and the note on the price of power. @param {Record<string, any>} r ratesOverview() @returns {object} */
const ratesExtra = (r) => ({ ...(ratesDiffer(r) && { printer: r.printer.name }), ...(r.power_note && { power_note: r.power_note }) });

/**
 * A shared plate says what each printer carries of it (for the printer filter).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} p plate
 * @returns {{ amount_shares?: Record<number, number> }}
 */
function plateRowShares(db, p) {
  const known = printerIdSet(db), ids = platePrinterIds(p).filter((id) => known.has(id));
  return ids.length > 1 ? { amount_shares: Object.fromEntries(ids.map((id) => [id, plateShare(p.price, ids, id)])) } : {};
}

/** Build plates with a price as rows of the cost overview. @param {import('../core/types.js').Db} db @returns {Record<string, any>[]} */
const plateCostRows = (db) => db.prepare('SELECT * FROM plates WHERE price > 0 ORDER BY id').all().map((p) => ({ kind: 'plate', id: p.id, date: p.purchase_date,
  category: 'Druckplatten', description: [p.name, p.type].filter(Boolean).join(' · '), amount: p.price, shop: p.shop, notes: p.notes, printer_id: p.printer_id,
  ...plateRowShares(db, p) }));

/** Maintenance with costs as rows of the cost overview. @param {import('../core/types.js').Db} db @returns {Record<string, any>[]} */
const maintenanceCostRows = (db) => db.prepare('SELECT * FROM maint_log WHERE cost > 0 ORDER BY id').all().map((m) => ({ kind: 'maint', id: m.id, date: m.done_at,
  category: 'Wartung', description: m.title, amount: m.cost, notes: m.note, printer_id: m.printer_id }));

/** Purchases listed as costs: table, category, word for one and for several */
const BOUGHT_KINDS = /** @type {Array<['spools'|'hotends', string, [string, string]]>} */ ([['spools', 'Filament', ['Rolle', 'Rollen']],
  ['hotends', 'Düsen & Hotends', ['Hotend', 'Hotends']]]);

/**
 * Quotation per project (feature "quotation") and cost overview (costs per printer, all expenses in one list).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createCalculation(core) {
  const { getRow, db, spoolLabel, getSettings, ratesOverview, suggestFor } = core;

  // ---------- Quotation / offer per project (feature "quotation") ----------
  // Basis: print costs of the captured prints, or, as long as nothing has been printed, estimated from the planned files
  // (grams and print time from the slicer × count, material at the price of the suggested spool or the stock average).
  // The rest (working time, extras, margin, VAT, rounding, unit price) is calculated live by the UI.
  // Quotation: price per gram when there is no spool with a price in stock (25 EUR/kg)
  const QUOTE_FALLBACK_PER_G = 0.025;
  /**
   * Average price per gram of a list of spools.
   * @param {DbRow[]} list spools with price and weight
   * @returns {number}
   */
  const avgPerGram = (list) => (list.length ? list.reduce((s, x) => s + pricePerGram(x), 0) / list.length : QUOTE_FALLBACK_PER_G);
  /**
   * Estimate the material of a planned entry: grams from the slicer × count, price of the suggested spool
   * or average of the spools of the same material.
   * @param {Record<string, any>} it queue entry
   * @param {number} qty count
   * @param {Record<string, any>[]} stock spools with price
   * @param {number} avgAll average price per gram of all spools
   * @returns {{g: number, mat: number}} grams and material costs
   */
  function plannedMaterial(it, qty, stock, avgAll) {
    let fil = [];
    try { fil = JSON.parse(it.filaments || '[]'); } catch { fil = []; } // broken value: calculate without filament
    /** @type {Record<string, any>[]} */
    let sug = [];
    try { sug = /** @type {Record<string, any>} */ (suggestFor({ filaments: fil }, null, new Set(), true)).filaments || []; } catch { sug = fil; } // else average prices
    let g = 0, mat = 0;
    for (const f of sug) {
      const grams = (Number(f.used_g) || 0) * qty;
      const best = f.best ? usedRow(db, getRow('spools', f.best)) : null;
      const sameMaterial = stock.filter((x) => String(x.material).toUpperCase().includes(String(f.type || '').toUpperCase()));
      const perG = best && best.price > 0 && best.weight_g > 0 ? pricePerGram(best) : sameMaterial.length ? avgPerGram(sameMaterial) : avgAll;
      g += grams; mat += grams * perG;
    }
    return { g, mat };
  }
  /**
   * Estimate from the planned (not yet printed) entries of a project.
   * @param {number} id project
   * @param {Record<string, any>} r cost rates (costRates)
   * @param {number} perH machine costs per hour
   * @param {{stock: Record<string, any>[], avgAll: number}} prices spools with price and their average
   * @returns {Record<string, any>} count, grams, hours, material, cost, lines
   */
  function plannedEstimate(id, r, perH, { stock, avgAll }) {
    let pg = 0, ps = 0, pmat = 0, pcount = 0;
    const lines = [];
    for (const it of db.prepare('SELECT * FROM planned_prints WHERE project_id = ? AND COALESCE(done, 0) = 0').all(id)) {
      const qty = Math.max(1, Number(it.qty) || 1);
      const { g, mat } = plannedMaterial(it, qty, stock, avgAll);
      const s = (Number(it.duration_s) || 0) * qty;
      pg += g; ps += s; pmat += mat; pcount += qty;
      lines.push({ name: it.name, qty, grams: Math.round(g), hours: round2(hoursOf(s)) });
    }
    // Estimate: surcharge on the unrounded sum (unlike for captured prints, see withSurcharge)
    const pcost = pmat + hoursOf(ps) * perH;
    return { count: pcount, grams: Math.round(pg), hours: round2(hoursOf(ps)), material: round2(pmat), cost: round2(sellingPrice(pcost, r.markup_pct)), lines };
  }
  /**
   * Quotation of a project: printed (actual) and planned (estimate) including defaults for the UI.
   * @param {number} id project
   * @returns {Record<string, any>}
   * @throws {HttpError} 404 if the project does not exist
   */
  function projectQuote(id) {
    const pj = mustExist(getRow('projects', id), 'Projekt nicht gefunden');
    const st = getSettings();
    const pr = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(cost_total),0) AS cost, COALESCE(SUM(grams),0) AS g, COALESCE(SUM(duration_s),0) AS s,
      COALESCE(SUM(parts_ok),0) AS ok FROM prints WHERE project_id = ?`).get(id);
    const stock = db.prepare(`SELECT ${priceSql(vatConfig(db).net)} AS price, weight_g, material FROM spools WHERE price > 0 AND weight_g > 0 AND ${NORMAL_SPOOL_SQL}`).all();
    const avgAll = avgPerGram(stock);
    const r = ratesOverview(); // the first active printer: a planned print has none
    const perH = r.depreciation_per_h + r.consumables_per_h + r.power_per_h;
    const planned = plannedEstimate(id, r, perH, { stock, avgAll });
    // Default VAT of the quotation: the customer's rate, otherwise the setting (the project's own rate is in the form)
    const customer = pj.customer_id ? db.prepare('SELECT vat_pct FROM customers WHERE id = ?').get(pj.customer_id) : null;
    return {
      project: { id: pj.id, name: pj.name },
      printed: { count: pr.n, cost: round2(pr.cost), grams: Math.round(pr.g), hours: round2(hoursOf(pr.s)), parts_ok: pr.ok },
      planned, stock: projectStock(db, st).get(id) || noStock(),
      defaults: { margin_pct: pj.margin_pct ?? Number(st.default_margin_pct || 0), hourly_rate: Number(st.quote_hourly_rate ?? DEFAULT_SETTINGS.quote_hourly_rate),
      vat_pct: vatRate({}, st, customer) },
      rates: { per_h: roundCostRate(perH), markup_pct: r.markup_pct, avg_per_kg: round2(avgAll * GRAMS_PER_KG), ...ratesExtra(r) },
    };
  }

  // ---------- Cost overview (everything in one list) ----------
  /**
   * Costs per printer: purchase (printer and AMS), assigned expenses/plates/maintenance/hotends, prints with costs and power.
   * Over a period only what accrued in it counts (purchase by purchase date, items by date, prints by print date).
   * @param {import('../util/period.js').Period|null} [period] null or "all" = everything so far
   * @returns {{ printers: Record<string, any>[], unassigned_expenses: number }}
   */
  function printerCosts(period = null) {
    const printers = db.prepare('SELECT id, name, price, purchase_date, active FROM printers ORDER BY id').all();
    const range = periodCondition(period, 'date');
    const out = printers.map((p) => {
      const pr = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(duration_s),0) AS s, COALESCE(SUM(cost_total),0) AS cost, COALESCE(SUM(cost_material),0) AS mat,
        COALESCE(SUM(cost_power),0) AS power, COALESCE(SUM(energy_wh),0) AS wh, COALESCE(SUM(grams),0) AS g FROM prints WHERE printer_id = ?
        AND ${range.sql}`).get(p.id, ...range.args);
      const items = printerItems(db, p.id).filter((x) => periodContains(period, x.date)), ams = amsPurchasePrice(db, p.id, period);
      const extras = round2(items.reduce((s, x) => s + (x.price || 0), 0));
      const price = periodContains(period, p.purchase_date) ? p.price || 0 : 0;
      return { id: p.id, name: p.name, active: p.active, price, ams_price: ams, purchase_date: p.purchase_date,
        prints: pr.n, hours: round2(hoursOf(pr.s)), print_cost: round2(pr.cost), material: round2(pr.mat), power: round2(pr.power),
        kwh: round2(pr.wh / WATT_PER_KW), grams: Math.round(pr.g),
        extras, total: round2(price + ams + extras + pr.mat + pr.power), items };
    });
    const free = round2(db.prepare(`SELECT COALESCE(SUM(price),0) AS s FROM expenses WHERE printer_id IS NULL AND ${range.sql}`).get(...range.args).s);
    return { printers: withCosts(db, out), unassigned_expenses: free };
  }

  /**
   * Returns expenses as rows of the cost overview.
   * @returns {Record<string, any>[]} expenses as rows of the cost overview
   */
  function expenseCostRows() {
    return db.prepare('SELECT e.*, p.notes AS purchase_notes FROM expenses e LEFT JOIN purchases p ON p.id = e.purchase_id ORDER BY e.date DESC, e.id DESC').all()
      .map((e) => ({ kind: 'expense', id: e.id, date: e.date, category: categoryNow(e.category), description: e.description, amount: e.price, shop: e.shop, notes: e.notes,
        counts_for_print: e.counts_for_print, warranty_until: e.warranty_until, order_no: e.order_no, purchase_id: e.purchase_id, printer_id: e.printer_id, ...vatFields(e) }));
  }
  /**
   * Group the rows of a table by purchase; without a purchase every row is its own group ("single-<id>").
   * @param {'spools'|'hotends'} table table
   * @returns {Map<number|string, Record<string, any>[]>}
   */
  function groupByPurchase(table) {
    const groups = new Map();
    for (const r of db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()) {
      const k = r.purchase_id ?? `single-${r.id}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    return groups;
  }
  /**
   * Single items of a purchase (spool or hotend) for the expanded view.
   * @param {'spools'|'hotends'} table table
   * @param {Record<string, any>} r spool or hotend
   * @param {Record<string, any>|null} p purchase
   * @returns {Record<string, any>}
   */
  function purchaseChild(table, r, p) {
    const date = (p && p.date) || r.purchase_date, shop = r.shop || (p && p.shop) || '';
    if (table === 'spools') {
      return { label: spoolLabel(r), price: r.price, list_price: r.list_price, status: r.status, color_hex: r.color_hex, more_colors: r.more_colors, color: r.color,
        manufacturer: r.manufacturer || '', sort: [r.manufacturer, r.material].filter(Boolean).join(' ') || 'Ohne Angabe', date, shop };
    }
    return { label: `${r.name} ${germanDecimal(r.size)} mm ${r.nozzle_type || ''} ${r.flow || ''}`.replace(/\s+/g, ' ').trim(), price: r.price, status: r.status,
      manufacturer: r.manufacturer || '', sort: r.name || 'Ohne Angabe', printer_id: r.printer_id, date, shop };
  }
  /**
   * One row per purchase (or per single piece without a purchase) for spools and hotends.
   * @param {Record<string, any>[]} purchases all purchases
   * @returns {Record<string, any>[]}
   */
  function purchaseCostRows(purchases) {
    const out = [];
    for (const [table, cat, words] of BOUGHT_KINDS) {
      for (const [k, rows] of groupByPurchase(table)) {
        const p = typeof k === 'number' ? purchases.find((x) => x.id === k) : null;
        const amount = round2(rows.reduce((s, r) => s + r.price, 0));
        out.push({
          kind: table, purchase_id: p ? p.id : null, date: p ? p.date : rows[0].purchase_date, category: cat,
          description: `${(p && p.shop) || rows[0].shop || 'ohne Shop'}: ${rows.length} ${plural(rows.length, ...words)}`,
          amount, shop: (p && p.shop) || rows[0].shop, notes: p ? p.notes : null,
          children: rows.map((r) => purchaseChild(table, r, p)),
        });
      }
    }
    return out;
  }
  /** All costs in one list (expenses, bought spools, hotends and build plates, maintenance, undistributed shipping), newest first. @returns {Record<string, any>[]} */
  function allCosts() {
    const purchases = db.prepare('SELECT * FROM purchases').all();
    const shipping = purchases.filter((p) => !p.shipping_distributed && p.shipping > 0)
      .map((p) => ({ kind: 'shipping', purchase_id: p.id, date: p.date, category: 'Versand', description: `Versand ${p.shop || ''}`.trim(), amount: p.shipping,
      shop: p.shop, notes: p.notes }));
    const out = [...expenseCostRows(), ...purchaseCostRows(purchases), ...plateCostRows(db), ...maintenanceCostRows(db), ...shipping];
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  Object.assign(core, /** @satisfies {CoreCalculation} */ ({ projectQuote, printerCosts, allCosts }));
}
