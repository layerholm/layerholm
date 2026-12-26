// Recognize Bambu spools by the chip (RFID).
// The printer reports the unique chip number (tray_uuid) per slot. Once linked to a spool,
// the app automatically puts this spool into the slot in which the printer reports it. Unknown chips
// can be linked or (setting rfid_autocreate) created as a new spool.
import { spoolHex } from '../inventory/color-names.js';
import { monoMs } from '../util/clock.js';
import { hexRgb, DEFAULT_SPOOL_G, errorText, NORMAL_SPOOL_SQL } from '../util/util.js';
import { colorDistanceHex, COLOR_SAME_DISTANCE, COLOR_SIMILAR_DISTANCE } from './color-rules.js';
import { amsUnitPairs } from './ams-detection.js';
import { mustExist } from '../http/http-error.js';
import { slotLabel } from '../db/slot-place.js';
import { handHolds, handObserve } from './ams-manual-hold.js';
import { chipProvesReturn, lentSlotObserve, loanOver } from './lent-slot.js';

// sync at most every 15 s – the printer reports far more often (environment variable RFID_SYNC_MS only for tests)
const RFID_SYNC_GAP_MS = Number(process.env.RFID_SYNC_MS ?? 15000);
// New Bambu spool: only below 98 % remaining does it count as opened
const FULL_SPOOL_SHARE = 0.98;
// unknown color sorts behind all known ones (perceived color distance at most ~765)
const UNKNOWN_COLOR_DIST = 1000;
// lengths of the selection lists when linking
const MAX_CANDIDATES = 30;
const MAX_OTHERS = 40;

/** Only the letters of the material, uppercase – "PLA-CF" and "pla cf" become equal. @param {unknown} value @returns {string} */
const matKey = (value) => String(value || '').toUpperCase().replace(/[^A-Z]/g, '');
/** Material key of the slot: support material is reported by the printer as "PLA-S", "PA-S", "Support W" … → SUPPORT. @param {unknown} value @returns {string} */
const trayKey = (value) => (/^\s*SUPPORT|-S\b/i.test(String(value || '')) ? 'SUPPORT' : matKey(value));
/**
 * Does the material of the app spool match the type the printer reports in the slot?
 * @param {unknown} appMaterial material of the spool
 * @param {unknown} trayType type according to the printer
 * @returns {boolean}
 */
const matFits = (appMaterial, trayType) => {
  const app = matKey(appMaterial), tray = trayKey(trayType);
  return !tray || !app || app.includes(tray) || tray.includes(app) || (tray === 'SUPPORT' && /SUPPORT|PVA/.test(app));
};
/** Is the spool from Bambu (only those have chips the printer reads)? @param {Record<string, any>} spool @returns {boolean} */
const isBambu = (spool) => /bambu/i.test(spool.manufacturer || '');

/**
 * Hue name from hue and lightness.
 * @param {number} hue hue 0–360°
 * @param {number} lightness lightness 0–1
 * @returns {string}
 */
function hueName(hue, lightness) {
  if (hue < 15 || hue >= 345) return lightness < 0.3 ? 'Dunkelrot' : 'Rot';
  if (hue < 40) return lightness < 0.35 ? 'Braun' : 'Orange';
  if (hue < 65) return 'Gelb';
  if (hue < 160) return lightness < 0.3 ? 'Dunkelgrün' : 'Grün';
  if (hue < 200) return 'Türkis';
  if (hue < 250) return lightness < 0.3 ? 'Dunkelblau' : 'Blau';
  if (hue < 290) return 'Lila';
  return 'Pink';
}

/**
 * Color name from the color value (for newly created Bambu spools without a template).
 * @param {string} hex color value
 * @returns {string} '' for an invalid value
 */
export function colorName(hex) {
  const channels = hexRgb(hex);
  if (!channels) return '';
  const [r, g, b] = channels.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const lightness = (max + min) / 2, chroma = max - min;
  // hardly any color share: achromatic
  if (chroma < 0.08) return lightness > 0.85 ? 'Weiß' : lightness < 0.15 ? 'Schwarz' : 'Grau';
  let hue = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  hue = (hue * 60 + 360) % 360;
  return hueName(hue, lightness);
}

/** Bought rolls of a variety, newest first; samples say nothing about price and weight */
const SAME_SORT_SQL = `SELECT color, color_hex, price, weight_g FROM spools WHERE ${NORMAL_SPOOL_SQL}
  AND namekey(manufacturer) = namekey(?) AND namekey(material) = namekey(?) ORDER BY id DESC`;
