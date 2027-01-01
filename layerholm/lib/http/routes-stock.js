// Core > API routes around the roll: traceback per print, merging partial rolls, consumption history of a roll.
//   GET traceback/<print> · GET/POST partial-spools · GET spoolusage/<roll>[?sort=1]   (entry in lib/http/routes-table.js)
// Core parts createTracebackRoutes and createConsumptionHistory (lib/core/core.js). Varieties and barcodes: lib/inventory/variety-profile.js.
import { usedRow } from '../inventory/vat-price.js';
import { DEFAULT_SPOOL_G, germanDay } from '../util/util.js';
import { restricted } from '../core/view-visibility.js';
import { restValue } from '../inventory/rest-value.js';
import { spoolHistory, spoolUsedGrams, SCALE_LEAD_MS } from '../inventory/spool-history.js';
import { spoolMoves } from '../inventory/spool-moves.js';
import { remainingSave } from '../inventory/spool-booking.js';
import { HttpError, mustExist } from './http-error.js';
import { multicolorText } from '../core/terms.js';
import { openOutcomeSql } from '../db/open-print.js';
import { shownPlace } from '../db/slot-place.js';

/** Traceback: show this many maintenance entries before the print */
const TRACE_MAINT_LIMIT = 8;
/** Merged partial rolls: from 10 % above the nominal weight the user interface warns ("does that fit on the spool?") */
const MERGE_OVERFILL_FACTOR = 1.1;

/**
 * What createTracebackRoutes registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreTraceRoutes
 * @property {({ req, res, method, numericId }: ApiRoute) => boolean} traceRoute GET traceback/:id
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} partialSpoolRoutes /api/partial-spools
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/** Only rolls of the same sort go together: error 400. @param {any} source @param {boolean} differs */
function refuseOtherSort(source, differs) {
  if (differs) throw new HttpError(400, `#${source.id} ist eine andere Sorte als die Zielrolle. Zusammenführen geht nur bei gleichem Hersteller, Material und Farbe`);
}
/** A lent roll is not on the shelf, so it cannot be rewound: error 400 with the reason. @param {any} s @param {boolean} on feature lent @param {string} label */
function refuseLent(s, on, label) {
  if (on && s.lent_to) throw new HttpError(400, `${label} (#${s.id}) ist verliehen. Hole die Rolle erst zurück`);
}
/** What a roll looks like. @param {Record<string, any>} s @returns {{ color_hex: any, more_colors: any }} */
const colorsOf = (s) => ({ color_hex: s.color_hex, more_colors: s.more_colors });

