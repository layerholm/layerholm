// A bed temperature no print bed reaches is the upper end of the nozzle range, taken over from a file with "from" and "to" columns.

/** No print bed gets hotter than this; above it a value belongs to the nozzle */
const BED_MAX_C = 200;

/**
 * Nozzle and bed temperature of a file, with an impossible bed value moved to the nozzle range.
 * @param {string|null} nozzle
 * @param {string|null} bed
 * @returns {{ nozzle_temp: string|null, bed_temp: string|null }}
 */
export function sortTemps(nozzle, bed) {
  if (!(Number(bed) > BED_MAX_C)) return { nozzle_temp: nozzle, bed_temp: bed };
  return { nozzle_temp: Number(nozzle) < Number(bed) && nozzle ? `${nozzle}–${bed}` : nozzle, bed_temp: null };
}

/**
 * Repairs profiles an earlier import wrote that way. Only two bare numbers, as the import stored them; typed values ("270 °C") stay.
 * @param {import('../core/types.js').Db} db
 */
export function repairBedTemps(db) {
  db.exec(`UPDATE sorts SET nozzle_temp = nozzle_temp || '–' || bed_temp, bed_temp = NULL
    WHERE nozzle_temp GLOB '[1-3][0-9][0-9]' AND bed_temp GLOB '[2-3][0-9][0-9]'
      AND CAST(bed_temp AS INTEGER) > ${BED_MAX_C} AND CAST(nozzle_temp AS INTEGER) < CAST(bed_temp AS INTEGER)`);
}
