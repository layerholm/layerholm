// AMS: markers for manual swaps (stored, they survive a restart) and insertion time (in memory).
// 1. Manual swap: if someone changes the spool of a slot in the app (or removes it), the chip match (lib/inventory/rfid-spools.js)
//    must not undo that after a few seconds, as long as the printer still reports the same chip in the slot as at the swap.
// 2. Insertion time: since when a spool has been in its slot – the AMS drying (lib/inventory/ams-occupancy.js) only marks spools as dried
//    that were (almost) the whole time inside.
import { monoMs } from '../util/clock.js';
import { storedMap } from '../core/stored-map.js';

/**
 * Manual swap of a slot: which spool should now be in it (null = empty) and which chip the printer reported at the swap
 * (null = not seen yet, '' = none).
 * @typedef {{ spool_id: number|null, chip: string|null }} AmsHandHalt
 */

/** @typedef {Pick<ReturnType<typeof storedMap>, 'get'|'set'|'delete'>} HandStore */

/**
 * Create the store for manual swaps and insertion times.
 * @param {import('../core/types.js').Db} db
 * @returns {{ amsHandHalt: HandStore, amsInserted: Map<number, number>,
 *   atInsert: (a: { unit: Record<string, any>, slot: number, spool: Record<string, any>, current?: Record<string, any>, auto?: boolean }) => void,
 *   atTake: (unitId: number, slot: number, spoolId: number) => void }}
 */
export function createAmsHoldStore(db) {
  const amsHandHold = storedMap(db, 'ams_hand');
  /** @type {Map<number, number>} */
  const amsInserted = new Map();
  /**
   * Remember the slot as "changed by hand".
   * @param {number} unitId unit
   * @param {number} slot slot
   * @param {number|null} spoolId spool that is in it now (null = slot empty)
   * @returns {void}
   */
  const handRemember = (unitId, slot, spoolId) => { amsHandHold.set(`${unitId}:${slot}`, { spool_id: spoolId, chip: null }); };

  /**
   * A spool is put into the slot (the previous one is thrown out): set the insertion time, remember the slot(s) on a manual swap.
   * @param {{ unit: Record<string, any>, slot: number, spool: Record<string, any>, current?: Record<string, any>, auto?: boolean }} a
   *   unit/slot target, spool new spool (with its previous place), current previous spool in the slot, auto = chip match
   * @returns {void}
   */
  function atInsert({ unit, slot, spool, current, auto }) {
    const sameSlot = spool.ams_unit_id === unit.id && spool.ams_slot === slot;
    if (!auto) {
      handRemember(unit.id, slot, spool.id);
      if (spool.ams_unit_id && !sameSlot) handRemember(spool.ams_unit_id, Number(spool.ams_slot), null); // it is gone from there now
    }
    if (current && current.id !== spool.id) amsInserted.delete(current.id);
    if (!sameSlot) amsInserted.set(spool.id, monoMs());
  }

  /**
   * A spool is taken out of the slot by hand.
   * @param {number} unitId unit
   * @param {number} slot slot
   * @param {number} spoolId spool
   * @returns {void}
   */
  function atTake(unitId, slot, spoolId) {
    handRemember(unitId, slot, null);
    amsInserted.delete(spoolId);
  }

  return { amsHandHalt: amsHandHold, amsInserted, atInsert, atTake };
}

/**
 * Has someone changed this slot by hand and does the printer still report the same chip as back then? Then the manual change
 * stays (feature "ams_manual"); if it reports a different chip, the spool was really swapped and the match applies again.
 * @param {HandStore|undefined} amsHandHold store (core)
 * @param {(key: string) => boolean} featOn feature switched on?
 * @param {Record<string, any>} unit unit
 * @param {number} slot slot
 * @param {string} chip chip the printer reports in the slot
 * @returns {boolean} true = manual change applies, move nothing
 */
export function handHolds(amsHandHold, featOn, unit, slot, chip) {
  const key = `${unit.id}:${slot}`;
  const hold = amsHandHold && amsHandHold.get(key);
  if (!hold) return false;
  if (!featOn('ams_manual')) { amsHandHold.delete(key); return false; }
  if (hold.chip === null) amsHandHold.set(key, Object.assign(hold, { chip }));
  if (hold.chip === chip) return true;
  amsHandHold.delete(key);
  return false;
}

/**
 * Record the chip (or none) of a slot for a manual swap as soon as the printer reports the slot for the first time; if it changes
 * afterwards (spool removed or swapped), the manual change is done.
 * @param {HandStore|undefined} amsHandHold store (core)
 * @param {Record<string, any>} unit unit
 * @param {number} slot slot
 * @param {Record<string, any>} tray slot according to the printer
 * @returns {void}
 */
export function handObserve(amsHandHold, unit, slot, tray) {
  const key = `${unit.id}:${slot}`;
  const hold = amsHandHold && amsHandHold.get(key);
  if (!hold) return;
  if (hold.chip === null) amsHandHold.set(key, { ...hold, chip: tray.rfid || '' });
  else if (hold.chip !== (tray.rfid || '')) amsHandHold.delete(key);
}
