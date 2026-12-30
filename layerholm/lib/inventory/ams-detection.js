// Create AMS automatically (feature "ams_auto") and take over serial numbers.
// The printer reports its AMS (type and slots). If the app lacks units of that type, the app creates them.
// Things are only added (units, slots), never deleted or renamed – own names and assignments stay.
import { monoMs } from '../util/clock.js';
import { amsLetter, isStandardUnit, largeUnitOf, SLOT_KIND_TYPES } from '../core/terms.js';
import { growUnit } from '../db/slot-place.js';
import { UNIT_SLOTS_MAX } from '../db/table-numbers.js';
import { MINUTE_MS } from '../bot/assist-shared.js';

// sync at most once per minute – the printer reports far more often
const AMS_SYNC_GAP_MS = MINUTE_MS;
// spacing of the sort values of new units (room for later manual reordering)
const SORT_STEP = 10;

/**
 * Kind of a reported AMS: HT, large (3H/3P) or normal.
 * @param {Record<string, any>} ams AMS according to the printer
 * @returns {'ht'|'big'|'std'}
 */
const amsKind = (ams) => (ams.ht ? 'ht' : ams.big ? 'big' : 'std');
/**
 * Kind of an app unit (like amsKind, plus 'ext' for the external spool; null = unknown type).
 * @param {Record<string, any>} unit unit from ams_units
 * @returns {'ext'|'ht'|'big'|'std'|null}
 */
const unitKind = (unit) => (/extern/i.test(unit.type || '') || /extern|spule am drucker/i.test(unit.name || '') ? 'ext'
  : /HT/i.test(unit.type || '') ? 'ht' : /3H|3P/i.test(unit.type || '') ? 'big' : isStandardUnit(unit.type) ? 'std' : null);
/**
 * Type name for a normal unit: CFS, MMU and toolchanger by what the adapter reports; a Bambu AMS 2 Pro reports
 * a drying remaining time, the AMS lite no humidity.
 * @param {Record<string, any>} ams AMS according to the printer
 * @returns {string}
 */
const stdType = (ams) => SLOT_KIND_TYPES[/** @type {keyof typeof SLOT_KIND_TYPES} */ (ams.slot_kind)] ||
  (ams.dry_min !== null && ams.dry_min !== undefined ? 'AMS 2 Pro' : ams.humidity === null && ams.humidity_level === null ? 'AMS Lite' : 'AMS');
/**
 * Type name for a unit to be created. A large AMS is named by the summary (printer model, else number of slots).
 * @param {Record<string, any>} ams AMS according to the printer
 * @param {'ht'|'big'|'std'} kind kind
 * @returns {string}
 */
const newAmsType = (ams, kind) => (kind === 'ht' ? 'AMS HT' : kind === 'big' ? ams.name : stdType(ams));

/**
 * How many units of each kind does the printer already have in the app?
 * @param {Record<string, any>[]} units the printer's units
 * @returns {{ std: number, ht: number, big: number, ext: number }}
 */
function countUnitKinds(units) {
  const have = { std: 0, ht: 0, big: 0, ext: 0 };
  for (const unit of units) { const kind = unitKind(unit); if (kind) have[kind]++; }
  return have;
}

/** at most this many AMS units the detection creates per printer (H2: up to 4 AMS + several AMS HT) */
const AMS_PER_PRINTER_MAX = 16;
/**
 * Match printer AMS in order to the app units of the same type (as in the live view).
 * @param {Record<string, any>} summary processed report
 * @param {Record<string, any>[]} units the printer's units
 * @returns {Array<{ ams: Record<string, any>, unit: Record<string, any> }>}
 */
export function amsUnitPairs(summary, units) {
  const stdUnits = units.filter((u) => isStandardUnit(u.type));
  const htUnits = units.filter((u) => /HT/i.test(u.type));
  const bigUnits = units.filter((u) => /3H|3P/i.test(u.type));
  let stdIndex = 0, htIndex = 0, bigIndex = 0;
  const pairs = [];
  for (const ams of summary.ams || []) {
    const unit = ams.ht ? htUnits[htIndex++] : ams.big ? bigUnits[bigIndex++] : stdUnits[stdIndex++];
    if (unit) pairs.push({ ams, unit });
  }
  return pairs;
}

/**
 * AMS detection.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ amsSync: Function, amsSerialSync: Function }}
 */
