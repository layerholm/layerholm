// Business rules when creating and changing records of the generic CRUD (TABLES in lib/db/tables.js): storage locations,
// shopping list (merge duplicates, tick off after a booking), printer/AMS defaults, refill, color codes, customer number,
// invoice lock, follow-up for rolls. The core (core.hexFromDb, core.logUsage …) only exists after these factories,
// so they get getCore() and call it only when a request comes in.
import { HttpError, mustExist } from '../http/http-error.js';
import { hexFor } from '../inventory/color-tables.js';
import { lineFor } from '../core/view-visibility.js';
import { countryTyped } from '../billing/invoice-basics.js';
import { DEFAULT_SPOOL_G, round2, today } from '../util/util.js';
import { dropLostBadge } from '../billing/badges.js';
import { checkExpenseDates, checkPastDates } from './expense-dates.js';
import { airtightClose } from '../inventory/airtight.js';
import { stopFollowsSpool } from '../inventory/order-stopped.js';
import { handEntryLift, markHandOpened, countedWithoutEmpty } from '../inventory/spool-booking.js';
import { slotLabel, refuseSlotPlaceName, checkLargeAms } from './slot-place.js';
import { LARGE_UNITS } from '../core/terms.js';
import { renamePlaceCopies } from './location-names.js';
import { movingAs } from '../inventory/spool-moves.js';
import { addToShoppingEntry, newLinkPack } from '../inventory/purchasing.js';
import { lendingCheck } from '../inventory/lent-slot.js';
import { checkHotendPlace, checkHotendSerialNumber } from '../printers/hotend-slot.js';
import { claimSlot } from '../printers/hotend-place.js';
import { activePrinters } from '../printers/empty-record.js';
import { forgetMemoStamp } from '../printers/printer-memo.js';
import { settingSet } from '../core/setting-save.js';
import { customerMarks, writeTracked } from '../billing/test-data.js';
import { applyVat } from '../inventory/vat-price.js';
import { preparePlatePrinters, withPlates } from '../printing/plate-printers.js';

/** @typedef {import('../core/types.js').DbRow} DbRow Record as SQLite returns it */
/** @typedef {keyof typeof import('./tables.js').TABLES} TableName One of the tables in TABLES */
/** @typedef {import('../inventory/goods-receipt.js').ReceiptItem} ReceiptItem Item of a goods receipt (or incoming draft) */

/**
 * Take over a color value from the color tables: derive the hex value of an entry and inherit it.
 * Provides: inheritHex.
 * @param {{ getCore: any, db: import('../core/types.js').Db, featOn: (key: string) => boolean }} deps What is needed from the main part
 */
function createHexInheritance(deps) {
  const { getCore, db, featOn } = deps;
  /**
   * Color code from the color tables: first the manufacturer table (Unger, SUNLU …), then the free filament database
   * (eSun, ELEGOO, Prusament, Creality, Polymaker …).
   * @param {DbRow} rec Roll (manufacturer, material, color)
   * @returns {string|null|undefined} Color code or empty if no table knows it
   */
  function hexFromColorTables(rec) {
    const fromMakerTable = hexFor(rec.manufacturer, rec.material, rec.color);
    if (fromMakerTable) return fromMakerTable;
    try {
      return getCore().hexFromDb(rec.manufacturer, rec.material, rec.color);
    } catch {
      return null; // filament database missing or broken: the roll then simply gets no color code
    }
  }

  /**
   * New rolls take the colors from identical rolls (manufacturer + material + color),
   * otherwise the first color code from the manufacturer's color table (feature `color_charts`, lib/inventory/color-tables.js).
   * @param {DbRow} rec New roll (is adjusted)
   * @returns {DbRow} The same rec
   */
  function inheritHex(rec) {
    const row = db.prepare(`SELECT color_hex, more_colors FROM spools WHERE namekey(manufacturer) = namekey(?) AND namekey(material) = namekey(?)
    AND namekey(COALESCE(color,'')) = namekey(?) AND color_hex IS NOT NULL ORDER BY id DESC LIMIT 1`)
      .get(String(rec.manufacturer || ''), String(rec.material || ''), String(rec.color || ''));
    // further colors belong to the first one: they come along only where the first color is the same
    if (row && (!rec.color_hex || rec.color_hex === row.color_hex)) {
      rec.color_hex = row.color_hex;
      rec.more_colors = rec.more_colors || row.more_colors;
    }
    if (rec.color_hex) return rec;
    if (!featOn('color_charts')) return rec;
    const hex = hexFromColorTables(rec);
    if (hex) rec.color_hex = hex;
    return rec;
  }

  return { inheritHex };
}

/**
 * Checks and defaults that create and update both need (storage location, shop, plate, AMS, color code, customer).
 * @param {object} deps Dependencies from server.js
 * @param {import('../core/types.js').Db} deps.db Database
 * @param {any} deps.fetchCore Returns the core (call only on requests, as it exists only after this factory)
 * @param {(key: string) => boolean} deps.featOn Is the feature switched on? (lib/core/features.js)
 */
