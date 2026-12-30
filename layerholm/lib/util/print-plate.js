// Which plate of a sliced file a print was. A file of several plates prints different things per plate: assignments to the stock and the reprint question
// compare the plate, not only the file name.

/** Plate number in a name like "Box · Platte 2", else null. @param {unknown} name @returns {number|null} */
export const plateInName = (name) => Number(/Platte (\d+)/.exec(String(name ?? ''))?.[1]) || null;

/** A plain G-code file is one plate (a 3MF can have several). @param {string} file @returns {boolean} */
export const onePlateFile = (file) => /\.(gcode|bgcode)$/i.test(file);

/** Prints of a file with their plate: the one saved with the print, else its job's, else the one in its name. */
const SQL = `SELECT p.id, p.name, COALESCE(p.file_plate, (SELECT j.plate FROM printer_jobs j WHERE j.print_id = p.id ORDER BY j.id DESC LIMIT 1)) AS plate
  FROM prints p WHERE p.file_name = ?`;

/**
 * Every print of a file with its plate (null = unknown).
 * @param {import('../core/types.js').Db} db
 * @param {string} file
 * @returns {Map<number, number|null>}
 */
export const platesOfFile = (db, file) => new Map(db.prepare(SQL).all(file).map((p) => [Number(p.id), Number(p.plate) || plateInName(p.name)]));

/**
 * Do the prints show that the file has several plates (two different ones, or a plate after the first)?
 * @param {string} file
 * @param {Map<number, number|null>} plates from platesOfFile
 * @returns {boolean}
 */
export function severalPlates(file, plates) {
  const known = new Set([...plates.values()].filter(Boolean));
  return !onePlateFile(file) && (known.size > 1 || [...known].some((n) => Number(n) > 1));
}

/**
 * Save the plate of the printed file with a new print: chosen in the form, else the job's, else the one in the name (null = unknown).
 * @param {import('../core/types.js').Db} db
 * @param {number} id print
 * @param {Record<string, any>} body input of the print
 * @param {string} name name of the print
 * @param {(table: string, id: number) => any} getRow
 * @returns {number} the print
 */
export function savePlate(db, id, body, name, getRow) {
  if (!body.file_name) return id;
  const job = body.job_id ? getRow('printer_jobs', Number(body.job_id)) : null;
  db.prepare('UPDATE prints SET file_plate = ? WHERE id = ?').run(Number(body.plate_index) || Number(job?.plate) || plateInName(name), id);
  return id;
}
