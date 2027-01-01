// What stands on the label of a finished part (function "part_label"): for the network label printer (spool-labels.js) and the print page (label-sheet.js).
import { varietyWhere } from '../inventory/varieties.js';

/** Date, nozzle temperature of the variety and print plate. @type {(db: import('../core/types.js').Db, print: Record<string, any>, main: Record<string, any>) => string} */
function detailLine(db, print, main) {
  const sort = main.manufacturer
    ? db.prepare(`SELECT nozzle_temp, bed_temp FROM sorts WHERE ${varietyWhere()}`).get(main.manufacturer, main.material, main.color || '')
    : null;
  const plate = print.plate_id ? (db.prepare('SELECT name FROM plates WHERE id = ?').get(print.plate_id) || {}).name : '';
  return [String(print.date || '').split('-').reverse().join('.'), sort && sort.nozzle_temp ? `Düse ${sort.nozzle_temp}` : '', plate].filter(Boolean).join(' · ');
}

/**
 * Lines and color of the label: name, material, color, details; the main filament is the one with the most grams.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} print
 * @returns {{ lines: string[], color: string|null }}
 */
export function partLines(db, print) {
  const items = db.prepare(`SELECT pi.label, s.material, s.color, s.color_hex, s.more_colors, s.manufacturer FROM print_items pi
    LEFT JOIN spools s ON s.id = pi.spool_id WHERE pi.print_id = ? ORDER BY pi.grams DESC`).all(print.id);
  const main = items[0] || {};
  return { color: [main.color_hex, main.more_colors].filter(Boolean).join(',') || null, lines: [print.name,
    main.material ? `${main.manufacturer || ''} ${main.material}`.trim() : (main.label || ''),
    main.color || (items.length > 1 ? `${items.length} Farben` : ''), detailLine(db, print, main)] };
}
