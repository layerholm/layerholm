// Helpers for the import (lib/util/import-export.js): detect duplicates, create varieties from temperatures and undo them, read Spoolman in the home network.
import { saveVat } from '../inventory/vat-price.js';
import { hostPrivate } from '../power/power-scan.js';
import { varietyWhere } from '../inventory/varieties.js';
import { isSlotPlaceName } from '../db/slot-place.js';
import { plainText } from './importer.js';
import { nameKey } from './name-key.js';
import { ensureKind } from '../inventory/own-kinds.js';
import { round2, DEFAULT_SPOOL_G } from './util.js';
import { SECONDS_PER_HOUR } from './time-units.js';
import { TEXT_SHORT_MAX, TEXT_LONG_MAX } from '../http/text-limits.js';
import { cutText } from '../../shared/cut-text.js';

/** One hundred cents per euro (prices are compared as whole cents) */
const CENTS = 100;

/**
 * A text as the import stores it (no guard quote, cut to the limit). The export writes what is stored, so both sides of a comparison go through this.
 * @param {unknown} v
 * @param {number} [max]
 * @returns {string}
 */
const stored = (v, max = TEXT_SHORT_MAX) => cutText(plainText(v), max);
/** Whole cents of an amount. @param {unknown} v @returns {number} */
const cents = (v) => Math.round(round2(Number(v) || 0) * CENTS);
/** Duration at the precision of the print export (hours with two decimals). @param {unknown} s seconds @returns {number} */
const exportedHours = (s) => round2((Number(s) || 0) / SECONDS_PER_HOUR);

/**
 * Key by which an entry counts as a duplicate, per import kind (lower case), at the precision of the own export: what was exported and read in again
 * is "already there". A row without a date in the file (date_given false) gets today: the date does not count then.
 * @type {Record<string, (x: Record<string, any>) => string>}
 */
const DUPLICATE_KEY = {
  spools: (x) => [stored(x.manufacturer), stored(x.material), stored(x.color), x.date_given ? x.purchase_date : '', Math.round(x.weight_g || DEFAULT_SPOOL_G),
    cents(x.price)].join('|').toLowerCase(),
  costs: (x) => [x.date_given === false ? '' : x.date, stored(x.description, TEXT_LONG_MAX), cents(x.price)].join('|').toLowerCase(),
  printers: (x) => stored(x.name).toLowerCase(),
  prints: (x) => [x.date_given === false ? '' : x.date, stored(x.name), exportedHours(x.duration_s)].join('|').toLowerCase(),
};
/** Existing entries per import kind (columns as in DUPLICATE_KEY); costs come from the list the export writes, which also has the lines of the stock */
const EXISTING_SQL = {
  spools: 'SELECT manufacturer, material, color, purchase_date, weight_g, price FROM spools',
  printers: 'SELECT name FROM printers', prints: 'SELECT date, name, duration_s FROM prints',
};

/**
 * Separates new entries from those that already exist (same key, count for count).
 * @param {import('../core/types.js').Db} db
 * @param {() => Record<string, any>[]} allCosts all cost lines as the cost export writes them
 * @returns {(kind: string, items: Record<string, any>[]) => { fresh: Record<string, any>[], duplicates: Record<string, any>[] }}
 */
export function createDuplicateFilter(db, allCosts) {
  /** Existing rows of a kind. @param {string} kind @returns {Record<string, any>[]} */
  const existingRows = (kind) => {
    if (kind === 'costs') return allCosts().map((c) => ({ date: c.date || '', description: c.description, price: c.amount }));
    return Object.hasOwn(EXISTING_SQL, kind) ? db.prepare(EXISTING_SQL[kind]).all() : [];
  };
  /** Existing entries as a key with a count. @param {string} kind @returns {Map<string, number>} */
  const existingKeys = (kind) => {
    const seen = new Map();
    for (const row of existingRows(kind)) {
      // with and without the date: the file may leave it empty (a set, printers have no date in their key)
      const keys = new Set([true, false].map((date_given) => DUPLICATE_KEY[kind]({ ...row, date_given })));
      for (const k of keys) seen.set(k, (seen.get(k) || 0) + 1);
    }
    return seen;
  };
  return (kind, items) => {
    const seen = existingKeys(kind);
    const fresh = [], duplicates = [];
    for (const x of items) {
      const k = DUPLICATE_KEY[kind](x), left = seen.get(k) || 0;
      if (left > 0) { seen.set(k, left - 1); duplicates.push(x); } else fresh.push(x);
    }
    return { fresh, duplicates };
  };
}