export function createTablesChecks({ db, fetchCore: getCore, featOn }) {
  // ---------- Business logic ----------
  // Storage location "is located in": the parent location must exist, no loops; limit values
  const MAX_LOCATION_CAPACITY = 10000;
  const MAX_PARENT_SLOTS = 1000;
  // Protection against loops that already exist in the data: nobody nests storage locations that deep
  const MAX_LOCATION_DEPTH = 100;

  /**
   * Limit capacity and places; check "is located in" (location must exist, no loop).
   * @param {number|null} id Own storage location (null on create)
   * @param {DbRow} rec Change (is adjusted)
   * @returns {void}
   * @throws {HttpError} 400 on too large a capacity, a loop or a missing parent location
   */
  function checkLocationParent(id, rec) {
    if ('capacity' in rec && rec.capacity !== null) {
      if (rec.capacity < 1) rec.capacity = null;
      else if (rec.capacity > MAX_LOCATION_CAPACITY) throw new HttpError(400, 'Kapazität zu groß');
    }
    if ('parent_slots' in rec) rec.parent_slots = rec.parent_slots === null ? 1 : Math.max(0, Math.min(MAX_PARENT_SLOTS, rec.parent_slots));
    if (!('parent_id' in rec)) return;
    if (!rec.parent_id) { rec.parent_id = null; return; }
    let currentId = rec.parent_id, depth = 0;
    while (currentId && depth++ < MAX_LOCATION_DEPTH) {
      if (id && currentId === id) throw new HttpError(400, 'Ein Lagerort kann nicht in sich selbst liegen');
      const parent = db.prepare('SELECT id, parent_id FROM locations WHERE id = ?').get(currentId);
      if (!parent) throw new HttpError(400, 'Übergeordneter Lagerort nicht gefunden');
      currentId = parent.parent_id;
    }
  }
  /**
   * Shopping list/project folder: importance 1–5 (empty = 3), the project folder must exist.
   * @param {string} table Table (only 'shopping' and 'shop_groups' are adjusted)
   * @param {DbRow} rec Record (is adjusted)
   * @param {boolean} isNew true on create
   * @returns {void}
   * @throws {HttpError} 400 if the project folder is missing
   */
  function fixShopFields(table, rec, isNew) {
    if (table !== 'shopping' && table !== 'shop_groups') return;
    if ('prio' in rec || isNew) rec.prio = rec.prio == null ? 3 : Math.max(1, Math.min(5, rec.prio));
    if (table === 'shopping' && 'group_id' in rec) {
      if (!rec.group_id) rec.group_id = null;
      else if (!db.prepare('SELECT 1 FROM shop_groups WHERE id = ?').get(rec.group_id)) throw new HttpError(400, 'Projektordner nicht gefunden');
    }
  }
  // Print plates: with several active printers it must be clear which printer a plate belongs to; plates have
  // different sizes, and without an assignment every plate would be offered for every printer.
  /**
   * Check that a plate is assigned to a printer when there are several active printers.
   * @param {DbRow} rec Plate
   * @returns {void}
   * @throws {HttpError} 400 if the printer is missing and there are several active printers
   */
  function requirePlatePrinter(rec) {
    if (activePrinters(db).length > 1 && !rec.printer_id) throw new HttpError(400, 'Bei mehreren Druckern angeben, zu welchem Drucker die Platte gehört');
  }
  // Detect refill from the name if not stated explicitly (name patterns: see REFILL_RE)
  const REFILL_RE = /refill|nachfüll|ohne spule|spulenlos|masterspool|master spool/i;
  // new storage locations/AMS units get a sort value with a gap, so that something can be inserted between later
  const SORT_STEP = 10;
  const PRINTER_DEFAULTS = { lifetime_hours: 5000, power_w: 150, price: 0, added_by_user: 1 };
  const DEFAULT_AMS_TYPE = 'AMS 2 Pro';
  const AMS_MIN_SLOTS = 1;
  const AMS_MAX_SLOTS = 12;

  /**
   * Returns the number of places within the allowed range (1–12)
   * @param {number} slots Requested number of places
   * @returns {number} Number of places within the allowed range (1–12)
   */
  const clampAmsSlots = (slots) => Math.max(AMS_MIN_SLOTS, Math.min(AMS_MAX_SLOTS, slots));
  /**
   * Returns the sort value for a new entry (after the last one)
   * @param {string} table Table with column sort
   * @returns {number} Sort value for a new entry (after the last one)
   */
  const nextSort = (table) => db.prepare(`SELECT COALESCE(MAX(sort),0) AS m FROM ${table}`).get().m + SORT_STEP;

  const { inheritHex } = createHexInheritance({ getCore, db, featOn });

  /**
   * Customer number K0001, K0002 …; consecutive, never reissued (not even after deletion).
   * @returns {string} New customer number
   */
  function nextCustomerNo() {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'customer_seq'").get();
    let seq = row ? Number(JSON.parse(row.value)) || 0 : 0;
    for (const r of db.prepare("SELECT customer_no FROM customers WHERE customer_no NOT LIKE 'TEST-%'").all()) {
      seq = Math.max(seq, Number(String(r.customer_no).replace(/\D/g, '')) || 0);
    }
    seq += 1;
    settingSet(db, 'customer_seq', seq);
    return `K${String(seq).padStart(4, '0')}`;
  }
  /**
   * Customer: country as ISO code, VAT ID in the right format, plausible email (for invoice and XRechnung).
   * @param {DbRow} rec Customer (country and VAT ID are normalized)
   * @returns {void}
   * @throws {HttpError} 400 on an unknown country, wrong VAT ID or email
   */
  function checkCustomer(rec) {
    if ('country' in rec && rec.country) rec.country = countryTyped(rec.country, HttpError);
    if ('vat_id' in rec && rec.vat_id) {
      // remove spaces, dots, hyphens; Swiss UID `CHE-123.456.789 MWST` → CHE123456789
      rec.vat_id = String(rec.vat_id).toUpperCase().replace(/(?<!\s)\s*(MWST|TVA|IVA)$/, '').replace(/[\s.\-]+/g, '');
      if (!/^[A-Z]{2}[0-9A-Z]{2,13}$/.test(rec.vat_id)) {
        throw new HttpError(400, 'USt-IdNr. des Kunden: Ländercode und Nummer, z. B. ATU12345678, FR12345678901 oder CHE-123.456.789');
      }
    }
    if ('email' in rec && rec.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(rec.email).trim())) throw new HttpError(400, 'E-Mail-Adresse des Kunden prüfen');
  }
  // Once an invoice has been issued for a project, nothing it refers to may change any more
  // (`paid` then follows from the payments in the invoice book)
  // The role "view only" sees no customer and business data (customer, prices, offer, invoice, guest link)

  return {
    checkLocationParent, fixShopFields, requirePlatePrinter, REFILL_RE, PRINTER_DEFAULTS, DEFAULT_AMS_TYPE, clampAmsSlots, nextSort, inheritHex,
    nextCustomerNo, checkCustomer,
  };
}

