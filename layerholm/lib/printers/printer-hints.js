// What a printer says on its tile and before a start: maintenance that is due. Only a hint, it blocks nothing.
// "Due" is the calculation of lib/core/maintenance.js, there is no second one.

/** @typedef {import('../core/core.js').Core} Core */

/** Is the hint for due maintenance on? @param {(key: string) => boolean} functionAn @returns {boolean} */
const hintOn = (functionAn) => functionAn('maintenance') && functionAn('maintenance_hint');

/**
 * Titles of the due tasks of every printer in operation.
 * @param {(key: string) => boolean} functionAn
 * @param {{ list: () => object[] }|undefined} maintenance
 * @returns {Map<number, string[]>} printer -> titles (most overdue first); printers without due tasks are missing
 */
export function overdueTasks(functionAn, maintenance) {
  const found = new Map();
  if (!maintenance || !hintOn(functionAn)) return found;
  for (const entry of /** @type {any[]} */ (maintenance.list())) {
    const due = entry.tasks.filter((/** @type {{ due: boolean }} */ t) => t.due).map((/** @type {{ title: string }} */ t) => t.title);
    if (due.length) found.set(entry.printer.id, due);
  }
  return found;
}
