// Lending a spool that still lies in a slot, and what the chip says afterwards. The app asks before it takes the spool out. As long as the
// printer keeps reporting it in the same slot, without the slot having been empty or otherwise filled in between, that is no sign of a return.
// Remembered per spool in alert_state, key "lentslot:<spool id>": { unit, slot, gone?, told?, seen? }.
import { HttpError } from '../http/http-error.js';
import { slotLabel, placeWithPrinter } from '../db/slot-place.js';

const PREFIX = 'lentslot:';
/** Stored state of a lent spool. @param {any} db @param {number} id spool @returns {any} null = none */
const read = (db, id) => {
  const row = db.prepare('SELECT value FROM alert_state WHERE key = ?').get(PREFIX + id);
  return row ? JSON.parse(row.value) : null;
};
/** Store it. @param {any} db @param {number} id spool @param {object} state */
const write = (db, id, state) => { db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(PREFIX + id, JSON.stringify(state)); };
/** Forget it. @param {any} db @param {number} id spool */
const drop = (db, id) => { db.prepare('DELETE FROM alert_state WHERE key = ?').run(PREFIX + id); };

/** Name of the slot as the app shows it. @param {any} db @param {number} unitId @param {number} slot @returns {string} */
function slotName(db, unitId, slot) {
  const unit = db.prepare('SELECT name, slots FROM ams_units WHERE id = ?').get(unitId);
  return unit ? placeWithPrinter(db, unitId, slotLabel(unit.name, unit.slots, slot)) : `Fach ${slot}`;
}

/**
 * A change of "lent to": a spool that lies in a slot leaves it, after the question. Every way of saving a spool comes through here.
 * @param {{ db: any, featOn: (key: string) => boolean }} app
 * @param {Record<string, any>} existing spool before
 * @param {Record<string, any>} rec change (is adjusted)
 * @param {boolean} takenOut somebody confirmed that the spool is out of the slot
 * @returns {void}
 * @throws {HttpError} 409 with in_slot = true: the app asks first
 */
export function lendingCheck({ db, featOn }, existing, rec, takenOut) {
  if (!('lent_to' in rec) || !rec.lent_to === !existing.lent_to) return;
  const inSlot = rec.lent_to && existing.ams_unit_id && rec.status !== 'empty' && featOn('lent');
  if (!inSlot) { drop(db, existing.id); return; }
  const where = slotName(db, existing.ams_unit_id, existing.ams_slot);
  if (!takenOut) throw Object.assign(new HttpError(409, `Laut App steckt sie noch in ${where}. Hast du sie herausgenommen?`), { in_slot: true });
  write(db, existing.id, { unit: existing.ams_unit_id, slot: existing.ams_slot });
  const moved = 'location' in rec && rec.location !== existing.location;
  Object.assign(rec, { ams_unit_id: null, ams_slot: null, location: moved ? rec.location : existing.prev_location || null });
}

/**
 * The printer reports a slot: a lent spool that left this slot and is not in this report has been out, so seeing it again means it is back.
 * @param {any} db
 * @param {Record<string, any>} unit
 * @param {number} slot
 * @param {{ rfid?: string }} tray slot according to the printer
 * @returns {void}
 */
export function lentSlotObserve(db, unit, slot, tray) {
  for (const row of db.prepare("SELECT key, value FROM alert_state WHERE key LIKE 'lentslot:%'").all()) {
    const state = JSON.parse(row.value), id = Number(row.key.slice(PREFIX.length));
    if (state.gone || state.unit !== unit.id || state.slot !== slot) continue;
    const spool = db.prepare('SELECT rfid FROM spools WHERE id = ?').get(id);
    if (!tray.rfid || tray.rfid !== spool?.rfid) write(db, id, { ...state, gone: true });
  }
}

/**
 * The chip of a lent spool is read in a slot: does that prove it is back? If not, the app says so once.
 * @param {{ db: any, featOn: (key: string) => boolean, notify: Function, spoolLabel: (s: any) => string }} app
 * @param {Record<string, any>} spool
 * @param {Record<string, any>} unit
 * @param {number} slot
 * @returns {boolean} false = it never left, keep the loan and leave the spool where it is
 */
export function chipProvesReturn({ db, featOn, notify, spoolLabel }, spool, unit, slot) {
  if (!spool.lent_to || !featOn('lent')) return true;
  const state = read(db, spool.id);
  const same = state ? state.unit === unit.id && state.slot === slot : spool.ams_unit_id === unit.id && spool.ams_slot === slot;
  if (state?.gone || !same) { drop(db, spool.id); return true; }
  if (state?.told) return false;
  write(db, spool.id, { unit: unit.id, slot, told: true });
  const where = slotName(db, unit.id, slot);
  notify('lent', `lentslot:${spool.id}:${spool.lent_at}`, { title: '🤝 Verliehene Rolle noch im Drucker', formerly: 'low', hash: '#ams',
    text: `Drucker meldet sie noch in ${where}: ${spoolLabel(spool)}, verliehen. An wen, steht in der App. Der Eintrag bleibt.` }); // no names in messages
  return false;
}

/**
 * The loan is over, proven by the chip at a device.
 * @param {any} db
 * @param {number} id spool
 */
export function loanOver(db, id) {
  db.prepare('UPDATE spools SET lent_to = NULL, lent_at = NULL, lent_until = NULL WHERE id = ?').run(id);
  drop(db, id);
}

/**
 * Lent spools the printer still reports and nobody has acknowledged yet, for the notices at start.
 * @param {any} db
 * @returns {Array<{ id: number, label: string, where: string }>}
 */
export function lentStillReported(db) {
  return db.prepare("SELECT key, value FROM alert_state WHERE key LIKE 'lentslot:%'").all().flatMap((row) => {
    const state = JSON.parse(row.value), id = Number(row.key.slice(PREFIX.length));
    const spool = db.prepare("SELECT manufacturer, material, color FROM spools WHERE id = ? AND COALESCE(lent_to, '') <> ''").get(id);
    if (!spool || !state.told || state.gone || state.seen) return [];
    return [{ id, label: [spool.manufacturer, spool.material, spool.color].filter(Boolean).join(' '), where: slotName(db, state.unit, state.slot) }];
  });
}

/** "OK" on that notice. @param {any} db @param {number} id spool @returns {{ ok: boolean }} */
export function lentStillSeen(db, id) {
  const state = read(db, id);
  if (state) write(db, id, { ...state, seen: true });
  return { ok: true };
}