/**
 * Ticks off shopping-list entries after a goods receipt.
 * @param {object} deps Dependencies
 * @param {import('../core/types.js').Db} deps.db Database
 * @param {(item: { manufacturer?: string, material?: string, color?: string }) => string} deps.spoolItemKey Comparison key of a roll
 * @param {(description: any) => string} deps.otherItemKey Comparison key of another item
 * @param {(qty: any) => number} deps.itemQuantity Whole quantity, at least 1
 * @returns {{ tickShopping: (items: ReceiptItem[]) => number }} Tick-off
 */
function createShoppingTick({ db, spoolItemKey, otherItemKey, itemQuantity }) {
  /**
   * Booked quantity per variety from the items of the goods receipt (hotends never appear on the list).
   * @param {ReceiptItem[]} items Items
   * @returns {Map<string, number>} Quantity per comparison key
   */
  function bookedQuantities(items) {
    const booked = new Map();
    for (const item of items) {
      if (item.kind === 'hotend') continue;
      const key = item.kind === 'expense' ? otherItemKey(item.description) : spoolItemKey(item);
      booked.set(key, (booked.get(key) || 0) + itemQuantity(item.qty));
    }
    return booked;
  }

  /**
   * Reduces a shopping-list entry by the booked quantity, deletes it when nothing is left.
   * @param {DbRow} row Shopping-list entry
   * @param {number} bookedQty Booked quantity
   * @returns {number} Quantity taken off the entry
   */
  function reduceEntry(row, bookedQty) {
    const rowQty = row.qty || 1;
    if (rowQty <= bookedQty) db.prepare('DELETE FROM shopping WHERE id = ?').run(row.id);
    else db.prepare('UPDATE shopping SET qty = qty - ? WHERE id = ?').run(bookedQty, row.id);
    return Math.min(rowQty, bookedQty);
  }

  /**
   * Ticks off the entry a line was taken from. Returns what the comparison by name still has to consume.
   * @param {ReceiptItem[]} items Items
   * @param {Set<number>} ticked Ids of the ticked-off entries (is filled)
   * @returns {ReceiptItem[]} Lines without an entry, and quantities beyond their entry
   */
  function tickLinked(items, ticked) {
    const find = db.prepare('SELECT * FROM shopping WHERE id = ? AND kind = ? AND COALESCE(wish, 0) = 0');
    return items.flatMap((item) => {
      const kind = item.kind === 'expense' ? 'other' : 'spool';
      const row = item.kind !== 'hotend' && item.shopping_id ? find.get(Number(item.shopping_id) || 0, kind) : null;
      if (!row) return [item];
      ticked.add(row.id);
      const left = itemQuantity(item.qty) - reduceEntry(row, itemQuantity(item.qty));
      return left ? [{ ...item, qty: left }] : [];
    });
  }

  /**
   * On goods receipt tick off the entries from the shopping list: first the entry a line came from, then by name.
   * @param {ReceiptItem[]} items Items of the goods receipt
   * @returns {number} Number of ticked-off (deleted or reduced) entries
   */
  function tickShopping(items) {
    const ticked = new Set();
    const booked = bookedQuantities(tickLinked(items, ticked));
    // The wish list stays untouched; the booked quantity is consumed only once (loose entries first, then project folders)
    for (const row of db.prepare('SELECT * FROM shopping WHERE COALESCE(wish, 0) = 0 ORDER BY (group_id IS NOT NULL), id').all()) {
      const key = row.kind === 'other' ? otherItemKey(row.description) : spoolItemKey(row);
      const bookedQty = booked.get(key);
      if (!bookedQty) continue;
      booked.set(key, bookedQty - reduceEntry(row, bookedQty));
      ticked.add(row.id);
    }
    return ticked.size;
  }

  return { tickShopping };
}

/** What makes two filament entries the same; without an own kind any kind matches. @param {DbRow} rec @param {number} wish @param {number} groupId */
const shoppingSpoolKey = (rec, wish, groupId) => [rec.manufacturer || '', rec.material || '', rec.color || '', wish, groupId,
  Number(rec.custom_kind) || 0, Number(rec.custom_kind) || 0];

