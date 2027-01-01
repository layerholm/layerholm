// Which materials give off fumes while printing that are worth airing the room for (feature `fume_hint`). Only a calm reminder:
// no limit values, no promise about health. Matched at the start of the material name, so PA6, PA-CF or ABS-GF count, PCTG and PLA do not.

/** Material → why it is on the list */
export const FUME_MATERIALS = Object.freeze({
  ABS: 'gives off styrene when heated',
  ASA: 'gives off styrene when heated, like ABS',
  HIPS: 'high-impact polystyrene: gives off styrene',
  PC: 'printed far hotter than PLA, makers ask for ventilation',
  PA: 'nylon, gives off caprolactam and other vapours',
});
/** Trade names of a listed material */
const ALIASES = Object.freeze({ PAHT: 'PA' });
const START = new RegExp(`^(${[...Object.keys(FUME_MATERIALS), ...Object.keys(ALIASES)].join('|')})(?![A-Z])`);

/** The listed materials among these filaments, each once. @param {{ type?: string|null }[]} filaments @returns {string[]} */
export function fumeMaterials(filaments) {
  const found = filaments.map((f) => START.exec(String(f.type ?? '').trim().toUpperCase())?.[1]).filter((m) => m !== undefined);
  return [...new Set(found.map((m) => ALIASES[/** @type {keyof typeof ALIASES} */ (m)] ?? m))];
}

/** The reminder for these filaments, null if none of them is listed. @param {{ type?: string|null }[]} filaments @returns {string|null} */
export function fumeHint(filaments) {
  const materials = fumeMaterials(filaments);
  return materials.length ? `Dämpfe (${materials.join(', ')}): Raum lüften oder Filter einschalten` : null;
}