/**
 * Where an imported roll can lie. A slot of a multicolor unit is no storage place: the roll comes without one. A compartment stays only if
 * the place has it and it is free (also against the rows before); otherwise bin_lost says so.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>[]} items converted spools
 * @returns {Record<string, any>[]}
 */
export function fitPlaces(db, items) {
  const units = new Set(db.prepare('SELECT name FROM ams_units').all().map((u) => nameKey(u.name)));
  const places = new Map(db.prepare('SELECT id, name, bins FROM locations').all().map((l) => [nameKey(l.name), l]));
  const taken = new Set(db.prepare(`SELECT s.bin_place, s.bin FROM spools s JOIN locations l ON l.id = s.bin_place AND namekey(l.name) = namekey(s.location)
    WHERE s.bin IS NOT NULL AND s.status <> 'empty' AND s.ams_unit_id IS NULL`).all().map((r) => `${r.bin_place}:${r.bin}`));
  return items.map((x) => {
    const name = nameKey(x.location), inUnit = !!x.location && (isSlotPlaceName(x.location) || (units.has(name) && !places.has(name)));
    const at = { ...x, location: inUnit ? null : x.location, bin: null, bin_place: null };
    if (inUnit || !x.bin || x.status === 'empty') return at;
    const place = places.get(name), slot = `${place?.id}:${x.bin}`;
    if (!place || x.bin > Number(place.bins || 0) || taken.has(slot)) return { ...at, bin_lost: true };
    taken.add(slot);
    return { ...at, bin: x.bin, bin_place: place.id };
  });
}

/**
 * Creates the variety for a spool with a nozzle or bed temperature if it does not exist yet.
 * @param {import('../core/types.js').Db} db
 * @returns {(spool: Record<string, any>, created: number[]) => void} adds the ID of a new variety to created
 */
export function createSortEnsurer(db) {
  const find = db.prepare(`SELECT id FROM sorts WHERE ${varietyWhere()}`);
  const insert = db.prepare('INSERT INTO sorts (manufacturer, material, color, nozzle_temp, bed_temp) VALUES (?, ?, ?, ?, ?)');
  return (s, created) => {
    if (!(s.nozzle_temp || s.bed_temp) || find.get(s.manufacturer, s.material, s.color || '')) return;
    created.push(Number(insert.run(s.manufacturer, s.material, s.color || '', s.nozzle_temp, s.bed_temp).lastInsertRowid));
  };
}

/**
 * Create spools (storage locations that do not exist yet, and varieties from the temperatures along with them) – all or nothing.
 * @param {import('../core/types.js').Db} db
 * @param {<T>(fn: () => T) => T} transaction
 * @returns {(spools: Record<string, any>[], newSorts?: number[], newLocations?: { id: number, name: string }[],
 *   newKinds?: { id: number, name: string }[]) => number[]} creates the spools; newSorts, newLocations and newKinds receive what had to be created;
 *   returns the IDs of the spools
 */