/**
 * Create a record (prepareCreate, createRecord) including the shopping-list reconciliation after a booking (tickShopping).
 * @param {object} deps Dependencies from server.js
 * @param {import('../core/types.js').Db} deps.db Database
 * @param {ReturnType<typeof createTablesChecks>['checkLocationParent']} deps.checkLocationParent from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['nextSort']} deps.nextSort from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['getRow']} deps.getRow from createTablesAccess
 * @param {ReturnType<typeof createTablesChecks>['PRINTER_DEFAULTS']} deps.PRINTER_DEFAULTS from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['DEFAULT_AMS_TYPE']} deps.DEFAULT_AMS_TYPE from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['clampAmsSlots']} deps.clampAmsSlots from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['REFILL_RE']} deps.REFILL_RE from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['requirePlatePrinter']} deps.requirePlatePrinter from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['cleanRecord']} deps.cleanRecord from createTablesAccess
 * @param {ReturnType<typeof createTablesChecks>['fixShopFields']} deps.fixShopFields from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['applyStatusRules']} deps.applyStatusRules from createTablesAccess
 * @param {ReturnType<typeof createTablesChecks>['inheritHex']} deps.inheritHex from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['checkCustomer']} deps.checkCustomer from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['insert']} deps.insert from createTablesAccess
 * @param {ReturnType<typeof createTablesChecks>['nextCustomerNo']} deps.nextCustomerNo from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['clearOtherDefaultPlates']} deps.clearOtherDefaultPlates from createTablesAccess
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['parseNumber']} deps.parseNumber from createTablesAccess
 * @param {() => any} deps.fetchCore Returns the core (call only on requests)
 */