/**
 * API routes for traceback per part and merging partial rolls.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createTracebackRoutes(core) {
  const { ctx, db, getRow, HttpError, transaction, today, readBody, logEvent, norm, effRemaining, spoolLabel, reply, featOn } = core;

  // ---------- Traceback per part (feature "part_traceback"): everything about one print on one page ----------
  // Printer, rolls with batch/purchase/drying, nozzle and plate, job from the printer, maintenance before the print, project, person
  /** Roll for the traceback (view-only role: without shop). @param {DbRow} spool @param {boolean} viewer @returns {Record<string, any>} */
  function traceSpool(spool, viewer) {
    return { id: spool.id, manufacturer: spool.manufacturer, material: spool.material, color: spool.color, ...colorsOf(spool),
      lot: spool.lot || null, purchase_date: spool.purchase_date || null, shop: viewer ? null : spool.shop || null, opened_at: spool.opened_at || null,
      dried_at: spool.dried_at || null, status: spool.status, deleted: false };
  }
  /**
   * Filament items of a print including the roll.
   * @param {number} printId
   * @param {boolean} viewer
   * @returns {{ grams: number, label: string, spool: Record<string, any>|null }[]}
   */
  function traceItems(printId, viewer) {
    return db.prepare('SELECT * FROM print_items WHERE print_id = ? ORDER BY id').all(printId).map((item) => {
      const spool = item.spool_id ? getRow('spools', item.spool_id) : null;
      return { grams: item.grams, label: spool ? spoolLabel(spool) : item.label, spool: spool ? traceSpool(spool, viewer) : null };
    });
  }
  /** Hotends of a print. @param {DbRow} print @returns {{ id: number, name: string }[]} */
  function traceHotends(print) {
    let hotendIds = [];
    try { hotendIds = JSON.parse(print.hotend_ids || '[]'); } catch { /* old entry without a valid list */ }
    /** Display name of a hotend (name, or size and type). @param {DbRow} h @returns {string} */
    const hotendName = (h) => h.name || [h.size ? `${String(h.size).replace('.', ',')} mm` : '', h.material, h.flow].filter(Boolean).join(' ');
    return (Array.isArray(hotendIds) ? hotendIds : []).map((id) => getRow('hotends', Number(id))).filter(Boolean).map((h) => ({ id: h.id, name: hotendName(h) }));
  }
  // Maintenance on the printer up to the print day (the last TRACE_MAINT_LIMIT entries)
  /**
   * Latest maintenance on the printer before the print date (traceback).
   * @param {DbRow} print
   * @returns {{ title: string, done_at: string, note: string|null }[]}
   */
  function traceMaintenance(print) {
    if (!print.printer_id) return [];
    try {
      return db.prepare('SELECT title, done_at, note FROM maint_log WHERE printer_id = ? AND done_at <= ? ORDER BY done_at DESC, id DESC LIMIT ?')
        .all(print.printer_id, `${print.date}T23:59:59`, TRACE_MAINT_LIMIT).map((x) => ({ title: x.title, done_at: x.done_at, note: x.note || null }));
    } catch { return []; } // older database without a maintenance log
  }
  /** Result of a print (unrated, good, flawed, partial, failed). @param {DbRow} print @returns {string} */
  function traceResult(print) {
    if (db.prepare(`SELECT 1 FROM prints WHERE id = ? AND ${openOutcomeSql('prints')}`).get(print.id)) return 'unrated';
    return print.mark || (print.success ? (print.flawed ? 'flawed' : 'good') : print.waste_pct > 0 && print.waste_pct < 100 ? 'partial' : 'failed');
  }
  /**
   * Project including customer (view-only role: without customer).
   * @param {DbRow} print
   * @param {boolean} viewer
   * @returns {{ id: number, name: string, customer: string|null }|null}
   */
  function traceProject(print, viewer) {
    const project = print.project_id ? getRow('projects', print.project_id) : null;
    if (!project) return null;
    const customer = project.customer_id && !viewer ? getRow('customers', project.customer_id) : null;
    const customerName = customer ? (customer.customer_no ? `${customer.customer_no} · ${customer.name}` : customer.name) : null;
    return { id: project.id, name: project.name, customer: customerName };
  }
  /**
   * Traceback of a print: printer, rolls, nozzle, plate, job, maintenance, project.
   * @param {number} printId
   * @param {boolean} viewer
   * @returns {Record<string, any>}
   */
  function traceView(printId, viewer) {
    const p = mustExist(getRow('prints', printId), 'Druck nicht gefunden');
    const printer = p.printer_id ? getRow('printers', p.printer_id) : null;
    const job = db.prepare('SELECT * FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(p.id);
    const items = traceItems(p.id, viewer), hotends = traceHotends(p);
    const plate = p.plate_id ? getRow('plates', p.plate_id) : null;
    const maintenance = traceMaintenance(p);
    return {
      print: { id: p.id, name: p.name, date: p.date, duration_s: p.duration_s, result: traceResult(p), fail_reason: p.fail_reason || null, parts_ok: p.parts_ok,
        parts_total: p.parts_total, grams: p.grams, file_name: p.file_name || null, created_at: p.created_at,
        // "view only" / read key: without note and "for whom" (decision 5, audit run 8 K8-02)
        ...(viewer ? {} : { notes: p.notes || null, person: p.person || null }) },
      printer: printer ? { id: printer.id, name: printer.name, model: printer.model || null } : null,
      job: job ? { started_at: job.started_at, ended_at: job.ended_at, state: job.state, percent: job.percent, file_name: job.file_name || null } : null,
      items, hotends, plate: plate ? { id: plate.id, name: plate.name, type: plate.type || null } : null, maintenance,
      project: traceProject(p, viewer),
    };
  }
  /** GET traceback/:id @param {ApiRoute} route @returns {boolean} */
  function traceRoute({ req, res, method, numericId }) {
    if (!numericId || method !== 'GET') return false;
    if (!featOn('part_traceback')) throw new HttpError(404, 'Diese Funktion ist unter Einstellungen › Funktionen ausgeschaltet');
    return reply(res, 200, traceView(numericId, restricted(req.me)));
  }

  // ---------- Merge partial rolls (feature "merge_partial"): rewind leftovers of the same variety onto one roll ----------
  // GET: groups of opened rolls of the same variety (manufacturer, material, color) with a known remainder, not in the AMS
  // POST { target_id, source_ids }: the remainder of the sources goes onto the target roll, the sources become empty. Deliberately no entry
  // in the consumption history: rewinding is not consumption (statistics and empty forecast count only real consumption)
  /** Variety of a roll for merging (normalized). @param {DbRow} s @returns {string} */
  const partialSortKey = (s) => [norm(s.manufacturer), norm(s.material), norm(s.color)].join('|');
  /**
   * One group of opened rolls of the same variety, largest remainder first.
   * @param {DbRow[]} spools
   * @returns {{ label: string, color_hex: string, more_colors?: string, total_g: number, spools: Record<string, any>[] }}
   */
  function partialSpoolGroup(spools) {
    const list = spools.sort((x, y) => (y.remaining_g || 0) - (x.remaining_g || 0)).map((s) => ({ id: s.id, label: spoolLabel(s), ...colorsOf(s),
      location: shownPlace(db, s), remaining_g: Math.round(s.remaining_g || 0), weight_g: s.weight_g || DEFAULT_SPOOL_G }));
    return { label: list[0].label, ...colorsOf(list[0]), total_g: list.reduce((sum, s) => sum + s.remaining_g, 0), spools: list };
  }
  /**
   * Groups of opened rolls of the same variety for merging.
   * @returns {{ label: string, color_hex: string, total_g: number, spools: Record<string, any>[] }[]}
   */
  function partialSpoolGroups() {
    const rows = db.prepare("SELECT * FROM spools WHERE status = 'opened' AND ams_unit_id IS NULL AND remaining_g IS NOT NULL AND COALESCE(is_sample, 0) = 0").all();
    const groups = new Map();
    for (const spool of rows.filter((s) => !(featOn('lent') && s.lent_to))) {
      const key = partialSortKey(spool);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(spool);
    }
    return [...groups.values()].filter((g) => g.length > 1).map(partialSpoolGroup).sort((x, y) => x.label.localeCompare(y.label, 'de'));
  }
  /** May the roll be rewound onto the target roll? Otherwise error 400. @param {DbRow} source @param {DbRow} target @returns {void} */
  function checkMergeSource(source, target) {
    if (source.status === 'empty') throw new HttpError(400, `${spoolLabel(source)} (#${source.id}) ist schon leer`);
    if (source.ams_unit_id) throw new HttpError(400, `${spoolLabel(source)} (#${source.id}) steckt ${multicolorText('in einer Mehrfarb-Einheit')}. Erst herausnehmen`);
    refuseOtherSort(source, partialSortKey(source) !== partialSortKey(target));
    if (effRemaining(source) === null) throw new HttpError(400, `Bei #${source.id} ist der Rest unbekannt. Erst wiegen oder schätzen`);
  }
  /**
   * Mark the sources empty (with a note), set the target roll to the new remainder.
   * @param {DbRow[]} sources
   * @param {DbRow} target
   * @param {number} newRemaining
   * @param {string} date
   * @returns {void}
   */
  function rewindSpools(sources, target, newRemaining, date) {
    for (const source of sources) {
      const rest = effRemaining(source);
      db.prepare('UPDATE spools SET remaining_g = 0 WHERE id = ?').run(source.id);
      ctx.updateRecord('spools', source.id, { status: 'empty', notes: [source.notes,
        `Rest ${Math.round(rest)} g auf Rolle #${target.id} umgespult (${germanDay(date)})`].filter(Boolean).join('\n') });
    }
    // a new target roll counts as opened from now on
    remainingSave(db, target, newRemaining, date);
  }
  /**
   * Merge partial rolls (feature "merge_partial").
   * @param {JsonBody} body target_id, source_ids
   * @returns {Record<string, any>}
   */
  function mergePartialSpools(body) {
    if (!featOn('merge_partial')) throw new HttpError(404, 'Funktion „Teilrollen zusammenführen“ ist ausgeschaltet');
    const target = getRow('spools', Number(body.target_id));
    const sourceIds = [...new Set((Array.isArray(body.source_ids) ? body.source_ids : []).map(Number))].filter((id) => id && id !== (target && target.id));
    const sources = sourceIds.map((id) => getRow('spools', id));
    if (!target || target.status === 'empty') throw new HttpError(404, 'Zielrolle nicht gefunden oder leer');
    if (!sources.length || sources.some((s) => !s)) throw new HttpError(400, 'Mindestens eine weitere Rolle wählen');
    for (const s of [target, ...sources]) refuseLent(s, featOn('lent'), spoolLabel(s));
    for (const source of sources) checkMergeSource(source, target);
    const before = effRemaining(target);
    if (before === null) throw new HttpError(400, 'Bei der Zielrolle ist der Rest unbekannt. Erst wiegen oder schätzen');
    const added = sources.reduce((sum, s) => sum + effRemaining(s), 0);
    const after = Math.round(before + added);
    transaction(() => rewindSpools(sources, target, after, today()));
    logEvent('info', 'Lager', `Teilrollen zusammengeführt: ${sources.map((s) => `#${s.id}`).join(', ')} → #${target.id} (${Math.round(added)} g, jetzt ${after} g)`);
    return { ok: true, target: getRow('spools', target.id), added_g: Math.round(added), remaining_g: after, emptied: sources.map((s) => s.id),
      over: after > (target.weight_g || DEFAULT_SPOOL_G) * MERGE_OVERFILL_FACTOR };
  }
  /** /api/partial-spools @param {ApiRoute} route @returns {Promise<boolean>} */
  async function partialSpoolRoutes({ req, res, method, action }) {
    if (action) return false;
    if (method === 'GET') return reply(res, 200, partialSpoolGroups());
    if (method === 'POST') return reply(res, 200, mergePartialSpools(await readBody(req)));
    return false;
  }

  Object.assign(core, /** @satisfies {CoreTraceRoutes} */ ({ traceRoute, partialSpoolRoutes }));
}

/**
 * Answer of GET spoolusage/<roll>.
 * @typedef {{ rows: Record<string, any>[], spools: DbRow[], total_g: number, last_weighed: { at: string, via: string } | null,
 *   history: Record<string, any>[], moves: Record<string, any>[], used_g: number, rest_value?: number }} UsageAnswer
 */
/**
 * What createConsumptionHistory registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreUsageHistory
 * @property {(spoolId: number, url: URL, me?: import('../core/types.js').AppUser|null) => UsageAnswer} spoolUsage
 */
/**
 * Latest weighing of a roll from the scale log (ISO time, UTC) and the consumption log (SQLite time "YYYY-MM-DD HH:MM:SS", UTC).
 * @param {string|null|undefined} scale time of the last booked scale measurement
 * @param {string|null|undefined} hand time of the last manual remainder change
 * @returns {{ at: string, via: 'scale'|'hand' }|null} null = never weighed
 */
export function lastWeighing(scale, hand) {
  const handIso = hand ? new Date(`${String(hand).replace(' ', 'T')}Z`).toISOString() : null;
  if (!scale && !handIso) return null;
  const scaleMs = scale ? new Date(scale).getTime() : -Infinity;
  const handMs = handIso ? new Date(handIso).getTime() : -Infinity;
  return scaleMs + SCALE_LEAD_MS >= handMs ? { at: new Date(scaleMs).toISOString(), via: 'scale' } : { at: /** @type {string} */ (handIso), via: 'hand' };
}
/**
 * Consumption history of a roll (GET spoolusage/<roll>, route in lib/http/routes-table.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createConsumptionHistory(core) {
  const { db, getRow, effRemaining, featOn } = core;

  // Consumption history of a roll (or with ?sort=1 of all rolls of the same variety): prints + corrections when weighing
  /**
   * Consumption log of a roll (with ?sort=1 of all rolls of the variety).
   * @param {number} spoolId
   * @param {URL} url ?sort=1 = all rolls of the variety
   * @param {import('../core/types.js').AppUser|null} [me] reader: without the area 'prices' there is no residual value
   * @returns {UsageAnswer}
   */
  function spoolUsage(spoolId, url, me) {
    const spool = mustExist(getRow('spools', spoolId), 'Rolle nicht gefunden');
    const ids = url.searchParams.get('sort') === '1'
      ? db.prepare("SELECT id FROM spools WHERE namekey(manufacturer) = namekey(?) AND namekey(material) = namekey(?) AND namekey(COALESCE(color,'')) = namekey(?)")
        .all(spool.manufacturer, spool.material, spool.color || '').map((x) => x.id)
      : [spool.id];
    const placeholders = ids.map(() => '?').join(',');
    const prints = db.prepare(`SELECT p.id AS print_id, p.name, p.date, p.success, p.mark, ${openOutcomeSql('p')} AS unrated, pr.name AS project,
      i.spool_id, SUM(i.grams) AS grams, SUM(i.cost) AS cost
      FROM print_items i JOIN prints p ON p.id = i.print_id LEFT JOIN projects pr ON pr.id = p.project_id
      WHERE i.spool_id IN (${placeholders}) GROUP BY p.id, i.spool_id`).all(...ids).map((x) => /** @type {DbRow} */ ({ kind: 'print', ...x }));
    const manual = db.prepare(`SELECT spool_id, date, delta_g AS grams, source FROM usage_log WHERE spool_id IN (${placeholders})
      AND source IN ('manual', 'empty') AND delta_g <> 0`).all(...ids)
      .map((x) => /** @type {DbRow} */ ({ kind: x.source, ...x }));
    const rows = prints.concat(manual).sort((x, y) => String(y.date).localeCompare(String(x.date)) || (y.print_id || 0) - (x.print_id || 0));
    const spools = db.prepare(`SELECT id, cap_no, status, purchase_date FROM spools WHERE id IN (${placeholders})`).all(...ids);
    const scale = db.prepare('SELECT ts FROM scale_log WHERE spool_id = ? AND booked = 1 ORDER BY id DESC LIMIT 1').get(spool.id);
    const hand = db.prepare("SELECT created_at FROM usage_log WHERE spool_id = ? AND source = 'manual' ORDER BY id DESC LIMIT 1").get(spool.id);
    const restEur = restValue(usedRow(db, spool), effRemaining(spool), me);
    return { rows, spools, total_g: prints.reduce((sum, x) => sum + (x.grams || 0), 0), last_weighed: lastWeighing(scale?.ts, hand?.created_at),
      history: spoolHistory(db, spool.id), moves: featOn('spool_moves') ? spoolMoves(db, spool.id) : [],
      used_g: spoolUsedGrams(db, spool.id), ...(restEur === null ? {} : { rest_value: restEur }) };
  }

  Object.assign(core, /** @satisfies {CoreUsageHistory} */ ({ spoolUsage }));
}