export function createAmsDetection(deps, shared) {
  const { db, getRow, notify, prTag, unitsOf } = deps;
  const { printerState, featOn } = shared;

  /**
   * Name giver for new units: a name that belongs to no unit yet – otherwise with the printer name (and number) appended.
   * @param {number} pid printer
   * @returns {(wanted: string) => string}
   */
  function createUniqueUnitName(pid) {
    const taken = new Set(db.prepare('SELECT name FROM ams_units').all().map((r) => r.name.toLowerCase()));
    const printerName = (getRow('printers', pid) || {}).name || `Drucker ${pid}`;
    return (wanted) => {
      let name = wanted;
      if (taken.has(name.toLowerCase())) name = `${wanted} (${printerName})`;
      let counter = 2;
      while (taken.has(name.toLowerCase())) name = `${wanted} (${printerName} ${counter++})`;
      taken.add(name.toLowerCase());
      return name;
    };
  }

  /**
   * Log and report newly created units.
   * @param {number} pid printer
   * @param {string[]} added names
   * @returns {void}
   */
  function reportNewAmsUnits(pid, added) {
    console.log(`AMS erkannt${prTag(pid)}: ${added.join(', ')}`);
    // no key: it happens once per stored change, and a key would silence it for good the next time
    notify('detected', null, { title: `🧩 AMS erkannt${prTag(pid)}`, formerly: 'low', hash: `#settings?g=printer&f=ams-p${pid}&printer=${pid}`,
      text: `Neu angelegt: ${added.join(', ')}. Namen, Typ, Seriennummer und Kaufbeleg unter Einstellungen › Drucker & AMS.` });
  }

  /**
   * Create reported AMS that have no unit yet.
   * @param {Record<string, any>} summary processed report
   * @param {{ std: number, ht: number, big: number, ext: number }} have existing units per kind
   * @param {(name: string, type: string, slots: number) => string} insert creates a unit, returns the name
   * @param {(wanted: string) => string} uniqueName name giver
   * @returns {string[]} names of the new units
   */
  function addMissingAms(summary, have, insert, uniqueName) {
    const seen = { std: 0, ht: 0, big: 0 };
    const added = [];
    // at most AMS_PER_PRINTER_MAX units per printer – a crafted report would otherwise create 150,000 units (check run 6, A2-15)
    const free = Math.max(0, AMS_PER_PRINTER_MAX - have.std - have.ht - have.big);
    for (const ams of (summary.ams || []).slice(0, AMS_PER_PRINTER_MAX)) {
      if (added.length >= free) break;
      const kind = amsKind(ams);
      seen[kind]++;
      if (seen[kind] <= have[kind]) continue; // a unit already exists for it (matched in order, as in the live view)
      const type = newAmsType(ams, kind);
      const wanted = kind !== 'std' ? ams.name : `${type} ${ams.slot_kind ? seen.std : amsLetter(ams.id + 1)}`;
      added.push(insert(uniqueName(wanted), type, kind === 'ht' ? 1 : Math.min(UNIT_SLOTS_MAX, Math.max(1, ams.trays.length))));
    }
    // external spool(s): H2 models have one per nozzle
    const externalCount = (summary.ext || []).length;
    if (externalCount && !have.ext) added.push(insert(uniqueName('Externe Spule'), 'Extern', Math.min(UNIT_SLOTS_MAX, externalCount)));
    return added;
  }

  /**
   * The printer has more slots than the unit: the unit gets them (never fewer). Concerns the external spool (H2: one per nozzle, an old or
   * hand-made unit has one) and the large AMS (3H has 9, units created up to 27.12.2026 got 8).
   * @param {Record<string, any>} summary processed report, only units the model can carry
   * @param {Record<string, any>[]} units the printer's units
   * @returns {void}
   */
  function growUnits(summary, units) {
    for (const { ams, unit } of amsUnitPairs(summary, units)) {
      const wanted = Math.min(UNIT_SLOTS_MAX, ams.trays.length);
      if (ams.big && wanted > unit.slots) growUnit(db, unit, wanted);
    }
    const external = units.filter((u) => unitKind(u) === 'ext');
    const missing = Math.min(UNIT_SLOTS_MAX, (summary.ext || []).length) - external.reduce((sum, u) => sum + u.slots, 0);
    if (external.length && missing > 0) growUnit(db, external[0], Math.min(UNIT_SLOTS_MAX, external[0].slots + missing));
  }

  /**
   * Compare the printer's AMS with the app's units (at most once per minute).
   * @param {Record<string, any>} summary processed report
   * @param {number} pid printer
   * @returns {void}
   */
  function amsSync(summary, pid) {
    if (!pid || !featOn('ams_auto')) return;
    const state = printerState(pid);
    if (monoMs() - (state.lastAmsSync ?? -Infinity) < AMS_SYNC_GAP_MS) return;
    state.lastAmsSync = monoMs();
    const units = unitsOf(pid), have = countUnitKinds(units);
    const uniqueName = createUniqueUnitName(pid);
    let sort = db.prepare('SELECT COALESCE(MAX(sort),0) AS m FROM ams_units').get().m;
    const insertUnit = db.prepare('INSERT INTO ams_units (name, type, slots, sort, printer_id) VALUES (?, ?, ?, ?, ?)');
    const insert = (name, type, slots) => { insertUnit.run(name, type, slots, (sort += SORT_STEP), pid); return name; };
    // a large AMS on a model that cannot carry one belongs to another printer: never create it
    const large = largeUnitOf((getRow('printers', pid) || {}).model) !== null;
    const fitting = { ...summary, ams: (summary.ams || []).filter((a) => large || !a.big) };
    growUnits(fitting, units);
    const added = addMissingAms(fitting, have, insert, uniqueName);
    if (added.length) reportNewAmsUnits(pid, added);
  }

  /**
   * Take the serial number the printer reports per AMS ("sn") into the matched unit – only if there
   * is none yet: a manually entered number is never overwritten.
   * @param {Record<string, any>} summary processed report
   * @param {number} pid printer
   * @returns {void}
   */
  function amsSerialSync(summary, pid) {
    const setSerial = db.prepare("UPDATE ams_units SET serial = ? WHERE id = ? AND COALESCE(serial, '') = ''");
    for (const { ams, unit } of amsUnitPairs(summary, unitsOf(pid))) if (ams.sn && !unit.serial) setSerial.run(ams.sn, unit.id);
  }

  return { amsSync, amsSerialSync };
}
