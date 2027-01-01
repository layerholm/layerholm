// Planned prints per project: reserve print files (with count), calculate the filament demand per kind against stock
// and, with the feature "parts_list", count how often each file has already succeeded in the project.
import { varietyGroupKey } from '../inventory/varieties.js';
import { spoolHex } from '../inventory/color-names.js';
import { stockColorNames } from '../inventory/color-rules.js';
import { strictNumber } from '../core/input-values.js';
import { MIN_BOOK_GRAMS } from './print-auto-booking.js';
import { QUEUE_ORDER_SQL, QUEUE_PLAIN_SQL } from './queue-order.js';
import { isOn } from '../core/features.js';
import { parseHints } from './print-hints.js';
import { parsePieces } from './piece-texts.js';
import { onShelf } from '../util/util.js';
import { against, fittingSpools, slotSpools } from './filament-needs.js';
import { readScope } from '../util/read-scope.js';
import { brandOfKind } from '../util/material-name.js';
import { printedSql } from '../db/open-print.js';

// Count per planned file: 1 to 99
const MAX_PLANNED_QTY = 99;
const SECONDS_PER_HOUR = 3600;

/**
 * Kind key of a spool (manufacturer, material, color) to sum up the demand.
 * @param {Record<string, any>} spool spool
 * @returns {string}
 */
const sortKey = varietyGroupKey;

/**
 * Name for comparison with booked prints: without extension, without "· Platte N", without special characters.
 * @param {unknown} name file or print name
 * @returns {string}
 */
const normalizePlanName = (name) => String(name || '').toLowerCase().replace(/(\.gcode)?\.3mf$|\.b?gcode$/i, '')
  .replace(/(?<!\s)\s*·\s*platte \d+$/, '').replace(/[^a-z0-9äöüß]+/g, '');

/**
 * New demand entry for a kind: from the suggested spool or, without a spool, from the print file.
 * @param {Record<string, any>|null} best suggested spool
 * @param {Record<string, any>} filament filament from the print file
 * @param {(hex: string) => string} nameOf name of a colour
 * @returns {Record<string, any>}
 */
function needEntry(best, filament, nameOf) {
  if (best) {
    return { label: [best.manufacturer, best.material, best.color].filter(Boolean).join(' '), manufacturer: best.manufacturer, material: best.material,
      color: best.color || '', color_hex: best.color_hex || filament.color, more_colors: best.more_colors, need_g: 0, known: true };
  }
  return { label: [filament.vendor, filament.type, nameOf(filament.color)].filter(Boolean).join(' ') || 'Filament', manufacturer: filament.vendor || '',
    material: filament.type || '', color: '', color_hex: filament.color, need_g: 0, known: false };
}

/**
 * Demands that can use exactly the same rolls are one row. If the rolls are of several sorts, the row names material and colour only;
 * maker and colour of the first stay for the shopping list.
 * @param {Array<{ need: Record<string, any>, pool: Set<number> }>} demands in the order of the queue
 * @param {Map<number, Record<string, any>>} byId stock
 * @returns {Array<{ need: Record<string, any>, pool: number[] }>}
 */
function sameSpools(demands, byId) {
  const rows = new Map();
  for (const [i, { need, pool }] of demands.entries()) {
    const ids = [...pool].sort((a, b) => a - b), key = ids.length ? ids.join() : `none ${i}`, row = rows.get(key);
    if (!row) { rows.set(key, { need, pool: ids }); continue; }
    row.need.need_g += need.need_g;
  }
  return [...rows.values()].map(({ need, pool }) => {
    const sorts = new Set(pool.map((id) => sortKey(byId.get(id))));
    const label = sorts.size > 1 ? [need.material, need.color].filter(Boolean).join(' ') : need.label;
    return { need: { ...need, label, known: need.known || pool.length > 0 }, pool };
  });
}

/**
 * Progress of the planning: pieces in total, pieces done, remaining print time. Sets item.total and item.ready.
 * qty is what is still open, ticked_qty what was ticked off before; a print booked in the project counts the same copy, so the
 * larger of both counts and not their sum.
 * @param {Record<string, any>[]} items planned prints (with printed)
 * @returns {{ total: number, ready: number, left_hours: number }}
 */