export function createTablesCreate({
  db, checkLocationParent, nextSort, getRow, PRINTER_DEFAULTS, DEFAULT_AMS_TYPE, clampAmsSlots, REFILL_RE, requirePlatePrinter, cleanRecord,
  fixShopFields, applyStatusRules, inheritHex, checkCustomer, transaction, insert, nextCustomerNo, clearOtherDefaultPlates, parseNumber, fetchCore,
}) {
  /**
   * Number of places by AMS type: AMS 2 Pro/AMS: 4 places, AMS 3H: 9, AMS HT and external holders: 1.
   * @param {string} type AMS type
   * @returns {number} Number of places
   */
  function defaultAmsSlots(type) {
    const large = Object.values(LARGE_UNITS).find((l) => l.type === type);
    return large?.slots ?? (/HT|extern/i.test(type) ? 1 : 4);
  }

  /**
   * New storage location: unique name, check "is located in", assign a sort value.
   * @param {DbRow} rec New storage location (is adjusted)
   * @returns {void}
   * @throws {HttpError} 409 if the name already exists
   */
  function prepareLocationCreate(rec) {
    if (db.prepare('SELECT 1 FROM locations WHERE namekey(name) = namekey(?)').get(rec.name)) throw new HttpError(409, 'Diesen Lagerort gibt es schon');
    refuseSlotPlaceName(rec.name); checkLocationParent(null, rec);
    if (rec.sort === null || rec.sort === undefined) rec.sort = nextSort('locations');
  }

  /**
   * New shopping-list entry: prefill kind and quantity, check required fields.
   * @param {DbRow} rec New entry (is adjusted)
   * @returns {void}
   * @throws {HttpError} 400 if the material or description is missing
   */
  function prepareShoppingCreate(rec) {
    rec.kind = rec.kind === 'other' ? 'other' : 'spool';
    if (!rec.qty || rec.qty < 1) rec.qty = 1;
    if (rec.kind === 'spool' && !rec.material) throw new HttpError(400, 'Material fehlt');
    if (rec.kind === 'other' && !rec.description) throw new HttpError(400, 'Beschreibung fehlt');
  }

  /**
   * Find the same variety (or the same description) in the same list and project folder.
   * @param {DbRow} rec New entry
   * @returns {DbRow|undefined} Existing entry
   */
  function findShoppingDuplicate(rec) {
    const wish = rec.wish ? 1 : 0;
    const groupId = rec.group_id || 0;
    if (rec.kind === 'spool') {
      return db.prepare(`SELECT * FROM shopping WHERE kind = 'spool' AND namekey(COALESCE(manufacturer,'')) = namekey(?)
          AND namekey(COALESCE(material,'')) = namekey(?) AND namekey(COALESCE(color,'')) = namekey(?) AND COALESCE(wish,0) = ? AND COALESCE(group_id,0) = ?
          AND (? = 0 OR COALESCE(custom_kind,0) = ?) ORDER BY custom_kind IS NOT NULL, id`).get(...shoppingSpoolKey(rec, wish, groupId));
    }
    return db.prepare(`SELECT * FROM shopping WHERE kind = 'other' AND namekey(description) = namekey(?) AND COALESCE(wish,0) = ? AND COALESCE(group_id,0) = ?`)
      .get(rec.description, wish, groupId);
  }

  /**
   * Same variety already on the list? Then only increase the quantity.
   * @param {DbRow} rec New entry
   * @returns {DbRow|null} Merged entry (with merged: true) or null = no duplicate, create normally
   */
  function mergeShoppingDuplicate(rec) {
    const duplicate = findShoppingDuplicate(rec);
    if (!duplicate) return null;
    addToShoppingEntry(db, rec, duplicate);
    return { ...getRow('shopping', duplicate.id), merged: true };
  }

  /**
   * New printer: empty fields get default values instead of an error.
   * @param {DbRow} rec New printer (is adjusted)
   * @param {Record<string, any>} body Input (active not sent = active)
   * @returns {void}
   */
  function applyPrinterDefaults(rec, body) {
    if (body.active === undefined) rec.active = 1;
    for (const [field, value] of Object.entries(PRINTER_DEFAULTS)) if (rec[field] == null) rec[field] = value;
  }

  /**
   * New AMS unit: prefill type, number of places and sort value.
   * @param {DbRow} rec New unit (is adjusted)
   * @returns {void}
   */
  function applyAmsDefaults(rec) {
    if (!rec.type) rec.type = DEFAULT_AMS_TYPE;
    if (!rec.slots) rec.slots = defaultAmsSlots(rec.type);
    rec.slots = clampAmsSlots(rec.slots);
    if (rec.sort === null || rec.sort === undefined) rec.sort = nextSort('ams_units');
  }

  /**
   * Detect refill from the name if the input does not say so explicitly.
   * @param {DbRow} rec Roll or shopping-list entry (is adjusted)
   * @param {Record<string, any>} body Input (refill, shop_title)
   * @returns {void}
   */
  function detectRefill(rec, body) {
    if (body.refill !== undefined && body.refill !== null) return;
    const nameText = [rec.material, rec.color, rec.notes, rec.description, body.shop_title].filter(Boolean).join(' ');
    rec.refill = REFILL_RE.test(nameText) ? 1 : 0;
  }

  /**
   * Defaults and checks per table before creating.
   * @param {TableName} table Table
   * @param {DbRow} rec New record (is adjusted)
   * @param {Record<string, any>} body Input from the request
   * @returns {DbRow|null} Existing record if nothing needs to be created (shopping-list duplicate), otherwise null
   */
  function prepareCreate(table, rec, body) {
    if (table === 'plates') { requirePlatePrinter(rec); preparePlatePrinters(db, rec, {}, false); } else if (table === 'expenses') checkExpenseDates(rec);
    checkPastDates(rec); if (table === 'spools' || table === 'shopping') detectRefill(rec, body);
    if (table === 'spools') newSpoolDefaults(rec);
    if ((table === 'spools' || table === 'hotends') && !rec.purchase_date) rec.purchase_date = today();
    if (table === 'hotends') { checkHotendPlace(rec); checkHotendSerialNumber(db, rec); }
    if (table === 'locations') prepareLocationCreate(rec);
    if (table === 'shopping') {
      prepareShoppingCreate(rec);
      const merged = mergeShoppingDuplicate(rec);
      if (merged) return merged;
    }
    if (table === 'printers') applyPrinterDefaults(rec, body);
    if (table === 'ams_units') { applyAmsDefaults(rec); checkLargeAms(db, rec); }
    return null;
  }

  /**
   * Creates a record in one of the TABLES.
   * @param {TableName} table Table name from TABLES
   * @param {Record<string, any>} body Input from the request
   * @returns {Record<string, any>} The new record (for the shopping list the merged one, with merged: true)
   */
  function createRecord(table, body) {
    const rec = cleanRecord(table, body, false); applyVat({ db, table, body, rec });
    fixShopFields(table, rec, true);
    const existingRecord = prepareCreate(table, rec, body);
    if (existingRecord) return existingRecord;
    applyStatusRules(table, rec);
    if (table === 'spools') inheritHex(rec);
    for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
    if (table === 'customers') {
      checkCustomer(rec);
      return transaction(() => getRow('customers', insert('customers', { ...rec, ...customerMarks(db, nextCustomerNo) })));
    }
    const id = table === 'hotends' ? transaction(() => { claimSlot(db, rec, {}, body.occupant_to); return insert(table, rec); }) : withPlates(db, table, () => insert(table, rec));
    if (table === 'plates' && rec.is_default) clearOtherDefaultPlates(id);
    if (table === 'spools' && rec.status === 'opened') { markHandOpened(db, id, today()); if (rec.refill) fetchCore().syncReels(); }
    return getRow(table, id);
  }

  // On goods receipt tick off matching entries from the shopping list
  // Separator in the comparison key: never occurs in names
  const KEY_SEPARATOR = '\u0001';
  /**
   * Part of a comparison key: trimmed and lowercase.
   * @param {*} value Part of a comparison key
   * @returns {string} Trimmed and lowercase
   */
  const normalizeKeyPart = (value) => String(value || '').trim().toLowerCase();
  /**
   * Returns the comparison key.
   * @param {string} description Description (accessories/other)
   * @returns {string} Comparison key
   */
  const otherItemKey = (description) => `o${KEY_SEPARATOR}${normalizeKeyPart(description)}`;
  /**
   * Returns the comparison key from manufacturer, material and color.
   * @param {{ manufacturer?: string, material?: string, color?: string }} item Roll or item
   * @returns {string} Comparison key from manufacturer, material and color
   */
  const spoolItemKey = (item) => `s${KEY_SEPARATOR}${[item.manufacturer, item.material, item.color].map(normalizeKeyPart).join(KEY_SEPARATOR)}`;
  /**
   * Returns a whole quantity, at least 1.
   * @param {*} qty Entered quantity
   * @returns {number} Whole quantity, at least 1
   */
  const itemQuantity = (qty) => Math.max(1, Math.round(parseNumber(qty) || 1));

  const { tickShopping } = createShoppingTick({ db, spoolItemKey, otherItemKey, itemQuantity });

  return { createRecord, itemQuantity, tickShopping };
}

/**
 * A hand change of the project stage ends the automatic way back after a reset of the wish (projectReopen in lib/guests/wish-state.js).
 * @param {Record<string, any>} existing project before the change
 * @param {Record<string, any>} rec change (is adjusted)
 * @returns {void}
 */
function forgetFinishStage(existing, rec) {
  if ('stage' in rec && rec.stage !== existing.stage) rec.stage_before_finish = null;
}

/**
 * A project moved back out of "Abgeholt / verschickt" is open again, on the board and in the project window.
 * @param {Record<string, any>} existing project before the change
 * @param {Record<string, any>} rec change (is adjusted); a `closed` sent along decides itself
 * @returns {void}
 */