/**
 * The chip shows a spool that already lies in the slot: if that proves a lent one is back, the loan is over.
 * @param {{ db: any, featOn: (key: string) => boolean, notify: Function, spoolLabel: (s: any) => string }} app
 * @param {Record<string, any>} spool
 * @param {Record<string, any>} unit
 * @param {number} slot
 */
function endLoanByChip(app, spool, unit, slot) {
  if (!chipProvesReturn(app, spool, unit, slot) || !spool.lent_to || !app.featOn('lent')) return;
  loanOver(app.db, spool.id);
  console.log(`RFID: ${app.spoolLabel(spool)} war an ${spool.lent_to} verliehen und liegt wieder im Fach`);
}

/** @param {string} label spool @param {string} where slot @param {{ lent_back?: string }} r answer of loadSlot */
function logChipLoad(label, where, r) {
  console.log(`RFID: ${label} → ${where}${r.lent_back ? `, war an ${r.lent_back} verliehen: zurück` : ''}`);
}

/**
 * Chip detection.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {Record<string, Function>}
 */
export function createRfidSpools(deps, shared) {
  const { db, getRow, getSettings, notify, HttpError, spoolLabel, bambuLive, mainPrinterId, unitsOf, today, loadSlot, amsHandHalt: amsHandHold } = deps;
  const { printerState, featOn } = shared, app = { db, featOn, notify, spoolLabel };
  const rfidUnknown = new Map(); // Chip → { unit_id, slot, where, type, name, color, pid }

  /**
   * Non-empty spool with this chip.
   * @param {string} uuid Chip
   * @returns {Record<string, any>|undefined}
   */
  const activeSpoolWithChip = (uuid) => db.prepare("SELECT * FROM spools WHERE rfid = ? AND status <> 'empty'").get(uuid);

  /**
   * All slots of the printer with assigned unit and slot number (AMS and external spool).
   * @param {Record<string, any>} summary prepared report
   * @param {number} pid printer
   * @returns {Array<{ u: Record<string, any>, slot: number, t: Record<string, any> }>}
   */
  function trayPlaces(summary, pid) {
    const units = unitsOf(pid);
    const extUnit = units.find((u) => /extern/i.test(u.type) || /extern/i.test(u.name));
    const places = [];
    for (const { ams, unit } of amsUnitPairs(summary, units)) places.push(...ams.trays.map((tray) => ({ u: unit, slot: ams.trays.length === 1 ? 1 : tray.slot, t: tray })));
    if (extUnit) (summary.ext || []).forEach((tray, k) => { if (k < extUnit.slots) places.push({ u: extUnit, slot: k + 1, t: tray }); });
    return places;
  }

  /**
   * Put a linked spool into the reported slot (if the app has it elsewhere).
   * @param {Record<string, any>} spool spool with this chip
   * @param {Record<string, any>} unit unit
   * @param {number} slot slot
   * @param {string} where display name of the slot
   * @param {string} chip Chip
   * @returns {void}
   */
  function moveLinkedSpool(spool, unit, slot, where, chip) {
    rfidUnknown.delete(chip); if (spool.ams_unit_id === unit.id && spool.ams_slot === slot) return endLoanByChip(app, spool, unit, slot);
    if (!chipProvesReturn(app, spool, unit, slot) || handHolds(amsHandHold, featOn, unit, slot, chip)) return;
    try { logChipLoad(spoolLabel(spool), where, loadSlot({ unit_id: unit.id, slot, spool_id: spool.id }, { chip: true })); } catch (e) { console.error('RFID:', errorText(e)); }
  }

  /**
   * Still unknown chip: if the app already has a matching Bambu spool without a chip in that slot → link.
   * @param {Record<string, any>} unit unit
   * @param {number} slot slot
   * @param {Record<string, any>} tray slot according to the printer (rfid, type, color)
   * @returns {boolean} true = linked
   */
  function linkSpoolInSlot(unit, slot, tray) {
    const current = db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(unit.id, slot);
    if (!current || current.rfid || !isBambu(current) || !matFits(current.material, tray.type)) return false;
    const distance = colorDistanceHex(current.color_hex, tray.color);
    if (distance !== null && !(distance < COLOR_SIMILAR_DISTANCE)) return false;
    db.prepare('UPDATE spools SET rfid = ? WHERE id = ?').run(tray.rfid, current.id);
    rfidUnknown.delete(tray.rfid); endLoanByChip(app, current, unit, slot);
    console.log(`RFID: Chip mit ${spoolLabel(current)} verknüpft`);
    return true;
  }

  /**
   * Create an unknown chip as a new spool if the setting "create unknown Bambu spools automatically" is on.
   * @param {string} chip Chip
   * @returns {void}
   */
  function autoCreateIfWanted(chip) {
    if (Number(getSettings().rfid_autocreate ?? 0) !== 1) return;
    try {
      const created = rfidCreate(chip);
      notify('detected', `rfidnew:${chip}`, { title: '🔖 Neue Bambu-Rolle angelegt', formerly: 'low', hash: '#ams',
        text: `${created.label} in ${created.where}. Ergänze Preis und Farbname bei Bedarf in der App.` });
    } catch (e) { console.error('RFID anlegen:', errorText(e)); }
  }

  /**
   * Match a slot with a chip: insert the linked spool, link a matching spool or remember as unknown.
   * @param {{ u: Record<string, any>, slot: number, t: Record<string, any> }} place slot
   * @param {number} pid printer
   * @returns {void}
   */
  function syncChip({ u: unit, slot, t: tray }, pid) {
    const where = slotLabel(unit.name, unit.slots, slot);
    const linked = activeSpoolWithChip(tray.rfid);
    if (linked) { moveLinkedSpool(linked, unit, slot, where, tray.rfid); return; }
    if (linkSpoolInSlot(unit, slot, tray)) return;
    rfidUnknown.set(tray.rfid, { unit_id: unit.id, slot, where, type: tray.type, name: tray.name, color: tray.color, pid });
    autoCreateIfWanted(tray.rfid);
  }

  /**
   * Match all slots of a printer; forget chips that are no longer reported.
   * @param {Record<string, any>} summary prepared report
   * @param {number} [pid] printer (default: main printer)
   * @param {boolean} [force] match also within the waiting time
   * @returns {void}
   */
  function rfidSync(summary, pid = mainPrinterId(), force = false) {
    const state = printerState(pid);
    if (!force && monoMs() - state.lastRfid < RFID_SYNC_GAP_MS) return;
    state.lastRfid = monoMs();
    const seenChips = new Set();
    for (const place of trayPlaces(summary, pid)) {
      handObserve(amsHandHold, place.u, place.slot, place.t); lentSlotObserve(db, place.u, place.slot, place.t); if (!place.t.rfid) continue;
      seenChips.add(place.t.rfid);
      syncChip(place, pid);
    }
    for (const [chip, info] of [...rfidUnknown]) if (info.pid === pid && !seenChips.has(chip)) rfidUnknown.delete(chip);
  }

  /**
   * For the live view: per chip "linked" / "unknown".
   * @param {string} uuid Chip
   * @returns {'unknown'|'linked'|null}
   */
  function rfidState(uuid) {
    if (!uuid) return null;
    if (rfidUnknown.has(uuid)) return 'unknown';
    return db.prepare("SELECT 1 FROM spools WHERE rfid = ? AND status <> 'empty'").get(uuid) ? 'linked' : null;
  }

  /**
   * Data of an unknown chip that currently sits in a slot.
   * @param {string} uuid Chip
   * @returns {Record<string, any>}
   */
  function unknownChipInfo(uuid) {
    const info = mustExist(rfidUnknown.get(uuid), 'Chip gerade in keinem Fach (oder schon verknüpft)');
    return info;
  }

  /**
   * Spools an unknown chip could be linked with.
   * @param {string} uuid Chip
   * @returns {object} chip data with candidates (matching) and others (fallback selection)
   */
  function rfidCandidates(uuid) {
    const info = unknownChipInfo(uuid);
    const all = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND rfid IS NULL").all()
      .map((s) => ({ ...s, dist: colorDistanceHex(spoolHex(s), info.color), same: matKey(s.material) === trayKey(info.type) ? 0 : 1,
        here: s.ams_unit_id === info.unit_id && s.ams_slot === info.slot ? 0 : 1 }));
    /**
     * Order: spool the app already has in that slot first; then same material, most similar color,
     * opened ones before new ones.
     * @param {Record<string, any>} a
     * @param {Record<string, any>} b
     * @returns {number}
     */
    const compare =(a, b) => a.here - b.here || a.same - b.same || (a.dist ?? UNKNOWN_COLOR_DIST) - (b.dist ?? UNKNOWN_COLOR_DIST)
      || (a.status === 'opened' ? -1 : 1);
    const fits = (s) => (isBambu(s) || !s.here) && matFits(s.material, info.type);
    const list = all.filter(fits).sort(compare);
    // fallback selection: remaining spools without a chip (Bambu first), in case the material is named differently in the app
    const others = all.filter((s) => !fits(s)).sort((a, b) => (isBambu(b) ? 1 : 0) - (isBambu(a) ? 1 : 0) || compare(a, b));
    return { ...info, uuid, candidates: list.slice(0, MAX_CANDIDATES), others: others.slice(0, MAX_OTHERS) };
  }

  /** Spelling of the manufacturer as with the existing Bambu spools. @returns {string} */
  const bambuManufacturerName = () => (db.prepare(
    "SELECT manufacturer, COUNT(*) AS n FROM spools WHERE lower(manufacturer) LIKE '%bambu%' GROUP BY manufacturer ORDER BY n DESC LIMIT 1",
  ).get() || {}).manufacturer || 'Bambu Lab';

  /**
   * Same variety with a similar color already in stock? → take over color name, price and weight from it.
   * @param {string} manufacturer manufacturer
   * @param {string} material material
   * @param {string} colorHex color value of the chip
   * @returns {Record<string, any>|null}
   */
  function nearestSameSort(manufacturer, material, colorHex) {
    const sameSort = db.prepare(SAME_SORT_SQL)
      .all(manufacturer, material);
    const nearest = sameSort.map((s) => ({ s, dist: colorDistanceHex(s.color_hex, colorHex) })).filter((c) => c.dist !== null && c.dist < COLOR_SAME_DISTANCE)
      .sort((a, b) => a.dist - b.dist)[0];
    return nearest ? nearest.s : null;
  }

  /**
   * Fill level of the new spool from the remainder the AMS reports (percent).
   * @param {Record<string, any>} info chip data
   * @param {string} uuid Chip
   * @param {number} weight spool weight
   * @returns {{ remaining: number|null, opened: boolean }}
   */
  function chipFill(info, uuid, weight) {
    const liveAms = (bambuLive(info.pid) || {}).ams || [];
    const tray = liveAms.flatMap((a) => a.trays).find((t) => t.rfid === uuid) || {};
    const remaining = tray.remain != null ? Math.round((weight * tray.remain) / 100) : null;
    return { remaining, opened: remaining !== null && remaining < weight * FULL_SPOOL_SHARE };
  }

  /**
   * Create an unknown Bambu spool (chip in the AMS, but no spool in the app) as a new spool and put it into the slot.
   * @param {string} uuid Chip
   * @returns {{ ok: true, id: number, label: string, where: string }}
   */
  function rfidCreate(uuid) {
    const info = unknownChipInfo(uuid);
    if (db.prepare("SELECT 1 FROM spools WHERE rfid = ? AND status <> 'empty'").get(uuid)) throw new HttpError(409, 'Chip ist schon einer Rolle zugeordnet');
    const manufacturer = bambuManufacturerName();
    const material = String(info.name || info.type || 'PLA').trim();
    const template = nearestSameSort(manufacturer, material, info.color);
    const color = template ? template.color : colorName(info.color) || 'unbekannt';
    const weight = (template && template.weight_g) || DEFAULT_SPOOL_G;
    const { remaining, opened } = chipFill(info, uuid, weight);
    const id = Number(db.prepare(`INSERT INTO spools (manufacturer, material, color, color_hex, weight_g, price, purchase_date, status, remaining_g, rfid, notes, opened_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(manufacturer, material, color, info.color || null, weight, (template && template.price) || 0, today(),
      opened ? 'opened' : 'new', opened ? remaining : null, uuid, 'Automatisch angelegt (Bambu-Chip im AMS)', opened ? today() : null).lastInsertRowid);
    rfidUnknown.delete(uuid);
    loadSlot({ unit_id: info.unit_id, slot: info.slot, spool_id: id }, { chip: true });
    console.log(`RFID: neue Rolle ${manufacturer} ${material} ${color} angelegt → ${info.where}`);
    return { ok: true, id, label: `${manufacturer} ${material} ${color}`, where: info.where };
  }

  /**
   * Link a chip with a spool by hand (a chip belongs to exactly one spool) and put the spool into the slot.
   * @param {{ uuid?: string, spool_id?: number }} body
   * @returns {{ ok: true, where: string|null, lent_back?: string }}
   */
  function rfidLink(body) {
    const uuid = String(body.uuid || '');
    const info = rfidUnknown.get(uuid);
    const spool = getRow('spools', Number(body.spool_id));
    if (!uuid || !spool || spool.status === 'empty') throw new HttpError(400, 'Rolle oder Chip fehlt');
    db.prepare('UPDATE spools SET rfid = NULL WHERE rfid = ?').run(uuid);
    db.prepare('UPDATE spools SET rfid = ? WHERE id = ?').run(uuid, spool.id);
    rfidUnknown.delete(uuid);
    const loaded = info ? loadSlot({ unit_id: info.unit_id, slot: info.slot, spool_id: spool.id }, { chip: true }) : null;
    return { ok: true, where: info ? info.where : null, ...(loaded?.lent_back && { lent_back: loaded.lent_back }) };
  }

  return { rfidSync, rfidState, rfidCandidates, rfidLink, rfidCreate };
}