function planProgress(items) {
  let total = 0, ready = 0, leftSeconds = 0;
  for (const it of items) {
    const ticked = it.ticked_qty || 0;
    it.total = (it.qty || 1) + ticked;
    it.ready = it.done ? it.total : Math.min(it.total, Math.max(ticked, it.printed || 0));
    total += it.total;
    ready += it.ready;
    leftSeconds += (it.total - it.ready) * (it.duration_s || 0);
  }
  return { total, ready, left_hours: Math.round((leftSeconds / SECONDS_PER_HOUR) * 10) / 10 };
}

/** Append to the list of a key. @param {Map<any, any[]>} map @param {unknown} key @param {unknown} value */
function addTo(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value); else map.set(key, [value]);
}

/**
 * Planned prints.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @returns {{ plannedList: Function, progressByProject: Function, addPlanned: Function }}
 */
export function createPlannedPrints(deps) {
  const { db, HttpError, parseFile, suggestFor, effRemaining, spoolLabel } = deps;
  /** Sort order of the list: with the feature queue_order by priority and position. @returns {string} */
  const orderSql = () => (isOn(deps.getSettings(), 'queue_order') ? QUEUE_ORDER_SQL : QUEUE_PLAIN_SQL);

  /**
   * Add up the demand of a planned print (filament × count) per kind into needs.
   * @param {Map<string, Record<string, any>>} needs demand per kind key
   * @param {Record<string, any>} item planned print
   * @param {{ byId: Map<number, Record<string, any>>, stock: Record<string, any>[], slotted: import('./filament-needs.js').SlotSpool[],
   *   reads: import('../util/read-scope.js').ReadScope }} at stock, the rolls in slots the app chooses from, and the scope of this list
   * @returns {void}
   */
  function addItemNeeds(needs, item, { byId, stock, slotted, reads }) {
    for (const filament of suggestFor({ filaments: item.filaments }, null, new Set(), true, reads).filaments) {
      const grams = (filament.used_g || 0) * (item.qty || 1);
      if (grams < MIN_BOOK_GRAMS) continue;
      const best = filament.best ? byId.get(filament.best) : null;
      const key = best ? sortKey(best) : `?|${String(filament.type).toLowerCase()}|${filament.color}`;
      if (!needs.has(key)) needs.set(key, { need: needEntry(best, filament, stockColorNames(db)), pool: new Set() });
      const demand = needs.get(key);
      demand.need.need_g += grams;
      const of = JSON.stringify([filament.type, filament.color, filament.best]);
      for (const id of reads.once(`fitting ${of}`, () => fittingSpools(filament, best, { stock, slotted }))) demand.pool.add(id);
    }
  }

  /** Spools of this material that cannot be compared by colour: neither code nor known name. @param {any[]} stock @param {string} material */
  const withoutCode = (stock, material) => stock.filter((s) => !spoolHex(s)
    && (String(s.material).toLowerCase().startsWith(String(material).toLowerCase()) || brandOfKind(s.material, material)))
    .map((s) => spoolLabel(s));

  /**
   * Demand per kind (open plans × count) against stock; the stock is loaded only if there are open plans.
   * @param {Record<string, any>[]} items planned prints
   * @param {import('../util/read-scope.js').ReadScope} reads scope of this list
   * @returns {Array<Record<string, any>>} most missing kind first
   */
  function filamentNeeds(items, reads) {
    const stock = items.some((i) => !i.done)
      ? reads.prepare("SELECT * FROM spools WHERE status <> 'empty' AND is_sample = 0").all().filter(onShelf(isOn(deps.getSettings(), 'lent'))) : [];
    const needs = new Map(), at = { byId: new Map(stock.map((s) => [s.id, s])), stock, slotted: stock.length ? slotSpools(deps) : [], reads };
    for (const item of items.filter((i) => !i.done)) addItemNeeds(needs, item, at);
    return against(sameSpools([...needs.values()], at.byId), stock, { effRemaining, spoolLabel }).map((row) => {
      const lacking = row.missing_g ? reads.once(`plan nocode ${row.material}`, () => withoutCode(stock, row.material)) : [];
      return Object.assign(row, { no_code: lacking });
    }).sort((a, b) => b.missing_g - a.missing_g || a.label.localeCompare(b.label, 'de'));
  }

  /**
   * Bill of parts (feature "parts_list"): how often has each planned file already been printed successfully in the project? Sets item.printed.
   * @param {Record<string, any>[]} items planned prints
   * @param {number} projectId project
   * @returns {void}
   */
  function markPrintedCounts(items, projectId) {
    countPrinted(items, db.prepare(`SELECT name FROM prints WHERE project_id = ? AND ${printedSql('prints')}`).all(projectId).map((p) => normalizePlanName(p.name)));
  }

  /** How often each entry is among the printed names. @param {Record<string, any>[]} items @param {string[]} printedNames normalized */
  function countPrinted(items, printedNames) {
    for (const item of items) {
      const key = normalizePlanName(item.name);
      item.printed = key ? printedNames.filter((d) => d === key || d.startsWith(key) || key.startsWith(d)).length : 0;
    }
  }

  /**
   * Planned prints (of one project or all) with filament demand and progress.
   * @param {number} [projectId] project; empty = all
   * @param {{ demand?: boolean }} [want] demand = false: without the demand against stock (the queue does not show it)
   * @returns {{ items: object[], needs: object[], progress: object }}
   */
  function plannedList(projectId, { demand = true } = {}) {
    const rows = db.prepare(`SELECT * FROM planned_prints WHERE ${projectId ? 'project_id = ?' : '1 = 1'} ORDER BY ${orderSql()}`).all(...(projectId ? [projectId] : []));
    const items = rows.map((r) => ({ ...r, filaments: JSON.parse(r.filaments || '[]'), hints: parseHints(r.hints),
      piece_texts: parsePieces(r.piece_texts) }));
    const needs = demand ? filamentNeeds(items, readScope(db)) : [];
    if (projectId) markPrintedCounts(items, projectId);
    return { items, needs, progress: planProgress(items) };
  }

  /**
   * Progress of every project with entries in the queue, the two tables read once (the board shows one card per project).
   * @returns {(projectId: number) => { total: number, ready: number, left_hours: number }}
   */
  function progressByProject() {
    const entries = new Map(), names = new Map();
    for (const r of db.prepare('SELECT * FROM planned_prints WHERE project_id IS NOT NULL').all()) addTo(entries, r.project_id, { ...r });
    const printed = db.prepare(`SELECT project_id, name FROM prints WHERE project_id IS NOT NULL AND ${printedSql('prints')}`).all();
    for (const p of printed) addTo(names, p.project_id, normalizePlanName(p.name));
    return (projectId) => {
      const items = (entries.get(projectId) ?? []).map((r) => ({ ...r }));
      countPrinted(items, names.get(projectId) ?? []);
      return planProgress(items);
    };
  }

  /**
   * Reserve a print file (one plate from it) as a planned print.
   * @param {{ file?: string, plate?: number, name?: string, qty?: number, project_id?: number }} body
   * @returns {{ id: number }}
   */
  function addPlanned(body) {
    const file = String(body.file || '');
    const plates = parseFile(file).plates || [];
    const plate = plates.find((p) => p.index === Number(body.plate)) || plates[0];
    if (!plate) throw new HttpError(400, 'In der Datei ist keine Druckplatte');
    const name = String(body.name || '').trim() || `${file.replace(/(\.gcode)?\.3mf$/i, '')}${plates.length > 1 ? ` · Platte ${plate.index}` : ''}`;
    const qty = strictNumber(body.qty, 'Anzahl', { min: 1, max: MAX_PLANNED_QTY, whole: true }) ?? 1;
    const filaments = plate.filaments.map((f) => ({ vendor: f.vendor, type: f.type, color: f.color, profile: f.profile, used_g: f.used_g,
      volume_type: f.volume_type, nozzle_diameter: f.nozzle_diameter }));
    const id = Number(db.prepare('INSERT INTO planned_prints (project_id, name, plate, duration_s, filaments, qty, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(body.project_id ? Number(body.project_id) : null, name, plate.index, plate.duration_s || null, JSON.stringify(filaments), qty,
        new Date().toISOString()).lastInsertRowid);
    return { id };
  }

  return { plannedList, progressByProject, addPlanned };
}