function reopenOnStageBack(existing, rec) {
  const delivered = existing.stage === 'delivered' || (!existing.stage && existing.closed);
  if (delivered && rec.stage && rec.stage !== 'delivered' && rec.closed === undefined) rec.closed = 0;
}

/** Opened refill that is not on a reusable spool yet. @param {Record<string, any>} s @returns {boolean} */
const awaitsReel = (s) => !!s.refill && s.status === 'opened' && !s.on_reel && s.reel_id == null;

/**
 * Weight if none was entered; the spool of a sample is asked about at its first use and never copied from another roll.
 * @param {Record<string, any>} rec new roll
 * @returns {void}
 */
function newSpoolDefaults(rec) {
  if (!rec.weight_g) rec.weight_g = DEFAULT_SPOOL_G;
  delete rec.reel_id;
}

/**
 * Airtight packed: taking it out (or using it up) ends the packaging time; rolls still shrink-wrapped do not.
 * @param {Record<string, any>} existing previous roll
 * @param {Record<string, any>} rec change (is adjusted)
 * @returns {void}
 */
function airtightUpdate(existing, rec) {
  const airtightEnds = ('airtight_since' in rec && !rec.airtight_since) || rec.status === 'empty';
  if (existing.airtight_since && airtightEnds) Object.assign(rec, airtightClose(existing, today()));
  else if (rec.airtight_since && (existing.sealed || existing.status === 'empty') && !('status' in rec)) delete rec.airtight_since;
}

/**
 * An opened roll without a known remainder is used up: what it held by its nominal weight and was not booked yet counts as consumed.
 * The line has no remainder, so taking the roll back finds it again.
 * @param {import('../core/types.js').Db} db
 * @param {any} core
 * @param {DbRow} spool Roll after
 * @returns {void}
 */
function unknownRestUsed(db, core, spool) {
  const rest = round2((spool.weight_g || DEFAULT_SPOOL_G) - countedWithoutEmpty(db, spool.id));
  if (rest > 0) core.logUsage(spool.id, today(), -rest, null, 'empty');
}

/** Such a roll comes back and its remainder stays unknown: the line goes. @param {import('../core/types.js').Db} db @param {number} id @returns {void} */
function unknownRestBack(db, id) {
  db.prepare(`DELETE FROM usage_log WHERE id = (SELECT MAX(id) FROM usage_log WHERE spool_id = ? AND source = 'empty' AND remaining_after IS NULL)`).run(id);
}

/**
 * Log consumption (for consumption per month and range). Upward, the hand entry before is taken back first; a weighing
 * then keeps a line even with 0 g ("last weighed"), a roll that comes back from "used up" does not.
 * @param {import('../core/types.js').Db} db
 * @param {any} core
 * @param {number} id Roll
 * @param {DbRow} existing Roll before
 * @param {DbRow} updated Roll after
 * @param {boolean} justEmptied
 * @returns {void}
 */
function logHandChange(db, core, id, existing, updated, justEmptied) {
  const before = core.effRemaining(existing), after = core.effRemaining(updated);
  if (existing.status === 'new' && updated.status === 'opened') markHandOpened(db, id, today());
  if (before === null && justEmptied) return unknownRestUsed(db, core, updated);
  if (after === null && existing.status === 'empty') return unknownRestBack(db, id);
  if (after === null || before === after) return;
  // the first weighing of a roll without a known remainder is a line too: what the printer reported before it is then weighed in (job-use.js)
  if (before === null) return core.logUsage(id, today(), 0, after, 'manual');
  const delta = after > before ? handEntryLift(db, id, after - before) : after - before;
  if (delta || existing.status !== 'empty') core.logUsage(id, today(), delta, after, justEmptied ? 'empty' : 'manual');
}

/** A used-up spool is in use again; a lost one takes the badge it alone had earned with it. @param {any} db @param {any} core @param {any} spool before */
function spoolRevived(db, core, spool) {
  dropLostBadge(db, spool);
  core.onSpoolRevived(spool.id);
}

/**
 * The UPDATE of a change (inside its transaction); a nozzle moving onto an occupied slot is checked first (hotend-place.js).
 * @param {import('../core/types.js').Db} db
 * @param {{ table: TableName, id: number, rec: DbRow, existing: DbRow, answer: unknown }} change
 * @returns {void}
 */
function writeRow(db, { table, id, rec, existing, answer }) {
  if (table === 'hotends') claimSlot(db, rec, existing, answer);
  const keys = Object.keys(rec);
  writeTracked(db, table, id, () => db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => rec[k]), id));
}

/**
 * Change a record (prepareUpdate, updateRecord): invoice lock, roll follow-up, AMS places, rename storage location.
 * @param {object} deps Dependencies from server.js
 * @param {ReturnType<typeof createTablesChecks>['clampAmsSlots']} deps.clampAmsSlots from createTablesChecks
 * @param {import('../core/types.js').Db} deps.db Database
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['clearOtherDefaultPlates']} deps.clearOtherDefaultPlates from createTablesAccess
 * @param {any} deps.fetchCore Returns the core (call only on requests, as it exists only after this factory)
 * @param {ReturnType<typeof createTablesChecks>['requirePlatePrinter']} deps.requirePlatePrinter from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['checkCustomer']} deps.checkCustomer from createTablesChecks
 * @param {ReturnType<typeof createTablesChecks>['fixShopFields']} deps.fixShopFields from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['applyStatusRules']} deps.applyStatusRules from createTablesAccess
 * @param {ReturnType<typeof createTablesChecks>['checkLocationParent']} deps.checkLocationParent from createTablesChecks
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['getRow']} deps.getRow from createTablesAccess
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['cleanRecord']} deps.cleanRecord from createTablesAccess
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 * @param {(key: string) => boolean} deps.featOn Is the feature switched on?
 */