export function createSpoolInserter(db, transaction) {
  const ensureSort = createSortEnsurer(db);
  const insertLocation = db.prepare('INSERT INTO locations (name, sort) SELECT ?1, 999 WHERE NOT EXISTS (SELECT 1 FROM locations WHERE namekey(name) = namekey(?1))');
  const insert = db.prepare(`INSERT INTO spools (manufacturer, material, color, color_hex, weight_g, remaining_g, price, list_price, purchase_date, shop, location, status,
    notes, opened_at, emptied_at, dried_at, custom_kind, is_sample, more_colors, refill, bin, bin_place)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  return (spools, newSorts = [], newLocations = [], newKinds = []) => {
    const ids = [];
    transaction(() => {
      for (const s of spools) {
        const made = s.location ? insertLocation.run(s.location) : null;
        if (made?.changes) newLocations.push({ id: Number(made.lastInsertRowid), name: s.location });
        ensureSort(s, newSorts);
        const id = Number(insert.run(s.manufacturer, s.material, s.color, s.color_hex, s.weight_g, s.remaining_g, s.price, s.list_price, s.purchase_date, s.shop,
          s.location, s.status, s.notes, s.opened_at, s.emptied_at, s.dried_at, ensureKind(db, s.own_kind, newKinds), s.is_sample ? 1 : 0,
          s.more_colors || null, s.refill ? 1 : 0, s.bin ?? null, s.bin_place ?? null).lastInsertRowid);
        saveVat(db, 'spools', id, s.vat);
        ids.push(id);
      }
    });
    return ids;
  };
}

/** One filament in the cell of the own print export: "label 89 g", several joined by ", " */
const ITEM_RE = /(.*?) (-?\d+(?:,\d+)?) g(?:, |$)/gs;
/** longest filament name of a print item */
const ITEM_LABEL_MAX = 200;

/**
 * The filaments of an imported print. The own export is split again ("A 89 g, B 4 g"); any other cell is one filament with all grams.
 * @param {Record<string, any>} x converted row
 * @returns {Array<{ label: string, grams: number }>}
 */
export function printItems(x) {
  const found = x.item_list ? [...String(x.filament || '').matchAll(ITEM_RE)] : [];
  const whole = found.length && found.map((m) => m[0]).join('') === x.filament;
  if (whole) return found.map((m) => ({ label: cutText(m[1], ITEM_LABEL_MAX), grams: Number(m[2].replace(',', '.')) }));
  if (x.item_list && !x.filament) return []; // the own export of a print without filament items: none are invented
  return x.grams || x.filament ? [{ label: cutText(String(x.filament || 'Filament'), ITEM_LABEL_MAX), grams: x.grams }] : [];
}

/**
 * The plate with this name; if there is none, it is created without a price.
 * @param {import('../core/types.js').Db} db
 * @param {string|null} name
 * @param {number[]} created receives the ID of a new plate
 * @returns {number|null}
 */
function plateId(db, name, created) {
  if (!name) return null;
  const found = db.prepare('SELECT id FROM plates WHERE namekey(name) = namekey(?1) ORDER BY name = ?1 DESC').get(name);
  if (found) return Number(found.id);
  const id = Number(db.prepare('INSERT INTO plates (name) VALUES (?)').run(name).lastInsertRowid);
  created.push(id);
  return id;
}

/** Columns of an imported print, in the order of the values */
const PRINT_COLUMNS = ['printer_id', 'name', 'date', 'duration_s', 'success', 'project_id', 'plate_id', 'notes', 'grams', 'cost_material', 'cost_depreciation',
  'cost_consumables', 'cost_power', 'cost_parts', 'cost_markup', 'cost_total', 'review', 'open_outcome', 'mark'];

/**
 * Creates imported prints with their filament items without a spool; `mark` in the note says that they were imported (not for the own export,
 * whose notes come back as they were).
 * @param {import('../core/types.js').Db} db
 * @param {{ printerId: (name: string) => number|null, projectId: (name: string) => number|null, plates: number[], mark: string }} refs
 * @returns {(x: Record<string, any>) => number} converted row → new ID
 */
export function createPrintInserter(db, { printerId, projectId, plates, mark }) {
  const insert = db.prepare(`INSERT INTO prints (${PRINT_COLUMNS.join(', ')}) VALUES (${PRINT_COLUMNS.map(() => '?').join(', ')})`);
  const addItem = db.prepare('INSERT INTO print_items (print_id, spool_id, label, grams, cost) VALUES (?, NULL, ?, ?, ?)');
  return (x) => {
    const row = { ...x, printer_id: printerId(x.printer), success: x.success ? 1 : 0, review: x.open_outcome ? 1 : 0, open_outcome: x.open_outcome ? 1 : 0,
      project_id: projectId(x.project), plate_id: plateId(db, x.plate, plates), mark: x.mark ?? null,
      notes: [x.notes, x.own_export ? '' : mark].filter(Boolean).join(' · ') || null };
    const id = Number(insert.run(...PRINT_COLUMNS.map((c) => row[c])).lastInsertRowid);
    const items = printItems(x), grams = items.reduce((sum, i) => sum + i.grams, 0);
    for (const i of items) addItem.run(id, i.label, i.grams, items.length === 1 || !grams ? x.cost_material / items.length : x.cost_material * i.grams / grams);
    return id;
  };
}

/**
 * Delete plates the import created if no print uses them any more.
 * @param {import('../core/types.js').Db} db
 * @param {number[]|undefined} ids plates of the last import
 * @returns {void}
 */
export function undoImportedPlates(db, ids) {
  const remove = db.prepare('DELETE FROM plates WHERE id = ? AND price = 0 AND notes IS NULL AND NOT EXISTS (SELECT 1 FROM prints p WHERE p.plate_id = plates.id)');
  for (const id of Array.isArray(ids) ? ids : []) remove.run(id);
}

/**
 * Delete varieties the import created if no spool belongs to them any more and nobody entered anything (only temperatures).
 * @param {import('../core/types.js').Db} db
 * @param {number[]|undefined} ids varieties of the last import
 * @returns {void}
 */
export function undoImportedSorts(db, ids) {
  const remove = db.prepare(`DELETE FROM sorts WHERE id = ? AND min_stock IS NULL AND plate IS NULL AND flow_ratio IS NULL AND k_value IS NULL
    AND studio_profile IS NULL AND notes IS NULL AND NOT EXISTS (SELECT 1 FROM spools s WHERE namekey(s.manufacturer) = namekey(sorts.manufacturer)
    AND namekey(s.material) = namekey(sorts.material) AND namekey(COALESCE(s.color, '')) = namekey(sorts.color))`);
  for (const id of Array.isArray(ids) ? ids : []) remove.run(id);
}

/**
 * Read the response up to a maximum length.
 * @param {Response} response
 * @param {number} maxBytes
 * @returns {Promise<string>} text
 * @throws {Error} if the response is longer
 */
async function readLimitedText(response, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of /** @type {AsyncIterable<Uint8Array>} */ (response.body)) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Antwort zu groß');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Reason in words for a failed Spoolman query. @param {any} e error of fetch or of reading @returns {string} */
function spoolmanTrouble(e) {
  if (e.name === 'TimeoutError') return 'keine Antwort in der vorgegebenen Zeit';
  if (e instanceof SyntaxError) return 'die Antwort ist nicht lesbar (stimmt die Adresse?)';
  if (e.message === 'HTTP 401' || e.message === 'HTTP 403') return `${e.message}, davor sitzt eine Anmeldung`;
  if (e.message === 'fetch failed') return e.cause?.code || 'keine Verbindung';
  return e.message;
}

/**
 * Fetch spools from Spoolman: only addresses in the home network, read only (GET), no redirect, limited response.
 * @param {string} base address without /api/v1
 * @param {{ HttpError: new (status: number, message: string) => Error, maxBytes: number, timeoutMs: number }} opts
 * @returns {Promise<any[]>} spools in the Spoolman format (any JSON)
 * @throws {Error} HttpError 400 if not in the home network or not reachable
 */
export async function fetchSpoolmanSpools(base, { HttpError, maxBytes, timeoutMs }) {
  const host = new URL(base).hostname.replace(/^\[|\]$/g, '');
  if (!await hostPrivate(host)) throw new HttpError(400, `${host} liegt nicht im Heimnetz. Layerholm liest nur von Adressen im eigenen Netz`);
  try {
    const response = await fetch(`${base}/api/v1/spool?allow_archived=false`, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const list = JSON.parse(await readLimitedText(response, maxBytes));
    if (!Array.isArray(list)) throw new Error('keine Rollenliste');
    return list;
  } catch (e) { throw new HttpError(400, `Spoolman nicht erreichbar: ${spoolmanTrouble(e)}`); }
}