export function createTablesChange({
  clampAmsSlots, db, clearOtherDefaultPlates, fetchCore: getCore, requirePlatePrinter, checkCustomer, fixShopFields, applyStatusRules, checkLocationParent,
  getRow, cleanRecord, transaction, featOn,
}) {
  /** The project as this account may read it (lib/core/view-visibility.js). @param {DbRow} p @param {any} me @returns {DbRow} */
  function stripProjectForViewer(p, me) { return /** @type {DbRow} */ (lineFor(p, me)); }
  const INVOICE_LOCKED = ['name', 'customer_id', 'price_agreed', 'paid', 'margin_pct',
    'quote_qty', 'quote_labor_h', 'quote_rate', 'quote_extra', 'quote_vat', 'quote_round', 'quote_basis', 'quote_for', 'quote_channel', 'quote_packaging'];
  const NUMBER_TEXT_RE = /^-?\d+(\.\d+)?$/;

  /**
   * Normalize a value for comparison: 15 and `15.0` count as equal, empty and null too.
   * @param {*} value Field value
   * @returns {string}
   */
  function normalizeLockValue(value) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'boolean') return value ? '1' : '0';
    return NUMBER_TEXT_RE.test(String(value)) ? String(Number(value)) : String(value);
  }

  /**
   * Project with an invoice: locked fields must not change.
   * @param {DbRow} existing Previous project
   * @param {DbRow} rec Change
   * @returns {void}
   * @throws {HttpError} 409 if a locked field would be changed
   */
  function checkInvoiceLock(existing, rec) {
    if (!existing.invoice_no) return;
    const changed = INVOICE_LOCKED.filter((k) => k in rec && normalizeLockValue(rec[k]) !== normalizeLockValue(existing[k]));
    if (changed.length) {
      throw new HttpError(409, `Zu diesem Projekt gibt es die Rechnung ${existing.invoice_no}. Name, Kunde, Preis und Kalkulation sind gesperrt. `
        + 'Änderungen nur über eine Stornorechnung.');
    }
  }

  /**
   * Roll before saving: close the airtight time, release the AMS place.
   * @param {DbRow} existing Previous roll
   * @param {DbRow} rec Change (is adjusted)
   * @returns {void}
   */
  function prepareSpoolUpdate(existing, rec) {
    if ('reel_id' in rec || 'refill' in rec) getCore().checkReelChoice(existing, rec);
    airtightUpdate(existing, rec);
    // Roll leaves the AMS when the storage location is changed by hand or it is used up
    const locationChanged = 'location' in rec && rec.location !== existing.location;
    if (!existing.ams_unit_id || !(locationChanged || rec.status === 'empty')) return;
    rec.ams_unit_id = null; rec.ams_slot = null;
    if (rec.status === 'empty' && !('location' in rec)) rec.location = existing.prev_location || null;
  }

  /**
   * Limit the AMS number of places; fewer places than the highest occupied place is not possible.
   * @param {number} id AMS unit
   * @param {DbRow} rec Change (slots is adjusted)
   * @returns {void}
   * @throws {HttpError} 400 if a place that would be dropped is still occupied
   */
  function checkAmsSlotCount(id, rec) {
    rec.slots = clampAmsSlots(rec.slots || 1);
    const highestUsedSlot = db.prepare("SELECT MAX(ams_slot) AS m FROM spools WHERE ams_unit_id = ? AND status <> 'empty'").get(id).m || 0;
    if (rec.slots < highestUsedSlot) throw new HttpError(400, `Fach ${highestUsedSlot} ist noch belegt`);
  }

  /**
   * Plate is now in the printer (possibly with a new printer); all other plates of this printer no longer.
   * @param {number} id Plate
   * @param {DbRow} rec Change (printer_id, if sent along)
   * @returns {void}
   */
  function markDefaultPlate(id, rec) {
    const withPrinter = 'printer_id' in rec;
    db.prepare('UPDATE plates SET is_default = 1' + (withPrinter ? ', printer_id = ?' : '') + ' WHERE id = ?').run(...(withPrinter ? [rec.printer_id, id] : [id]));
    clearOtherDefaultPlates(id);
  }

  /**
   * The storage location of rolls in the AMS is called `AMS name · Fach n`; follow up on a new name or a new number of places.
   * @param {number} id AMS unit
   * @param {DbRow} existing Previous unit
   * @param {DbRow} rec Change
   * @returns {void}
   */
  function relabelAmsSpools(id, existing, rec) {
    const unit = { ...existing, ...rec };
    for (const spool of db.prepare("SELECT id, ams_slot FROM spools WHERE ams_unit_id = ? AND status <> 'empty'").all(id)) {
      db.prepare('UPDATE spools SET location = ? WHERE id = ?').run(slotLabel(unit.name, unit.slots, spool.ams_slot), spool.id);
    }
  }

  /**
   * Rename a storage location: every copy of the name goes along (lib/db/location-names.js).
   * @param {number} id Storage location
   * @param {string} oldName Previous name
   * @param {string} newName New name
   * @returns {void}
   * @throws {HttpError} 409 if the new name already exists
   */
  function renameLocation(id, oldName, newName) {
    const duplicate = db.prepare('SELECT 1 FROM locations WHERE namekey(name) = namekey(?) AND id <> ?').get(newName, id);
    if (duplicate) throw new HttpError(409, 'Diesen Lagerort gibt es schon');
    movingAs(null, () => renamePlaceCopies(db, oldName, newName)); // a new name moves no roll
  }

  /**
   * After saving a roll: log consumption, drying and empty spool.
   * @param {number} id Roll
   * @param {DbRow} existing Roll before
   * @param {DbRow} updated Roll after
   * @param {Record<string, any>} body Input (control fields _drylog, _empty_ask)
   * @returns {void}
   */
  function afterSpoolUpdate(id, existing, updated, body) {
    const justEmptied = updated.status === 'empty' && existing.status !== 'empty';
    logHandChange(db, getCore(), id, existing, updated, justEmptied); stopFollowsSpool(db, id, existing, updated);
    // Sample on a spool: take or return it (also when the app asks about the empty spool itself)
    if (updated.reel_id > 0 || awaitsReel(updated)) getCore().syncReels(); // a refill gets its reusable spool as soon as it is opened
    // Drying log: "dried on" set by hand
    if (updated.dried_at && updated.dried_at !== existing.dried_at && !body._drylog) getCore().onSpoolDried(id, updated.dried_at);
    // Used up → the empty spool goes into the stock (_empty_ask: the app asks itself); in use again → it leaves
    if (justEmptied && !body._empty_ask && !updated.missing_at) getCore().onSpoolEmptied(updated); // missing_at: nobody has its spool
    if (existing.status === 'empty' && updated.status !== 'empty') spoolRevived(db, getCore(), existing);
  }

  /**
   * Transfer the changed colors to all identical rolls (manufacturer + material + color).
   * @param {DbRow} spool Roll with the new colors
   * @param {DbRow} rec the change: only the colors in it are transferred
   * @returns {void}
   */
  function applyHexToGroup(spool, rec) {
    for (const column of ['color_hex', 'more_colors'].filter((c) => c in rec)) {
      db.prepare(`UPDATE spools SET ${column} = ? WHERE namekey(manufacturer) = namekey(?) AND namekey(material) = namekey(?)
          AND namekey(COALESCE(color,'')) = namekey(?)`).run(spool[column], spool.manufacturer, spool.material, spool.color || '');
    }
  }

  /**
   * Checks and adjustments before saving (everything outside the transaction).
   * @param {TableName} table Table
   * @param {number} id Record ID
   * @param {DbRow} existing Previous record
   * @param {DbRow} rec Change (is adjusted)
   * @returns {void}
   */
  function prepareUpdate(table, id, existing, rec) {
    if (table === 'plates' && 'printer_id' in rec) requirePlatePrinter(rec); else if (table === 'expenses') checkExpenseDates(rec, existing);
    checkPastDates(rec, existing); if (table === 'projects') { checkInvoiceLock(existing, rec); forgetFinishStage(existing, rec); reopenOnStageBack(existing, rec); }
    if (table === 'customers') checkCustomer(rec);
    if (table === 'hotends') { checkHotendPlace(rec); checkHotendSerialNumber(db, rec, id); }
    fixShopFields(table, rec, false); if (table === 'shopping') newLinkPack(rec, existing);
    applyStatusRules(table, rec, existing);
    // empty sort value means "do not change" (the column must not become empty)
    if ((table === 'locations' || table === 'ams_units') && rec.sort === null) delete rec.sort;
    if (table === 'locations') { refuseSlotPlaceName(rec.name, existing.name); checkLocationParent(id, rec); }
    if (table === 'spools') prepareSpoolUpdate(existing, rec);
    if (table === 'ams_units') { checkLargeAms(db, rec, existing); if ('slots' in rec) checkAmsSlotCount(id, rec); }
    if (table === 'printers') { forgetMemoStamp(existing, rec); if (Object.keys(rec).length) rec.added_by_user = 1; }
  }

  /**
   * Changes a record of one of the TABLES (only the fields sent along).
   * @param {TableName} table Table name from TABLES
   * @param {number} id Record ID
   * @param {Record<string, any>} body Input; control fields: apply_to_group, _drylog, _empty_ask, taken_out (lending a spool that lies in a slot)
   * @returns {Record<string, any>} The changed record
   */
  function updateRecord(table, id, body) {
    const existing = mustExist(getRow(table, id), 'Nicht gefunden');
    const rec = cleanRecord(table, body, true, existing);
    applyVat({ db, table, body, rec, existing });
    prepareUpdate(table, id, existing, rec); if (table === 'spools') lendingCheck({ db, featOn }, existing, rec, body.taken_out === true);
    if (table === 'plates') preparePlatePrinters(db, rec, existing, body.take_anyway === true);
    const keys = Object.keys(rec);
    if (!keys.length) return existing;
    return transaction(() => {
      if (table === 'plates' && (rec.is_default || (rec.is_default === undefined && existing.is_default && 'printer_id' in rec))) markDefaultPlate(id, rec); // moved default
      if (table === 'ams_units' && (rec.name || rec.slots)) relabelAmsSpools(id, existing, rec);
      if (table === 'locations' && rec.name && rec.name !== existing.name) renameLocation(id, existing.name, rec.name);
      writeRow(db, { table, id, rec, existing, answer: body.occupant_to });
      const updated = getRow(table, id);
      if (table === 'spools') afterSpoolUpdate(id, existing, updated, body);
      if (table === 'spools' && body.apply_to_group) applyHexToGroup(updated, rec);
      return updated;
    });
  }

  return { stripProjectForViewer, updateRecord };
}
